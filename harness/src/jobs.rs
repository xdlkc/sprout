use crate::{
    App, Error, Result,
    agent::{self, Prepared},
    wire::Sink,
};
use axum::http::StatusCode;
use ring::digest;
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;
use tokio::sync::{Notify, mpsc};

const MAX_JOBS: usize = 256;
const MAX_EVENTS_PER_JOB: usize = 8192;
const FINISHED_TTL: Duration = Duration::from_secs(120);
const MAX_JOB_LIFETIME: Duration = Duration::from_secs(300);

#[derive(Clone, Serialize)]
pub struct JobEvent {
    pub seq: u64,
    pub event: String,
    pub data: Value,
}

struct JobState {
    events: Vec<JobEvent>,
    next_seq: u64,
    finished: bool,
    finished_at: Option<Instant>,
    created_at: Instant,
}

pub struct ChatJob {
    pub id: String,
    family_code: String,
    owner_openid: Option<String>,
    owner_jwt_sha256: [u8; 32],
    state: Mutex<JobState>,
    notify: Notify,
    abort: Mutex<Option<tokio::task::AbortHandle>>,
    canceled: AtomicBool,
}

#[derive(Default)]
pub struct ChatJobs {
    map: Mutex<HashMap<String, Arc<ChatJob>>>,
}

impl ChatJobs {
    fn prune_locked(map: &mut HashMap<String, Arc<ChatJob>>, now: Instant) {
        map.retain(|_, job| {
            let state = job.state.lock().unwrap_or_else(|e| e.into_inner());
            let alive = now.duration_since(state.created_at) < MAX_JOB_LIFETIME;
            let uncollected = state
                .finished_at
                .is_none_or(|t| now.duration_since(t) < FINISHED_TTL);
            alive && uncollected
        });
    }

    pub fn spawn(
        &self,
        turn: Prepared,
        jwt: &str,
        consumer_fn: fn(Value) -> Value,
    ) -> Result<String> {
        let id = crate::security::random_id()?;
        let hash = digest::digest(&digest::SHA256, jwt.as_bytes());
        let mut owner_jwt_sha256 = [0u8; 32];
        owner_jwt_sha256.copy_from_slice(hash.as_ref());

        let job = Arc::new(ChatJob {
            id: id.clone(),
            family_code: turn.family_code().to_owned(),
            owner_openid: turn.owner_openid().map(str::to_owned),
            owner_jwt_sha256,
            state: Mutex::new(JobState {
                events: Vec::new(),
                next_seq: 1,
                finished: false,
                finished_at: None,
                created_at: Instant::now(),
            }),
            notify: Notify::new(),
            abort: Mutex::new(None),
            canceled: AtomicBool::new(false),
        });

        {
            let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
            Self::prune_locked(&mut map, Instant::now());
            if map.len() >= MAX_JOBS {
                return Err(Error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Too many active chat jobs".into(),
                ));
            }
            map.insert(id.clone(), job.clone());
        }

        let worker_job = job.clone();
        let handle = tokio::spawn(async move {
            let keys = turn.keys.clone();
            let (tx, mut rx) = mpsc::channel(32);
            let work = async move {
                let sink = Sink {
                    tx,
                    secrets: keys,
                    include_trace: false,
                };
                agent::chat(turn, Some(&sink)).await
            };
            tokio::pin!(work);
            let result = loop {
                tokio::select! {
                    Some((kind, v)) = rx.recv() => {
                        push_event(&worker_job, kind, v, false);
                    }
                    result = &mut work => break result,
                }
            };
            while let Ok((kind, v)) = rx.try_recv() {
                push_event(&worker_job, kind, v, false);
            }
            let (kind, data) = match result {
                Ok(v) => ("done", consumer_fn(v)),
                Err(e) if e.1 == crate::store::AI_NOT_ENABLED_CODE => (
                    "error",
                    json!({
                        "code": crate::store::AI_NOT_ENABLED_CODE,
                        "error": crate::store::AI_NOT_ENABLED_MSG,
                    }),
                ),
                Err(_) => ("error", json!({"error": "回复中断，请重试"})),
            };
            push_event(&worker_job, kind.into(), data, true);
        });

        let abort_handle = handle.abort_handle();
        *job.abort.lock().unwrap_or_else(|e| e.into_inner()) = Some(abort_handle.clone());
        if job.canceled.load(Ordering::Acquire) {
            abort_handle.abort();
        }
        Ok(id)
    }

    pub fn get(&self, id: &str) -> Result<Arc<ChatJob>> {
        let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
        Self::prune_locked(&mut map, Instant::now());
        map.get(id)
            .cloned()
            .ok_or_else(|| Error::missing("JOB_NOT_FOUND"))
    }

    pub async fn verify_owner(
        &self,
        app: &App,
        job: &ChatJob,
        family_code: &str,
        jwt: &str,
    ) -> Result<()> {
        let normalized = family_code.trim().to_ascii_uppercase();
        if normalized.is_empty() || normalized != job.family_code {
            return Err(Error::forbidden());
        }
        let presented = digest::digest(&digest::SHA256, jwt.as_bytes());
        if bool::from(presented.as_ref().ct_eq(&job.owner_jwt_sha256)) {
            return Ok(());
        }
        let family = app.caller(&job.family_code, jwt)?;
        if let Some(sh) = app.selfhost() {
            let claims = sh.verify_access_jwt(jwt, chrono::Utc::now().timestamp())?;
            if job.owner_openid.is_some()
                && claims["sub"].as_str() == job.owner_openid.as_deref()
            {
                return Ok(());
            }
            return Err(Error::forbidden());
        }
        let ctx = family.rpc("readMemory", json!({})).await?;
        if let (Some(expected), Some(actual)) =
            (job.owner_openid.as_deref(), ctx["openid"].as_str())
            && expected != actual
        {
            return Err(Error::forbidden());
        }
        Ok(())
    }

    pub async fn poll(&self, job: &Arc<ChatJob>, after: u64, wait_ms: u64) -> Value {
        let wait = Duration::from_millis(wait_ms.min(2000));
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let notified = job.notify.notified();
            tokio::pin!(notified);
            // Enable before inspecting state so events emitted concurrently are never lost.
            notified.as_mut().enable();
            {
                let state = job.state.lock().unwrap_or_else(|e| e.into_inner());
                let events: Vec<&JobEvent> =
                    state.events.iter().filter(|e| e.seq > after).collect();
                if !events.is_empty() || state.finished || tokio::time::Instant::now() >= deadline {
                    let cursor = events.last().map(|e| e.seq).unwrap_or(after);
                    return json!({
                        "jobId": job.id,
                        "cursor": cursor,
                        "finished": state.finished,
                        "events": events,
                    });
                }
            }
            if tokio::time::timeout_at(deadline, notified).await.is_err() {
                let state = job.state.lock().unwrap_or_else(|e| e.into_inner());
                let events: Vec<&JobEvent> =
                    state.events.iter().filter(|e| e.seq > after).collect();
                let cursor = events.last().map(|e| e.seq).unwrap_or(after);
                return json!({
                    "jobId": job.id,
                    "cursor": cursor,
                    "finished": state.finished,
                    "events": events,
                });
            }
        }
    }

    pub fn cancel(&self, job: &Arc<ChatJob>) {
        job.canceled.store(true, Ordering::Release);
        if let Some(handle) = job.abort.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            handle.abort();
        }
        {
            let mut state = job.state.lock().unwrap_or_else(|e| e.into_inner());
            if !state.finished {
                state.finished = true;
                state.finished_at = Some(Instant::now());
            }
        }
        job.notify.notify_waiters();
    }
}

fn push_event(job: &ChatJob, event: String, data: Value, terminal: bool) {
    {
        let mut state = job.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.finished {
            return;
        }
        if state.events.len() < MAX_EVENTS_PER_JOB - 1 || terminal {
            if state.events.len() >= MAX_EVENTS_PER_JOB {
                state.events.pop();
            }
            let seq = state.next_seq;
            state.next_seq += 1;
            state.events.push(JobEvent { seq, event, data });
        }
        if terminal {
            state.finished = true;
            state.finished_at = Some(Instant::now());
        }
    }
    job.notify.notify_waiters();
}

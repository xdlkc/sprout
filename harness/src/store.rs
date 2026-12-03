use crate::{local::LocalStore, security::Security};
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

pub const AI_NOT_ENABLED_CODE: &str = "AI_NOT_ENABLED";
pub const AI_NOT_ENABLED_MSG: &str = "当前家庭尚未开通芽芽 AI 权限，请联系管理员在后台开启";

pub type Result<T> = std::result::Result<T, Error>;
#[derive(Debug)]
pub struct Error(pub StatusCode, pub String);
impl Error {
    pub fn admin() -> Self {
        Self(StatusCode::UNAUTHORIZED, "ADMIN_AUTH_REQUIRED".into())
    }
    pub fn wechat() -> Self {
        Self(StatusCode::UNAUTHORIZED, "WECHAT_AUTH_REQUIRED".into())
    }
    pub fn forbidden() -> Self {
        Self(StatusCode::FORBIDDEN, "FAMILY_FORBIDDEN".into())
    }
    pub fn ai_not_enabled() -> Self {
        Self(StatusCode::FORBIDDEN, AI_NOT_ENABLED_CODE.into())
    }
    pub fn bad(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }
    pub fn missing(msg: &str) -> Self {
        Self(StatusCode::NOT_FOUND, msg.into())
    }
    pub fn upstream(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_GATEWAY, msg.into())
    }
    pub fn conflict(msg: &str) -> Self {
        Self(StatusCode::CONFLICT, msg.into())
    }
    pub fn too_many(msg: impl Into<String>) -> Self {
        Self(StatusCode::TOO_MANY_REQUESTS, msg.into())
    }
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.1)
    }
}
impl std::error::Error for Error {}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        if self.1 == AI_NOT_ENABLED_CODE {
            return (
                self.0,
                Json(json!({
                    "code": AI_NOT_ENABLED_CODE,
                    "error": AI_NOT_ENABLED_MSG,
                })),
            )
                .into_response();
        }
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Local storage I/O: {}", e.kind()),
        )
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Self::bad("Invalid JSON or unexpected field type")
    }
}
impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        Self::upstream(if e.is_timeout() {
            "Upstream timed out"
        } else {
            "Could not complete upstream request"
        })
    }
}

pub fn slug(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}
pub fn clipped(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

pub fn private_dir(path: &Path) -> Result<()> {
    let mut b = fs::DirBuilder::new();
    b.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(0o700);
    }
    b.create(path)?;
    Ok(())
}
fn sync_directory(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        fs::File::open(path)?.sync_all()?;
    }
    Ok(())
}
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| Error::bad("Invalid storage path"))?;
    private_dir(parent)?;
    let tmp = parent.join(format!(".write-{}", crate::security::random_id()?));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&tmp)?;
    let result = (|| -> io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, path)?;
        sync_directory(parent)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(result?)
}
pub fn optional_text(path: &Path) -> Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}
pub fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| Error::bad(format!("Expected a non-empty {k}")))
}

pub struct Gateway {
    url: String,
    publishable: String,
    service: String,
}
impl Gateway {
    pub fn new(url: &str, publishable: String, service: String) -> Result<Self> {
        let base = crate::network::endpoint(url)?;
        if !(base.scheme() == "https"
            || base.host_str().is_some_and(|h| {
                h.trim_matches(['[', ']'])
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback())
            }))
            || publishable.is_empty()
            || service.is_empty()
            || service == publishable
        {
            return Err(Error::bad("Invalid CloudBase gateway configuration"));
        }
        Ok(Self {
            url: url.trim_end_matches('/').into(),
            publishable,
            service,
        })
    }
    async fn call(
        &self,
        app: &App,
        rpc: &str,
        apikey: &str,
        bearer: &str,
        payload: Value,
    ) -> Result<Value> {
        let res = app
            .http
            .post(format!("{}/v1/rdb/rest/rpc/{rpc}", self.url))
            .header("apikey", apikey)
            .bearer_auth(bearer)
            .json(&json!({"payload":payload}))
            .send()
            .await?;
        let consumer = rpc == "anxinya_family_agent_rpc" && apikey == self.publishable;
        let status = res.status();
        if !status.is_success() {
            if let Ok(v) = crate::wire::json_response(res).await {
                let msg = v["message"]
                    .as_str()
                    .or_else(|| v["error"]["code"].as_str())
                    .or_else(|| v["code"].as_str())
                    .unwrap_or("");
                if msg.contains("AI_NOT_ENABLED") {
                    return Err(Error::ai_not_enabled());
                }
                if msg.contains("FAMILY_NOT_FOUND") {
                    return Err(Error::missing("FAMILY_NOT_FOUND"));
                }
                if msg.contains("ADMIN_FORBIDDEN") {
                    return Err(Error::forbidden());
                }
            }
            return Err(match (consumer, status.as_u16()) {
                (true, 401) => Error::wechat(),
                (true, 403) => Error::forbidden(),
                _ => Error::upstream("CloudBase RPC unavailable"),
            });
        }
        let v: Value = crate::wire::json_response(res).await?;
        if !v.is_object() {
            return Err(Error::upstream("Invalid CloudBase response"));
        }
        if let Some(error) = v.get("error") {
            return Err(match error["code"].as_str() {
                Some("WECHAT_AUTH_REQUIRED") => Error::wechat(),
                Some("FAMILY_FORBIDDEN") => Error::forbidden(),
                Some("AI_NOT_ENABLED") => Error::ai_not_enabled(),
                Some("FAMILY_NOT_FOUND") => Error::missing("FAMILY_NOT_FOUND"),
                Some("WRITE_CONFLICT") => Error::conflict("Concurrent change; reload and retry"),
                Some("HASH_MISMATCH" | "INVALID_LEDGER") => {
                    Error::conflict("Revision cannot be rolled back")
                }
                Some("INVALID_FAMILY") => Error::bad("INVALID_FAMILY"),
                _ => Error::bad("CloudBase rejected the operation"),
            });
        }
        Ok(v)
    }
}

pub enum StoreBackend {
    Cloud(Gateway),
    SelfHost(Box<crate::selfhost::SelfHost>),
    File(PathBuf),
}
#[derive(Clone)]
pub struct App(pub Arc<Inner>);
pub struct Inner {
    backend: StoreBackend,
    pub security: Security,
    pub http: reqwest::Client,
    pub(crate) tls: rustls::ClientConfig,
    locks: [Arc<tokio::sync::Mutex<()>>; 64],
    pub(crate) jobs: crate::jobs::ChatJobs,
}
impl std::ops::Deref for App {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}
fn setting(key: &str) -> String {
    std::env::var(key).unwrap_or_default()
}
impl App {
    pub fn from_env(dir: Option<PathBuf>) -> Result<Self> {
        let admin_password = setting("ANXINYA_ADMIN_PASSWORD");
        let backend = match dir {
            Some(d) => StoreBackend::File(d),
            None if !setting("DATABASE_URL").trim().is_empty() => StoreBackend::SelfHost(Box::new(
                crate::selfhost::SelfHost::from_env(&admin_password)?,
            )),
            None => StoreBackend::Cloud(Gateway::new(
                &setting("CLOUDBASE_GATEWAY_URL"),
                setting("CLOUDBASE_PUBLISHABLE_KEY"),
                setting("CLOUDBASE_APIKEY"),
            )?),
        };
        let admin_local_only = matches!(
            setting("ANXINYA_ADMIN_LOCAL_ONLY")
                .trim()
                .to_ascii_lowercase()
                .as_str(),
            "1" | "true" | "yes" | "on"
        );
        Self::with_security(
            backend,
            Security::new(setting("ANXINYA_MASTER_KEY"), admin_password)
                .with_admin_local_only(admin_local_only),
            crate::network::system_roots(),
        )
    }
    pub fn open(dir: impl AsRef<Path>) -> Result<Self> {
        Self::from_env(Some(dir.as_ref().to_owned()))
    }
    pub fn with_security(
        backend: StoreBackend,
        security: Security,
        roots: rustls::RootCertStore,
    ) -> Result<Self> {
        if let StoreBackend::File(dir) = &backend {
            private_dir(dir)?;
        }
        let tls = crate::network::tls_config(roots);
        let http = crate::network::client(&tls, "")?;
        Ok(Self(Arc::new(Inner {
            backend,
            security,
            http,
            tls,
            locks: std::array::from_fn(|_| Arc::default()),
            jobs: crate::jobs::ChatJobs::default(),
        })))
    }
    pub fn selfhost(&self) -> Option<&crate::selfhost::SelfHost> {
        match &self.backend {
            StoreBackend::SelfHost(s) => Some(s),
            _ => None,
        }
    }
    pub(crate) fn secrets(&self) -> Vec<String> {
        let mut keys: Vec<_> = self.security.secrets().cloned().collect();
        match &self.backend {
            StoreBackend::Cloud(g) => keys.push(g.service.clone()),
            StoreBackend::SelfHost(s) => s.extend_secrets(&mut keys),
            StoreBackend::File(_) => {}
        }
        keys
    }
    pub(crate) async fn lock(&self, name: &str) -> Result<Lock> {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut h = DefaultHasher::new();
        name.hash(&mut h);
        let slot = h.finish();
        let guard = self.locks[(slot % self.locks.len() as u64) as usize]
            .clone()
            .lock_owned()
            .await;
        let mut os_lock = None;
        if let StoreBackend::File(dir) = &self.backend {
            let lock = fs::OpenOptions::new()
                .create(true)
                .truncate(false)
                .write(true)
                .open(dir.join(format!(".lock-{slot:x}")))?;
            loop {
                match lock.try_lock() {
                    Ok(()) => break,
                    Err(fs::TryLockError::WouldBlock) => {
                        tokio::time::sleep(Duration::from_millis(20)).await
                    }
                    Err(fs::TryLockError::Error(e)) => return Err(e.into()),
                }
            }
            os_lock = Some(lock);
        }
        Ok(Lock {
            _guard: guard,
            _file: os_lock,
        })
    }
    pub(crate) async fn platform_rpc(&self, action: &str, mut p: Value) -> Result<Value> {
        p["action"] = json!(action);
        match &self.backend {
            StoreBackend::Cloud(g) => {
                g.call(
                    self,
                    "anxinya_platform_admin_rpc",
                    &g.service,
                    &g.service,
                    p,
                )
                .await
            }
            StoreBackend::SelfHost(s) => s.platform_rpc(p).await,
            StoreBackend::File(d) => LocalStore::transact(d, |s| s.platform(action, &p)),
        }
    }
    pub fn offline_family(&self) -> Result<Family> {
        if !matches!(self.backend, StoreBackend::File(_)) {
            return Err(Error::wechat());
        }
        self.admin_family("OFFLINE1")
    }
    pub(crate) fn caller(&self, code: &str, bearer: &str) -> Result<Family> {
        match &self.backend {
            StoreBackend::Cloud(g) => {
                if bearer.is_empty()
                    || crate::security::constant_match(bearer, &g.service)
                    || bearer == g.publishable
                {
                    return Err(Error::wechat());
                }
                Family::new(self, code, FamilyAccess::Caller(bearer.into()))
            }
            StoreBackend::SelfHost(s) => {
                if bearer.is_empty() || self.security.password_matches(bearer) {
                    return Err(Error::wechat());
                }
                s.verify_access_jwt(bearer, chrono::Utc::now().timestamp())?;
                Family::new(self, code, FamilyAccess::Caller(bearer.into()))
            }
            StoreBackend::File(_) => Err(Error::wechat()),
        }
    }
    pub(crate) fn admin_family(&self, code: &str) -> Result<Family> {
        Family::new(self, code, FamilyAccess::Admin)
    }
    pub(crate) fn playground(&self) -> Result<Family> {
        Family::new(self, "PREVIEW1", FamilyAccess::Preview(Default::default()))
    }
}
pub(crate) struct Lock {
    _guard: tokio::sync::OwnedMutexGuard<()>,
    _file: Option<fs::File>,
}
enum FamilyAccess {
    Caller(String),
    Admin,
    Preview(std::sync::Mutex<LocalStore>),
}
pub struct Family {
    pub app: App,
    pub code: String,
    access: FamilyAccess,
}
impl Family {
    fn new(app: &App, code: &str, access: FamilyAccess) -> Result<Self> {
        let code = code.trim().to_ascii_uppercase();
        if code.len() != 8
            || !code.bytes().all(|c| c.is_ascii_alphanumeric())
            || !code.bytes().any(|c| c.is_ascii_digit())
            || !code.bytes().any(|c| c.is_ascii_uppercase())
        {
            return Err(Error::bad("INVALID_FAMILY"));
        }
        Ok(Self {
            app: app.clone(),
            code,
            access,
        })
    }
    pub async fn rpc(&self, action: &str, mut p: Value) -> Result<Value> {
        p["action"] = json!(action);
        p["familyCode"] = json!(self.code);
        match (&self.app.backend, &self.access) {
            (_, FamilyAccess::Preview(state)) => state
                .lock()
                .map_err(|_| Error::conflict("Playground closed"))?
                .family(action, &p),
            (StoreBackend::File(d), FamilyAccess::Admin) => {
                LocalStore::transact(d, |s| s.family(action, &p))
            }
            (StoreBackend::Cloud(g), FamilyAccess::Caller(jwt)) => {
                p.as_object_mut().unwrap().remove("adminOverride");
                g.call(
                    &self.app,
                    "anxinya_family_agent_rpc",
                    &g.publishable,
                    jwt,
                    p,
                )
                .await
            }
            (StoreBackend::Cloud(g), FamilyAccess::Admin) => {
                p["adminOverride"] = json!("true");
                g.call(
                    &self.app,
                    "anxinya_family_agent_rpc",
                    &g.service,
                    &g.service,
                    p,
                )
                .await
            }
            (StoreBackend::SelfHost(s), FamilyAccess::Caller(jwt)) => {
                p.as_object_mut().unwrap().remove("adminOverride");
                s.family_caller_rpc(jwt, p).await
            }
            (StoreBackend::SelfHost(s), FamilyAccess::Admin) => {
                p["adminOverride"] = json!("true");
                s.family_admin_rpc(p).await
            }
            _ => Err(Error::wechat()),
        }
    }
    pub(crate) fn is_consumer(&self) -> bool {
        matches!(self.access, FamilyAccess::Caller(_))
    }
    pub(crate) fn protect(&self, keys: &mut Vec<String>) {
        if let FamilyAccess::Caller(jwt) = &self.access {
            keys.push(jwt.clone());
        }
    }
    pub async fn context(&self, sid: &str) -> Result<Value> {
        let v = self.rpc("loadContext", json!({"sessionId":sid})).await?;
        if v["familyCode"] != self.code {
            return Err(Error::forbidden());
        }
        if matches!(self.access, FamilyAccess::Caller(_))
            && !v["openid"]
                .as_str()
                .is_some_and(|s| !s.is_empty() && !matches!(s, "anon" | "__admin__"))
        {
            return Err(Error::wechat());
        }
        Ok(v)
    }
}

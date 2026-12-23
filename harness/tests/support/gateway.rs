//! An HTTP double of the deployed PostgREST boundary, including its JSON errors at HTTP 200.
use anxinya_harness::{
    App,
    security::Security,
    store::{Gateway, StoreBackend},
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

pub const A: &str = "ALPHA001";
pub const B: &str = "BRAVO002";
pub const ADMIN: &str = "test-admin-password";
pub const MASTER: &str = "test-master-encryption";
const PUBLIC: &str = "test-publishable";
const SERVICE: &str = "test-service-role";

#[derive(Default)]
struct Db {
    config: Value,
    keys: Value,
    skills: Vec<Value>,
    platform_ledger: Vec<Value>,
    families: HashMap<String, Family>,
    family_actions: Vec<(String, String, String)>,
    queued_reflection: bool,
}
struct Family {
    user: String,
    memory: String,
    pending: usize,
    next_turn: usize,
    queue: Vec<(usize, Value)>,
    sessions: HashMap<String, Value>,
    recall: Vec<Value>,
    ledger: Vec<Value>,
    snapshot: Value,
    ai_enabled: bool,
}
impl Default for Family {
    fn default() -> Self {
        Self {
            user: "# User\n".into(),
            memory: "# Memory\n".into(),
            pending: 0,
            next_turn: 0,
            queue: vec![],
            sessions: Default::default(),
            recall: vec![],
            ledger: vec![],
            snapshot: Value::Null,
            ai_enabled: true,
        }
    }
}

pub struct Pg {
    url: String,
    db: Arc<Mutex<Db>>,
}
impl Pg {
    pub async fn start() -> Self {
        let db = Arc::new(Mutex::new(Db {
            config: json!({}),
            keys: json!({}),
            ..Default::default()
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let router = Router::new()
            .route("/v1/rdb/rest/rpc/{name}", post(handle))
            .with_state(db.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        Self { url, db }
    }
    pub fn app(&self, roots: rustls::RootCertStore) -> App {
        App::with_security(
            StoreBackend::Cloud(Gateway::new(&self.url, PUBLIC.into(), SERVICE.into()).unwrap()),
            Security::new(MASTER.into(), ADMIN.into()),
            roots,
        )
        .unwrap()
    }
    pub fn snapshot(&self, code: &str, snapshot: Value) {
        self.db
            .lock()
            .unwrap()
            .families
            .entry(code.into())
            .or_default()
            .snapshot = snapshot;
    }
    #[allow(dead_code)]
    pub fn set_ai_enabled(&self, code: &str, enabled: bool) {
        self.db
            .lock()
            .unwrap()
            .families
            .entry(code.into())
            .or_default()
            .ai_enabled = enabled;
    }
    pub fn use_reflection_queue(&self) {
        self.db.lock().unwrap().queued_reflection = true;
    }
    pub fn family_actions(&self) -> Vec<(String, String, String)> {
        self.db.lock().unwrap().family_actions.clone()
    }
    pub fn config(&self) -> (Value, Value) {
        let db = self.db.lock().unwrap();
        (db.config.clone(), db.keys.clone())
    }
}
fn denied(code: &str) -> Value {
    json!({"error":{"code":code,"message":"fixture rejection"}})
}
async fn handle(
    State(state): State<Arc<Mutex<Db>>>,
    Path(name): Path<String>,
    h: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    assert_eq!(body.as_object().unwrap().len(), 1);
    let p = &body["payload"];
    let action = p["action"].as_str().unwrap();
    assert!(
        h["content-type"]
            .to_str()
            .unwrap()
            .starts_with("application/json")
    );
    let key = h["apikey"].to_str().unwrap();
    let token = h["authorization"]
        .to_str()
        .unwrap()
        .strip_prefix("Bearer ")
        .unwrap();
    let mut db = state.lock().unwrap();
    let v = if name == "anxinya_platform_admin_rpc" {
        if key != SERVICE || token != SERVICE {
            return StatusCode::FORBIDDEN.into_response();
        }
        match action {
            "loadPlatform" => {
                json!({"config":db.config,"encryptedKeys":db.keys,"skills":db.skills,"evolution":db.platform_ledger})
            }
            "seedSkills" => {
                for row in p["skills"].as_array().unwrap() {
                    if !db.skills.iter().any(|r| r["name"] == row["name"]) {
                        db.skills.push(row.clone());
                    }
                }
                json!({"ok":true})
            }
            "saveConfig" => {
                db.config = p["config"].clone();
                db.keys = p["encryptedKeys"].clone();
                json!({"ok":true,"config":db.config})
            }
            "listFamilies" => {
                json!({"families":db.families.iter().map(|(c, f)| {
                    let babies: Vec<Value> = f.snapshot["babies"]
                        .as_array()
                        .map(|arr| arr.iter().filter_map(|b| b["name"].as_str().map(|s| json!(s))).collect())
                        .unwrap_or_default();
                    let record_count: usize = f.snapshot["babies"]
                        .as_array()
                        .map(|arr| arr.iter().map(|b| b["records"].as_array().map_or(0, Vec::len)).sum())
                        .unwrap_or(0);
                    json!({
                        "code": c,
                        "familyCode": c,
                        "familyName": c,
                        "aiEnabled": f.ai_enabled,
                        "babies": babies,
                        "babyNames": babies,
                        "memberCount": 1,
                        "recordCount": record_count,
                        "sessionCount": f.sessions.len(),
                        "revision": 1,
                        "updatedAt": "2026-11-30 09:00:00",
                    })
                }).collect::<Vec<_>>()})
            }
            "setFamilyAiAccess" => {
                let code = p["code"]
                    .as_str()
                    .or_else(|| p["familyCode"].as_str())
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let enabled = p["aiEnabled"]
                    .as_bool()
                    .or_else(|| p["ai_enabled"].as_bool())
                    .unwrap_or(false);
                let Some(f) = db.families.get_mut(&code) else {
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(json!({"code": "P0001", "message": "FAMILY_NOT_FOUND"})),
                    )
                        .into_response();
                };
                f.ai_enabled = enabled;
                json!({
                    "code": code,
                    "familyCode": code,
                    "aiEnabled": f.ai_enabled,
                    "updatedAt": "2026-11-30 09:00:00",
                })
            }
            _ => panic!("Unexpected platform operation: {action}"),
        }
    } else {
        assert_eq!(name, "anxinya_family_agent_rpc");
        let code = p["familyCode"].as_str().unwrap();
        db.family_actions
            .push((token.into(), code.into(), action.into()));
        let member = match (key, token, p.get("adminOverride")) {
            (PUBLIC, "jwt-a", None) => A,
            (PUBLIC, "jwt-b", None) => B,
            (SERVICE, SERVICE, Some(v)) if v == "true" => code,
            (PUBLIC, "expired", None) => return StatusCode::UNAUTHORIZED.into_response(),
            _ => return Json(denied("WECHAT_AUTH_REQUIRED")).into_response(),
        };
        if member != code {
            return Json(denied("FAMILY_FORBIDDEN")).into_response();
        }
        let queued_reflection = db.queued_reflection;
        let f = db.families.entry(code.into()).or_default();
        if token != SERVICE && !f.ai_enabled {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"code": "P0001", "message": "AI_NOT_ENABLED"})),
            )
                .into_response();
        }
        let sid = p["sessionId"].as_str().unwrap_or("");
        match action {
            "loadDialog" => {
                json!({"familyCode":code,"openid":token,"aiEnabled":f.ai_enabled,
                    "snapshot":f.snapshot, "messages":[{"role":"user","content":"prior-private-dialog"}]})
            }
            "loadContext" => {
                json!({"familyCode":code,"openid":if token==SERVICE{"__admin__"}else{token},
                "snapshot":f.snapshot,"userMd":f.user,"memoryMd":f.memory,"pendingTurns":f.pending,
                "messages":f.sessions.get(sid).map(|v|v["messages"].clone()).unwrap_or(json!([])),
                "turns":f.sessions.get(sid).map(|v|v["turns"].clone()).unwrap_or(json!([]))})
            }
            "readMemory" => {
                json!({"familyCode":code,"userMd":f.user,"memoryMd":f.memory,"pendingTurns":f.pending})
            }
            "saveTurn" => {
                assert!(!sid.is_empty() && p["messages"].is_array() && p["turns"].is_array());
                f.sessions.insert(sid.into(), p.clone());
                for row in p["recallRows"].as_array().unwrap() {
                    assert!(row["tags"].is_string());
                    let mut row = row.clone();
                    row["sessionId"] = json!(sid);
                    f.recall.push(row);
                }
                f.pending += 1;
                let mut result = json!({"ok":true,"familyCode":code,"sessionId":sid});
                if queued_reflection {
                    f.next_turn += 1;
                    let mut turn = p["turns"].as_array().unwrap().last().unwrap().clone();
                    turn["sessionId"] = json!(sid);
                    f.queue.push((f.next_turn, turn));
                    result["reflectionTurns"] =
                        json!(f.queue.iter().map(|(_, r)| r).collect::<Vec<_>>());
                    result["throughId"] = json!(f.next_turn);
                    result["pendingTurns"] = json!(f.pending);
                }
                result
            }
            "writeMemory" => {
                let doc = match p["target"].as_str().unwrap() {
                    "USER.md" => &mut f.user,
                    "MEMORY.md" => &mut f.memory,
                    _ => panic!("invalid target"),
                };
                assert_eq!(&p["beforeContent"], doc.as_str());
                for key in [
                    "beforeSha256",
                    "afterSha256",
                    "reason",
                    "triggerSessionId",
                    "status",
                ] {
                    assert!(p[key].is_string(), "{key}");
                }
                if p["status"] == "applied" {
                    *doc = p["afterContent"].as_str().unwrap().into();
                }
                let mut row = p.clone();
                row["id"] = json!(f.ledger.len() + 1);
                f.ledger.push(row.clone());
                row
            }
            "resetPendingTurns" => {
                if queued_reflection {
                    let through = p["throughId"]
                        .as_u64()
                        .expect("bounded reflection acknowledgement");
                    f.queue.retain(|(id, _)| *id as u64 > through);
                }
                f.pending = f.queue.len();
                json!({"ok":true})
            }
            "searchRecall" => {
                let terms = p["terms"].as_array().unwrap();
                assert!(p["limit"].is_number());
                json!({"results":f.recall.iter().filter(|r|terms.iter().any(|t|r["summary"].as_str().unwrap().to_lowercase().contains(t.as_str().unwrap()))).collect::<Vec<_>>()})
            }
            "listEvolution" => json!({"entries":f.ledger}),
            "rollbackEvolution" => {
                let Some(r) = f
                    .ledger
                    .iter_mut()
                    .find(|r| r["id"] == p["id"] && r["status"] == "applied")
                else {
                    return Json(denied("INVALID_LEDGER")).into_response();
                };
                let doc = if r["target"] == "USER.md" {
                    &mut f.user
                } else {
                    &mut f.memory
                };
                if r["afterContent"] != doc.as_str() {
                    return Json(denied("HASH_MISMATCH")).into_response();
                }
                *doc = r["beforeContent"].as_str().unwrap().into();
                r["status"] = json!("rolled_back");
                json!({"ok":true,"status":"rolled_back","id":p["id"]})
            }
            _ => panic!("Unexpected family operation: {action}"),
        }
    };
    Json(v).into_response()
}

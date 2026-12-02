//! Explicit offline mode implements the same two RPC contracts as the deployed gateway.
use crate::{
    Error, Result,
    evolution::hash,
    store::{atomic_write, clipped, optional_text},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, path::Path};

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct LocalStore {
    config: Value,
    keys: BTreeMap<String, String>,
    skills: BTreeMap<String, String>,
    evolution: Vec<Value>,
    families: BTreeMap<String, LocalFamily>,
}
#[derive(Serialize, Deserialize)]
struct LocalFamily {
    user_md: String,
    memory_md: String,
    pending: usize,
    #[serde(default)]
    ai_enabled: bool,
    #[serde(default)]
    join_locked: bool,
    #[serde(default)]
    updated_at: String,
    #[serde(default)]
    queue: BTreeMap<i64, Value>,
    #[serde(default)]
    next_turn: i64,
    sessions: BTreeMap<String, Value>,
    recall: Vec<Value>,
    ledger: Vec<Value>,
}
impl Default for LocalFamily {
    fn default() -> Self {
        Self {
            user_md: "# User\n".into(),
            memory_md: "# Memory\n".into(),
            pending: 0,
            ai_enabled: false,
            join_locked: false,
            updated_at: chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string(),
            queue: Default::default(),
            next_turn: 0,
            sessions: Default::default(),
            recall: vec![],
            ledger: vec![],
        }
    }
}
fn entries(rows: &[Value], limit: usize) -> Vec<Value> {
    rows.iter()
        .rev()
        .take(limit)
        .map(|row| {
            let mut row = row.clone();
            let obj = row.as_object_mut().expect("ledger row");
            obj.remove("beforeContent");
            obj.remove("afterContent");
            row
        })
        .collect()
}
fn record(rows: &mut Vec<Value>, target: &str, p: &Value) -> Value {
    let mut row = p.clone();
    let obj = row.as_object_mut().expect("internal revision");
    obj.remove("action");
    row["id"] = json!(rows.len() + 1);
    row["target"] = json!(target);
    row["createdAt"] = json!(chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string());
    rows.push(row);
    entries(rows, 1).remove(0)
}
fn rollback(rows: &mut Vec<Value>, id: &Value, current: &str) -> Result<(String, Value)> {
    let row = rows
        .iter_mut()
        .find(|r| r["id"] == *id && r["status"] == "applied")
        .ok_or_else(|| Error::conflict("Revision cannot be rolled back"))?;
    if row["afterContent"] != current || row["afterSha256"] != hash(current) {
        return Err(Error::conflict("Revision cannot be rolled back"));
    }
    let before = row["beforeContent"].as_str().unwrap_or("").to_owned();
    if row["beforeSha256"] != hash(&before) {
        return Err(Error::conflict("Revision checksum mismatch"));
    }
    row["status"] = json!("rolled_back");
    let audit = json!({"beforeContent":current,"afterContent":before,"beforeSha256":row["afterSha256"],
        "afterSha256":row["beforeSha256"],"reason":format!("Rollback #{id}"),"status":"rolled_back",
        "familyCode":row["familyCode"],"triggerSessionId":row["triggerSessionId"],"rollbackOf":id});
    let target = row["target"].as_str().unwrap().to_owned();
    let audit = record(rows, &target, &audit);
    Ok((
        before,
        json!({"ok":true,"status":"rolled_back","id":id,"rollbackAuditId":audit["id"]}),
    ))
}
impl LocalStore {
    pub fn transact(dir: &Path, f: impl FnOnce(&mut Self) -> Result<Value>) -> Result<Value> {
        let lock = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(dir.join(".store-lock"))?;
        lock.lock()?;
        let path = dir.join("store.json");
        let old = optional_text(&path)?;
        let mut store = match old.as_deref() {
            Some(s) => serde_json::from_str(s)?,
            None => Self::default(),
        };
        let result = f(&mut store)?;
        let bytes = serde_json::to_vec(&store)?;
        if old.as_deref().map(str::as_bytes) != Some(&bytes) {
            atomic_write(&path, &bytes)?;
        }
        Ok(result)
    }
    pub fn platform(&mut self, action: &str, p: &Value) -> Result<Value> {
        match action {
            "loadPlatform" => Ok(
                json!({"config":if self.config.is_null(){json!({})}else{self.config.clone()},
                "encryptedKeys":self.keys,"skills":self.skills.iter().map(|(name, content)|json!({ "name":name,"content":content})).collect::<Vec<_>>(),
                "evolution":entries(&self.evolution,100)}),
            ),
            "saveConfig" => {
                if let Some(cfg) = p.get("config") {
                    self.config = cfg.clone();
                }
                if let Some(keys) = p.get("encryptedKeys") {
                    self.keys = serde_json::from_value(keys.clone())?;
                }
                Ok(json!({"ok":true,"config":self.config}))
            }
            "seedSkills" => {
                for s in p["skills"].as_array().unwrap() {
                    self.skills
                        .entry(s["name"].as_str().unwrap().into())
                        .or_insert_with(|| s["content"].as_str().unwrap().into());
                }
                Ok(json!({"ok":true}))
            }
            "writeSkill" => {
                let name = crate::store::field(p, "name")?;
                if p["status"] == "applied" {
                    self.skills
                        .insert(name.into(), p["afterContent"].as_str().unwrap().into());
                }
                Ok(record(&mut self.evolution, &format!("skills/{name}"), p))
            }
            "rollbackEvolution" => {
                let name = self
                    .evolution
                    .iter()
                    .find(|r| r["id"] == p["id"])
                    .and_then(|r| r["target"].as_str())
                    .and_then(|s| s.strip_prefix("skills/"))
                    .ok_or_else(|| Error::conflict("Unknown revision"))?
                    .to_owned();
                let (before, result) = rollback(
                    &mut self.evolution,
                    &p["id"],
                    self.skills.get(&name).map(String::as_str).unwrap_or(""),
                )?;
                if before.is_empty() {
                    self.skills.remove(&name);
                } else {
                    self.skills.insert(name, before);
                }
                Ok(result)
            }
            "listFamilies" => Ok(json!({
                "families": self.families.iter().map(|(code, f)| json!({
                    "code": code,
                    "familyCode": code,
                    "familyName": code,
                    "aiEnabled": f.ai_enabled,
                    "joinLocked": f.join_locked,
                    "babies": [],
                    "babyNames": [],
                    "memberCount": 0,
                    "recordCount": 0,
                    "sessionCount": f.sessions.len(),
                    "revision": 1,
                    "updatedAt": f.updated_at,
                })).collect::<Vec<_>>()
            })),
            "setFamilyAiAccess" => {
                let raw = p["code"]
                    .as_str()
                    .or_else(|| p["familyCode"].as_str())
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let enabled = p["aiEnabled"]
                    .as_bool()
                    .or_else(|| p["ai_enabled"].as_bool())
                    .unwrap_or(false);
                let Some(f) = self.families.get_mut(&raw) else {
                    return Err(Error::missing("FAMILY_NOT_FOUND"));
                };
                f.ai_enabled = enabled;
                f.updated_at = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
                Ok(json!({
                    "code": raw,
                    "familyCode": raw,
                    "aiEnabled": f.ai_enabled,
                    "joinLocked": f.join_locked,
                    "updatedAt": f.updated_at,
                }))
            }
            "setFamilyJoinLock" => {
                let raw = p["code"]
                    .as_str()
                    .or_else(|| p["familyCode"].as_str())
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let locked = p["joinLocked"]
                    .as_bool()
                    .or_else(|| p["join_locked"].as_bool())
                    .unwrap_or(false);
                let Some(f) = self.families.get_mut(&raw) else {
                    return Err(Error::missing("FAMILY_NOT_FOUND"));
                };
                f.join_locked = locked;
                f.updated_at = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
                Ok(json!({
                    "code": raw,
                    "familyCode": raw,
                    "aiEnabled": f.ai_enabled,
                    "joinLocked": f.join_locked,
                    "updatedAt": f.updated_at,
                }))
            }
            _ => Err(Error::bad("Unknown platform operation")),
        }
    }
    pub fn family(&mut self, action: &str, p: &Value) -> Result<Value> {
        let code = crate::store::field(p, "familyCode")?;
        let f = self.families.entry(code.into()).or_default();
        let sid = p["sessionId"].as_str().unwrap_or("");
        match action {
            "loadContext" | "readMemory" => {
                let mut v = json!({"familyCode":code,"userMd":f.user_md,"memoryMd":f.memory_md,"pendingTurns":f.pending});
                if action == "loadContext" {
                    let session = f.sessions.get(sid);
                    for k in ["messages", "turns"] {
                        v[k] = session.map(|s| s[k].clone()).unwrap_or(json!([]));
                    }
                    v["openid"] = json!("offline");
                    v["snapshot"] = Value::Null;
                }
                Ok(v)
            }
            "saveTurn" => {
                f.sessions.insert(
                    sid.into(),
                    json!({"messages":p["messages"],"turns":p["turns"]}),
                );
                for row in p["recallRows"].as_array().into_iter().flatten() {
                    f.recall.push(json!({"sessionId":sid,"role":row["role"],"summary":clipped(row["summary"].as_str().unwrap_or(""),2000),"tags":row["tags"]}));
                }
                f.recall.drain(..f.recall.len().saturating_sub(500));
                f.pending += 1;
                if let Some(row) = p["turns"].as_array().and_then(|t| t.last()) {
                    f.next_turn += 1;
                    let mut turn = row.clone();
                    turn["sessionId"] = json!(sid);
                    f.queue.insert(f.next_turn, turn);
                }
                let batch: Vec<_> = f.queue.iter().take(16).collect();
                Ok(
                    json!({"ok":true,"familyCode":code,"sessionId":sid,"pendingTurns":f.pending,"throughId":batch.last().map(|(id,_)|id),"reflectionTurns":batch.iter().map(|(_,v)|v).collect::<Vec<_>>() }),
                )
            }
            "searchRecall" => {
                let terms = p["terms"].as_array().unwrap();
                let mut rows = vec![];
                for row in f.recall.iter().rev() {
                    let text = format!(
                        "{} {}",
                        row["summary"].as_str().unwrap_or(""),
                        row["tags"].as_str().unwrap_or("")
                    )
                    .to_lowercase();
                    let score = terms
                        .iter()
                        .filter_map(Value::as_str)
                        .filter(|s| text.contains(s))
                        .count();
                    if score > 0 {
                        let mut r = row.clone();
                        r["score"] = json!(score);
                        rows.push(r);
                    }
                }
                rows.sort_by_key(|r| std::cmp::Reverse(r["score"].as_u64()));
                rows.truncate(p["limit"].as_u64().unwrap_or(10).clamp(1, 50) as usize);
                Ok(json!({"results":rows}))
            }
            "resetPendingTurns" => {
                if let Some(id) = p["throughId"].as_i64() {
                    f.queue.retain(|k, _| *k > id);
                } else {
                    f.queue.clear();
                }
                f.pending = f.queue.len();
                Ok(json!({"ok":true}))
            }
            "writeMemory" => {
                let target = crate::store::field(p, "target")?;
                let doc = match target {
                    "USER.md" => &mut f.user_md,
                    "MEMORY.md" => &mut f.memory_md,
                    _ => return Err(Error::bad("Invalid memory target")),
                };
                if p["status"] == "applied" {
                    *doc = p["afterContent"].as_str().unwrap().into();
                }
                Ok(record(&mut f.ledger, target, p))
            }
            "listEvolution" => Ok(
                json!({"entries":entries(&f.ledger,p["limit"].as_u64().unwrap_or(50).clamp(1,100) as usize)}),
            ),
            "rollbackEvolution" => {
                let user = f
                    .ledger
                    .iter()
                    .find(|r| r["id"] == p["id"])
                    .is_some_and(|r| r["target"] == "USER.md");
                let current = if user {
                    &mut f.user_md
                } else {
                    &mut f.memory_md
                };
                let (before, result) = rollback(&mut f.ledger, &p["id"], current)?;
                *current = before;
                Ok(result)
            }
            _ => Err(Error::bad("Unknown family operation")),
        }
    }
}

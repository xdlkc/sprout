//! Minimal PostgreSQL v3 wire-protocol server for headless `tokio-postgres` integration tests.
//! Verifies transaction boundaries, `SET LOCAL ROLE`, `request.jwt.claims`, and RLS/RPC contracts.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
};

#[derive(Clone, Debug)]
pub struct RecordedTx {
    pub role: String,
    pub claims: Value,
    pub rpc: String,
    pub action: String,
}

#[derive(Default)]
struct State {
    config: Value,
    encrypted_keys: Value,
    skills: Vec<Value>,
    families: HashMap<String, FamilyRow>,
    members: HashMap<(String, String), MemberRow>,
    sessions: HashMap<(String, String), Value>,
    tx_log: Vec<RecordedTx>,
}

#[derive(Clone)]
struct FamilyRow {
    family_name: String,
    baby_names: Value,
    ai_enabled: bool,
    join_locked: bool,
    snapshot: Value,
    revision: i64,
    user_md: String,
    memory_md: String,
    pending_turns: i64,
}

#[derive(Clone)]
struct MemberRow {
    id: String,
    role: String,
    nickname: String,
    prefs: Value,
}

pub struct PgWireServer {
    pub database_url: String,
    state: Arc<Mutex<State>>,
}

impl PgWireServer {
    pub async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let state = Arc::new(Mutex::new(State {
            config: json!({}),
            encrypted_keys: json!({}),
            ..Default::default()
        }));
        let shared = state.clone();
        tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                let st = shared.clone();
                tokio::spawn(async move {
                    let _ = handle_conn(socket, st).await;
                });
            }
        });
        Self {
            database_url: format!("postgres://postgres:test-pg-secret@{addr}/sprout"),
            state,
        }
    }

    pub fn transactions(&self) -> Vec<RecordedTx> {
        self.state.lock().unwrap().tx_log.clone()
    }
}

struct ConnCtx {
    in_tx: bool,
    role: String,
    claims: Option<Value>,
    statements: HashMap<String, String>,
    portals: HashMap<String, (String, Vec<String>)>,
}

impl Default for ConnCtx {
    fn default() -> Self {
        Self {
            in_tx: false,
            role: "postgres".into(),
            claims: None,
            statements: HashMap::new(),
            portals: HashMap::new(),
        }
    }
}

fn cstr(buf: &[u8], pos: &mut usize) -> String {
    let end = buf[*pos..].iter().position(|&b| b == 0).unwrap() + *pos;
    let s = String::from_utf8_lossy(&buf[*pos..end]).into_owned();
    *pos = end + 1;
    s
}

fn frame(tag: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + 4 + payload.len());
    out.push(tag);
    out.extend_from_slice(&((payload.len() + 4) as i32).to_be_bytes());
    out.extend_from_slice(payload);
    out
}

fn param_status(k: &str, v: &str) -> Vec<u8> {
    let mut p = Vec::new();
    p.extend_from_slice(k.as_bytes());
    p.push(0);
    p.extend_from_slice(v.as_bytes());
    p.push(0);
    frame(b'S', &p)
}

fn cmd_complete(tag: &str) -> Vec<u8> {
    let mut p = Vec::new();
    p.extend_from_slice(tag.as_bytes());
    p.push(0);
    frame(b'C', &p)
}

fn data_row_text(val: &str) -> Vec<u8> {
    let mut p = Vec::new();
    p.extend_from_slice(&1i16.to_be_bytes());
    p.extend_from_slice(&(val.len() as i32).to_be_bytes());
    p.extend_from_slice(val.as_bytes());
    frame(b'D', &p)
}

fn pg_error(msg: &str) -> Vec<u8> {
    let mut p = Vec::new();
    for (k, v) in [(b'S', "ERROR"), (b'C', "42501"), (b'M', msg)] {
        p.push(k);
        p.extend_from_slice(v.as_bytes());
        p.push(0);
    }
    p.push(0);
    frame(b'E', &p)
}

async fn handle_conn(mut stream: TcpStream, state: Arc<Mutex<State>>) -> std::io::Result<()> {
    // Handle optional SSLRequest followed by StartupMessage.
    loop {
        let len = stream.read_i32().await? as usize;
        let mut body = vec![0u8; len - 4];
        stream.read_exact(&mut body).await?;
        let code = i32::from_be_bytes(body[..4].try_into().unwrap());
        if code == 80877103 {
            stream.write_all(b"N").await?;
            stream.flush().await?;
            continue;
        }
        break;
    }

    let mut hello = Vec::new();
    // CleartextPassword request? No, AuthenticationOk (0) directly or handle password if needed;
    // AuthenticationOk is accepted by tokio-postgres even when password is in Config!
    hello.extend_from_slice(&frame(b'R', &0i32.to_be_bytes()));
    hello.extend_from_slice(&param_status("client_encoding", "UTF8"));
    hello.extend_from_slice(&param_status("server_encoding", "UTF8"));
    hello.extend_from_slice(&param_status("DateStyle", "ISO, MDY"));
    hello.extend_from_slice(&param_status("integer_datetimes", "on"));
    let mut bkd = Vec::new();
    bkd.extend_from_slice(&1i32.to_be_bytes());
    bkd.extend_from_slice(&2i32.to_be_bytes());
    hello.extend_from_slice(&frame(b'K', &bkd));
    hello.extend_from_slice(&frame(b'Z', b"I"));
    stream.write_all(&hello).await?;
    stream.flush().await?;

    let mut ctx = ConnCtx::default();
    let mut failed_tx = false;

    loop {
        let tag = match stream.read_u8().await {
            Ok(b) => b,
            Err(_) => return Ok(()),
        };
        let len = stream.read_i32().await? as usize;
        let mut body = vec![0u8; len - 4];
        stream.read_exact(&mut body).await?;

        match tag {
            b'X' => return Ok(()),
            b'Q' => {
                let mut pos = 0;
                let sql = cstr(&body, &mut pos);
                let mut out = Vec::new();
                for stmt in sql.split(';').map(str::trim).filter(|s| !s.is_empty()) {
                    let upper = stmt.to_ascii_uppercase();
                    if upper == "BEGIN" || upper.starts_with("START TRANSACTION") {
                        ctx.in_tx = true;
                        ctx.role = "postgres".into();
                        ctx.claims = None;
                        failed_tx = false;
                        out.extend_from_slice(&cmd_complete("BEGIN"));
                    } else if matches!(upper.as_str(), "COMMIT" | "ROLLBACK") {
                        ctx.in_tx = false;
                        ctx.role = "postgres".into();
                        ctx.claims = None;
                        failed_tx = false;
                        out.extend_from_slice(&cmd_complete(&upper));
                    } else if let Some(role) = stmt.strip_prefix("SET LOCAL ROLE ") {
                        assert!(ctx.in_tx, "SET LOCAL ROLE must run inside a transaction");
                        ctx.role = role.trim().into();
                        out.extend_from_slice(&cmd_complete("SET"));
                    } else {
                        out.extend_from_slice(&cmd_complete("OK"));
                    }
                }
                let status = if failed_tx {
                    b"E"
                } else if ctx.in_tx {
                    b"T"
                } else {
                    b"I"
                };
                out.extend_from_slice(&frame(b'Z', status));
                stream.write_all(&out).await?;
                stream.flush().await?;
            }
            b'P' => {
                let mut pos = 0;
                let name = cstr(&body, &mut pos);
                let query = cstr(&body, &mut pos);
                ctx.statements.insert(name, query);
                stream.write_all(&frame(b'1', &[])).await?;
            }
            b'D' => {
                let kind = body[0];
                let mut out = Vec::new();
                if kind == b'S' {
                    let mut p = Vec::new();
                    p.extend_from_slice(&1i16.to_be_bytes());
                    p.extend_from_slice(&25i32.to_be_bytes()); // TEXT OID
                    out.extend_from_slice(&frame(b't', &p));
                }
                let mut row_desc = Vec::new();
                row_desc.extend_from_slice(&1i16.to_be_bytes());
                row_desc.extend_from_slice(b"result\0");
                row_desc.extend_from_slice(&0i32.to_be_bytes());
                row_desc.extend_from_slice(&0i16.to_be_bytes());
                row_desc.extend_from_slice(&25i32.to_be_bytes()); // TEXT OID
                row_desc.extend_from_slice(&(-1i16).to_be_bytes());
                row_desc.extend_from_slice(&(-1i32).to_be_bytes());
                row_desc.extend_from_slice(&0i16.to_be_bytes());
                out.extend_from_slice(&frame(b'T', &row_desc));
                stream.write_all(&out).await?;
            }
            b'B' => {
                let mut pos = 0;
                let portal = cstr(&body, &mut pos);
                let stmt = cstr(&body, &mut pos);
                let n_fmt = i16::from_be_bytes(body[pos..pos + 2].try_into().unwrap()) as usize;
                pos += 2 + n_fmt * 2;
                let n_params = i16::from_be_bytes(body[pos..pos + 2].try_into().unwrap()) as usize;
                pos += 2;
                let mut params = Vec::with_capacity(n_params);
                for _ in 0..n_params {
                    let plen = i32::from_be_bytes(body[pos..pos + 4].try_into().unwrap());
                    pos += 4;
                    if plen < 0 {
                        params.push(String::new());
                    } else {
                        let plen = plen as usize;
                        params.push(String::from_utf8_lossy(&body[pos..pos + plen]).into_owned());
                        pos += plen;
                    }
                }
                ctx.portals.insert(portal, (stmt, params));
                stream.write_all(&frame(b'2', &[])).await?;
            }
            b'E' => {
                if failed_tx {
                    continue;
                }
                let mut pos = 0;
                let portal = cstr(&body, &mut pos);
                let (stmt, params) = ctx.portals.get(&portal).unwrap().clone();
                let query = ctx.statements.get(&stmt).unwrap().clone();
                let mut out = Vec::new();
                match execute_sql(&state, &mut ctx, &query, &params) {
                    Ok(val) => {
                        out.extend_from_slice(&data_row_text(&val));
                        out.extend_from_slice(&cmd_complete("SELECT 1"));
                    }
                    Err(msg) => {
                        failed_tx = true;
                        out.extend_from_slice(&pg_error(&msg));
                    }
                }
                stream.write_all(&out).await?;
            }
            b'C' => {
                stream.write_all(&frame(b'3', &[])).await?;
            }
            b'H' => {
                stream.flush().await?;
            }
            b'S' => {
                let status = if failed_tx {
                    b"E"
                } else if ctx.in_tx {
                    b"T"
                } else {
                    b"I"
                };
                stream.write_all(&frame(b'Z', status)).await?;
                stream.flush().await?;
            }
            _ => {}
        }
    }
}

fn provisional_openid(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(format!("anxinya:sprout:pepper:v1:{token}").as_bytes());
    let hex: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    format!("tcb_{}", &hex[..28])
}

fn member_id(code: &str, openid: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(format!("member:{code}:{openid}").as_bytes());
    let hex: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    hex[..32].to_owned()
}

fn build_family_result(st: &State, code: &str, openid: &str) -> Value {
    let Some(me) = st.members.get(&(code.to_owned(), openid.to_owned())) else {
        return json!({"error":{"code":"FORBIDDEN","message":"请先确认加入该家庭"}});
    };
    let Some(fam) = st.families.get(code) else {
        return json!({"error":{"code":"NOT_FOUND","message":"未找到这个家庭码"}});
    };
    let mut members: Vec<Value> = st
        .members
        .iter()
        .filter(|((c, _), _)| c == code)
        .map(|(_, m)| json!({"id": m.id, "role": m.role, "nickname": m.nickname}))
        .collect();
    members.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    json!({
        "openid": openid,
        "activeFamilyCode": code,
        "familyCode": code,
        "familyName": fam.family_name,
        "babyNames": fam.baby_names,
        "aiEnabled": fam.ai_enabled,
        "joinLocked": fam.join_locked,
        "revision": fam.revision,
        "member": {
            "id": me.id,
            "role": me.role,
            "nickname": me.nickname,
            "prefs": me.prefs,
        },
        "members": members,
        "snapshot": fam.snapshot,
        "mediaFiles": extract_media(code, &fam.snapshot),
    })
}

fn extract_media(code: &str, snapshot: &Value) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let needle = format!("/anxinya/{code}/anxinya-");
    if let Some(babies) = snapshot["babies"].as_array() {
        for b in babies {
            if let Some(recs) = b["records"].as_array() {
                for r in recs {
                    for k in ["photo", "audio"] {
                        if let Some(s) = r[k].as_str()
                            && s.starts_with("cloud://")
                            && s.contains(&needle)
                            && seen.insert(s.to_owned())
                        {
                            out.push(s.to_owned());
                        }
                    }
                    if let Some(photos) = r["photos"].as_array() {
                        for p in photos.iter().filter_map(Value::as_str) {
                            if p.starts_with("cloud://")
                                && p.contains(&needle)
                                && seen.insert(p.to_owned())
                            {
                                out.push(p.to_owned());
                            }
                        }
                    }
                }
            }
        }
    }
    out
}

fn execute_sql(
    state: &Arc<Mutex<State>>,
    ctx: &mut ConnCtx,
    query: &str,
    params: &[String],
) -> Result<String, String> {
    // Enforce that non-superuser role switch ran inside a transaction BEFORE any query!
    if !ctx.in_tx || ctx.role == "postgres" {
        return Err("RLS_ROLE_NOT_SWITCHED".into());
    }
    if query == "SELECT set_config('request.jwt.claims', $1, true)" {
        let parsed: Value = serde_json::from_str(&params[0]).map_err(|e| e.to_string())?;
        ctx.claims = Some(parsed);
        return Ok(params[0].clone());
    }

    let claims = ctx
        .claims
        .clone()
        .ok_or_else(|| "MISSING_JWT_CLAIMS".to_owned())?;
    let payload: Value = serde_json::from_str(&params[0]).map_err(|e| e.to_string())?;
    let action = payload["action"].as_str().unwrap_or("").to_owned();

    let mut st = state.lock().unwrap();
    st.tx_log.push(RecordedTx {
        role: ctx.role.clone(),
        claims: claims.clone(),
        rpc: query.to_owned(),
        action: action.clone(),
    });

    let jwt_role = claims["role"].as_str().unwrap_or("");
    let jwt_sub = claims["sub"].as_str().unwrap_or("");

    let reply = if query.contains("anxinya_platform_admin_rpc") {
        if jwt_role != "service_role" {
            return Err("ADMIN_FORBIDDEN".into());
        }
        match action.as_str() {
            "loadPlatform" => json!({
                "config": st.config,
                "encryptedKeys": st.encrypted_keys,
                "skills": st.skills,
                "evolution": [],
            }),
            "seedSkills" => {
                if let Some(arr) = payload["skills"].as_array() {
                    for s in arr {
                        if !st.skills.iter().any(|x| x["name"] == s["name"]) {
                            st.skills.push(s.clone());
                        }
                    }
                }
                json!({"ok": true})
            }
            "saveConfig" => {
                st.config = payload["config"].clone();
                st.encrypted_keys = payload["encryptedKeys"].clone();
                json!({"ok": true, "config": st.config})
            }
            "listFamilies" => {
                let list: Vec<Value> = st
                    .families
                    .iter()
                    .map(|(code, f)| {
                        let record_count: usize = f.snapshot["babies"]
                            .as_array()
                            .map(|arr| {
                                arr.iter()
                                    .map(|b| b["records"].as_array().map_or(0, Vec::len))
                                    .sum()
                            })
                            .unwrap_or(0);
                        json!({
                            "code": code,
                            "familyCode": code,
                            "familyName": f.family_name,
                            "aiEnabled": f.ai_enabled,
                            "joinLocked": f.join_locked,
                            "babies": f.baby_names,
                            "babyNames": f.baby_names,
                            "memberCount": st.members.keys().filter(|(c, _)| c == code).count(),
                            "recordCount": record_count,
                            "sessionCount": st.sessions.keys().filter(|(c, _)| c == code).count(),
                            "revision": f.revision,
                            "updatedAt": "2026-11-30 09:00:00",
                        })
                    })
                    .collect();
                json!({"families": list})
            }
            "setFamilyAiAccess" => {
                let code = payload["code"]
                    .as_str()
                    .or_else(|| payload["familyCode"].as_str())
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let enabled = payload["aiEnabled"]
                    .as_bool()
                    .or_else(|| payload["ai_enabled"].as_bool())
                    .unwrap_or(false);
                let Some(fam) = st.families.get_mut(&code) else {
                    return Err("FAMILY_NOT_FOUND".into());
                };
                fam.ai_enabled = enabled;
                json!({
                    "code": code,
                    "familyCode": code,
                    "aiEnabled": fam.ai_enabled,
                    "joinLocked": fam.join_locked,
                    "updatedAt": "2026-11-30 09:00:00",
                })
            }
            "setFamilyJoinLock" => {
                let code = payload["code"]
                    .as_str()
                    .or_else(|| payload["familyCode"].as_str())
                    .unwrap_or("")
                    .trim()
                    .to_ascii_uppercase();
                let locked = payload["joinLocked"]
                    .as_bool()
                    .or_else(|| payload["join_locked"].as_bool())
                    .unwrap_or(false);
                let Some(fam) = st.families.get_mut(&code) else {
                    return Err("FAMILY_NOT_FOUND".into());
                };
                fam.join_locked = locked;
                json!({
                    "code": code,
                    "familyCode": code,
                    "aiEnabled": fam.ai_enabled,
                    "joinLocked": fam.join_locked,
                    "updatedAt": "2026-11-30 09:00:00",
                })
            }
            _ => json!({"error": {"code": "INVALID_ACTION"}}),
        }
    } else if query.contains("anxinya_family_agent_rpc") {
        let openid = if jwt_role == "authenticated" && !jwt_sub.is_empty() && jwt_sub != "anon" {
            jwt_sub.to_owned()
        } else if jwt_role == "service_role" && payload["adminOverride"] == "true" {
            "__admin__".into()
        } else {
            return Ok(
                json!({"error": {"code": "WECHAT_AUTH_REQUIRED", "message": "请先完成微信登录验证"}})
                    .to_string(),
            );
        };
        let code = payload["familyCode"]
            .as_str()
            .unwrap_or("")
            .trim()
            .to_ascii_uppercase();
        if openid != "__admin__" && !st.members.contains_key(&(code.clone(), openid.clone())) {
            return Ok(
                json!({"error": {"code": "FAMILY_FORBIDDEN", "message": "无权访问其他家庭的数据"}})
                    .to_string(),
            );
        }
        let Some(fam) = st.families.get_mut(&code) else {
            return Ok(json!({"error": {"code": "FAMILY_FORBIDDEN"}}).to_string());
        };
        if openid != "__admin__" && !fam.ai_enabled {
            return Err("AI_NOT_ENABLED".into());
        }
        let sid = payload["sessionId"].as_str().unwrap_or("").to_owned();
        let fam_snap = fam.snapshot.clone();
        let fam_user = fam.user_md.clone();
        let fam_mem = fam.memory_md.clone();
        let fam_pending = fam.pending_turns;
        match action.as_str() {
            "readMemory" => json!({
                "familyCode": code,
                "userMd": fam_user,
                "memoryMd": fam_mem,
                "pendingTurns": fam_pending,
            }),
            "loadContext" => {
                let sess = st.sessions.get(&(code.clone(), sid)).cloned();
                json!({
                    "familyCode": code,
                    "openid": openid,
                    "snapshot": fam_snap,
                    "userMd": fam_user,
                    "memoryMd": fam_mem,
                    "pendingTurns": fam_pending,
                    "messages": sess.as_ref().map(|v| v["messages"].clone()).unwrap_or(json!([])),
                    "turns": sess.as_ref().map(|v| v["turns"].clone()).unwrap_or(json!([])),
                })
            }
            "saveTurn" => {
                st.families.get_mut(&code).unwrap().pending_turns += 1;
                st.sessions.insert((code.clone(), sid.clone()), payload);
                json!({"ok": true, "familyCode": code, "sessionId": sid})
            }
            _ => json!({"entries": [], "results": []}),
        }
    } else {
        // public.anxinya_rpc
        let token = payload["clientToken"].as_str().unwrap_or("").trim();
        let valid_token = token.len() >= 24 && token.len() <= 256;
        let openid = if jwt_role == "authenticated" && !jwt_sub.is_empty() && jwt_sub != "anon" {
            if valid_token {
                let legacy = provisional_openid(token);
                let migrated: Vec<(String, MemberRow)> = st
                    .members
                    .iter()
                    .filter(|((_, oid), _)| oid == &legacy)
                    .map(|((c, _), m)| {
                        (
                            c.clone(),
                            MemberRow {
                                id: member_id(c, jwt_sub),
                                ..m.clone()
                            },
                        )
                    })
                    .collect();
                for (c, m) in migrated {
                    st.members.remove(&(c.clone(), legacy.clone()));
                    st.members.entry((c, jwt_sub.to_owned())).or_insert(m);
                }
            }
            jwt_sub.to_owned()
        } else if valid_token {
            provisional_openid(token)
        } else {
            return Ok(
                json!({"error": {"code": "UNAUTHENTICATED", "message": "需要微信身份"}})
                    .to_string(),
            );
        };

        let code = payload["familyCode"]
            .as_str()
            .unwrap_or("")
            .trim()
            .to_ascii_uppercase();
        match action.as_str() {
            "createFamily" => {
                let code = if code.len() == 8 {
                    code
                } else {
                    "ALPHA001".into()
                };
                let snapshot = payload["snapshot"].clone();
                let baby_names: Vec<String> = snapshot["babies"]
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .map(|b| b["name"].as_str().unwrap_or("宝宝").to_owned())
                            .collect()
                    })
                    .unwrap_or_default();
                let family_name = if baby_names.is_empty() {
                    "我的家庭".into()
                } else {
                    baby_names.join("、")
                };
                let join_locked = payload["joinLocked"]
                    .as_bool()
                    .or_else(|| payload["join_locked"].as_bool())
                    .unwrap_or(false);
                st.families.insert(
                    code.clone(),
                    FamilyRow {
                        family_name,
                        baby_names: json!(baby_names),
                        ai_enabled: false,
                        join_locked,
                        snapshot,
                        revision: 1,
                        user_md: "# User\n".into(),
                        memory_md: "# Memory\n".into(),
                        pending_turns: 0,
                    },
                );
                let role = payload["member"]["role"]
                    .as_str()
                    .unwrap_or("妈妈")
                    .to_owned();
                let nickname = payload["member"]["nickname"]
                    .as_str()
                    .unwrap_or(&role)
                    .to_owned();
                st.members.insert(
                    (code.clone(), openid.clone()),
                    MemberRow {
                        id: member_id(&code, &openid),
                        role,
                        nickname,
                        prefs: json!({"large":false,"haptic":true,"defaultBottleMl":120,"defaultFilter":"全部"}),
                    },
                );
                build_family_result(&st, &code, &openid)
            }
            "previewFamily" => {
                let Some(fam) = st.families.get(&code) else {
                    return Ok(
                        json!({"error":{"code":"NOT_FOUND","message":"未找到这个家庭码"}})
                            .to_string(),
                    );
                };
                let is_member = st.members.contains_key(&(code.clone(), openid.clone()));
                if fam.join_locked && !is_member {
                    json!({"error":{"code":"FAMILY_LOCKED","message":"该家庭已开启成员锁定，请让家人先在「我的」页解锁后再加入"}})
                } else {
                    let count = st.members.keys().filter(|(c, _)| c == &code).count();
                    json!({
                        "familyCode": code,
                        "familyName": fam.family_name,
                        "babyNames": fam.baby_names,
                        "memberCount": count,
                        "joinLocked": fam.join_locked,
                    })
                }
            }
            "joinFamily" => {
                let Some(fam) = st.families.get(&code) else {
                    return Ok(
                        json!({"error":{"code":"NOT_FOUND","message":"未找到这个家庭码"}})
                            .to_string(),
                    );
                };
                let already_member = st.members.contains_key(&(code.clone(), openid.clone()));
                if fam.join_locked && !already_member {
                    json!({"error":{"code":"FAMILY_LOCKED","message":"该家庭已开启成员锁定，请让家人先在「我的」页解锁后再加入"}})
                } else {
                    let role = payload["member"]["role"]
                        .as_str()
                        .unwrap_or("爸爸")
                        .to_owned();
                    let nickname = payload["member"]["nickname"]
                        .as_str()
                        .unwrap_or(&role)
                        .to_owned();
                    st.members.insert(
                        (code.clone(), openid.clone()),
                        MemberRow {
                            id: member_id(&code, &openid),
                            role,
                            nickname,
                            prefs: json!({"large":false,"haptic":true,"defaultBottleMl":120,"defaultFilter":"全部"}),
                        },
                    );
                    build_family_result(&st, &code, &openid)
                }
            }
            "setJoinLock" => {
                if !st.members.contains_key(&(code.clone(), openid.clone())) {
                    json!({"error":{"code":"FORBIDDEN","message":"请先确认加入该家庭"}})
                } else if let Some(fam) = st.families.get_mut(&code) {
                    fam.join_locked = payload["joinLocked"]
                        .as_bool()
                        .or_else(|| payload["join_locked"].as_bool())
                        .unwrap_or(false);
                    build_family_result(&st, &code, &openid)
                } else {
                    json!({"error":{"code":"NOT_FOUND","message":"未找到这个家庭码"}})
                }
            }
            "bootstrap" => {
                if !code.is_empty() && !st.members.contains_key(&(code.clone(), openid.clone())) {
                    json!({"error":{"code":"FORBIDDEN","message":"请先确认加入该家庭"}})
                } else {
                    let mut fams: Vec<Value> = st
                        .members
                        .keys()
                        .filter(|(_, oid)| oid == &openid)
                        .filter_map(|(c, _)| {
                            let f = st.families.get(c)?;
                            Some(json!({
                                "familyCode": c,
                                "familyName": f.family_name,
                                "babyNames": f.baby_names,
                            }))
                        })
                        .collect();
                    fams.sort_by(|a, b| a["familyCode"].as_str().cmp(&b["familyCode"].as_str()));
                    let active = if !code.is_empty() {
                        Some(code)
                    } else {
                        fams.first()
                            .and_then(|f| f["familyCode"].as_str().map(ToOwned::to_owned))
                    };
                    match active {
                        None => json!({
                            "openid": openid,
                            "families": fams,
                            "activeFamilyCode": "",
                            "member": null,
                            "members": [],
                            "snapshot": null,
                        }),
                        Some(active_code) => {
                            let mut base = build_family_result(&st, &active_code, &openid);
                            base["families"] = json!(fams);
                            base
                        }
                    }
                }
            }
            "getFamilyState" => build_family_result(&st, &code, &openid),
            "saveFamilySnapshot" => {
                if !st.members.contains_key(&(code.clone(), openid.clone())) {
                    json!({"error":{"code":"FORBIDDEN","message":"请先确认加入该家庭"}})
                } else if let Some(fam) = st.families.get_mut(&code) {
                    fam.snapshot = payload["snapshot"].clone();
                    fam.revision += 1;
                    build_family_result(&st, &code, &openid)
                } else {
                    json!({"error":{"code":"NOT_FOUND"}})
                }
            }
            _ => json!({"error":{"code":"INVALID_ACTION"}}),
        }
    };
    Ok(reply.to_string())
}

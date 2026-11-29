use crate::{App, Error, Result, providers, store::clipped};
use rusqlite::params;
use serde_json::{Value, json};

pub fn filename(s: &str) -> Result<&'static str> {
    match s {
        "USER.md" => Ok("memory/USER.md"),
        "MEMORY.md" => Ok("memory/MEMORY.md"),
        _ => Err(Error::bad("Choose USER.md or MEMORY.md")),
    }
}
pub fn show(app: &App) -> Result<Value> {
    Ok(json!({"USER.md":app.text("memory/USER.md")?,"MEMORY.md":app.text("memory/MEMORY.md")?}))
}
pub fn write(app: &App, file: &str, content: &str, append: bool, sid: &str) -> Result<Value> {
    let path = filename(file)?;
    let keys = providers::load(app)?.secrets();
    let safe = crate::secrets::redact(content, &keys);
    crate::evolution::edit(app, path, &safe, "Memory update", sid, append)
}
fn is_han(c: char) -> bool {
    matches!(c,'\u{3400}'..='\u{9fff}'|'\u{20000}'..='\u{2fa1f}')
}
fn terms(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut latin = String::new();
    let mut prev = None;
    for ch in text.chars().chain([' ']) {
        if is_han(ch) {
            if !latin.is_empty() {
                out.push(std::mem::take(&mut latin));
            }
            out.push(format!("字{ch}"));
            if let Some(p) = prev {
                out.push(format!("词{p}{ch}"));
            }
            prev = Some(ch);
        } else {
            prev = None;
            if ch.is_alphanumeric() {
                latin.extend(ch.to_lowercase());
            } else if !latin.is_empty() {
                out.push(std::mem::take(&mut latin));
            }
        }
    }
    out.sort();
    out.dedup();
    out
}
pub fn index(
    tx: &rusqlite::Transaction<'_>,
    sid: &str,
    role: &str,
    summary: &str,
    tools: &[&str],
) -> Result<()> {
    let summary = clipped(summary, 12000);
    let mut tags = terms(&summary)
        .into_iter()
        .filter(|t| t.starts_with(['字', '词']))
        .collect::<Vec<_>>();
    tags.extend(tools.iter().map(|s| s.to_string()));
    tx.execute(
        "INSERT INTO session_recall_fts(session_id,role,summary,tags) VALUES(?,?,?,?)",
        params![sid, role, summary, tags.join(" ")],
    )?;
    Ok(())
}
pub fn search(app: &App, q: &str, limit: usize) -> Result<Value> {
    let words = terms(&clipped(q, 256));
    if words.is_empty() {
        return Ok(json!([]));
    }
    let expr = words
        .into_iter()
        .take(100)
        .map(|s| format!("\"{s}\""))
        .collect::<Vec<_>>()
        .join(" AND ");
    app.read(|db|{
        let mut stmt=db.prepare("SELECT session_id,role,summary,bm25(session_recall_fts,0,0,1,0.5) AS score FROM session_recall_fts WHERE session_recall_fts MATCH ?1 ORDER BY score,rowid DESC LIMIT ?2")?;
        let rs=stmt.query_map(params![expr,limit.clamp(1,50) as i64],|r|Ok(json!({"sessionId":r.get::<_,String>(0)?,"role":r.get::<_,String>(1)?,"summary":r.get::<_,String>(2)?,"score":r.get::<_,f64>(3)?})))?;
        Ok(json!(rs.collect::<rusqlite::Result<Vec<_>>>()?))
    })
}
pub fn history(app: &App, sid: &str) -> Result<Vec<Value>> {
    app.read(|db|{let mut stmt=db.prepare("SELECT user_message,assistant_message FROM (SELECT * FROM turns WHERE session_id=?1 ORDER BY id DESC LIMIT 12) ORDER BY id")?;
        let rows=stmt.query_map([sid],|r|Ok([json!({"role":"user","content":clipped(&r.get::<_,String>(0)?,4000)}),json!({"role":"assistant","content":clipped(&r.get::<_,String>(1)?,4000)})]))?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?.into_iter().flatten().collect())
    })
}
pub fn durable_directive(s: &str) -> Option<&str> {
    s.lines()
        .next()?
        .split(['。', '！', '!'])
        .map(str::trim)
        .find(|line| {
            let v = line.to_lowercase();
            !line.contains(['?', '？'])
                && !line.contains("要不要")
                && [
                    "以后记住",
                    "请记住",
                    "记住",
                    "请记得",
                    "以后请",
                    "下次请",
                    "以后不要",
                    "请不要",
                    "不要",
                    "remember ",
                    "please remember ",
                    "from now on",
                    "please don't",
                    "please do not",
                    "always use",
                ]
                .iter()
                .any(|prefix| v.starts_with(prefix))
        })
}
pub fn correction(s: &str) -> bool {
    let msg = s.to_lowercase();
    [
        "更正一下",
        "纠正一下",
        "说错了",
        "actually,",
        "correction:",
        "that was incorrect",
        "以后记住",
        "记住",
        "不要",
        "下次请",
        "请记得",
        "remember",
        "from now on",
        "please don't",
        "please do not",
        "always use",
    ]
    .iter()
    .any(|p| msg.contains(p))
}
pub fn persist(
    app: &App,
    sid: &str,
    user: &str,
    answer: &str,
    trace: &[Value],
    ctx: &Value,
) -> Result<i64> {
    let keys = providers::load(app)?.secrets();
    let safe = |s: &str| crate::secrets::redact(s, &keys);
    let user = safe(user);
    let answer = safe(answer);
    let mut events = json!(trace);
    crate::secrets::scrub(&mut events, &keys);
    let tools = trace
        .iter()
        .filter(|e| e["type"] == "tool.result")
        .filter_map(|e| e["name"].as_str())
        .collect::<Vec<_>>();
    let friction = json!({"correction":correction(&user),"toolErrors":trace.iter().filter(|e|e["isError"]==true).count(),"pattern":tools});
    let mut profile = crate::domain::profile_digest(crate::domain::profile(ctx)?);
    crate::secrets::scrub(&mut profile, &keys);
    app.change(|tx|{
        tx.execute("INSERT INTO turns(session_id,user_message,assistant_message,trace,profile,friction) VALUES(?,?,?,?,?,?)",params![sid,user,answer,events.to_string(),profile.to_string(),friction.to_string()])?;
        let id=tx.last_insert_rowid();
        index(tx,sid,"user",&user,&tools)?;
        index(tx,sid,"assistant",&answer,&tools)?;
        Ok(id)
    })
}

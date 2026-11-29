use crate::{
    Error, Result, evolution,
    store::{Family, clipped},
};
use serde_json::{Value, json};

pub async fn show(family: &Family) -> Result<Value> {
    let v = family.rpc("readMemory", json!({})).await?;
    if v["familyCode"] != family.code {
        return Err(Error::forbidden());
    }
    Ok(json!({"USER.md":v["userMd"],"MEMORY.md":v["memoryMd"]}))
}
pub async fn write(
    family: &Family,
    file: &str,
    content: &str,
    append: bool,
    sid: &str,
    keys: &[String],
) -> Result<Value> {
    if !matches!(file, "USER.md" | "MEMORY.md") {
        return Err(Error::bad("Invalid memory target"));
    }
    let safe = crate::secrets::redact(content, keys);
    for attempt in 0..4 {
        let docs = show(family).await?;
        let old = docs[file]
            .as_str()
            .ok_or_else(|| Error::upstream("Invalid family document"))?;

        let after = if append {
            if old.lines().any(|line| line.trim() == safe.trim()) {
                return Ok(json!({"status":"unchanged","target":file}));
            }
            format!("{}\n{}\n", old.trim_end(), safe.trim())
        } else {
            safe.clone()
        };
        let mut rev = evolution::revision(
            &format!("memory/{file}"),
            old,
            &after,
            "Family memory update",
            sid,
            keys,
        );
        if rev["status"] == "unchanged" {
            return Ok(rev);
        }
        rev["target"] = json!(file);
        match family.rpc("writeMemory", rev).await {
            Err(e) if append && e.0 == axum::http::StatusCode::CONFLICT && attempt < 3 => continue,
            result => return result,
        }
    }
    Err(Error::conflict("Family memory is busy"))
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
            out.push(ch.to_string());
            if let Some(p) = prev {
                out.push(format!("{p}{ch}"));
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
pub async fn search(family: &Family, q: &str, limit: usize) -> Result<Value> {
    let words = terms(&clipped(q, 256));
    let result = family
        .rpc(
            "searchRecall",
            json!({"terms":words,"limit":limit.clamp(1,50)}),
        )
        .await?;
    Ok(result["results"].clone())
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

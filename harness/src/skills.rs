use crate::{
    App, Error, Result,
    store::{slug, stage},
};
use rusqlite::Transaction;
use serde::Serialize;
use std::fs;

macro_rules! embedded { ($($name:literal),*) => { &[$(($name,include_str!(concat!("../skills/",$name,"/SKILL.md")))),*] }; }
const BUILTINS: &[(&str, &str)] = embedded!(
    "infant-care-routines",
    "postpartum-diet-lactation",
    "who-growth-and-redflags",
    "multimodal-photo-intake"
);
pub const CAP: usize = 15 * 1024;
#[derive(Serialize)]
pub struct Skill {
    pub name: String,
    pub description: String,
    pub triggers: Vec<String>,
    pub version: String,
}
pub fn path(name: &str) -> Result<String> {
    if !slug(name) {
        return Err(Error::bad("Invalid skill name"));
    }
    Ok(format!("skills/{name}/SKILL.md"))
}
pub fn metadata(name: &str, content: &str) -> Result<Skill> {
    let normalized = content.replace("\r\n", "\n");
    let (head, body) = normalized
        .strip_prefix("---\n")
        .and_then(|s| s.split_once("\n---\n"))
        .ok_or_else(|| Error::bad("Skill needs frontmatter followed by a body"))?;
    let mut fields = std::collections::HashMap::new();
    let mut lines = head.lines().peekable();
    while let Some(line) = lines.next() {
        if line.starts_with(char::is_whitespace) {
            continue;
        }
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        if !matches!(key, "name" | "description" | "triggers" | "version") {
            continue;
        }
        let mut value = value.trim().to_owned();
        let mut continuation = Vec::new();
        while lines.peek().is_some_and(|s| {
            s.starts_with(char::is_whitespace) || (key == "triggers" && s.starts_with("- "))
        }) {
            let line = lines.next().unwrap().trim();
            continuation.push(if key == "triggers" {
                line.trim_start_matches("- ")
            } else {
                line
            });
        }
        if matches!(value.as_str(), "" | ">" | ">-" | "|" | "|-") {
            value = continuation.join(if key == "triggers" { "," } else { " " });
        }
        if fields.insert(key, value).is_some() {
            return Err(Error::bad("Duplicate skill metadata field"));
        }
    }
    let get = |key: &str| {
        fields
            .get(key)
            .map(|s| s.trim().trim_matches(['\'', '"']))
            .unwrap_or("")
    };
    let description = get("description");
    if content.len() > CAP
        || !slug(name)
        || get("name") != name
        || description.is_empty()
        || body.trim().is_empty()
    {
        return Err(Error::bad("Invalid skill name, description, body, or size"));
    }
    let triggers = get("triggers")
        .trim_matches(['[', ']'])
        .split(',')
        .map(|s| s.trim().trim_matches(['\'', '"']))
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect();
    Ok(Skill {
        name: name.into(),
        description: description.into(),
        triggers,
        version: fields
            .get("version")
            .map(|_| get("version"))
            .filter(|v| !v.is_empty())
            .unwrap_or("1")
            .into(),
    })
}
pub fn seed(app: &App, tx: &Transaction<'_>) -> Result<()> {
    for &(name, body) in BUILTINS {
        let p = path(name)?;
        let file = app.dir.join(&p);
        // Upgrade the original packaged care guide on existing installations. A family
        // may have edited (or rolled back) its local copy through the evolution ledger.
        let original_care = name == "infant-care-routines" && file.exists()
            && crate::evolution::hash(Some(&fs::read_to_string(&file)?))
                == "1e87f6c3d9db3d22e9e75c751ff96915c42071d6b7c066203596a9e6b63f1696"
            && !tx.query_row("SELECT EXISTS(SELECT 1 FROM evolution_ledger WHERE target=? AND status != 'rejected')", [&p], |r| r.get::<_,bool>(0))?;
        if !file.exists() || original_care {
            metadata(name, body)?;
            stage(tx, &p, Some(body))?;
        }
    }
    Ok(())
}
pub fn view(app: &App, name: &str) -> Result<String> {
    crate::store::optional_text(&app.dir.join(path(name)?))?
        .ok_or_else(|| Error::missing("Skill not found"))
}
pub fn list(app: &App) -> Result<Vec<Skill>> {
    let mut items = Vec::new();
    for entry in fs::read_dir(app.dir.join("skills"))? {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if entry.file_type()?.is_dir() && slug(&name) && entry.path().join("SKILL.md").is_file() {
            items.push(metadata(&name, &view(app, &name)?)?);
        }
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(items)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn folded_description_and_yaml_trigger_list_are_indexed() {
        let doc = "---\nname: journal\ndescription: >-\n  Review the\n  family journal\ntriggers:\n  - sleep\n  - 睡眠\nversion: '2'\n---\nUse the journal.";
        let meta = metadata("journal", doc).unwrap();
        assert_eq!(meta.description, "Review the family journal");
        assert_eq!(meta.triggers, ["sleep", "睡眠"]);
        assert_eq!(meta.version, "2");
        assert!(
            metadata(
                "journal",
                &doc.replace("version:", "name: journal\nversion:")
            )
            .is_err()
        );
    }
}

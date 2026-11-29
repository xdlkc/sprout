use crate::{
    App, Error, Result, evolution,
    providers::Config,
    skills::{self, Skill},
};
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub struct Platform {
    pub config: Config,
    pub skills: BTreeMap<String, String>,
    pub evolution: Value,
}
impl Platform {
    pub async fn load(app: &App) -> Result<Self> {
        let mut raw = app.platform_rpc("loadPlatform", json!({})).await?;
        if raw["skills"].as_array().is_some_and(Vec::is_empty) {
            let docs: Vec<_> = skills::BUILTINS
                .iter()
                .map(|(name, content)| json!({"name":name,"content":content}))
                .collect();
            app.platform_rpc("seedSkills", json!({"skills":docs}))
                .await?;
            raw = app.platform_rpc("loadPlatform", json!({})).await?;
        }
        let mut config: Config = serde_json::from_value(raw["config"].take())?;
        let keys: BTreeMap<String, String> = serde_json::from_value(raw["encryptedKeys"].take())?;
        for p in &mut config.providers {
            if let Some(ciphertext) = keys.get(&p.id) {
                p.key = app.security.decrypt(&p.id, ciphertext)?;
            }
        }
        let mut docs = BTreeMap::new();
        for s in raw["skills"]
            .as_array()
            .ok_or_else(|| Error::upstream("Invalid skill catalog"))?
        {
            docs.insert(
                crate::store::field(s, "name")?.into(),
                crate::store::field(s, "content")?.into(),
            );
        }
        Ok(Self {
            config,
            skills: docs,
            evolution: raw["evolution"].take(),
        })
    }
    pub fn index(&self) -> Result<Vec<Skill>> {
        self.skills
            .iter()
            .map(|(name, body)| skills::metadata(name, body))
            .collect()
    }
    pub fn view(&self, name: &str) -> Result<&str> {
        self.skills
            .get(name)
            .map(String::as_str)
            .ok_or_else(|| Error::missing("Skill not found"))
    }
    pub fn secrets(&self, app: &App) -> Vec<String> {
        let mut keys = self.config.secrets();
        keys.extend(app.secrets());
        keys
    }
}
pub(crate) async fn change_config(
    app: &App,
    f: impl FnOnce(&mut Config) -> Result<Value>,
) -> Result<Value> {
    let _lock = app.lock("platform").await?;
    let mut cfg = Platform::load(app).await?.config;
    let mut sensitive: Vec<_> = cfg.providers.iter().map(|p| p.key.clone()).collect();
    let out = f(&mut cfg)?;
    cfg.revision += 1;
    cfg.validate()?;
    let mut keys = BTreeMap::new();
    for p in &cfg.providers {
        if !p.key.is_empty() {
            keys.insert(&p.id, app.security.encrypt(&p.id, &p.key)?);
        }
    }
    sensitive.extend(cfg.providers.iter().map(|p| p.key.clone()));
    sensitive.extend(app.secrets());
    let config = serde_json::to_value(&cfg)?;
    let encoded = config.to_string();
    if sensitive.iter().filter(|s| !s.is_empty()).any(|s| {
        let quoted = Value::String(s.clone()).to_string();
        encoded.contains(&quoted[1..quoted.len() - 1])
    }) {
        return Err(Error::bad(
            "A credential appears in a public configuration field",
        ));
    }
    app.platform_rpc("saveConfig", json!({"config":config,"encryptedKeys":keys}))
        .await?;
    Ok(out)
}
pub async fn edit_skill(app: &App, name: &str, content: &str) -> Result<Value> {
    let path = skills::path(name)?;
    let _lock = app.lock("platform").await?;
    let platform = Platform::load(app).await?;
    let before = platform.skills.get(name).map(String::as_str).unwrap_or("");
    let mut revision = evolution::revision(
        &path,
        before,
        content,
        "Operator skill edit",
        "admin",
        &platform.secrets(app),
    );
    if revision["status"] == "unchanged" {
        return Ok(revision);
    }
    revision["name"] = json!(name);
    let reason = revision["reason"].clone();
    let mut result = app.platform_rpc("writeSkill", revision).await?;
    result["reason"] = reason;
    Ok(result)
}

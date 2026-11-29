use crate::{
    App, Error, Result,
    store::{atomic_write, optional_text, slug},
};
use reqwest::{Method, RequestBuilder, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    env, fs,
    path::PathBuf,
    time::{Duration, Instant},
};

pub const LOOM: &str = "http://127.0.0.1:4319/v1";
const FILE: &str = "providers.private.json";
const PRESETS: &[(&str, &str, &[&str])] = &[
    (
        "kimi",
        "Kimi",
        &[
            "kimi/k3.1-pro",
            "kimi/k3.1-pro-highspeed",
            "kimi/k3",
            "kimi/k3-256k",
            "kimi/kimi-for-coding",
        ],
    ),
    (
        "glm",
        "GLM",
        &[
            "glm/glm-5.3",
            "glm/glm-5.3-flash",
            "glm/glm-5.3-flashx",
            "glm/glm-5.2",
            "glm/glm-4.7",
        ],
    ),
    ("minimax", "MiniMax", &["minimax/MiniMax-M3.1-Flash"]),
    (
        "deepseek",
        "DeepSeek",
        &["deepseek/deepseek-v4-pro", "deepseek/deepseek-flash"],
    ),
];
#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Openai,
    Anthropic,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    #[serde(default)]
    pub vision: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub available: Option<bool>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub id: String,
    pub name: String,
    pub protocol: Protocol,
    pub enabled: bool,
    pub default_model: String,
    pub models: Vec<Model>,
    #[serde(default)]
    pub base_url: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    api_key: String,
}
fn loom_id(id: &str) -> bool {
    PRESETS.iter().any(|x| x.0 == id) || matches!(id, "zenmux" | "longcat")
}
fn preset(id: &str, name: &str, models: &[&str]) -> Provider {
    Provider {
        id: id.into(),
        name: format!("Loom · {name}"),
        protocol: Protocol::Openai,
        enabled: true,
        default_model: models[0].into(),
        models: models
            .iter()
            .map(|m| Model {
                id: (*m).into(),
                vision: id == "kimi",
                available: None,
            })
            .collect(),
        base_url: String::new(),
        api_key: String::new(),
    }
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub default_provider: String,
    pub default_model: String,
    pub vision_provider: String,
    pub vision_model: String,
    pub loom_base_url: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    loom_api_key: String,
    pub providers: Vec<Provider>,
    pub max_steps: usize,
    pub reflect_every: usize,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            default_provider: "kimi".into(),
            default_model: "kimi/k3.1-pro".into(),
            vision_provider: "kimi".into(),
            vision_model: "kimi/k3.1-pro".into(),
            loom_base_url: LOOM.into(),
            loom_api_key: String::new(),
            providers: PRESETS.iter().map(|(id, n, m)| preset(id, n, m)).collect(),
            max_steps: 8,
            reflect_every: 3,
        }
    }
}
pub fn loom_key() -> Option<String> {
    discover_key(
        env::var("LOOM_HUB_KEY").ok(),
        env::var_os("LOOM_HUB_KEY_FILE").map(PathBuf::from),
        env::var_os("MODEL_HUB_DATA_DIR").map(PathBuf::from),
        env::var_os("HOME").map(PathBuf::from),
    )
}
fn discover_key(
    direct: Option<String>,
    explicit: Option<PathBuf>,
    data_dir: Option<PathBuf>,
    home: Option<PathBuf>,
) -> Option<String> {
    let clean = |s: String| {
        let s = s.trim();
        (!s.is_empty()).then(|| s.to_owned())
    };
    if let Some(k) = direct.and_then(clean) {
        return Some(k);
    }
    [
        explicit,
        data_dir.map(|p| p.join("hub.key")),
        home.as_ref()
            .map(|p| p.join("Library/Application Support/ModelHub/.local/hub.key")),
        home.map(|p| p.join(".local/share/ModelHub/.local/hub.key")),
    ]
    .into_iter()
    .flatten()
    .find_map(|p| fs::read_to_string(p).ok().and_then(clean))
}
pub fn endpoint(url: &str) -> Result<Url> {
    let u = Url::parse(url).map_err(|_| Error::bad("Invalid endpoint URL"))?;
    if !matches!(u.scheme(), "http" | "https")
        || u.host().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err(Error::bad(
            "Expected an HTTP(S) endpoint without embedded credentials, query or fragment",
        ));
    }
    Ok(u)
}
pub fn local_host(u: &Url) -> bool {
    matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        || u.host_str()
            .and_then(|s| s.parse::<std::net::IpAddr>().ok())
            .is_some_and(|ip| ip.is_loopback())
}
pub fn load(app: &App) -> Result<Config> {
    match optional_text(&app.dir.join(FILE))? {
        Some(s) => Ok(serde_json::from_str(&s)?),
        None => Ok(Config::default()),
    }
}
fn save(app: &App, c: &Config) -> Result<()> {
    atomic_write(&app.dir.join(FILE), &serde_json::to_vec_pretty(c)?)
}
pub struct Route {
    pub id: String,
    pub model: Model,
    pub protocol: Protocol,
    base: String,
    key: Option<String>,
    loom: bool,
}
impl Route {
    pub fn request(&self, app: &App, method: Method, path: &str, sid: &str) -> RequestBuilder {
        let mut r = app.http.request(
            method,
            format!("{}/{}", self.base.trim_end_matches('/'), path),
        );
        if self.loom {
            r = r
                .header("x-loom-harness", "anxinya-harness")
                .header("x-loom-session-id", sid);
        }
        if self.protocol == Protocol::Anthropic {
            r = r.header("anthropic-version", "2023-06-01");
        }
        if let Some(k) = &self.key {
            r = match self.protocol {
                Protocol::Openai => r.bearer_auth(k),
                Protocol::Anthropic => r.header("x-api-key", k),
            };
        }
        r
    }
}
impl Config {
    fn gateway_key(&self) -> Option<String> {
        if !self.loom_api_key.is_empty() {
            return Some(self.loom_api_key.clone());
        }
        if endpoint(&self.loom_base_url).is_ok_and(|u| local_host(&u)) {
            loom_key()
        } else {
            None
        }
    }
    pub fn secrets(&self) -> Vec<String> {
        self.providers
            .iter()
            .filter(|p| !p.api_key.is_empty())
            .map(|p| p.api_key.clone())
            .chain(loom_key())
            .chain((!self.loom_api_key.is_empty()).then(|| self.loom_api_key.clone()))
            .chain(env::var("ANXINYA_LAN_TOKEN").ok().filter(|s| !s.is_empty()))
            .collect()
    }
    fn provider(&self, id: &str) -> Result<&Provider> {
        self.providers
            .iter()
            .find(|p| p.id == id)
            .ok_or_else(|| Error::bad("Unknown provider"))
    }
    pub fn route(&self, provider: Option<&str>, model: Option<&str>) -> Result<Route> {
        let id = provider
            .or_else(|| {
                model.and_then(|m| {
                    self.providers
                        .iter()
                        .find(|p| p.enabled && p.models.iter().any(|x| x.id == m))
                        .map(|p| p.id.as_str())
                })
            })
            .unwrap_or(&self.default_provider);
        let p = self.provider(id)?;
        if !p.enabled {
            return Err(Error::bad("Provider disabled"));
        }
        let chosen = model.unwrap_or(if id == self.default_provider {
            &self.default_model
        } else {
            &p.default_model
        });
        let m = p
            .models
            .iter()
            .find(|m| m.id == chosen)
            .ok_or_else(|| Error::bad("Model does not belong to the selected provider"))?;
        let loom = loom_id(id);
        Ok(Route {
            id: id.into(),
            model: m.clone(),
            protocol: p.protocol,
            base: if loom {
                self.loom_base_url.clone()
            } else {
                p.base_url.clone()
            },
            key: if loom {
                self.gateway_key()
            } else {
                (!p.api_key.is_empty()).then(|| p.api_key.clone())
            },
            loom,
        })
    }
    pub fn vision(&self) -> Result<Route> {
        let r = self.route(Some(&self.vision_provider), Some(&self.vision_model))?;
        if !r.model.vision {
            return Err(Error::bad("Select an image-capable vision model"));
        }
        Ok(r)
    }
    fn catalog_request(&self, app: &App, sid: &str) -> RequestBuilder {
        let mut r = app
            .http
            .get(format!(
                "{}/models",
                self.loom_base_url.trim_end_matches('/')
            ))
            .header("x-loom-harness", "anxinya-harness")
            .header("x-loom-session-id", sid)
            .timeout(Duration::from_secs(3));
        if let Some(k) = self.gateway_key() {
            r = r.bearer_auth(k);
        }
        r
    }
    pub fn public(&self) -> Value {
        let has_loom = self.gateway_key().is_some();
        let providers: Vec<_> =
            self.providers
                .iter()
                .map(|p| {
                    let models:Vec<_>=p.models.iter().map(|m|{
                let input=if m.vision {vec!["text","image"]}else{vec!["text"]};
                json!({"id":m.id,"vision":m.vision,"available":m.available,"input":input})
            }).collect();
                    let loom = loom_id(&p.id);
                    json!({
                        "id":p.id,"name":p.name,"enabled":p.enabled,"protocol":p.protocol,
                        "defaultModel":p.default_model,"models":models,"loom":loom,
                        "baseUrl":if loom{&self.loom_base_url}else{&p.base_url},
                        "hasKey":if loom{has_loom}else{!p.api_key.is_empty()}
                    })
                })
                .collect();
        json!({
            "providers":providers,"defaultProvider":self.default_provider,"defaultModel":self.default_model,
            "visionProvider":self.vision_provider,"visionModel":self.vision_model,"input":["text","image"],
            "loomBaseUrl":self.loom_base_url,"maxSteps":self.max_steps,"reflectEvery":self.reflect_every
        })
    }
    fn validate(&self) -> Result<()> {
        endpoint(&self.loom_base_url)?;
        if !(1..=32).contains(&self.max_steps)
            || !(1..=1000).contains(&self.reflect_every)
            || self.providers.len() > 64
        {
            return Err(Error::bad(
                "maxSteps must be 1–32, reflectEvery 1–1000, at most 64 providers",
            ));
        }
        for p in &self.providers {
            if !slug(&p.id)
                || p.name.trim().is_empty()
                || p.models.is_empty()
                || p.models.len() > 1024
                || !p.models.iter().any(|m| m.id == p.default_model)
            {
                return Err(Error::bad("Invalid provider or default model"));
            }
            let mut seen = HashSet::new();
            for m in &p.models {
                if m.id.is_empty()
                    || m.id.len() > 200
                    || m.id.chars().any(char::is_control)
                    || !seen.insert(&m.id)
                {
                    return Err(Error::bad("Invalid or duplicate model ID"));
                }
            }
            if !loom_id(&p.id) {
                endpoint(&p.base_url)?;
            }
            if p.api_key.len() > 4096 || p.api_key.chars().any(char::is_whitespace) {
                return Err(Error::bad("Invalid API key"));
            }
        }
        self.route(None, None)?;
        // A disabled vision provider can be kept for later; text chat remains available.
        if !self
            .provider(&self.vision_provider)?
            .models
            .iter()
            .any(|m| m.id == self.vision_model && m.vision)
        {
            return Err(Error::bad(
                "Vision selection requires an image-capable model",
            ));
        }
        Ok(())
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigPatch {
    default_provider: Option<String>,
    default_model: Option<String>,
    vision_provider: Option<String>,
    vision_model: Option<String>,
    loom_base_url: Option<String>,
    loom_api_key: Option<String>,
    max_steps: Option<usize>,
    reflect_every: Option<usize>,
    #[serde(default)]
    providers: Vec<Value>,
}
fn update_profile(c: &mut Config, item: &Value) -> Result<()> {
    let id = crate::store::field(item, "id")?;
    let position = c.providers.iter().position(|p| p.id == id);
    let loom = loom_id(id);
    let mut merged = match position {
        Some(i) => serde_json::to_value(&c.providers[i])?,
        None if loom => return Err(Error::bad("Use Loom discovery to add this profile")),
        None => {
            json!({"id":id,"name":id,"enabled":true,"protocol":"openai","baseUrl":"","models":[]})
        }
    };
    for key in [
        "name",
        "enabled",
        "protocol",
        "models",
        "defaultModel",
        "baseUrl",
        "apiKey",
    ] {
        if loom && matches!(key, "baseUrl" | "apiKey") {
            continue;
        }
        if let Some(v) = item.get(key) {
            merged[key] = v.clone();
        }
    }
    if position.is_none() && merged["defaultModel"].is_null() {
        merged["defaultModel"] = merged["models"][0]["id"].clone();
    }
    let mut provider: Provider = serde_json::from_value(merged)?;
    if let Some(i) = position {
        if !loom
            && item.get("apiKey").is_none()
            && endpoint(&c.providers[i].base_url)?.origin()
                != endpoint(&provider.base_url)?.origin()
        {
            provider.api_key.clear();
        }
        c.providers[i] = provider;
    } else {
        c.providers.push(provider);
    }
    Ok(())
}
pub fn configure(app: &App, patch: Value) -> Result<Value> {
    let patch: ConfigPatch = serde_json::from_value(patch)?;
    app.change(|_| {
        let mut c = load(app)?;
        if let Some(base) = patch.loom_base_url {
            if endpoint(&c.loom_base_url)?.origin() != endpoint(&base)?.origin() {
                c.loom_api_key.clear();
            }
            c.loom_base_url = base;
        }
        if let Some(key) = patch.loom_api_key {
            if key.len() > 4096 || key.chars().any(char::is_whitespace) {
                return Err(Error::bad("Invalid gateway key"));
            }
            c.loom_api_key = key;
        }
        c.max_steps = patch.max_steps.unwrap_or(c.max_steps);
        c.reflect_every = patch.reflect_every.unwrap_or(c.reflect_every);
        for item in &patch.providers {
            update_profile(&mut c, item)?;
        }
        let selected = match patch.default_provider {
            Some(id) => id,
            None if c.provider(&c.default_provider)?.enabled => c.default_provider.clone(),
            None => c
                .providers
                .iter()
                .find(|p| p.enabled)
                .ok_or_else(|| Error::bad("Enable at least one provider"))?
                .id
                .clone(),
        };
        let p = c.provider(&selected)?;
        c.default_model = patch.default_model.unwrap_or_else(|| {
            if selected == c.default_provider && p.models.iter().any(|m| m.id == c.default_model) {
                c.default_model.clone()
            } else {
                p.default_model.clone()
            }
        });
        c.default_provider = selected;
        if let Some(id) = patch.vision_provider
            && id != c.vision_provider
        {
            let p = c.provider(&id)?;
            c.vision_model = p
                .models
                .iter()
                .find(|m| m.vision)
                .ok_or_else(|| Error::bad("Select an image-capable vision provider"))?
                .id
                .clone();
            c.vision_provider = id;
        }
        if let Some(model) = patch.vision_model {
            c.vision_model = model;
        }
        c.validate()?;
        save(app, &c)?;
        Ok(c.public())
    })
}
pub async fn list(app: &App) -> Result<Value> {
    let c = load(app)?;
    let mut v = c.public();
    let now = Instant::now();
    let (ok, status) = match app
        .http
        .get(format!(
            "{}/health",
            c.loom_base_url
                .trim_end_matches('/')
                .trim_end_matches("/v1")
        ))
        .header("x-loom-harness", "anxinya-harness")
        .header("x-loom-session-id", "admin-health")
        .timeout(Duration::from_secs(2))
        .send()
        .await
    {
        Ok(r) => (r.status().is_success(), Some(r.status().as_u16())),
        Err(_) => (false, None),
    };
    v["loomHealth"] = json!({"ok":ok,"status":status,"latencyMs":now.elapsed().as_millis()});
    Ok(v)
}
pub async fn sync(app: &App) -> Result<Value> {
    let start = load(app)?;
    let reply = start.catalog_request(app, "admin-sync").send().await?;
    if !reply.status().is_success() {
        return Err(Error::upstream(format!(
            "Loom catalog HTTP {}",
            reply.status().as_u16()
        )));
    }
    let catalog: Value = crate::wire::json_response(reply).await?;
    let rows = catalog["data"]
        .as_array()
        .ok_or_else(|| Error::upstream("Missing Loom model catalog"))?;
    app.change(|_| {
        let mut c = load(app)?;
        if c.loom_base_url != start.loom_base_url {
            return Err(Error::conflict("Loom endpoint changed during discovery"));
        }
        for p in &mut c.providers {
            if loom_id(&p.id) {
                for m in &mut p.models {
                    m.available = Some(false);
                }
            }
        }
        for row in rows {
            let Some(id) = row["id"].as_str() else {
                continue;
            };
            let Some((owner, _)) = id.split_once('/') else {
                continue;
            };
            if !loom_id(owner) {
                continue;
            }
            if !c.providers.iter().any(|p| p.id == owner) {
                c.providers.push(preset(owner, owner, &[id]));
            }
            let p = c.providers.iter_mut().find(|p| p.id == owner).unwrap();
            let vision = row["vision"].as_bool().or_else(|| {
                row["input"]
                    .as_array()
                    .or_else(|| row["architecture"]["input_modalities"].as_array())
                    .map(|a| a.iter().any(|v| v == "image"))
            });
            if let Some(m) = p.models.iter_mut().find(|m| m.id == id) {
                m.available = Some(true);
                if let Some(flag) = vision {
                    m.vision = flag;
                }
            } else {
                p.models.push(Model {
                    id: id.into(),
                    vision: vision.unwrap_or(id == "kimi/kimi-for-coding-highspeed"),
                    available: Some(true),
                });
            }
        }
        c.validate()?;
        save(app, &c)?;
        Ok(c.public())
    })
}
pub async fn ping(app: &App, provider: Option<&str>, model: Option<&str>) -> Result<Value> {
    let route = load(app)?.route(provider, model)?;
    let now = Instant::now();
    let spec = crate::wire::Completion {
        system: "",
        messages: &[json!({"role":"user","content":"Reply OK."})],
        tools: &[],
        max_tokens: 8,
    };
    // A thinking model can spend all eight probe tokens on private reasoning.
    // A valid response envelope establishes connectivity without exposing its content.
    let res = async {
        let response = crate::wire::send(app, &route, "admin-ping", &spec, false).await?;
        let v = crate::wire::json_response(response).await?;
        let ok = match route.protocol {
            Protocol::Openai => v["choices"][0]["message"]["role"] == "assistant",
            Protocol::Anthropic => v["content"].is_array(),
        };
        if !ok {
            return Err(Error::upstream("Invalid provider probe response"));
        }
        Ok(())
    }
    .await;
    Ok(
        json!({"ok":res.is_ok(),"status":if res.is_ok(){"ok"}else{"error"},"error":res.err().map(|e|e.1),"provider":route.id,"model":route.model.id,"latencyMs":now.elapsed().as_millis()}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn loom_key_discovery_honors_precedence_and_ignores_empty_files() {
        let d = tempfile::tempdir().unwrap();
        let home = d.path().join("home");
        let data = d.path().join("modelhub");
        let explicit = d.path().join("explicit");
        let mac = home.join("Library/Application Support/ModelHub/.local/hub.key");
        let linux = home.join(".local/share/ModelHub/.local/hub.key");
        for path in [&mac, &linux, &data.join("hub.key")] {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        }
        let find = |direct: Option<&str>| {
            discover_key(
                direct.map(str::to_owned),
                Some(explicit.clone()),
                Some(data.clone()),
                Some(home.clone()),
            )
        };
        assert_eq!(find(None), None);
        for (path, value) in [
            (linux, "linux"),
            (mac, "mac"),
            (data.join("hub.key"), "data"),
            (explicit.clone(), "file"),
        ] {
            std::fs::write(path, format!(" {value}\n")).unwrap();
            assert_eq!(find(None).as_deref(), Some(value));
        }
        assert_eq!(find(Some(" direct ")).as_deref(), Some("direct"));
        std::fs::write(&explicit, "  ").unwrap();
        assert_eq!(find(Some("")).as_deref(), Some("data"));
    }
}

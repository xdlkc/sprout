use crate::{
    App, Error, Result,
    network::{upstream, validate_proxy},
    store::slug,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::HashSet, time::Instant};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Openai,
    Anthropic,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThinkingEffort {
    Off,
    Low,
    Medium,
    High,
}

impl ThinkingEffort {
    pub fn from_request(thinking: Option<bool>, effort: Option<&str>) -> Self {
        match effort
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_ascii_lowercase())
            .as_deref()
        {
            Some("off" | "none" | "disabled") => Self::Off,
            Some("low") => Self::Low,
            Some("medium") => Self::Medium,
            Some("high") => Self::High,
            _ if thinking == Some(false) => Self::Off,
            _ => Self::Medium,
        }
    }

    pub fn emit_reasoning(self) -> bool {
        self != Self::Off
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }

    pub fn anthropic_budget_tokens(self) -> Option<u32> {
        match self {
            Self::Off => None,
            Self::Low => Some(1024),
            Self::Medium => Some(4096),
            Self::High => Some(12000),
        }
    }
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Model {
    pub id: String,
    #[serde(default)]
    pub vision: bool,
    #[serde(default = "enabled")]
    pub enabled: bool,
}
fn enabled() -> bool {
    true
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
    #[serde(rename = "baseURL", alias = "baseUrl")]
    pub base_url: String,
    #[serde(default, rename = "anthropicBaseURL", alias = "anthropicBaseUrl")]
    pub anthropic_base_url: String,
    #[serde(default)]
    pub user_agent: String,
    #[serde(default)]
    proxy: String,
    #[serde(skip)]
    pub(crate) key: String,
}

fn preset(id: &str, name: &str, base: &str, anthropic: &str, models: &[&str]) -> Provider {
    Provider {
        id: id.into(),
        name: name.into(),
        protocol: Protocol::Openai,
        enabled: true,
        base_url: base.into(),
        anthropic_base_url: anthropic.into(),
        default_model: models[0].into(),
        models: models
            .iter()
            .map(|m| Model {
                id: (*m).into(),
                vision: id == "kimi"
                    || matches!(
                        *m,
                        "MiniMax-M3.1-Flash"
                            | "MiniMax-M4"
                            | "deepseek-v4.1-flash"
                            | "deepseek-v4-flash"
                            | "deepseek-flash"
                            | "glm-5.3-flash"
                            | "glm-5.4"
                            | "glm-5.3"
                    ),
                enabled: true,
            })
            .collect(),
        user_agent: String::new(),
        proxy: String::new(),
        key: String::new(),
    }
}

fn default_asr_model() -> String {
    "asr-1.0".into()
}
fn default_tts_model() -> String {
    "speech-2.8-turbo".into()
}
fn default_tts_voice() -> String {
    "Chinese_worker_female".into()
}
pub(crate) const DEFAULT_TTS_FALLBACK_URL: &str = "https://fanyi.baidu.com/gettts";
fn default_tts_fallback_url() -> String {
    DEFAULT_TTS_FALLBACK_URL.into()
}

pub(crate) fn valid_model_token(s: &str) -> bool {
    !s.trim().is_empty()
        && s.len() <= 128
        && !s.chars().any(char::is_whitespace)
        && !s.contains('/')
        && s.bytes().all(|b| b.is_ascii_graphic())
}

pub(crate) fn valid_voice_id(s: &str) -> bool {
    let trimmed = s.trim();
    !trimmed.is_empty()
        && trimmed == s
        && s.len() <= 128
        && !s.contains('/')
        && !s.contains('\\')
        && s.bytes().all(|b| b == b' ' || b.is_ascii_graphic())
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub(crate) revision: u64,
    #[serde(default)]
    preset_version: u8,
    pub default_provider: String,
    pub default_model: String,
    pub vision_provider: String,
    pub vision_model: String,
    #[serde(default = "default_asr_model")]
    pub asr_model: String,
    #[serde(default = "default_tts_model")]
    pub tts_model: String,
    #[serde(default = "default_tts_voice")]
    pub tts_voice: String,
    #[serde(
        default = "default_tts_fallback_url",
        rename = "ttsFallbackURL",
        alias = "ttsFallbackUrl"
    )]
    pub tts_fallback_url: String,
    pub providers: Vec<Provider>,
    pub max_steps: usize,
    pub reflect_every: usize,
    pub operator_prompt: String,
    pub mcp: crate::mcp::Config,
    #[serde(default)]
    proxy: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            revision: 0,
            preset_version: 2,
            default_provider: "kimi".into(),
            default_model: "k3.1-pro".into(),
            vision_provider: "kimi".into(),
            vision_model: "k3.1-pro".into(),
            asr_model: default_asr_model(),
            tts_model: default_tts_model(),
            tts_voice: default_tts_voice(),
            tts_fallback_url: default_tts_fallback_url(),
            max_steps: 8,
            reflect_every: 3,
            operator_prompt: crate::prompts::DEFAULT.into(),
            mcp: Default::default(),
            proxy: String::new(),
            providers: vec![
                preset(
                    "kimi",
                    "Kimi Code · 官方直连",
                    "https://api.kimi.com/coding/v1",
                    "https://api.kimi.com/coding",
                    &[
                        "k3.1-pro",
                        "k3.1-pro-highspeed",
                        "k3.2-flash",
                        "k3",
                        "kimi-k3",
                        "kimi-k3.1-pro",
                        "k3-256k",
                        "kimi-for-coding",
                        "kimi-for-coding-highspeed",
                    ],
                ),
                preset(
                    "glm",
                    "GLM · 智谱官方直连",
                    "https://open.bigmodel.cn/api/coding/paas/v4",
                    "https://open.bigmodel.cn/api/anthropic",
                    &[
                        "glm-5.3",
                        "glm-5.3-flash",
                        "glm-5.4",
                        "glm-5.3-flashx",
                        "glm-5.2",
                        "glm-5.1",
                        "glm-5-turbo",
                        "glm-5",
                        "glm-4.7",
                        "glm-4.6",
                        "glm-4.5",
                        "glm-4.5-air",
                    ],
                ),
                preset(
                    "minimax",
                    "MiniMax · 官方直连",
                    "https://api.minimax.cn/v1",
                    "https://api.minimax.cn/anthropic",
                    &["MiniMax-M3.1-Flash", "MiniMax-M4"],
                ),
                preset(
                    "deepseek",
                    "DeepSeek · 官方直连",
                    "https://api.deepseek.com",
                    "https://api.deepseek.com/anthropic",
                    &[
                        "deepseek-v4.1-flash",
                        "deepseek-v4-flash",
                        "deepseek-flash",
                        "deepseek-v4-pro",
                    ],
                ),
            ],
        }
    }
}

impl Provider {
    fn base(&self, protocol: Protocol) -> &str {
        if protocol == Protocol::Anthropic && !self.anthropic_base_url.is_empty() {
            &self.anthropic_base_url
        } else {
            &self.base_url
        }
    }

    fn same_origins(&self, other: &Provider) -> Result<bool> {
        for protocol in [Protocol::Openai, Protocol::Anthropic] {
            if upstream(self.base(protocol))?.origin() != upstream(other.base(protocol))?.origin() {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn validate(&self) -> Result<()> {
        if !slug(&self.id)
            || self.name.trim().is_empty()
            || self.models.is_empty()
            || self.models.len() > 1024
            || !self
                .models
                .iter()
                .any(|m| m.id == self.default_model && (m.enabled || !self.enabled))
        {
            return Err(Error::bad("Invalid provider or enabled model selection"));
        }
        let mut seen = HashSet::new();
        for m in &self.models {
            if m.id.trim().is_empty()
                || m.id.len() > 200
                || m.id.chars().any(char::is_whitespace)
                || (matches!(self.id.as_str(), "kimi" | "glm" | "minimax" | "deepseek")
                    && m.id.contains('/'))
                || !seen.insert(&m.id)
            {
                return Err(Error::bad("Invalid or duplicate upstream model ID"));
            }
        }
        upstream(&self.base_url)?;
        upstream(self.base(Protocol::Anthropic))?;
        validate_proxy(&self.proxy)?;
        if self.user_agent.len() > 256
            || !self
                .user_agent
                .bytes()
                .all(|c| c == b' ' || c.is_ascii_graphic())
        {
            return Err(Error::bad("Invalid user agent"));
        }
        validate_key(&self.key)
    }
}

fn validate_key(key: &str) -> Result<()> {
    if key.len() > 4096 || !key.bytes().all(|c| c.is_ascii_graphic()) {
        return Err(Error::bad("Invalid vendor API key"));
    }
    Ok(())
}

pub struct Route {
    pub id: String,
    pub model: Model,
    pub(crate) wire_model: String,
    pub protocol: Protocol,
    url: String,
    key: String,
    user_agent: String,
    proxy: String,
}

impl Route {
    pub fn supports_openai_thinking(&self) -> bool {
        let id = self.id.to_ascii_lowercase();
        let model = self.wire_model.to_ascii_lowercase();
        matches!(id.as_str(), "glm" | "zhipu" | "kimi" | "moonshot" | "deepseek")
            || model.starts_with("glm")
            || model.starts_with("kimi")
            || model.starts_with("moonshot")
            || model.starts_with("deepseek")
    }

    pub(crate) fn request(&self, app: &App) -> Result<reqwest::RequestBuilder> {
        if self.key.is_empty() {
            return Err(Error::upstream("Vendor API key is not configured"));
        }
        let http = if self.proxy.is_empty() {
            app.http.clone()
        } else {
            crate::network::client(&app.tls, &self.proxy)?
        };
        let mut r = http.post(&self.url);
        if !self.user_agent.is_empty() {
            r = r.header(reqwest::header::USER_AGENT, &self.user_agent);
        }
        Ok(match self.protocol {
            Protocol::Openai => r.bearer_auth(&self.key),
            Protocol::Anthropic => r
                .header("anthropic-version", "2023-06-01")
                .header("x-api-key", &self.key),
        })
    }
}

pub struct SpeechRoute {
    pub id: String,
    pub asr_model: String,
    pub tts_model: String,
    pub tts_voice: String,
    pub asr_url: String,
    pub tts_url: String,
    pub voices_url: String,
    key: String,
    user_agent: String,
    proxy: String,
}

impl SpeechRoute {
    pub(crate) fn has_key(&self) -> bool {
        !self.key.is_empty()
    }

    pub(crate) fn alternate_tts_url(&self) -> Option<&'static str> {
        if !self.proxy.is_empty() {
            return None;
        }
        match self.tts_url.as_str() {
            "https://api.minimax.cn/v1/t2a_v2" => Some("https://api.minimaxi.com/v1/t2a_v2"),
            "https://api.minimaxi.com/v1/t2a_v2" => Some("https://api.minimax.cn/v1/t2a_v2"),
            _ => None,
        }
    }

    pub(crate) fn alternate_voices_url(&self) -> Option<&'static str> {
        if !self.proxy.is_empty() {
            return None;
        }
        match self.voices_url.as_str() {
            "https://api.minimax.cn/v1/get_voice" => Some("https://api.minimaxi.com/v1/get_voice"),
            "https://api.minimaxi.com/v1/get_voice" => Some("https://api.minimax.cn/v1/get_voice"),
            _ => None,
        }
    }

    pub(crate) fn post(&self, app: &App, url: &str) -> Result<reqwest::RequestBuilder> {
        if self.key.is_empty() {
            return Err(Error::upstream("MiniMax API key is not configured"));
        }
        let http = if self.proxy.is_empty() {
            app.http.clone()
        } else {
            crate::network::client(&app.tls, &self.proxy)?
        };
        let mut r = http.post(url).bearer_auth(&self.key);
        if !self.user_agent.is_empty() {
            r = r.header(reqwest::header::USER_AGENT, &self.user_agent);
        }
        Ok(r)
    }
}

impl Config {
    pub(crate) fn from_stored(value: Value) -> Result<Self> {
        let mut config: Self = serde_json::from_value(value)?;
        let version = config.preset_version;
        if version < 2 {
            // Saving a key on older installs also saved a copy of the factory catalog.
            // Only extend a stock list on its original endpoints. Keep explicit allowlists.
            for stock in Self::default().providers {
                let Some(profile) = config.providers.iter_mut().find(|p| p.id == stock.id) else {
                    continue;
                };
                if !profile.enabled
                    || profile.base_url != stock.base_url
                    || profile.anthropic_base_url != stock.anthropic_base_url
                {
                    continue;
                }
                let (added, previous): (Vec<_>, Vec<_>) = stock.models.into_iter().partition(|m| {
                    let introduced = match m.id.as_str() {
                        "deepseek-v4.1-flash"
                        | "deepseek-v4-flash"
                        | "glm-5.4"
                        | "kimi-k3"
                        | "kimi-k3.1-pro" => 1,
                        "k3.2-flash" | "MiniMax-M4" => 2,
                        _ => 0,
                    };
                    introduced > version
                });
                if profile.models.len() == previous.len()
                    && previous.iter().all(|m| profile.models.contains(m))
                {
                    profile.models.extend(added);
                }
            }
            config.preset_version = 2;
        }
        Ok(config)
    }

    pub fn secrets(&self) -> Vec<String> {
        self.providers
            .iter()
            .flat_map(|p| [&p.key, &p.proxy])
            .chain([&self.proxy])
            .filter(|v| !v.is_empty())
            .cloned()
            .collect()
    }

    fn provider(&self, id: &str) -> Result<&Provider> {
        self.providers
            .iter()
            .find(|p| p.id == id)
            .ok_or_else(|| Error::bad("Unknown provider"))
    }

    pub fn route(&self, provider: Option<&str>, model: Option<&str>) -> Result<Route> {
        let id = provider.unwrap_or(&self.default_provider);
        let p = self.provider(id)?;
        if !p.enabled {
            return Err(Error::bad("Provider disabled"));
        }
        let selected = model.unwrap_or(if id == self.default_provider {
            &self.default_model
        } else {
            &p.default_model
        });
        let model = p
            .models
            .iter()
            .find(|m| m.id == selected)
            .or_else(|| {
                p.models
                    .iter()
                    .find(|m| id == "minimax" && m.id.eq_ignore_ascii_case(selected))
            })
            .filter(|m| m.enabled)
            .ok_or_else(|| Error::bad("Select an enabled model belonging to this provider"))?;
        let base = p.base(p.protocol).trim_end_matches('/');
        let path = match p.protocol {
            Protocol::Openai => "chat/completions",
            Protocol::Anthropic if base.ends_with("/v1") => "messages",
            Protocol::Anthropic => "v1/messages",
        };
        let base_url = upstream(base)?;
        let kimi_code = base_url.host_str() == Some("api.kimi.com")
            && (base_url.path() == "/coding" || base_url.path().starts_with("/coding/"));
        let wire_model = if base_url.host_str() == Some("api.deepseek.com")
            && model.id == "deepseek-v4.1-flash"
        {
            "deepseek-v4-flash"
        } else if kimi_code {
            // Kimi Code silently falls back when given an unknown model name.
            match model.id.as_str() {
                "kimi-k3" => "k3",
                "kimi-k3.1-pro" => "k3.1-pro",
                other => other,
            }
        } else {
            &model.id
        };
        let agent = if kimi_code {
            "claude-code/1.0"
        } else {
            &p.user_agent
        };
        Ok(Route {
            id: id.into(),
            model: model.clone(),
            wire_model: wire_model.into(),
            protocol: p.protocol,
            url: format!("{base}/{path}"),
            key: p.key.clone(),
            user_agent: agent.into(),
            proxy: if p.proxy.is_empty() {
                self.proxy.clone()
            } else {
                p.proxy.clone()
            },
        })
    }

    pub fn vision(&self) -> Result<Route> {
        let r = self.route(Some(&self.vision_provider), Some(&self.vision_model))?;
        if !r.model.vision {
            return Err(Error::bad("Select an image-capable vision model"));
        }
        Ok(r)
    }

    pub fn speech(&self) -> Result<SpeechRoute> {
        let p = self.provider("minimax")?;
        if !p.enabled {
            return Err(Error::bad("MiniMax provider disabled"));
        }
        let base = p.base_url.trim_end_matches('/');
        upstream(base)?;
        let v1 = if base.ends_with("/v1") {
            base.to_string()
        } else {
            format!("{base}/v1")
        };
        Ok(SpeechRoute {
            id: p.id.clone(),
            asr_model: self.asr_model.clone(),
            tts_model: self.tts_model.clone(),
            tts_voice: self.tts_voice.clone(),
            asr_url: format!("{v1}/speech_to_text"),
            tts_url: format!("{v1}/t2a_v2"),
            voices_url: format!("{v1}/get_voice"),
            key: p.key.clone(),
            user_agent: p.user_agent.clone(),
            proxy: if p.proxy.is_empty() {
                self.proxy.clone()
            } else {
                p.proxy.clone()
            },
        })
    }

    pub fn public(&self) -> Value {
        let providers: Vec<_> = self.providers.iter().map(|p| json!({
            "id":p.id,"name":p.name,"enabled":p.enabled,"protocol":p.protocol,"defaultModel":p.default_model,
            "models":p.models,"baseURL":p.base_url,"anthropicBaseURL":p.anthropic_base_url,"userAgent":p.user_agent,
            "hasKey":!p.key.is_empty(),"proxyConfigured":!p.proxy.is_empty()
        })).collect();
        let speech_ready = self
            .providers
            .iter()
            .any(|p| p.id == "minimax" && p.enabled && !p.key.is_empty());
        json!({"providers":providers,"defaultProvider":self.default_provider,"defaultModel":self.default_model,
            "visionProvider":self.vision_provider,"visionModel":self.vision_model,
            "asrModel":self.asr_model,"ttsModel":self.tts_model,"ttsVoice":self.tts_voice,"speechReady":speech_ready,
            "proxyConfigured":!self.proxy.is_empty(),
            "maxSteps":self.max_steps,"reflectEvery":self.reflect_every})
    }

    pub(crate) fn validate(&self) -> Result<()> {
        if !(1..=32).contains(&self.max_steps)
            || !(1..=1000).contains(&self.reflect_every)
            || self.providers.len() > 64
        {
            return Err(Error::bad(
                "maxSteps must be 1–32, reflectEvery 1–1000, at most 64 providers",
            ));
        }
        if !valid_model_token(&self.asr_model)
            || !valid_model_token(&self.tts_model)
            || !valid_voice_id(&self.tts_voice)
        {
            return Err(Error::bad("Invalid speech model or voice ID"));
        }
        if !self.tts_fallback_url.is_empty() {
            upstream(&self.tts_fallback_url)?;
        }
        validate_proxy(&self.proxy)?;
        let mut ids = HashSet::new();
        for p in &self.providers {
            if !ids.insert(&p.id) {
                return Err(Error::bad("Duplicate provider ID"));
            }
            p.validate()?;
        }
        self.route(None, None)?;
        self.vision()?;
        Ok(())
    }

    pub(crate) fn fallback_tts_client(
        &self,
        app: &App,
    ) -> Result<Option<(reqwest::Client, reqwest::Url)>> {
        let trimmed = self.tts_fallback_url.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }
        if !self.proxy.is_empty()
            && trimmed == DEFAULT_TTS_FALLBACK_URL
            && crate::network::endpoint(&self.proxy).is_ok_and(|u| crate::network::local_host(&u))
        {
            return Ok(None);
        }
        let url = upstream(trimmed)?;
        let http = if self.proxy.is_empty() {
            app.http.clone()
        } else {
            crate::network::client(&app.tls, &self.proxy)?
        };
        Ok(Some((http, url)))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConfigPatch {
    default_provider: Option<String>,
    default_model: Option<String>,
    vision_provider: Option<String>,
    vision_model: Option<String>,
    asr_model: Option<String>,
    tts_model: Option<String>,
    tts_voice: Option<String>,
    #[serde(alias = "ttsFallbackURL")]
    tts_fallback_url: Option<String>,
    proxy: Option<String>,
    max_steps: Option<usize>,
    reflect_every: Option<usize>,
    #[serde(default)]
    providers: Vec<Value>,
}

fn update_profile(c: &mut Config, item: &Value) -> Result<()> {
    let id = crate::store::field(item, "id")?;
    let index = c.providers.iter().position(|p| p.id == id);
    let mut merged = match index {
        Some(i) => serde_json::to_value(&c.providers[i])?,
        None => json!({"id":id,"name":id,"enabled":true,"protocol":"openai","models":[]}),
    };
    for (field, v) in item.as_object().unwrap() {
        let name = match field.as_str() {
            "id" | "apiKey" => continue,
            "baseUrl" => "baseURL",
            "anthropicBaseUrl" => "anthropicBaseURL",
            "name" | "enabled" | "protocol" | "models" | "defaultModel" | "baseURL"
            | "anthropicBaseURL" | "userAgent" | "proxy" => field,
            _ => return Err(Error::bad("Unknown provider setting")),
        };
        merged[name] = v.clone();
    }
    if item.get("defaultModel").is_none() {
        let models = merged["models"]
            .as_array()
            .ok_or_else(|| Error::bad("Expected models"))?;
        let available = |m: &&Value| m["enabled"] != false;
        if !models
            .iter()
            .filter(available)
            .any(|m| m["id"] == merged["defaultModel"])
        {
            merged["defaultModel"] = models
                .iter()
                .find(available)
                .or(models.first())
                .map(|m| m["id"].clone())
                .unwrap_or_default();
        }
    }
    let mut next: Provider = serde_json::from_value(merged)?;
    if let Some(i) = index
        && next.same_origins(&c.providers[i])?
    {
        next.key = c.providers[i].key.clone();
    }
    if let Some(key) = item.get("apiKey") {
        next.key = key
            .as_str()
            .ok_or_else(|| Error::bad("Expected API key text"))?
            .trim()
            .into();
    }
    match index {
        Some(i) => c.providers[i] = next,
        None => c.providers.push(next),
    }
    Ok(())
}

pub async fn configure(app: &App, patch: Value) -> Result<Value> {
    let patch: ConfigPatch = serde_json::from_value(patch)?;
    crate::platform::change_config(app, |c| {
        for item in &patch.providers {
            update_profile(c, item)?;
        }
        if let Some(s) = patch.proxy {
            c.proxy = s;
        }
        c.max_steps = patch.max_steps.unwrap_or(c.max_steps);
        c.reflect_every = patch.reflect_every.unwrap_or(c.reflect_every);
        let id = patch
            .default_provider
            .unwrap_or_else(|| c.default_provider.clone());
        let p = c.provider(&id)?;
        c.default_model = patch.default_model.unwrap_or_else(|| {
            if id == c.default_provider
                && p.models
                    .iter()
                    .any(|m| m.enabled && m.id == c.default_model)
            {
                c.default_model.clone()
            } else {
                p.default_model.clone()
            }
        });
        c.default_provider = id;
        if let Some(id) = patch.vision_provider
            && id != c.vision_provider
        {
            c.vision_model = c
                .provider(&id)?
                .models
                .iter()
                .find(|m| m.vision && m.enabled)
                .ok_or_else(|| Error::bad("Select an image-capable model"))?
                .id
                .clone();
            c.vision_provider = id;
        }
        if let Some(model) = patch.vision_model {
            c.vision_model = model;
        }
        if let Some(m) = patch.asr_model {
            c.asr_model = m.trim().into();
        }
        if let Some(m) = patch.tts_model {
            c.tts_model = m.trim().into();
        }
        if let Some(v) = patch.tts_voice {
            c.tts_voice = v.trim().into();
        }
        if let Some(u) = patch.tts_fallback_url {
            c.tts_fallback_url = u.trim().into();
        }
        Ok(c.public())
    })
    .await
}

pub async fn ping(app: &App, provider: Option<&str>, model: Option<&str>) -> Result<Value> {
    let route = crate::platform::Platform::load(app)
        .await?
        .config
        .route(provider, model)?;
    let now = Instant::now();
    let spec = crate::wire::Completion {
        system: "",
        messages: &[json!({"role":"user","content":"Reply OK."})],
        tools: &[],
        max_tokens: 8,
        effort: None,
    };
    // A thinking model can spend all eight probe tokens on private reasoning.
    // A valid response envelope establishes connectivity without exposing its content.
    let res = async {
        let response = crate::wire::send(app, &route, &spec, false).await?;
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
    fn stock_vision_upgrade_preserves_defaults_and_respects_operator_edits() {
        for prior in [0, 1] {
            let mut config = Config::default();
            config.preset_version = prior;
            for provider in &mut config.providers {
                provider.models.retain(|m| {
                    !matches!(m.id.as_str(), "k3.2-flash" | "MiniMax-M4")
                        && !(prior == 0 && matches!(m.id.as_str(), "kimi-k3" | "kimi-k3.1-pro"))
                });
            }
            let mut upgraded = Config::from_stored(json!(&config)).unwrap();
            assert_eq!(upgraded.default_model, "k3.1-pro");
            assert_eq!(upgraded.vision_model, "k3.1-pro");
            for (id, model) in [("kimi", "k3.2-flash"), ("minimax", "MiniMax-M4")] {
                let route = upgraded.route(Some(id), Some(model)).unwrap();
                assert!(route.model.vision);
                assert_eq!(route.wire_model, model);
            }
            for p in &mut upgraded.providers {
                p.models.retain(|m| m.id != "MiniMax-M4");
            }
            assert!(
                Config::from_stored(json!(upgraded))
                    .unwrap()
                    .route(Some("minimax"), Some("MiniMax-M4"))
                    .is_err()
            );
            for p in &mut config.providers {
                if p.id == "minimax" {
                    p.enabled = false;
                }
                if p.id == "kimi" {
                    p.models.truncate(1);
                }
            }
            let restricted = Config::from_stored(json!(config)).unwrap();
            assert!(restricted.route(Some("kimi"), Some("k3.2-flash")).is_err());
            assert_eq!(restricted.provider("minimax").unwrap().models.len(), 1);
        }
    }

    #[test]
    fn saved_factory_catalog_upgrades_once_and_operator_lists_stay_restricted() {
        let mut saved = json!(Config::default());
        saved.as_object_mut().unwrap().remove("presetVersion");
        let profiles = saved["providers"].as_array_mut().unwrap();
        let ds = profiles.iter_mut().find(|p| p["id"] == "deepseek").unwrap();
        ds["defaultModel"] = json!("deepseek-v4-pro");
        ds["models"] = json!([
            {"id":"deepseek-v4-pro","vision":false}, {"id":"deepseek-flash","vision":true}
        ]);
        let glm = profiles.iter_mut().find(|p| p["id"] == "glm").unwrap();
        glm["models"]
            .as_array_mut()
            .unwrap()
            .retain(|m| m["id"] != "glm-5.4");
        glm["models"][1]["enabled"] = json!(false);
        let kimi = profiles.iter_mut().find(|p| p["id"] == "kimi").unwrap();
        kimi["models"]
            .as_array_mut()
            .unwrap()
            .retain(|m| !matches!(m["id"].as_str(), Some("kimi-k3" | "kimi-k3.1-pro")));
        kimi["baseURL"] = json!("https://vendor.test/v1");

        let config = Config::from_stored(saved).unwrap();
        assert!(
            config
                .route(Some("deepseek"), Some("deepseek-v4.1-flash"))
                .is_ok()
        );
        assert_eq!(
            config.route(Some("deepseek"), None).unwrap().model.id,
            "deepseek-v4-pro"
        );
        assert!(config.route(Some("glm"), Some("glm-5.4")).is_err());
        assert!(config.route(Some("glm"), Some("glm-5.3-flash")).is_err());
        assert!(config.route(Some("kimi"), Some("kimi-k3")).is_err());

        let mut saved = json!(config);
        let ds = saved["providers"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|p| p["id"] == "deepseek")
            .unwrap();
        ds["models"]
            .as_array_mut()
            .unwrap()
            .retain(|m| matches!(m["id"].as_str(), Some("deepseek-v4-pro" | "deepseek-flash")));
        assert!(
            Config::from_stored(saved)
                .unwrap()
                .route(Some("deepseek"), Some("deepseek-v4.1-flash"))
                .is_err()
        );
    }

    #[test]
    fn default_tts_voice_and_speech_28_model_pass_validation() {
        assert_eq!(Config::default().tts_model, "speech-2.8-turbo");
        assert_eq!(Config::default().tts_voice, "Chinese_worker_female");
        for voice in [
            "Chinese_worker_female",
            "Chinese (Mandarin)_Warm_Bestie",
            "moss_audio_123",
            "lovely_girl",
            "cute_boy",
            "clever_boy",
            "qiaopi_mengmei",
            "female-tianmei",
            "female-chengshu",
            "presenter_female",
            "male-qn-jingying",
        ] {
            assert!(valid_voice_id(voice), "voice ID {voice} must be valid");
        }
        for bad in ["", "  ", " leading", "trailing ", "../bad", "foo/bar", "a\\b", "a\nb"] {
            assert!(!valid_voice_id(bad), "voice ID {bad:?} must be rejected");
        }
    }
}

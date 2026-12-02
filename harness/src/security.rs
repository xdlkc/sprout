use crate::{Error, Result};
use axum::http::{HeaderMap, header};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use ring::{
    aead, digest, hmac,
    rand::{SecureRandom, SystemRandom},
};
use std::{collections::HashMap, sync::Mutex};
use subtle::ConstantTimeEq;

pub const SESSION_TTL: i64 = 12 * 60 * 60;
pub const COOKIE: &str = "anxinya_admin_session";
const MAX_TRACKED_KEYS: usize = 8192;
const ADMIN_LOGIN_WINDOW_SECS: i64 = 600;
const ADMIN_LOGIN_MAX_FAILURES_PER_IP: usize = 8;
const ADMIN_LOGIN_MAX_FAILURES_GLOBAL: usize = 30;

pub struct SlidingRateLimiter {
    window_secs: i64,
    max_events: usize,
    buckets: Mutex<HashMap<String, Vec<i64>>>,
}

impl SlidingRateLimiter {
    pub fn new(window_secs: i64, max_events: usize) -> Self {
        Self {
            window_secs,
            max_events,
            buckets: Mutex::new(HashMap::new()),
        }
    }

    fn prune(map: &mut HashMap<String, Vec<i64>>, cutoff: i64) {
        if map.len() > MAX_TRACKED_KEYS / 2 {
            map.retain(|_, hits| {
                hits.retain(|&ts| ts > cutoff);
                !hits.is_empty()
            });
        }
    }

    pub fn is_limited(&self, key: &str, now: i64) -> bool {
        let cutoff = now - self.window_secs;
        let Ok(mut map) = self.buckets.lock() else {
            return true;
        };
        if let Some(hits) = map.get_mut(key) {
            hits.retain(|&ts| ts > cutoff);
            return hits.len() >= self.max_events;
        }
        false
    }

    pub fn record(&self, key: &str, now: i64) {
        let cutoff = now - self.window_secs;
        let Ok(mut map) = self.buckets.lock() else {
            return;
        };
        Self::prune(&mut map, cutoff);
        if map.len() >= MAX_TRACKED_KEYS && !map.contains_key(key) {
            return;
        }
        let hits = map.entry(key.to_owned()).or_default();
        hits.retain(|&ts| ts > cutoff);
        hits.push(now);
    }

    pub fn allow(&self, key: &str, now: i64) -> bool {
        let cutoff = now - self.window_secs;
        let Ok(mut map) = self.buckets.lock() else {
            return false;
        };
        Self::prune(&mut map, cutoff);
        if map.len() >= MAX_TRACKED_KEYS && !map.contains_key(key) {
            return false;
        }
        let hits = map.entry(key.to_owned()).or_default();
        hits.retain(|&ts| ts > cutoff);
        if hits.len() >= self.max_events {
            return false;
        }
        hits.push(now);
        true
    }

    pub fn clear(&self, key: &str) {
        if let Ok(mut map) = self.buckets.lock() {
            map.remove(key);
        }
    }
}

pub fn client_ip_key(headers: &HeaderMap) -> String {
    // Reverse proxies like Caddy append the peer socket IP at the end of X-Forwarded-For,
    // so reading the rightmost hop prevents spoofing via client-supplied X-Forwarded-For.
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok())
        && let Some(last) = xff.rsplit(',').map(str::trim).find(|s| !s.is_empty())
    {
        return last.chars().take(64).collect();
    }
    if let Some(real_ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return real_ip.chars().take(64).collect();
    }
    "direct".into()
}

fn is_loopback_host(host_header: &str) -> bool {
    let trimmed = host_header.trim();
    if trimmed.is_empty() {
        return true;
    }
    let host_only = if let Some(rest) = trimmed.strip_prefix('[') {
        rest.split_once(']').map_or(trimmed, |(h, _)| h)
    } else {
        trimmed.split_once(':').map_or(trimmed, |(h, _)| h)
    };
    matches!(
        host_only.to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1"
    )
}

pub struct Security {
    master: String,
    password: String,
    admin_local_only: bool,
    admin_ip_failures: SlidingRateLimiter,
    admin_global_failures: SlidingRateLimiter,
}
impl Security {
    pub fn new(master: String, password: String) -> Self {
        Self {
            master,
            password,
            admin_local_only: false,
            admin_ip_failures: SlidingRateLimiter::new(
                ADMIN_LOGIN_WINDOW_SECS,
                ADMIN_LOGIN_MAX_FAILURES_PER_IP,
            ),
            admin_global_failures: SlidingRateLimiter::new(
                ADMIN_LOGIN_WINDOW_SECS,
                ADMIN_LOGIN_MAX_FAILURES_GLOBAL,
            ),
        }
    }
    pub fn with_admin_local_only(mut self, local_only: bool) -> Self {
        self.admin_local_only = local_only;
        self
    }
    pub fn blocks_admin_request(&self, headers: &HeaderMap) -> bool {
        if !self.admin_local_only {
            return false;
        }
        for proxy_hdr in [
            "x-forwarded-for",
            "x-forwarded-host",
            "x-forwarded-proto",
            "x-real-ip",
            "forwarded",
        ] {
            if headers.contains_key(proxy_hdr) {
                return true;
            }
        }
        if let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok())
            && !is_loopback_host(host)
        {
            return true;
        }
        false
    }
    pub fn check_admin_login(&self, headers: &HeaderMap, now: i64) -> Result<()> {
        let ip_key = format!("ip:{}", client_ip_key(headers));
        if self.admin_ip_failures.is_limited(&ip_key, now)
            || self.admin_global_failures.is_limited("__global__", now)
        {
            return Err(Error::too_many("登录尝试过于频繁，请 10 分钟后再试"));
        }
        Ok(())
    }
    pub fn record_admin_login_failure(&self, headers: &HeaderMap, now: i64) {
        let ip_key = format!("ip:{}", client_ip_key(headers));
        self.admin_ip_failures.record(&ip_key, now);
        self.admin_global_failures.record("__global__", now);
    }
    pub fn clear_admin_login_failures(&self, headers: &HeaderMap) {
        let ip_key = format!("ip:{}", client_ip_key(headers));
        self.admin_ip_failures.clear(&ip_key);
    }
    pub(crate) fn secrets(&self) -> impl Iterator<Item = &String> {
        [&self.master, &self.password]
            .into_iter()
            .filter(|s| !s.is_empty())
    }
    pub fn password_matches(&self, supplied: &str) -> bool {
        !self.password.is_empty() && constant_match(&self.password, supplied)
    }
    fn signature(&self, message: &str) -> hmac::Tag {
        let key = hmac::Key::new(hmac::HMAC_SHA256, self.password.as_bytes());
        hmac::sign(&key, message.as_bytes())
    }
    pub fn session(&self, now: i64) -> Result<String> {
        if self.password.is_empty() {
            return Err(Error::admin());
        }
        let payload = format!("v1.{}.{}", now + SESSION_TTL, B64.encode(random::<16>()?));
        Ok(format!(
            "{payload}.{}",
            B64.encode(self.signature(&payload))
        ))
    }
    pub fn valid_session(&self, token: &str, now: i64) -> bool {
        if self.password.is_empty() || token.len() > 200 {
            return false;
        }
        let Some((payload, tag)) = token.rsplit_once('.') else {
            return false;
        };
        let Ok(tag) = B64.decode(tag) else {
            return false;
        };
        let parts: Vec<_> = payload.split('.').collect();
        parts.len() == 3
            && parts[0] == "v1"
            && parts[1]
                .parse::<i64>()
                .is_ok_and(|exp| exp > now && exp <= now + SESSION_TTL)
            && bool::from(self.signature(payload).as_ref().ct_eq(&tag))
    }
    fn cipher(&self) -> Result<aead::LessSafeKey> {
        if self.master.is_empty() {
            return Err(Error::bad("Configure the master encryption key"));
        }
        let key = digest::digest(&digest::SHA256, self.master.as_bytes());
        let unbound =
            aead::UnboundKey::new(&aead::AES_256_GCM, key.as_ref()).map_err(|_| crypto_error())?;
        Ok(aead::LessSafeKey::new(unbound))
    }
    pub fn encrypt(&self, provider: &str, secret: &str) -> Result<String> {
        let nonce = random::<12>()?;
        let mut bytes = secret.as_bytes().to_vec();
        self.cipher()?
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(nonce),
                aead::Aad::from(provider.as_bytes()),
                &mut bytes,
            )
            .map_err(|_| crypto_error())?;
        Ok(format!(
            "v1.{}",
            B64.encode([nonce.as_slice(), &bytes].concat())
        ))
    }
    pub fn decrypt(&self, provider: &str, value: &str) -> Result<String> {
        let mut bytes = B64
            .decode(value.strip_prefix("v1.").ok_or_else(crypto_error)?)
            .map_err(|_| crypto_error())?;
        let (nonce, sealed) = bytes.split_at_mut_checked(12).ok_or_else(crypto_error)?;
        let plain = self
            .cipher()?
            .open_in_place(
                aead::Nonce::try_assume_unique_for_key(nonce).map_err(|_| crypto_error())?,
                aead::Aad::from(provider.as_bytes()),
                sealed,
            )
            .map_err(|_| crypto_error())?;
        String::from_utf8(plain.to_vec()).map_err(|_| crypto_error())
    }
}
pub(crate) fn constant_match(a: &str, b: &str) -> bool {
    let hash = |s: &str| digest::digest(&digest::SHA256, s.as_bytes());
    bool::from(hash(a).as_ref().ct_eq(hash(b).as_ref()))
}
fn crypto_error() -> Error {
    Error::bad("Could not authenticate encrypted vendor credential")
}
pub(crate) fn random_id() -> Result<String> {
    Ok(B64.encode(random::<16>()?))
}
fn random<const N: usize>() -> Result<[u8; N]> {
    let mut buf = [0; N];
    SystemRandom::new()
        .fill(&mut buf)
        .map_err(|_| crypto_error())?;
    Ok(buf)
}

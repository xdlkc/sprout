use crate::{
    App, Error, Result,
    security::{SlidingRateLimiter, client_ip_key, constant_match, random_id},
    store::{atomic_write, field, private_dir},
};
use axum::{
    Json,
    body::Bytes,
    extract::{Path as AxumPath, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use ring::hmac;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap},
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::sync::{Mutex as AsyncMutex, Semaphore};
use tokio_postgres::{Client as PgClient, Config as PgConfig, NoTls};

const ACCESS_TTL_SECS: i64 = 7200;
const REFRESH_TTL_SECS: i64 = 30 * 24 * 60 * 60;
const PROVIDER_TICKET_TTL_SECS: i64 = 300;
const DEFAULT_MEDIA_TTL_SECS: i64 = 3600;
const MAX_MEDIA_BYTES: usize = 20 * 1024 * 1024;
const POOL_SIZE: usize = 16;
const FAMILY_CODE_RATE_WINDOW_SECS: i64 = 300;
const FAMILY_CODE_MAX_ATTEMPTS: usize = 15;
const WECHAT_AUTH_RATE_WINDOW_SECS: i64 = 300;
const WECHAT_AUTH_MAX_ATTEMPTS: usize = 30;
const DEFAULT_WECHAT_URL: &str = "https://api.weixin.qq.com/sns/jscode2session";

#[derive(Clone, Debug, Default)]
pub struct CosConfig {
    pub bucket: String,
    pub region: String,
    pub secret_id: String,
    pub secret_key: String,
    pub endpoint: String,
}

#[derive(Clone, Debug)]
pub struct SelfHostConfig {
    pub database_url: String,
    pub app_role: String,
    pub publishable_key: String,
    pub jwt_secret: String,
    pub media_dir: PathBuf,
    pub public_base_url: String,
    pub wechat_appid: String,
    pub wechat_secret: String,
    pub wechat_api_url: String,
    pub allow_anon_rpc: bool,
    pub cos: Option<CosConfig>,
}

impl SelfHostConfig {
    pub fn from_env() -> Result<Self> {
        let get = |k: &str| std::env::var(k).unwrap_or_default();
        let publishable_key = {
            let s = get("SPROUT_PUBLISHABLE_KEY");
            if s.trim().is_empty() {
                get("CLOUDBASE_PUBLISHABLE_KEY")
            } else {
                s
            }
        };
        let wechat_api_url = {
            let raw = get("WECHAT_JSCODE2SESSION_URL");
            if !raw.trim().is_empty() {
                raw
            } else {
                let base = get("WECHAT_API_BASE_URL");
                if base.trim().is_empty() {
                    DEFAULT_WECHAT_URL.into()
                } else {
                    base
                }
            }
        };
        let media_dir = {
            let s = get("SPROUT_MEDIA_DIR");
            if s.trim().is_empty() {
                PathBuf::from("/var/lib/sprout/media")
            } else {
                PathBuf::from(s.trim())
            }
        };
        let app_role = {
            let s = get("DATABASE_APP_ROLE");
            if s.trim().is_empty() {
                "anxinya_app".into()
            } else {
                s.trim().into()
            }
        };
        let cos = {
            let bucket = get("SPROUT_COS_BUCKET").trim().to_owned();
            let region = get("SPROUT_COS_REGION").trim().to_owned();
            let secret_id = get("SPROUT_COS_SECRET_ID").trim().to_owned();
            let secret_key = get("SPROUT_COS_SECRET_KEY").trim().to_owned();
            let endpoint = get("SPROUT_COS_ENDPOINT").trim().to_owned();
            if bucket.is_empty()
                && region.is_empty()
                && secret_id.is_empty()
                && secret_key.is_empty()
                && endpoint.is_empty()
            {
                None
            } else {
                Some(CosConfig {
                    bucket,
                    region,
                    secret_id,
                    secret_key,
                    endpoint,
                })
            }
        };
        let wechat_appid: String = get("WECHAT_APPID").trim().into();
        let wechat_secret: String = get("WECHAT_SECRET").trim().into();
        let allow_anon_rpc = match get("SPROUT_ALLOW_ANON_RPC")
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "1" | "true" | "yes" | "on" => true,
            "0" | "false" | "no" | "off" => false,
            _ => wechat_appid.is_empty() || wechat_secret.is_empty(),
        };
        Self {
            database_url: get("DATABASE_URL").trim().into(),
            app_role,
            publishable_key: publishable_key.trim().into(),
            jwt_secret: get("SPROUT_JWT_SECRET"),
            media_dir,
            public_base_url: get("SPROUT_PUBLIC_BASE_URL").trim().into(),
            wechat_appid,
            wechat_secret,
            wechat_api_url: wechat_api_url.trim().into(),
            allow_anon_rpc,
            cos,
        }
        .validated(&get("ANXINYA_ADMIN_PASSWORD"))
    }

    pub fn validated(mut self, admin_password: &str) -> Result<Self> {
        if self.database_url.is_empty() {
            return Err(Error::bad("DATABASE_URL is required in self-hosted mode"));
        }
        parse_pg_config(&self.database_url)?;
        if !valid_pg_role(&self.app_role) {
            return Err(Error::bad(
                "DATABASE_APP_ROLE must be a valid non-superuser PostgreSQL identifier",
            ));
        }
        if self.publishable_key.len() < 12 {
            return Err(Error::bad(
                "SPROUT_PUBLISHABLE_KEY must be at least 12 bytes",
            ));
        }
        if self.jwt_secret.len() < 32 {
            return Err(Error::bad("SPROUT_JWT_SECRET must be at least 32 bytes"));
        }
        if constant_match(&self.jwt_secret, &self.publishable_key)
            || (!admin_password.is_empty() && constant_match(&self.jwt_secret, admin_password))
        {
            return Err(Error::bad(
                "SPROUT_JWT_SECRET must be distinct from publishable key and admin password",
            ));
        }
        if !self.public_base_url.is_empty() {
            let parsed = crate::network::endpoint(&self.public_base_url)?;
            if parsed.path() != "/" {
                return Err(Error::bad(
                    "SPROUT_PUBLIC_BASE_URL must be an origin without path",
                ));
            }
            self.public_base_url = self.public_base_url.trim_end_matches('/').into();
        }
        self.wechat_api_url = normalize_wechat_url(&self.wechat_api_url)?;
        if let Some(cos) = &mut self.cos {
            if cos.bucket.is_empty()
                || cos.region.is_empty()
                || cos.secret_id.is_empty()
                || cos.secret_key.is_empty()
            {
                return Err(Error::bad(
                    "SPROUT_COS_BUCKET, SPROUT_COS_REGION, SPROUT_COS_SECRET_ID and SPROUT_COS_SECRET_KEY must all be set together",
                ));
            }
            if !valid_cos_dns_label(&cos.bucket) || !valid_cos_dns_label(&cos.region) {
                return Err(Error::bad("Invalid SPROUT_COS_BUCKET or SPROUT_COS_REGION"));
            }
            if cos.endpoint.trim().is_empty() {
                cos.endpoint = format!("https://{}.cos.{}.myqcloud.com", cos.bucket, cos.region);
            } else {
                let parsed = crate::network::endpoint(&cos.endpoint)?;
                if parsed.path() != "/" {
                    return Err(Error::bad(
                        "SPROUT_COS_ENDPOINT must be an origin without path",
                    ));
                }
                cos.endpoint = cos.endpoint.trim_end_matches('/').into();
            }
        }
        Ok(self)
    }
}

fn valid_cos_dns_label(label: &str) -> bool {
    let bytes = label.as_bytes();
    (3..=63).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes[bytes.len() - 1].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn cos_url_encode(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(input.len() + 8);
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

struct CosStorage {
    endpoint: String,
    host: String,
    secret_id: String,
    secret_key: String,
}

impl CosStorage {
    fn new(cfg: CosConfig) -> Result<Self> {
        let parsed = crate::network::endpoint(&cfg.endpoint)?;
        let host_name = parsed
            .host_str()
            .filter(|h| !h.is_empty())
            .ok_or_else(|| Error::bad("Invalid COS endpoint host"))?;
        let host = match parsed.port() {
            Some(port) => format!("{host_name}:{port}"),
            None => host_name.to_owned(),
        };
        Ok(Self {
            endpoint: cfg.endpoint.trim_end_matches('/').into(),
            host,
            secret_id: cfg.secret_id,
            secret_key: cfg.secret_key,
        })
    }

    #[allow(deprecated)]
    fn sign(&self, method_lower: &str, uri_path: &str, now: i64, ttl: i64) -> (String, String) {
        let key_time = format!("{};{}", now - 60, now + ttl.max(60));
        let hk = hmac::Key::new(
            hmac::HMAC_SHA1_FOR_LEGACY_USE_ONLY,
            self.secret_key.as_bytes(),
        );
        let sign_key = hex_lower(hmac::sign(&hk, key_time.as_bytes()).as_ref());
        let host_encoded = cos_url_encode(&self.host.to_ascii_lowercase());
        let http_string = format!("{method_lower}\n{uri_path}\n\nhost={host_encoded}\n");
        let sha1_http = hex_lower(
            ring::digest::digest(
                &ring::digest::SHA1_FOR_LEGACY_USE_ONLY,
                http_string.as_bytes(),
            )
            .as_ref(),
        );
        let string_to_sign = format!("sha1\n{key_time}\n{sha1_http}\n");
        let sk = hmac::Key::new(hmac::HMAC_SHA1_FOR_LEGACY_USE_ONLY, sign_key.as_bytes());
        let signature = hex_lower(hmac::sign(&sk, string_to_sign.as_bytes()).as_ref());
        (key_time, signature)
    }

    fn auth_header(&self, method_lower: &str, uri_path: &str, now: i64, ttl: i64) -> String {
        let (key_time, sig) = self.sign(method_lower, uri_path, now, ttl);
        format!(
            "q-sign-algorithm=sha1&q-ak={}&q-sign-time={key_time}&q-key-time={key_time}&q-header-list=host&q-url-param-list=&q-signature={sig}",
            cos_url_encode(&self.secret_id)
        )
    }

    fn presigned_get_url(&self, uri_path: &str, now: i64, ttl: i64) -> String {
        let (key_time, sig) = self.sign("get", uri_path, now, ttl);
        format!(
            "{}{uri_path}?q-sign-algorithm=sha1&q-ak={}&q-sign-time={key_time}&q-key-time={key_time}&q-header-list=host&q-url-param-list=&q-signature={sig}",
            self.endpoint,
            cos_url_encode(&self.secret_id)
        )
    }
}

fn valid_pg_role(role: &str) -> bool {
    let mut bytes = role.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    role.len() <= 63
        && !matches!(
            role,
            "postgres" | "root" | "rds_superuser" | "supabase_admin"
        )
        && (first.is_ascii_lowercase() || first == b'_')
        && bytes.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
}

fn normalize_wechat_url(raw: &str) -> Result<String> {
    let mut url = crate::network::endpoint(raw)?;
    if url.scheme() != "https" && !crate::network::local_host(&url) {
        return Err(Error::bad(
            "WeChat login endpoint must use HTTPS unless loopback",
        ));
    }
    if url.path() == "/" {
        url.set_path("/sns/jscode2session");
    }
    Ok(url.to_string())
}

pub fn parse_pg_config(raw: &str) -> Result<PgConfig> {
    if let Ok(cfg) = raw.parse::<PgConfig>() {
        return Ok(cfg);
    }
    // Recover cleanly when a raw base64 password in postgres://user:pa/ss@host/db contains '/' or '@'.
    for scheme in ["postgres://", "postgresql://"] {
        if let Some(rest) = raw.strip_prefix(scheme)
            && let Some((userinfo, host_and_db)) = rest.rsplit_once('@')
            && let Some((user, password)) = userinfo.split_once(':')
            && !user.is_empty()
            && user
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.'))
        {
            let sanitized = format!("{scheme}{user}@{host_and_db}");
            if let Ok(mut cfg) = sanitized.parse::<PgConfig>() {
                cfg.password(password);
                return Ok(cfg);
            }
        }
    }
    Err(Error::bad("Invalid DATABASE_URL"))
}

#[derive(Clone, Copy)]
enum PgRpc {
    Journal,
    FamilyAgent,
    PlatformAdmin,
}

impl PgRpc {
    fn sql(self) -> &'static str {
        match self {
            Self::Journal => "SELECT public.anxinya_rpc($1::text::jsonb)::text",
            Self::FamilyAgent => "SELECT public.anxinya_family_agent_rpc($1::text::jsonb)::text",
            Self::PlatformAdmin => {
                "SELECT public.anxinya_platform_admin_rpc($1::text::jsonb)::text"
            }
        }
    }
}

pub struct SelfHost {
    pg_config: PgConfig,
    pg_password: Option<String>,
    set_role_sql: String,
    pool: AsyncMutex<Vec<PgClient>>,
    permits: Semaphore,
    pub publishable_key: String,
    jwt_secret: String,
    jwt_key: hmac::Key,
    media_dir: PathBuf,
    public_base_url: String,
    wechat_appid: String,
    wechat_secret: String,
    wechat_api_url: String,
    allow_anon_rpc: bool,
    cos: Option<CosStorage>,
    used_provider_tokens: Mutex<HashMap<String, i64>>,
    family_code_limiter: SlidingRateLimiter,
    wechat_auth_limiter: SlidingRateLimiter,
}

impl SelfHost {
    pub fn from_env(admin_password: &str) -> Result<Self> {
        Self::new(SelfHostConfig::from_env()?.validated(admin_password)?)
    }

    pub fn new(cfg: SelfHostConfig) -> Result<Self> {
        let mut pg_config = parse_pg_config(&cfg.database_url)?;
        if pg_config.get_password().is_none()
            && let Ok(pw) = std::env::var("POSTGRES_PASSWORD")
            && !pw.is_empty()
        {
            pg_config.password(&pw);
        }
        pg_config.connect_timeout(Duration::from_secs(10));
        let pg_password = pg_config
            .get_password()
            .and_then(|b| std::str::from_utf8(b).ok())
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);

        if let Ok(meta) = fs::symlink_metadata(&cfg.media_dir)
            && meta.file_type().is_symlink()
        {
            return Err(Error::bad("SPROUT_MEDIA_DIR must not be a symlink"));
        }
        private_dir(&cfg.media_dir)?;
        let media_dir = fs::canonicalize(&cfg.media_dir)?;

        let cos = cfg.cos.map(CosStorage::new).transpose()?;
        let jwt_key = hmac::Key::new(hmac::HMAC_SHA256, cfg.jwt_secret.as_bytes());
        Ok(Self {
            pg_config,
            pg_password,
            set_role_sql: format!("SET LOCAL ROLE {}", cfg.app_role),
            pool: AsyncMutex::new(Vec::with_capacity(POOL_SIZE)),
            permits: Semaphore::new(POOL_SIZE),
            publishable_key: cfg.publishable_key,
            jwt_secret: cfg.jwt_secret,
            jwt_key,
            media_dir,
            public_base_url: cfg.public_base_url,
            wechat_appid: cfg.wechat_appid,
            wechat_secret: cfg.wechat_secret,
            wechat_api_url: cfg.wechat_api_url,
            allow_anon_rpc: cfg.allow_anon_rpc,
            cos,
            used_provider_tokens: Mutex::new(HashMap::new()),
            family_code_limiter: SlidingRateLimiter::new(
                FAMILY_CODE_RATE_WINDOW_SECS,
                FAMILY_CODE_MAX_ATTEMPTS,
            ),
            wechat_auth_limiter: SlidingRateLimiter::new(
                WECHAT_AUTH_RATE_WINDOW_SECS,
                WECHAT_AUTH_MAX_ATTEMPTS,
            ),
        })
    }

    pub(crate) fn extend_secrets(&self, keys: &mut Vec<String>) {
        keys.push(self.jwt_secret.clone());
        if !self.wechat_secret.is_empty() {
            keys.push(self.wechat_secret.clone());
        }
        if let Some(pw) = &self.pg_password {
            keys.push(pw.clone());
        }
        if let Some(cos) = &self.cos {
            keys.push(cos.secret_id.clone());
            keys.push(cos.secret_key.clone());
        }
    }

    async fn connect(&self) -> Result<PgClient> {
        let (client, conn) = self
            .pg_config
            .connect(NoTls)
            .await
            .map_err(|_| Error::upstream("PostgreSQL connection unavailable"))?;
        tokio::spawn(async move {
            let _ = conn.await;
        });
        Ok(client)
    }

    async fn acquire(&self) -> Result<(PgClient, bool)> {
        let mut idle = self.pool.lock().await;
        while let Some(client) = idle.pop() {
            if !client.is_closed() {
                return Ok((client, true));
            }
        }
        drop(idle);
        Ok((self.connect().await?, false))
    }

    async fn release(&self, client: PgClient) {
        if client.is_closed() {
            return;
        }
        let mut idle = self.pool.lock().await;
        if idle.len() < POOL_SIZE {
            idle.push(client);
        }
    }

    async fn exec_rpc(&self, rpc: PgRpc, claims: &Value, payload: &Value) -> Result<Value> {
        let _permit = self
            .permits
            .acquire()
            .await
            .map_err(|_| Error::upstream("Database pool closed"))?;
        let claims_json = serde_json::to_string(claims)?;
        let payload_json = serde_json::to_string(payload)?;

        let (mut client, reused) = self.acquire().await?;
        let raw = match run_rpc_tx(
            &mut client,
            &self.set_role_sql,
            rpc,
            &claims_json,
            &payload_json,
        )
        .await
        {
            Ok(raw) => raw,
            Err(_) if reused && client.is_closed() => {
                client = self.connect().await?;
                run_rpc_tx(
                    &mut client,
                    &self.set_role_sql,
                    rpc,
                    &claims_json,
                    &payload_json,
                )
                .await
                .map_err(map_pg_err)?
            }
            Err(e) => return Err(map_pg_err(e)),
        };
        self.release(client).await;

        let value: Value = serde_json::from_str(&raw)
            .map_err(|_| Error::upstream("Invalid JSON returned by PostgreSQL RPC"))?;
        if !value.is_object() {
            return Err(Error::upstream("Invalid PostgreSQL RPC response"));
        }
        Ok(value)
    }

    pub async fn journal_rpc(&self, claims: &Value, payload: &Value) -> Result<Value> {
        self.exec_rpc(PgRpc::Journal, claims, payload).await
    }

    pub async fn platform_rpc(&self, payload: Value) -> Result<Value> {
        let claims = json!({"role": "service_role", "sub": "__service_role__"});
        let v = self
            .exec_rpc(PgRpc::PlatformAdmin, &claims, &payload)
            .await?;
        map_rpc_error(v)
    }

    pub async fn family_admin_rpc(&self, payload: Value) -> Result<Value> {
        let claims = json!({"role": "service_role", "sub": "__service_role__"});
        let v = self.exec_rpc(PgRpc::FamilyAgent, &claims, &payload).await?;
        map_rpc_error(v)
    }

    pub async fn family_caller_rpc(&self, bearer: &str, payload: Value) -> Result<Value> {
        let now = chrono::Utc::now().timestamp();
        let jwt = self.verify_access_jwt(bearer, now)?;
        let sub = jwt["sub"].as_str().ok_or_else(Error::wechat)?;
        let claims = json!({
            "role": "authenticated",
            "sub": sub,
            "app_metadata": {"provider": "wx_micro_app"}
        });
        let v = self.exec_rpc(PgRpc::FamilyAgent, &claims, &payload).await?;
        map_rpc_error(v)
    }

    pub async fn verify_family_member(&self, bearer: &str, code: &str) -> Result<()> {
        let now = chrono::Utc::now().timestamp();
        let jwt = self.verify_access_jwt(bearer, now)?;
        let sub = jwt["sub"].as_str().ok_or_else(Error::wechat)?;
        let claims = json!({
            "role": "authenticated",
            "sub": sub,
            "app_metadata": {"provider": "wx_micro_app"}
        });
        let v = self
            .journal_rpc(
                &claims,
                &json!({
                    "action": "getFamilyState",
                    "familyCode": code,
                }),
            )
            .await?;
        if let Some(error) = v.get("error") {
            return Err(match error["code"].as_str() {
                Some("UNAUTHENTICATED" | "WECHAT_AUTH_REQUIRED") => Error::wechat(),
                _ => Error::forbidden(),
            });
        }
        Ok(())
    }

    pub fn sign_jwt(&self, claims: &Value) -> Result<String> {
        let header = B64.encode(br#"{"alg":"HS256","typ":"JWT"}"#);
        let payload = B64.encode(serde_json::to_vec(claims)?);
        let signing_input = format!("{header}.{payload}");
        let sig = B64.encode(hmac::sign(&self.jwt_key, signing_input.as_bytes()));
        Ok(format!("{signing_input}.{sig}"))
    }

    pub fn verify_jwt(&self, token: &str, expected_use: &str, now: i64) -> Result<Value> {
        if token.is_empty() || token.len() > 4096 {
            return Err(Error::wechat());
        }
        let mut parts = token.split('.');
        let (Some(header_b64), Some(payload_b64), Some(sig_b64), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Err(Error::wechat());
        };
        let Ok(sig) = B64.decode(sig_b64) else {
            return Err(Error::wechat());
        };
        let signing_input = format!("{header_b64}.{payload_b64}");
        let expected = hmac::sign(&self.jwt_key, signing_input.as_bytes());
        if !bool::from(expected.as_ref().ct_eq(&sig)) {
            return Err(Error::wechat());
        }
        let header: Value = B64
            .decode(header_b64)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .ok_or_else(Error::wechat)?;
        if header["alg"] != "HS256" || header["typ"] != "JWT" {
            return Err(Error::wechat());
        }
        let claims: Value = B64
            .decode(payload_b64)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .ok_or_else(Error::wechat)?;
        if claims["iss"] != "sprout-selfhost"
            || claims["token_use"] != expected_use
            || !claims["exp"].as_i64().is_some_and(|exp| exp > now)
        {
            return Err(Error::wechat());
        }
        let Some(sub) = claims["sub"].as_str() else {
            return Err(Error::wechat());
        };
        if !valid_openid(sub) {
            return Err(Error::wechat());
        }
        if expected_use == "access" && claims["role"] != "authenticated" {
            return Err(Error::wechat());
        }
        Ok(claims)
    }

    pub fn verify_access_jwt(&self, token: &str, now: i64) -> Result<Value> {
        if constant_match(token, &self.publishable_key) {
            return Err(Error::wechat());
        }
        self.verify_jwt(token, "access", now)
    }

    pub fn issue_session_tokens(&self, openid: &str, now: i64) -> Result<Value> {
        if !valid_openid(openid) {
            return Err(Error::wechat());
        }
        let access_token = self.sign_jwt(&json!({
            "iss": "sprout-selfhost",
            "token_use": "access",
            "role": "authenticated",
            "sub": openid,
            "app_metadata": {"provider": "wx_micro_app"},
            "iat": now,
            "exp": now + ACCESS_TTL_SECS,
            "jti": random_id()?,
        }))?;
        let refresh_token = self.sign_jwt(&json!({
            "iss": "sprout-selfhost",
            "token_use": "refresh",
            "sub": openid,
            "iat": now,
            "exp": now + REFRESH_TTL_SECS,
            "jti": random_id()?,
        }))?;
        Ok(json!({
            "token_type": "Bearer",
            "access_token": access_token,
            "refresh_token": refresh_token,
            "expires_in": ACCESS_TTL_SECS,
            "sub": openid,
        }))
    }

    fn sign_media(&self, bucket: &str, code: &str, name: &str, exp: i64) -> String {
        let msg = format!("sprout-media-v1\0{bucket}\0{code}/{name}\0{exp}");
        B64.encode(hmac::sign(&self.jwt_key, msg.as_bytes()))
    }

    fn verify_media_sig(
        &self,
        bucket: &str,
        code: &str,
        name: &str,
        exp: i64,
        sig_b64: &str,
        now: i64,
    ) -> bool {
        if exp <= now || sig_b64.is_empty() || sig_b64.len() > 128 {
            return false;
        }
        let Ok(supplied) = B64.decode(sig_b64) else {
            return false;
        };
        let msg = format!("sprout-media-v1\0{bucket}\0{code}/{name}\0{exp}");
        let expected = hmac::sign(&self.jwt_key, msg.as_bytes());
        bool::from(expected.as_ref().ct_eq(&supplied))
    }

    fn validate_object_target(
        &self,
        bucket: &str,
        code: &str,
        name: &str,
    ) -> Result<(PathBuf, PathBuf)> {
        if bucket != "anxinya" || !valid_family_code(code) || !valid_media_name(name) {
            return Err(Error::bad("Invalid storage path"));
        }
        let family_dir = self.media_dir.join(code);
        let file_path = family_dir.join(name);
        reject_symlink_or_unexpected(&family_dir, true)?;
        reject_symlink_or_unexpected(&file_path, false)?;
        Ok((family_dir, file_path))
    }

    fn resolve_origin(&self, uri: &Uri, headers: &HeaderMap) -> String {
        if !self.public_base_url.is_empty() {
            return self.public_base_url.clone();
        }
        let scheme = headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .map(str::trim)
            .filter(|s| s.eq_ignore_ascii_case("https") || s.eq_ignore_ascii_case("http"))
            .or_else(|| uri.scheme_str())
            .unwrap_or("http")
            .to_ascii_lowercase();
        let host = headers
            .get("x-forwarded-host")
            .or_else(|| headers.get(header::HOST))
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .map(str::trim)
            .or_else(|| uri.authority().map(|a| a.as_str()))
            .filter(|h| valid_host_header(h));
        match host {
            Some(h) => format!("{scheme}://{h}"),
            None => String::new(),
        }
    }
}

fn reject_symlink_or_unexpected(path: &Path, expect_dir: bool) -> Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            let ft = meta.file_type();
            if ft.is_symlink() || (expect_dir && !ft.is_dir()) || (!expect_dir && !ft.is_file()) {
                return Err(Error::bad("Invalid storage path"));
            }
            Ok(())
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

fn valid_host_header(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 255
        && host
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b':' | b'[' | b']'))
}

fn valid_openid(sub: &str) -> bool {
    let trimmed = sub.trim();
    !trimmed.is_empty()
        && trimmed == sub
        && sub.len() <= 128
        && !matches!(sub, "anon" | "__admin__" | "__service_role__")
        && !sub.starts_with("tcb_")
        && sub.chars().all(|c| !c.is_control())
}

pub fn valid_family_code(code: &str) -> bool {
    code.len() == 8
        && code
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
        && code.bytes().any(|c| c.is_ascii_uppercase())
        && code.bytes().any(|c| c.is_ascii_digit())
}

pub fn valid_media_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("anxinya-") else {
        return false;
    };
    let Some((stem, ext)) = rest.split_once('.') else {
        return false;
    };
    !stem.is_empty()
        && !ext.is_empty()
        && ext.len() <= 10
        && name.len() <= 128
        && stem.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        && ext.bytes().all(|c| c.is_ascii_alphanumeric())
}

fn valid_provider_code(code: &str) -> bool {
    !code.is_empty()
        && code.len() <= 256
        && code
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
}

fn mime_for_name(name: &str) -> &'static str {
    let ext = name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "mp3" => "audio/mpeg",
        "m4a" | "mp4" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

async fn run_rpc_tx(
    client: &mut PgClient,
    set_role_sql: &str,
    rpc: PgRpc,
    claims_json: &str,
    payload_json: &str,
) -> std::result::Result<String, tokio_postgres::Error> {
    let tx = client.transaction().await?;
    tx.batch_execute(set_role_sql).await?;
    tx.query_one(
        "SELECT set_config('request.jwt.claims', $1, true)",
        &[&claims_json],
    )
    .await?;
    let row = tx.query_one(rpc.sql(), &[&payload_json]).await?;
    let raw: String = row.try_get(0)?;
    tx.commit().await?;
    Ok(raw)
}

fn map_pg_err(err: tokio_postgres::Error) -> Error {
    if let Some(db) = err.as_db_error() {
        let msg = db.message();
        if msg.contains("AI_NOT_ENABLED") {
            return Error::ai_not_enabled();
        }
        if msg.contains("FAMILY_NOT_FOUND") {
            return Error::missing("FAMILY_NOT_FOUND");
        }
        if msg.contains("ADMIN_FORBIDDEN") {
            return Error::forbidden();
        }
    }
    Error::upstream("PostgreSQL RPC unavailable")
}

fn map_rpc_error(v: Value) -> Result<Value> {
    if let Some(error) = v.get("error") {
        return Err(match error["code"].as_str() {
            Some("WECHAT_AUTH_REQUIRED") => Error::wechat(),
            Some("FAMILY_FORBIDDEN") => Error::forbidden(),
            Some("AI_NOT_ENABLED") => Error::ai_not_enabled(),
            Some("FAMILY_NOT_FOUND") => Error::missing("FAMILY_NOT_FOUND"),
            Some("WRITE_CONFLICT") => Error::conflict("Concurrent change; reload and retry"),
            Some("HASH_MISMATCH" | "INVALID_LEDGER") => {
                Error::conflict("Revision cannot be rolled back")
            }
            Some("INVALID_FAMILY") => Error::bad("INVALID_FAMILY"),
            _ => Error::bad("PostgreSQL rejected the operation"),
        });
    }
    Ok(v)
}

fn bearer_header(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .filter(|s| !s.is_empty())
}

fn require_publishable<'a>(app: &'a App, headers: &HeaderMap) -> Result<&'a SelfHost> {
    let sh = app
        .selfhost()
        .ok_or_else(|| Error::missing("NOT_SELFHOSTED"))?;
    let supplied = bearer_header(headers).ok_or_else(Error::wechat)?;
    if !constant_match(supplied, &sh.publishable_key) {
        return Err(Error::wechat());
    }
    Ok(sh)
}

async fn wechat_session(app: &App, sh: &SelfHost, headers: &HeaderMap, v: &Value) -> Result<Value> {
    let now_check = chrono::Utc::now().timestamp();
    let auth_ip = format!("ip:{}", client_ip_key(headers));
    if !sh.wechat_auth_limiter.allow(&auth_ip, now_check) {
        return Err(Error::too_many("登录请求过于频繁，请稍后再试"));
    }
    let code = field(v, "provider_code")?;
    if !valid_provider_code(code) {
        return Err(Error::bad("Invalid provider_code"));
    }
    if let Some(provider_id) = v["provider_id"].as_str().map(str::trim)
        && !provider_id.is_empty()
        && !sh.wechat_appid.is_empty()
        && provider_id != sh.wechat_appid
    {
        return Err(Error::bad("Mismatched WeChat AppID"));
    }
    if sh.wechat_appid.is_empty() || sh.wechat_secret.is_empty() {
        return Err(Error(
            StatusCode::SERVICE_UNAVAILABLE,
            "WeChat login credentials are not configured".into(),
        ));
    }

    let res = app
        .http
        .get(&sh.wechat_api_url)
        .timeout(Duration::from_secs(10))
        .query(&[
            ("appid", sh.wechat_appid.as_str()),
            ("secret", sh.wechat_secret.as_str()),
            ("js_code", code),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await?;
    if !res.status().is_success() {
        return Err(Error::upstream("WeChat jscode2session unavailable"));
    }
    let bytes = res.bytes().await?;
    let wx: Value = serde_json::from_slice(&bytes)
        .map_err(|_| Error::upstream("Invalid WeChat jscode2session response"))?;
    if wx["errcode"].as_i64().unwrap_or(0) != 0 {
        return Err(Error::wechat());
    }
    let openid = wx["openid"].as_str().unwrap_or("").trim();
    if !valid_openid(openid) {
        return Err(Error::wechat());
    }

    Ok(wx)
}

pub async fn auth_provider_token(
    State(app): State<App>,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let sh = require_publishable(&app, &headers)?;
    let wx = wechat_session(&app, sh, &headers, &v).await?;
    let openid = wx["openid"].as_str().ok_or_else(Error::wechat)?.trim();
    let now = chrono::Utc::now().timestamp();
    let provider_token = sh.sign_jwt(&json!({
        "iss": "sprout-selfhost",
        "token_use": "provider_token",
        "sub": openid,
        "iat": now,
        "exp": now + PROVIDER_TICKET_TTL_SECS,
        "jti": random_id()?,
    }))?;
    Ok(Json(json!({
        "provider_token": provider_token,
        "provider_profile": {"sub": openid},
    })))
}

pub async fn auth_signin_with_provider(
    State(app): State<App>,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let sh = require_publishable(&app, &headers)?;
    let ticket = field(&v, "provider_token")?;
    let now = chrono::Utc::now().timestamp();
    let auth_ip = format!("ip:{}", client_ip_key(&headers));
    if !sh.wechat_auth_limiter.allow(&auth_ip, now) {
        return Err(Error::too_many("登录请求过于频繁，请稍后再试"));
    }
    let claims = sh.verify_jwt(ticket, "provider_token", now)?;
    let jti = claims["jti"].as_str().ok_or_else(Error::wechat)?;
    let exp = claims["exp"].as_i64().ok_or_else(Error::wechat)?;
    {
        let mut used = sh
            .used_provider_tokens
            .lock()
            .map_err(|_| Error::wechat())?;
        used.retain(|_, &mut e| e > now);
        if used.len() >= 10_000 || used.contains_key(jti) {
            return Err(Error::wechat());
        }
        used.insert(jti.to_owned(), exp);
    }
    let openid = claims["sub"].as_str().ok_or_else(Error::wechat)?;
    Ok(Json(sh.issue_session_tokens(openid, now)?))
}

pub async fn auth_refresh_token(
    State(app): State<App>,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let sh = require_publishable(&app, &headers)?;
    if field(&v, "grant_type")? != "refresh_token" {
        return Err(Error::bad("Unsupported grant_type"));
    }
    let refresh_token = field(&v, "refresh_token")?;
    let now = chrono::Utc::now().timestamp();
    let claims = sh.verify_jwt(refresh_token, "refresh", now)?;
    let openid = claims["sub"].as_str().ok_or_else(Error::wechat)?;
    Ok(Json(sh.issue_session_tokens(openid, now)?))
}

pub async fn rdb_anxinya_rpc(
    State(app): State<App>,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let sh = app
        .selfhost()
        .ok_or_else(|| Error::missing("NOT_SELFHOSTED"))?;
    let token = bearer_header(&headers).ok_or_else(Error::wechat)?;
    let payload = v
        .get("payload")
        .filter(|p| p.is_object())
        .ok_or_else(|| Error::bad("Expected object payload"))?;

    let now = chrono::Utc::now().timestamp();
    let (claims, subject_key) = if constant_match(token, &sh.publishable_key) {
        if !sh.allow_anon_rpc {
            return Err(Error::wechat());
        }
        let ctok = payload["clientToken"]
            .as_str()
            .unwrap_or("")
            .trim()
            .chars()
            .take(64)
            .collect::<String>();
        (json!({"role": "anon"}), format!("anon:{ctok}"))
    } else {
        let jwt = sh.verify_access_jwt(token, now)?;
        let sub = jwt["sub"].as_str().ok_or_else(Error::wechat)?;
        (
            json!({
                "role": "authenticated",
                "sub": sub,
                "app_metadata": {"provider": "wx_micro_app"}
            }),
            format!("sub:{sub}"),
        )
    };

    if payload["action"] == "readWeRun" {
        let subject = claims["sub"].as_str().ok_or_else(Error::wechat)?;
        sh.verify_family_member(token, field(payload, "familyCode")?)
            .await?;
        let session = wechat_session(&app, sh, &headers, payload).await?;
        let steps = crate::werun::read(&session, subject, &sh.wechat_appid, payload, now)?;
        return Ok(Json(json!({"steps":steps})));
    }

    if matches!(
        payload["action"].as_str(),
        Some("previewFamily" | "joinFamily")
    ) {
        let ip_key = format!("ip:{}", client_ip_key(&headers));
        if !sh.family_code_limiter.allow(&ip_key, now)
            || !sh.family_code_limiter.allow(&subject_key, now)
        {
            return Ok(Json(json!({
                "error": {
                    "code": "RATE_LIMITED",
                    "message": "尝试过于频繁，请稍后再试"
                }
            })));
        }
    }

    let result = sh.journal_rpc(&claims, payload).await?;
    if result["error"]["code"] == "FAMILY_FORBIDDEN" {
        return Err(Error::forbidden());
    }
    Ok(Json(result))
}

pub async fn storage_upload(
    State(app): State<App>,
    AxumPath((bucket, code, name)): AxumPath<(String, String, String)>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>> {
    let sh = app
        .selfhost()
        .ok_or_else(|| Error::missing("NOT_SELFHOSTED"))?;
    let (family_dir, file_path) = sh.validate_object_target(&bucket, &code, &name)?;
    if body.is_empty() || body.len() > MAX_MEDIA_BYTES {
        return Err(Error::bad("Invalid media payload"));
    }
    let jwt = bearer_header(&headers).ok_or_else(Error::wechat)?;
    sh.verify_family_member(jwt, &code).await?;

    if let Some(cos) = &sh.cos {
        let uri_path = format!("/{bucket}/{code}/{name}");
        let now = chrono::Utc::now().timestamp();
        let auth = cos.auth_header("put", &uri_path, now, 600);
        let res = app
            .http
            .put(format!("{}{uri_path}", cos.endpoint))
            .header(header::CONTENT_TYPE, mime_for_name(&name))
            .header(header::CACHE_CONTROL, "private, max-age=31536000")
            .header(header::AUTHORIZATION, auth)
            .timeout(Duration::from_secs(30))
            .body(body)
            .send()
            .await?;
        if !res.status().is_success() {
            return Err(Error::upstream("COS object upload failed"));
        }
        return Ok(Json(json!({
            "bucket": bucket,
            "key": format!("{code}/{name}"),
        })));
    }

    reject_symlink_or_unexpected(&family_dir, true)?;
    private_dir(&family_dir)?;
    let canonical_family = fs::canonicalize(&family_dir)?;
    if canonical_family.parent() != Some(sh.media_dir.as_path()) {
        return Err(Error::bad("Invalid storage path"));
    }
    reject_symlink_or_unexpected(&file_path, false)?;
    atomic_write(&file_path, &body)?;
    Ok(Json(json!({
        "bucket": bucket,
        "key": format!("{code}/{name}"),
    })))
}

pub async fn storage_sign(
    State(app): State<App>,
    AxumPath(bucket): AxumPath<String>,
    uri: Uri,
    headers: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let sh = app
        .selfhost()
        .ok_or_else(|| Error::missing("NOT_SELFHOSTED"))?;
    if bucket != "anxinya" {
        return Err(Error::bad("Invalid storage bucket"));
    }
    let raw_paths = v["paths"]
        .as_array()
        .ok_or_else(|| Error::bad("Expected paths array"))?;
    if raw_paths.len() > 100 {
        return Err(Error::bad("Too many paths in sign request"));
    }
    let mut parsed_paths = Vec::with_capacity(raw_paths.len());
    let mut codes = BTreeSet::new();
    for item in raw_paths {
        let raw = item
            .as_str()
            .ok_or_else(|| Error::bad("Invalid storage path"))?;
        let Some((code, name)) = raw.split_once('/') else {
            return Err(Error::bad("Invalid storage path"));
        };
        sh.validate_object_target(&bucket, code, name)?;
        codes.insert(code.to_owned());
        parsed_paths.push((code.to_owned(), name.to_owned()));
    }

    let jwt = bearer_header(&headers).ok_or_else(Error::wechat)?;
    let now = chrono::Utc::now().timestamp();
    sh.verify_access_jwt(jwt, now)?;
    for code in &codes {
        sh.verify_family_member(jwt, code).await?;
    }

    let ttl = v["expiresIn"]
        .as_i64()
        .unwrap_or(DEFAULT_MEDIA_TTL_SECS)
        .clamp(60, 86400);

    if let Some(cos) = &sh.cos {
        let mut signed = Vec::with_capacity(parsed_paths.len());
        for (code, name) in parsed_paths {
            let uri_path = format!("/{bucket}/{code}/{name}");
            let head_auth = cos.auth_header("head", &uri_path, now, 300);
            let head = app
                .http
                .head(format!("{}{uri_path}", cos.endpoint))
                .header(header::AUTHORIZATION, head_auth)
                .timeout(Duration::from_secs(5))
                .send()
                .await;
            if let Ok(r) = head
                && r.status() == StatusCode::NOT_FOUND
            {
                signed.push(json!({
                    "signedURL": Value::Null,
                    "fullSignedURL": Value::Null,
                    "error": "OBJECT_NOT_FOUND",
                }));
                continue;
            }
            let full = cos.presigned_get_url(&uri_path, now, ttl);
            signed.push(json!({
                "signedURL": full,
                "fullSignedURL": full,
            }));
        }
        return Ok(Json(json!(signed)));
    }

    let exp = now + ttl;
    let origin = sh.resolve_origin(&uri, &headers);
    let signed: Vec<Value> = parsed_paths
        .into_iter()
        .map(|(code, name)| {
            let sig = sh.sign_media(&bucket, &code, &name, exp);
            let rel = format!("/v1/storages/signed/{bucket}/{code}/{name}?exp={exp}&sig={sig}");
            let full = if origin.is_empty() {
                rel.clone()
            } else {
                format!("{origin}{rel}")
            };
            json!({
                "signedURL": rel,
                "fullSignedURL": full,
            })
        })
        .collect();
    Ok(Json(json!(signed)))
}

#[derive(Deserialize)]
pub struct SignedQuery {
    exp: Option<i64>,
    sig: Option<String>,
}

pub async fn storage_signed_get(
    State(app): State<App>,
    AxumPath((bucket, code, name)): AxumPath<(String, String, String)>,
    Query(q): Query<SignedQuery>,
) -> Result<Response> {
    let sh = app
        .selfhost()
        .ok_or_else(|| Error::missing("NOT_SELFHOSTED"))?;
    let (family_dir, file_path) = sh.validate_object_target(&bucket, &code, &name)?;
    let (Some(exp), Some(sig)) = (q.exp, q.sig.as_deref()) else {
        return Err(Error::forbidden());
    };
    let now = chrono::Utc::now().timestamp();
    if !sh.verify_media_sig(&bucket, &code, &name, exp, sig, now) {
        return Err(Error::forbidden());
    }

    let meta = match fs::symlink_metadata(&file_path) {
        Ok(m) => m,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Err(Error::missing("OBJECT_NOT_FOUND"));
        }
        Err(e) => return Err(e.into()),
    };
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(Error::bad("Invalid storage path"));
    }
    let canonical_family = match fs::canonicalize(&family_dir) {
        Ok(p) => p,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Err(Error::missing("OBJECT_NOT_FOUND"));
        }
        Err(e) => return Err(e.into()),
    };
    let canonical_file = fs::canonicalize(&file_path)?;
    if canonical_family.parent() != Some(sh.media_dir.as_path())
        || canonical_file.parent() != Some(canonical_family.as_path())
    {
        return Err(Error::bad("Invalid storage path"));
    }

    let bytes = tokio::fs::read(&canonical_file).await?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                HeaderValue::from_static(mime_for_name(&name)),
            ),
            (
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, max-age=3600"),
            ),
        ],
        bytes,
    )
        .into_response())
}

pub async fn storage_invalid_path() -> Result<Response> {
    Err(Error::bad("Invalid storage path"))
}

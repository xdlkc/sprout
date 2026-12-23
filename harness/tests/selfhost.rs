#[path = "support/pg_wire.rs"]
mod pg_wire;
#[allow(dead_code)]
#[path = "support/vendor_tls.rs"]
mod vendor_tls;

use anxinya_harness::{
    App, providers,
    security::Security,
    selfhost::{SelfHost, SelfHostConfig},
    server,
    store::StoreBackend,
};
use axum::{
    Json, Router,
    body::{Body, to_bytes},
    extract::{Query, State},
    http::{HeaderMap, Request, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{any, get},
};
use pg_wire::PgWireServer;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tempfile::TempDir;
use tower::ServiceExt;

const PUB_KEY: &str = "sprout_pub_test_client_key_01";
const JWT_SECRET: &str = "sprout-test-jwt-secret-at-least-32-bytes-long!!";
const ADMIN_PASS: &str = "sprout-test-admin-password";
const MASTER_KEY: &str = "sprout-test-master-encryption-key";
const WX_APPID: &str = "wx0000000000000009";
const WX_SECRET: &str = "test-wechat-app-secret";

#[derive(Clone, Default)]
struct WxMock {
    codes: Arc<Mutex<HashMap<String, String>>>,
    calls: Arc<Mutex<Vec<HashMap<String, String>>>>,
}

impl WxMock {
    async fn start() -> (Self, String) {
        let mock = Self::default();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let router = Router::new()
            .route("/sns/jscode2session", get(wx_handler))
            .with_state(mock.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        (mock, url)
    }

    fn allow_code(&self, code: &str, openid: &str) {
        self.codes
            .lock()
            .unwrap()
            .insert(code.to_owned(), openid.to_owned());
    }
}

async fn wx_handler(
    State(wx): State<WxMock>,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    wx.calls.lock().unwrap().push(params.clone());
    if params.get("appid").map(String::as_str) != Some(WX_APPID)
        || params.get("secret").map(String::as_str) != Some(WX_SECRET)
        || params.get("grant_type").map(String::as_str) != Some("authorization_code")
    {
        return (
            [(header::CONTENT_TYPE, "text/plain")],
            r#"{"errcode":40013,"errmsg":"invalid appid"}"#,
        )
            .into_response();
    }
    let code = params.get("js_code").cloned().unwrap_or_default();
    if let Some(openid) = wx.codes.lock().unwrap().remove(&code) {
        (
            // Real api.weixin.qq.com often responds with text/plain for JSON payloads.
            [(header::CONTENT_TYPE, "text/plain")],
            json!({"openid": openid, "session_key": "AQEBAQEBAQEBAQEBAQEBAQ=="}).to_string(),
        )
            .into_response()
    } else {
        (
            [(header::CONTENT_TYPE, "text/plain")],
            r#"{"errcode":40029,"errmsg":"invalid code"}"#,
        )
            .into_response()
    }
}

struct Fixture {
    pg: PgWireServer,
    wx: WxMock,
    media_dir: TempDir,
    app: App,
}

impl Fixture {
    async fn start(public_base_url: &str, app_role: &str) -> Self {
        Self::start_opts(public_base_url, app_role, false, false).await
    }

    async fn start_opts(
        public_base_url: &str,
        app_role: &str,
        allow_anon_rpc: bool,
        admin_local_only: bool,
    ) -> Self {
        let pg = PgWireServer::start().await;
        let (wx, wx_url) = WxMock::start().await;
        let media_dir = TempDir::new().unwrap();
        let cfg = SelfHostConfig {
            database_url: pg.database_url.clone(),
            app_role: app_role.into(),
            publishable_key: PUB_KEY.into(),
            jwt_secret: JWT_SECRET.into(),
            media_dir: media_dir.path().to_path_buf(),
            public_base_url: public_base_url.into(),
            wechat_appid: WX_APPID.into(),
            wechat_secret: WX_SECRET.into(),
            wechat_api_url: wx_url,
            allow_anon_rpc,
            cos: None,
        }
        .validated(ADMIN_PASS)
        .unwrap();
        let app = App::with_security(
            StoreBackend::SelfHost(Box::new(SelfHost::new(cfg).unwrap())),
            Security::new(MASTER_KEY.into(), ADMIN_PASS.into())
                .with_admin_local_only(admin_local_only),
            vendor_tls::roots(),
        )
        .unwrap();
        Self {
            pg,
            wx,
            media_dir,
            app,
        }
    }

    async fn json_req(
        &self,
        method: &str,
        uri: &str,
        bearer: Option<&str>,
        extra_headers: &[(&str, &str)],
        body: Option<Value>,
    ) -> (StatusCode, HeaderMap, Value) {
        let mut req = Request::builder().method(method).uri(uri);
        if let Some(token) = bearer {
            req = req.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        for &(k, v) in extra_headers {
            req = req.header(k, v);
        }
        let payload = if let Some(v) = body {
            req = req.header(header::CONTENT_TYPE, "application/json");
            Body::from(v.to_string())
        } else {
            Body::empty()
        };
        let res = server::router(self.app.clone())
            .oneshot(req.body(payload).unwrap())
            .await
            .unwrap();
        let status = res.status();
        let headers = res.headers().clone();
        let raw = to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let parsed = serde_json::from_slice(&raw).unwrap_or_else(|_| json!({}));
        (status, headers, parsed)
    }

    async fn raw_req(
        &self,
        method: &str,
        uri: &str,
        bearer: Option<&str>,
        content_type: Option<&str>,
        body: Vec<u8>,
    ) -> (StatusCode, HeaderMap, Vec<u8>) {
        let mut req = Request::builder().method(method).uri(uri);
        if let Some(token) = bearer {
            req = req.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        if let Some(ct) = content_type {
            req = req.header(header::CONTENT_TYPE, ct);
        }
        let res = server::router(self.app.clone())
            .oneshot(req.body(Body::from(body)).unwrap())
            .await
            .unwrap();
        let status = res.status();
        let headers = res.headers().clone();
        let bytes = to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap()
            .to_vec();
        (status, headers, bytes)
    }

    async fn login_wechat(&self, wx_code: &str, openid: &str) -> Value {
        self.wx.allow_code(wx_code, openid);
        let (st, _, pt) = self
            .json_req(
                "POST",
                "/auth/v1/provider/token",
                Some(PUB_KEY),
                &[("x-device-id", "dev-1")],
                Some(json!({
                    "provider_id": WX_APPID,
                    "provider_code": wx_code,
                })),
            )
            .await;
        assert_eq!(st, StatusCode::OK, "{pt}");
        let (st, _, tokens) = self
            .json_req(
                "POST",
                "/auth/v1/signin/with/provider",
                Some(PUB_KEY),
                &[("x-device-id", "dev-1")],
                Some(json!({
                    "provider_token": pt["provider_token"],
                    "force_disable_sign_up": false,
                    "sync_profile": false,
                })),
            )
            .await;
        assert_eq!(st, StatusCode::OK, "{tokens}");
        tokens
    }
}

#[test]
fn selfhost_config_enforces_secret_separation_length_and_non_superuser_role() {
    let dir = TempDir::new().unwrap();
    let base = || SelfHostConfig {
        database_url: "postgres://postgres:pw@127.0.0.1:5432/sprout".into(),
        app_role: "anxinya_app".into(),
        publishable_key: PUB_KEY.into(),
        jwt_secret: JWT_SECRET.into(),
        media_dir: dir.path().to_path_buf(),
        public_base_url: "https://sprout.example.com/".into(),
        wechat_appid: WX_APPID.into(),
        wechat_secret: WX_SECRET.into(),
        wechat_api_url: "https://api.weixin.qq.com/sns/jscode2session".into(),
        allow_anon_rpc: false,
        cos: None,
    };

    assert!(base().validated(ADMIN_PASS).is_ok());

    let mut short_secret = base();
    short_secret.jwt_secret = "too-short-secret".into();
    assert!(short_secret.validated(ADMIN_PASS).is_err());

    let mut reused_pub = base();
    reused_pub.publishable_key = "same-32-byte-secret-value-across-both!!".into();
    reused_pub.jwt_secret = "same-32-byte-secret-value-across-both!!".into();
    assert!(reused_pub.validated(ADMIN_PASS).is_err());

    let mut reused_admin = base();
    reused_admin.jwt_secret = "admin-password-32-bytes-long-collision!!".into();
    assert!(
        reused_admin
            .validated("admin-password-32-bytes-long-collision!!")
            .is_err()
    );

    for bad_role in ["postgres", "root", "anxinya_app; DROP TABLE x", "UPPERCASE"] {
        let mut cfg = base();
        cfg.app_role = bad_role.into();
        assert!(cfg.validated(ADMIN_PASS).is_err(), "role {bad_role}");
    }

    // Both libpq key-value format and raw base64 passwords containing '/' or '+' parse cleanly
    let mut kv_cfg = base();
    kv_cfg.database_url = "host=127.0.0.1 port=5432 user=postgres dbname=sprout".into();
    assert!(kv_cfg.validated(ADMIN_PASS).is_ok());

    let mut b64_pw_cfg = base();
    b64_pw_cfg.database_url = "postgres://postgres:ab/cd+ef==@127.0.0.1:5432/sprout".into();
    let validated_b64 = b64_pw_cfg.validated(ADMIN_PASS).unwrap();
    let parsed = anxinya_harness::selfhost::parse_pg_config(&validated_b64.database_url).unwrap();
    assert_eq!(parsed.get_password(), Some(b"ab/cd+ef==".as_slice()));
}

#[tokio::test]
async fn wechat_auth_exchange_single_use_ticket_refresh_rotation_and_tamper_rejection() {
    let f = Fixture::start("https://sprout.example.com", "anxinya_app").await;

    // Wrong or missing publishable key -> 401
    let (st, _, _) = f
        .json_req(
            "POST",
            "/auth/v1/provider/token",
            Some("wrong-publishable-key"),
            &[],
            Some(json!({"provider_id": WX_APPID, "provider_code": "c1"})),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Mismatched Mini-Program AppID -> 400
    let (st, _, _) = f
        .json_req(
            "POST",
            "/auth/v1/provider/token",
            Some(PUB_KEY),
            &[],
            Some(json!({"provider_id": "wx1111111111111111", "provider_code": "c1"})),
        )
        .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    // Invalid WeChat js_code -> 401
    let (st, _, _) = f
        .json_req(
            "POST",
            "/auth/v1/provider/token",
            Some(PUB_KEY),
            &[],
            Some(json!({"provider_id": WX_APPID, "provider_code": "bad-code"})),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Valid WeChat login + single-use provider_token replay rejection
    f.wx.allow_code("wx-once", "oSprout_Caregiver_01");
    let (st, _, pt) = f
        .json_req(
            "POST",
            "/auth/v1/provider/token",
            Some(PUB_KEY),
            &[],
            Some(json!({"provider_id": WX_APPID, "provider_code": "wx-once"})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    let ticket = pt["provider_token"].as_str().unwrap();

    let (st, _, session1) = f
        .json_req(
            "POST",
            "/auth/v1/signin/with/provider",
            Some(PUB_KEY),
            &[],
            Some(json!({"provider_token": ticket, "force_disable_sign_up": false, "sync_profile": false})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(session1["sub"], "oSprout_Caregiver_01");
    assert_eq!(session1["expires_in"], 7200);

    // Replaying the same provider_token is rejected
    let (st, _, _) = f
        .json_req(
            "POST",
            "/auth/v1/signin/with/provider",
            Some(PUB_KEY),
            &[],
            Some(json!({"provider_token": ticket})),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Refresh token rotation succeeds; access token cannot be used as refresh token
    let access1 = session1["access_token"].as_str().unwrap();
    let refresh1 = session1["refresh_token"].as_str().unwrap();

    let (st, _, _) = f
        .json_req(
            "POST",
            "/auth/v1/token",
            Some(PUB_KEY),
            &[],
            Some(json!({"grant_type": "refresh_token", "refresh_token": access1})),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Tampered refresh token is rejected
    let tampered = format!("{refresh1}x");
    let (st, _, _) = f
        .json_req(
            "POST",
            "/auth/v1/token",
            Some(PUB_KEY),
            &[],
            Some(json!({"grant_type": "refresh_token", "refresh_token": tampered})),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    let (st, _, session2) = f
        .json_req(
            "POST",
            "/auth/v1/token",
            Some(PUB_KEY),
            &[],
            Some(json!({"client_id": "selfhost", "grant_type": "refresh_token", "refresh_token": refresh1})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(session2["sub"], "oSprout_Caregiver_01");
    assert_ne!(session2["access_token"], session1["access_token"]);
}

#[tokio::test]
async fn direct_postgres_enforces_local_role_jwt_claims_provisional_migration_and_cross_family_rls()
{
    // Default production configuration (`allow_anon_rpc = false`) rejects publishableKey on anxinya_rpc
    let strict = Fixture::start("https://sprout.example.com", "anxinya_app").await;
    let (st_anon, _, err_anon) = strict
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(PUB_KEY),
            &[],
            Some(json!({
                "payload": {
                    "action": "previewFamily",
                    "familyCode": "ALPHA001",
                    "clientToken": "ax_scripted_token_attempt_1234567890"
                }
            })),
        )
        .await;
    assert_eq!(st_anon, StatusCode::UNAUTHORIZED, "{err_anon}");
    assert_eq!(err_anon["error"], "WECHAT_AUTH_REQUIRED");
    assert!(strict.pg.transactions().is_empty());

    let f = Fixture::start_opts("https://sprout.example.com", "anxinya_app", true, false).await;
    let client_token = "ax_provisional_device_token_1234567890";

    // 1. Provisional anonymous device creates family ALPHA001 using publishableKey
    let (st, _, created) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(PUB_KEY),
            &[],
            Some(json!({
                "payload": {
                    "action": "createFamily",
                    "familyCode": "ALPHA001",
                    "clientToken": client_token,
                    "member": {"role": "妈妈", "nickname": "小禾"},
                    "snapshot": {"babies": [{"id": "b1", "name": "芽芽", "records": [], "days": {}}]}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK, "{created}");
    assert_eq!(created["activeFamilyCode"], "ALPHA001");
    assert!(created["openid"].as_str().unwrap().starts_with("tcb_"));

    // 2. Mother completes WeChat login; bootstrap migrates provisional tcb_ membership to WeChat openid
    let mother = f.login_wechat("code-mother", "oMother_OpenID_01").await;
    let mother_jwt = mother["access_token"].as_str().unwrap();

    let (st, _, boot) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(mother_jwt),
            &[],
            Some(json!({
                "payload": {
                    "action": "bootstrap",
                    "clientToken": client_token,
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK, "{boot}");
    assert_eq!(boot["openid"], "oMother_OpenID_01");
    assert_eq!(boot["activeFamilyCode"], "ALPHA001");
    assert_eq!(boot["member"]["nickname"], "小禾");

    // 3. Stranger creates BRAVO002 and cannot read or overwrite ALPHA001
    let stranger = f.login_wechat("code-stranger", "oStranger_OpenID_02").await;
    let stranger_jwt = stranger["access_token"].as_str().unwrap();
    let (st, _, _) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(stranger_jwt),
            &[],
            Some(json!({
                "payload": {
                    "action": "createFamily",
                    "familyCode": "BRAVO002",
                    "clientToken": "ax_stranger_device_token_1234567890",
                    "snapshot": {"babies": [{"id": "b2", "name": "果果", "records": [], "days": {}}]}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);

    let (st, _, denied) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(stranger_jwt),
            &[],
            Some(json!({
                "payload": {
                    "action": "getFamilyState",
                    "familyCode": "ALPHA001",
                    "clientToken": "ax_stranger_device_token_1234567890",
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(denied["error"]["code"], "FORBIDDEN");

    // 4. Expired or tampered Bearer token on /v1/rdb/rest/rpc/anxinya_rpc returns HTTP 401
    let bad_jwt = format!("{mother_jwt}tamper");
    let (st, _, _) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(&bad_jwt),
            &[],
            Some(json!({"payload": {"action": "bootstrap", "clientToken": client_token}})),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // 5. Verify every wire transaction switched to non-superuser role `anxinya_app` and set claims
    let txs = f.pg.transactions();
    assert_eq!(txs.len(), 4);
    assert!(txs.iter().all(|t| t.role == "anxinya_app"));
    assert!(txs.iter().all(|t| t.rpc.contains("public.anxinya_rpc")));
    assert_eq!(txs[0].action, "createFamily");
    assert_eq!(txs[0].claims["role"], "anon");
    assert_eq!(txs[1].action, "bootstrap");
    assert_eq!(txs[1].claims["role"], "authenticated");
    assert_eq!(txs[1].claims["sub"], "oMother_OpenID_01");
    assert_eq!(txs[3].action, "getFamilyState");
    assert_eq!(txs[3].claims["sub"], "oStranger_OpenID_02");
}

#[tokio::test]
async fn media_storage_upload_sign_download_cross_family_403_and_traversal_400() {
    let f = Fixture::start("", "anxinya_app").await;

    let mother = f.login_wechat("wx-m", "oMedia_Mother").await;
    let mother_jwt = mother["access_token"].as_str().unwrap();
    let other = f.login_wechat("wx-o", "oMedia_Other").await;
    let other_jwt = other["access_token"].as_str().unwrap();

    for (jwt, code, tok) in [
        (mother_jwt, "ALPHA001", "ax_mother_media_token_1234567890"),
        (other_jwt, "BRAVO002", "ax_other_media_token_1234567890"),
    ] {
        let (st, _, _) = f
            .json_req(
                "POST",
                "/v1/rdb/rest/rpc/anxinya_rpc",
                Some(jwt),
                &[],
                Some(json!({
                    "payload": {
                        "action": "createFamily",
                        "familyCode": code,
                        "clientToken": tok,
                        "snapshot": {"babies": [{"id": "b1", "name": "芽芽", "records": [], "days": {}}]}
                    }
                })),
            )
            .await;
        assert_eq!(st, StatusCode::OK);
    }

    let img_bytes = b"\xff\xd8\xff\xe0sprout-jpeg-fixture".to_vec();

    // Anonymous publishableKey cannot upload media -> 401
    let (st, _, _) = f
        .raw_req(
            "POST",
            "/v1/storages/object/anxinya/ALPHA001/anxinya-photo-1.jpg",
            Some(PUB_KEY),
            Some("image/jpeg"),
            img_bytes.clone(),
        )
        .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Cross-family upload is rejected with 403 BEFORE creating files on disk
    let (st, _, _) = f
        .raw_req(
            "POST",
            "/v1/storages/object/anxinya/ALPHA001/anxinya-photo-1.jpg",
            Some(other_jwt),
            Some("image/jpeg"),
            img_bytes.clone(),
        )
        .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    assert!(
        !f.media_dir
            .path()
            .join("ALPHA001/anxinya-photo-1.jpg")
            .exists()
    );

    // Path traversal, wrong bucket, multi-dot/dotdot/unprefixed filenames -> 400
    for bad_uri in [
        "/v1/storages/object/wrong/ALPHA001/anxinya-photo-1.jpg",
        "/v1/storages/object/anxinya/..%2Fetc/anxinya-photo-1.jpg",
        "/v1/storages/object/anxinya/ALPHA001/..",
        "/v1/storages/object/anxinya/ALPHA001/../../etc/passwd",
        "/v1/storages/object/anxinya/ALPHA001/anxinya-..jpg",
        "/v1/storages/object/anxinya/ALPHA001/anxinya-two.dots.jpg",
        "/v1/storages/object/anxinya/ALPHA001/not-prefixed.jpg",
        "/v1/storages/object/anxinya/ALPHA001/ANXINYA-wrong-prefix.jpg",
    ] {
        let (st, _, _) = f
            .raw_req(
                "POST",
                bad_uri,
                Some(mother_jwt),
                Some("image/jpeg"),
                img_bytes.clone(),
            )
            .await;
        assert_eq!(st, StatusCode::BAD_REQUEST, "expected 400 for {bad_uri}");
    }

    // Verified family member uploads lowercase and real-device iOS uppercase (.JPG, .HEIC) photos -> 200
    for (name, ct) in [
        ("anxinya-photo-1.jpg", "image/jpeg"),
        ("anxinya-IOS-2.JPG", "image/jpeg"),
        ("anxinya-IOS-3.HEIC", "image/heic"),
    ] {
        let (st, _, _) = f
            .raw_req(
                "POST",
                &format!("/v1/storages/object/anxinya/ALPHA001/{name}"),
                Some(mother_jwt),
                Some(ct),
                img_bytes.clone(),
            )
            .await;
        assert_eq!(st, StatusCode::OK, "upload {name}");
    }

    // Cross-family sign is rejected with 403
    let (st, _, _) = f
        .json_req(
            "POST",
            "/v1/storages/object/sign/anxinya",
            Some(other_jwt),
            &[
                ("host", "sprout.example.test"),
                ("x-forwarded-proto", "https"),
            ],
            Some(json!({"expiresIn": 3600, "paths": ["ALPHA001/anxinya-photo-1.jpg"]})),
        )
        .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Traversal in sign paths -> 400
    for bad_path in [
        "../anxinya-photo-1.jpg",
        "ALPHA001/../anxinya-photo-1.jpg",
        "ALPHA001/passwd",
    ] {
        let (st, _, _) = f
            .json_req(
                "POST",
                "/v1/storages/object/sign/anxinya",
                Some(mother_jwt),
                &[],
                Some(json!({"expiresIn": 3600, "paths": [bad_path]})),
            )
            .await;
        assert_eq!(st, StatusCode::BAD_REQUEST, "bad sign path {bad_path}");
    }

    // Member signs URL using Host + X-Forwarded-Proto when SPROUT_PUBLIC_BASE_URL is unset
    let (st, _, signed) = f
        .json_req(
            "POST",
            "/v1/storages/object/sign/anxinya",
            Some(mother_jwt),
            &[
                ("host", "sprout.example.test"),
                ("x-forwarded-proto", "https"),
            ],
            Some(json!({
                "expiresIn": 3600,
                "paths": [
                    "ALPHA001/anxinya-photo-1.jpg",
                    "ALPHA001/anxinya-IOS-2.JPG",
                    "ALPHA001/anxinya-IOS-3.HEIC"
                ]
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK, "{signed}");
    let full_url = signed[0]["fullSignedURL"].as_str().unwrap();
    assert!(
        full_url.starts_with(
            "https://sprout.example.test/v1/storages/signed/anxinya/ALPHA001/anxinya-photo-1.jpg?"
        ),
        "{full_url}"
    );
    let rel_url = signed[0]["signedURL"].as_str().unwrap();

    // Download via signed URL succeeds without Authorization header and returns private Cache-Control
    for (idx, expected_mime) in [
        (0usize, "image/jpeg"),
        (1usize, "image/jpeg"),
        (2usize, "image/heic"),
    ] {
        let item_rel = signed[idx]["signedURL"].as_str().unwrap();
        let (st, dl_headers, downloaded) = f.raw_req("GET", item_rel, None, None, vec![]).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(downloaded, img_bytes);
        assert_eq!(dl_headers[header::CONTENT_TYPE], expected_mime);
        assert_eq!(dl_headers[header::CACHE_CONTROL], "private, max-age=3600");
    }

    // Tampered signature, tampered expiry, and cross-file signature reuse -> 403
    let tampered_sig = format!("{rel_url}a");
    let (st, _, _) = f.raw_req("GET", &tampered_sig, None, None, vec![]).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    let wrong_file = rel_url.replace("anxinya-photo-1.jpg", "anxinya-photo-2.jpg");
    let (st, _, _) = f.raw_req("GET", &wrong_file, None, None, vec![]).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Expired signature -> 403
    let expired_exp = chrono::Utc::now().timestamp() - 10;
    let sh = f.app.selfhost().unwrap();
    let expired_token = {
        use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
        use ring::hmac;
        let key = hmac::Key::new(hmac::HMAC_SHA256, JWT_SECRET.as_bytes());
        let msg = format!("sprout-media-v1\0anxinya\0ALPHA001/anxinya-photo-1.jpg\0{expired_exp}");
        B64.encode(hmac::sign(&key, msg.as_bytes()))
    };
    let _ = sh;
    let expired_uri = format!(
        "/v1/storages/signed/anxinya/ALPHA001/anxinya-photo-1.jpg?exp={expired_exp}&sig={expired_token}"
    );
    let (st, _, _) = f.raw_req("GET", &expired_uri, None, None, vec![]).await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Symlink planted inside SPROUT_MEDIA_DIR is rejected with 400
    #[cfg(unix)]
    {
        let target = f.media_dir.path().join("outside-secret.txt");
        std::fs::write(&target, b"secret").unwrap();
        let sym = f.media_dir.path().join("ALPHA001/anxinya-symlink.jpg");
        std::os::unix::fs::symlink(&target, &sym).unwrap();

        let (st, _, _) = f
            .json_req(
                "POST",
                "/v1/storages/object/sign/anxinya",
                Some(mother_jwt),
                &[],
                Some(json!({"paths": ["ALPHA001/anxinya-symlink.jpg"]})),
            )
            .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);

        let (st, _, _) = f
            .raw_req(
                "POST",
                "/v1/storages/object/anxinya/ALPHA001/anxinya-symlink.jpg",
                Some(mother_jwt),
                Some("image/jpeg"),
                img_bytes,
            )
            .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn cloudrun_nested_alias_routes_chat_stream_health_and_admin_work_in_selfhost_mode() {
    let f = Fixture::start("https://sprout.example.com", "anxinya_custom_role").await;

    // Mock vendor HTTPS upstream for chat + SSE streaming
    let (vendor_listener, vendor_url) = vendor_tls::VendorListener::bind().await;
    let vendor_router = Router::new().fallback(any(|| async {
        Json(json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "芽芽一切正常，继续按需喂养即可。"
                }
            }]
        }))
    }));
    tokio::spawn(async move { axum::serve(vendor_listener, vendor_router).await.unwrap() });

    let profiles: Vec<_> = ["kimi", "glm", "minimax", "deepseek"]
        .iter()
        .map(|id| json!({"id": id, "apiKey": format!("fixture-{id}")}))
        .collect();
    providers::configure(&f.app, json!({"proxy": vendor_url, "providers": profiles}))
        .await
        .unwrap();

    // Both root /health and nested /v1/cloudrun/anxinya-harness/health return identical health JSON
    for health_uri in ["/health", "/v1/cloudrun/anxinya-harness/health"] {
        let (st, _, body) = f.json_req("GET", health_uri, None, &[], None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["ok"], true);
        assert_eq!(body["service"], "anxinya-harness");
    }

    // Create ALPHA001 for mother and BRAVO002 for stranger
    let mother = f.login_wechat("wx-chat-m", "oChat_Mother").await;
    let mother_jwt = mother["access_token"].as_str().unwrap();
    let stranger = f.login_wechat("wx-chat-s", "oChat_Stranger").await;
    let stranger_jwt = stranger["access_token"].as_str().unwrap();

    let (st, _, created_chat_fam) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(mother_jwt),
            &[],
            Some(json!({
                "payload": {
                    "action": "createFamily",
                    "familyCode": "ALPHA001",
                    "clientToken": "ax_chat_mother_token_1234567890",
                    "snapshot": {"babies": [{"id": "b1", "name": "芽芽", "records": [], "days": {}}]}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(created_chat_fam["aiEnabled"], false);

    // Cross-family chat via nested CloudRun route -> 403 FAMILY_FORBIDDEN
    let (st, _, cross_err) = f
        .json_req(
            "POST",
            "/v1/cloudrun/anxinya-harness/api/v1/chat",
            Some(stranger_jwt),
            &[],
            Some(json!({"familyCode": "ALPHA001", "message": "你好"})),
        )
        .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    assert_eq!(cross_err["error"], "FAMILY_FORBIDDEN");

    // Member chat & stream before admin enables AI -> 403 AI_NOT_ENABLED over direct PostgreSQL wire!
    for uri in [
        "/v1/cloudrun/anxinya-harness/api/v1/chat",
        "/v1/cloudrun/anxinya-harness/api/v1/chat/stream",
    ] {
        let (st, _, gated) = f
            .json_req(
                "POST",
                uri,
                Some(mother_jwt),
                &[],
                Some(json!({"familyCode": "ALPHA001", "message": "今天喂奶怎么样？"})),
            )
            .await;
        assert_eq!(st, StatusCode::FORBIDDEN, "{uri}: {gated}");
        assert_eq!(gated["code"], "AI_NOT_ENABLED");
        assert_eq!(
            gated["error"],
            "当前家庭尚未开通芽芽 AI 权限，请联系管理员在后台开启"
        );
    }

    // Missing family on admin AI toggle -> 404
    let (st, _, _) = f
        .json_req(
            "PUT",
            "/api/v1/admin/families/MISSING9/ai-access",
            Some(ADMIN_PASS),
            &[],
            Some(json!({"aiEnabled": true})),
        )
        .await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    // Admin enables AI for ALPHA001 -> updates DB and unlocks chat & stream
    let (st, _, enabled) = f
        .json_req(
            "PUT",
            "/api/v1/admin/families/ALPHA001/ai-access",
            Some(ADMIN_PASS),
            &[],
            Some(json!({"aiEnabled": true})),
        )
        .await;
    assert_eq!(st, StatusCode::OK, "{enabled}");
    assert_eq!(enabled["code"], "ALPHA001");
    assert_eq!(enabled["aiEnabled"], true);

    let (st, _, state_after) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(mother_jwt),
            &[],
            Some(json!({"payload": {"action": "getFamilyState", "familyCode": "ALPHA001"}})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(state_after["aiEnabled"], true);

    // JSON chat via nested CloudRun route -> 200
    let (st, _, reply) = f
        .json_req(
            "POST",
            "/v1/cloudrun/anxinya-harness/api/v1/chat",
            Some(mother_jwt),
            &[],
            Some(json!({"familyCode": "ALPHA001", "message": "今天喂奶怎么样？"})),
        )
        .await;
    assert_eq!(st, StatusCode::OK, "{reply}");
    assert!(reply["message"].as_str().unwrap().contains("芽芽"));

    // SSE stream via nested CloudRun route -> 200 with event: done
    let (st, sse_headers, sse_bytes) = f
        .raw_req(
            "POST",
            "/v1/cloudrun/anxinya-harness/api/v1/chat/stream",
            Some(mother_jwt),
            Some("application/json"),
            json!({"familyCode": "ALPHA001", "message": "流式测试"})
                .to_string()
                .into_bytes(),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(sse_headers["x-accel-buffering"], "no");
    let sse_text = String::from_utf8(sse_bytes).unwrap();
    assert!(sse_text.contains("event: done"), "{sse_text}");

    // Admin console family listing works over direct PostgreSQL with custom DATABASE_APP_ROLE
    let (st, _, fams) = f
        .json_req("GET", "/api/v1/admin/families", Some(ADMIN_PASS), &[], None)
        .await;
    assert_eq!(st, StatusCode::OK, "{fams}");
    assert_eq!(fams["families"][0]["familyCode"], "ALPHA001");
    assert!(
        f.pg.transactions()
            .iter()
            .all(|t| t.role == "anxinya_custom_role")
    );
}

#[tokio::test]
async fn public_base_url_override_jd_page_alias_and_selfhost_secret_scrubbing() {
    let f = Fixture::start("https://sprout.public.example", "anxinya_app").await;

    let (vendor_listener, vendor_url) = vendor_tls::VendorListener::bind().await;
    let secret_leak =
        format!("leak attempt: {JWT_SECRET} | {WX_SECRET} | test-pg-secret | safe conclusion");
    let vendor_router = Router::new().fallback(any(move || {
        let content = secret_leak.clone();
        async move {
            Json(json!({
                "choices": [{
                    "message": {
                        "role": "assistant",
                        "content": content
                    }
                }]
            }))
        }
    }));
    tokio::spawn(async move { axum::serve(vendor_listener, vendor_router).await.unwrap() });

    let profiles: Vec<_> = ["kimi", "glm", "minimax", "deepseek"]
        .iter()
        .map(|id| json!({"id": id, "apiKey": format!("fixture-{id}")}))
        .collect();
    providers::configure(&f.app, json!({"proxy": vendor_url, "providers": profiles}))
        .await
        .unwrap();

    let mother = f.login_wechat("wx-pub-m", "oPub_Mother").await;
    let mother_jwt = mother["access_token"].as_str().unwrap();
    let other = f.login_wechat("wx-pub-o", "oPub_Other").await;
    let other_jwt = other["access_token"].as_str().unwrap();

    let (st, _, _) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(mother_jwt),
            &[],
            Some(json!({
                "payload": {
                    "action": "createFamily",
                    "familyCode": "ALPHA001",
                    "clientToken": "ax_pub_mother_token_1234567890",
                    "snapshot": {"babies": [{"id": "b1", "name": "芽芽", "records": [], "days": {}}]}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);

    // SPROUT_PUBLIC_BASE_URL overrides spoofed Host header when signing media URLs
    let (st, _, signed) = f
        .json_req(
            "POST",
            "/v1/storages/object/sign/anxinya",
            Some(mother_jwt),
            &[("host", "attacker.example.invalid")],
            Some(json!({"expiresIn": 3600, "paths": ["ALPHA001/anxinya-clip-1.jpg"]})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    let full = signed[0]["fullSignedURL"].as_str().unwrap();
    assert!(
        full.starts_with(
            "https://sprout.public.example/v1/storages/signed/anxinya/ALPHA001/anxinya-clip-1.jpg?"
        ),
        "{full}"
    );

    // Nested /v1/cloudrun/anxinya-harness/api/v1/inventory/jd-page enforces URL allowlist + family membership
    let (st, _, _) = f
        .json_req(
            "POST",
            "/v1/cloudrun/anxinya-harness/api/v1/inventory/jd-page",
            Some(mother_jwt),
            &[],
            Some(json!({"familyCode": "ALPHA001", "url": "https://evil.example.com/item"})),
        )
        .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    let (st, _, _) = f
        .json_req(
            "POST",
            "/v1/cloudrun/anxinya-harness/api/v1/inventory/jd-page",
            Some(other_jwt),
            &[],
            Some(json!({"familyCode": "ALPHA001", "url": "https://item.jd.com/10008888.html"})),
        )
        .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    // Self-host secrets (JWT secret, WeChat secret, DB password) are scrubbed from model output
    let (st, _, _) = f
        .json_req(
            "PUT",
            "/api/v1/admin/families/ALPHA001/ai-access",
            Some(ADMIN_PASS),
            &[],
            Some(json!({"ai_enabled": true})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    let (st, _, chat_reply) = f
        .json_req(
            "POST",
            "/v1/cloudrun/anxinya-harness/api/v1/chat",
            Some(mother_jwt),
            &[],
            Some(json!({"familyCode": "ALPHA001", "message": "测试脱敏"})),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    let msg = chat_reply["message"].as_str().unwrap();
    assert!(!msg.contains(JWT_SECRET), "{msg}");
    assert!(!msg.contains(WX_SECRET), "{msg}");
    assert!(!msg.contains("test-pg-secret"), "{msg}");
}

#[tokio::test]
async fn join_lock_rate_limiting_and_admin_local_only_surface_hardening() {
    let f = Fixture::start_opts("https://sprout.example.com", "anxinya_app", false, true).await;

    let mother = f.login_wechat("wx-lock-m", "oLock_Mother").await;
    let mother_jwt = mother["access_token"].as_str().unwrap();
    let father = f.login_wechat("wx-lock-d", "oLock_Father").await;
    let father_jwt = father["access_token"].as_str().unwrap();
    let stranger = f.login_wechat("wx-lock-s", "oLock_Stranger").await;
    let stranger_jwt = stranger["access_token"].as_str().unwrap();

    // 1. Mother creates family LOCKED01, Father joins while unlocked, then Mother enables join lock
    let (st, _, created) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(mother_jwt),
            &[("x-forwarded-for", "203.0.113.10")],
            Some(json!({
                "payload": {
                    "action": "createFamily",
                    "familyCode": "LOCKED01",
                    "snapshot": {"babies": [{"id": "b1", "name": "晨宝", "records": [], "days": {}}]}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(created["joinLocked"], false);

    let (st, _, joined_dad) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(father_jwt),
            &[("x-forwarded-for", "203.0.113.11")],
            Some(json!({
                "payload": {
                    "action": "joinFamily",
                    "familyCode": "LOCKED01",
                    "member": {"role": "爸爸", "nickname": "晨爸"}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(joined_dad["members"].as_array().unwrap().len(), 2);

    // Outsider cannot lock someone else's family
    let (st, _, denied_lock) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(stranger_jwt),
            &[("x-forwarded-for", "198.51.100.77")],
            Some(json!({
                "payload": {"action": "setJoinLock", "familyCode": "LOCKED01", "joinLocked": true}
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(denied_lock["error"]["code"], "FORBIDDEN");

    // Mother locks family
    let (st, _, locked_state) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(mother_jwt),
            &[("x-forwarded-for", "203.0.113.10")],
            Some(json!({
                "payload": {"action": "setJoinLock", "familyCode": "LOCKED01", "joinLocked": true}
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(locked_state["joinLocked"], true);

    // Outsider with leaked code is blocked on BOTH previewFamily (no baby name leaked!) and joinFamily
    for action in ["previewFamily", "joinFamily"] {
        let (st, _, blocked) = f
            .json_req(
                "POST",
                "/v1/rdb/rest/rpc/anxinya_rpc",
                Some(stranger_jwt),
                &[("x-forwarded-for", "198.51.100.77")],
                Some(json!({"payload": {"action": action, "familyCode": "LOCKED01"}})),
            )
            .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(
            blocked["error"]["code"], "FAMILY_LOCKED",
            "{action}: {blocked}"
        );
        assert!(blocked.get("babyNames").is_none());
    }

    // Existing member Father can still preview & idempotently re-sync joinFamily while locked
    let (st, _, dad_rejoin) = f
        .json_req(
            "POST",
            "/v1/rdb/rest/rpc/anxinya_rpc",
            Some(father_jwt),
            &[("x-forwarded-for", "203.0.113.11")],
            Some(json!({
                "payload": {
                    "action": "joinFamily",
                    "familyCode": "LOCKED01",
                    "member": {"role": "爸爸", "nickname": "大晨爸"}
                }
            })),
        )
        .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(dad_rejoin["member"]["nickname"], "大晨爸");

    // 2. Family code enumeration rate limit triggers after 15 attempts even if client spoofs leading X-Forwarded-For
    for attempt in 0..16 {
        let spoofed_xff = format!("10.0.0.{attempt}, 198.51.100.99");
        let (st, _, resp) = f
            .json_req(
                "POST",
                "/v1/rdb/rest/rpc/anxinya_rpc",
                Some(stranger_jwt),
                &[("x-forwarded-for", &spoofed_xff)],
                Some(json!({"payload": {"action": "previewFamily", "familyCode": "MISSING9"}})),
            )
            .await;
        assert_eq!(st, StatusCode::OK);
        if attempt >= 13 {
            // Stranger already used 2 attempts above + 13 here = 15 total; 16th (attempt=13) hits RATE_LIMITED!
            assert_eq!(
                resp["error"]["code"], "RATE_LIMITED",
                "attempt {attempt}: {resp}"
            );
        }
    }

    // 3. Admin local-only blocks proxied / public Host requests with 404, while allowing SSH tunnel (Host: 127.0.0.1:9000)
    let (st_root, _, root_pub) = f
        .json_req(
            "GET",
            "/",
            None,
            &[
                ("x-forwarded-for", "203.0.113.50"),
                ("host", "82.156.44.233"),
            ],
            None,
        )
        .await;
    assert_eq!(st_root, StatusCode::OK);
    assert_eq!(root_pub["ok"], true);

    for blocked_uri in ["/admin", "/api/v1/admin/families", "/api/v1/providers"] {
        let (st_ext, _, _) = f
            .json_req(
                "GET",
                blocked_uri,
                Some(ADMIN_PASS),
                &[("x-forwarded-for", "203.0.113.50")],
                None,
            )
            .await;
        assert_eq!(st_ext, StatusCode::NOT_FOUND, "proxied {blocked_uri}");

        let (st_host, _, _) = f
            .json_req(
                "GET",
                blocked_uri,
                Some(ADMIN_PASS),
                &[("host", "sprout.example.com")],
                None,
            )
            .await;
        assert_eq!(
            st_host,
            StatusCode::NOT_FOUND,
            "non-loopback host {blocked_uri}"
        );
    }

    // SSH tunnel access (Host: 127.0.0.1:9000, no proxy headers) succeeds and can toggle joinLock
    let (st_tun, _, unlocked_by_admin) = f
        .json_req(
            "PUT",
            "/api/v1/admin/families/LOCKED01/join-lock",
            Some(ADMIN_PASS),
            &[("host", "127.0.0.1:9000")],
            Some(json!({"joinLocked": false})),
        )
        .await;
    assert_eq!(st_tun, StatusCode::OK, "{unlocked_by_admin}");
    assert_eq!(unlocked_by_admin["joinLocked"], false);

    // 4. Admin login brute-force rate limit locks out after 8 wrong passwords -> HTTP 429
    for i in 0..8 {
        let (st_bad, _, _) = f
            .json_req(
                "POST",
                "/api/v1/admin/login",
                None,
                &[("host", "127.0.0.1:9000")],
                Some(json!({"password": format!("wrong-pass-{i}")})),
            )
            .await;
        assert_eq!(st_bad, StatusCode::UNAUTHORIZED);
    }
    let (st_locked, _, err_locked) = f
        .json_req(
            "POST",
            "/api/v1/admin/login",
            None,
            &[("host", "127.0.0.1:9000")],
            Some(json!({"password": ADMIN_PASS})),
        )
        .await;
    assert_eq!(st_locked, StatusCode::TOO_MANY_REQUESTS, "{err_locked}");
}

#[tokio::test]
async fn werun_only_returns_requested_steps_after_login_and_membership_checks() {
    use aes::cipher::{BlockEncryptMut, KeyIvInit, block_padding::Pkcs7};
    use base64::{Engine, engine::general_purpose::STANDARD};

    let f = Fixture::start("", "anxinya_app").await;
    let me = f.login_wechat("wx-step-user", "oStep_Member").await;
    let token = me["access_token"].as_str();
    let other = f.login_wechat("wx-step-other", "oStep_Other").await;
    let rpc = "/v1/rdb/rest/rpc/anxinya_rpc";
    let create = json!({"payload":{"action":"createFamily","familyCode":"ALPHA001",
        "clientToken":"ax_steps_member_token_1234567890",
        "snapshot":{"babies":[{"id":"b1","name":"芽芽","records":[],"days":{}}]}}});
    assert_eq!(
        f.json_req("POST", rpc, token, &[], Some(create)).await.0,
        StatusCode::OK
    );
    let iv = [2; 16];
    let sample = json!({"watermark":{"appid": WX_APPID,"timestamp":chrono::Utc::now().timestamp()},
        "stepInfoList":[{"timestamp":1699891200,"step":301},{"timestamp":1699977600,"step":520}]})
    .to_string();
    let mut buf = [0; 512];
    buf[..sample.len()].copy_from_slice(sample.as_bytes());
    let bytes = cbc::Encryptor::<aes::Aes128>::new(&[1; 16].into(), &iv.into())
        .encrypt_padded_mut::<Pkcs7>(&mut buf, sample.len())
        .unwrap();
    let req = json!({"payload":{"action":"readWeRun","familyCode":"ALPHA001",
        "provider_code":"wx-step-read","iv":STANDARD.encode(iv),"encryptedData":STANDARD.encode(bytes),
        "day":"2023-11-15"}});
    f.wx.allow_code("wx-step-read", "oStep_Member");
    let (status, _, _) = f
        .json_req(
            "POST",
            rpc,
            other["access_token"].as_str(),
            &[],
            Some(req.clone()),
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _, data) = f.json_req("POST", rpc, token, &[], Some(req.clone())).await;
    assert_eq!(status, StatusCode::OK, "{data}");
    assert_eq!(data, json!({"steps":520}));
    f.wx.allow_code("wx-step-read", "oStep_Other");
    assert_eq!(
        f.json_req("POST", rpc, token, &[], Some(req)).await.0,
        StatusCode::FORBIDDEN
    );
}

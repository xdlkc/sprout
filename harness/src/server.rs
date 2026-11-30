use crate::{
    App, Error, Result,
    agent::{self, Chat, Playground, Prepared},
    evolution, mcp, memory,
    platform::{self, Platform},
    prompts, providers,
    security::{COOKIE, SESSION_TTL},
    selfhost,
    store::field,
    wire::Sink,
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{
        Html, IntoResponse, Redirect, Response, Sse,
        sse::{Event, KeepAlive},
    },
    routing::{get, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{convert::Infallible, net::SocketAddr};

type Api = Result<Json<Value>>;
fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .filter(|s| !s.is_empty())
}
fn authenticated(app: &App, h: &HeaderMap) -> bool {
    if bearer(h).is_some_and(|s| app.security.password_matches(s)) {
        return true;
    }
    h.get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|s| s.trim().split_once('='))
        .any(|(k, v)| {
            k == COOKIE
                && app
                    .security
                    .valid_session(v, chrono::Utc::now().timestamp())
        })
}
fn cookie(uri: &Uri, headers: &HeaderMap, value: &str, age: i64) -> Result<HeaderValue> {
    let secure = uri.scheme_str() == Some("https")
        || headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .is_some_and(|s| s.trim().eq_ignore_ascii_case("https"));
    HeaderValue::from_str(&format!(
        "{COOKIE}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{}",
        if secure { "; Secure" } else { "" }
    ))
    .map_err(|_| Error::admin())
}
async fn protect(State(app): State<App>, req: Request, next: Next) -> Result<Response> {
    if !authenticated(&app, req.headers()) {
        return Err(Error::admin());
    }
    Ok(next.run(req).await)
}
async fn headers(req: Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    if !h.contains_key(header::CACHE_CONTROL) {
        h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    res
}
pub fn router(app: App) -> Router {
    let management = Router::new()
        .route("/providers", get(list_providers))
        .route("/providers/config", put(configure))
        .route("/providers/ping", post(ping))
        .route("/prompts", get(get_prompts).put(put_prompts))
        .route("/skills", get(list_skills))
        .route("/skills/{name}", get(view_skill).put(edit_skill))
        .route("/mcp", get(get_mcp).put(put_mcp))
        .route("/mcp/test", post(test_mcp));
    let admin = Router::new()
        .merge(management.clone())
        .route("/families", get(families))
        .route("/families/{code}/ai-access", put(set_family_ai_access))
        .route("/families/{code}/memory", get(family_memory))
        .route("/families/{code}/recall", get(family_search))
        .route("/families/{code}/evolution", get(family_evolution))
        .route(
            "/families/{code}/evolution/{id}/rollback",
            post(family_rollback),
        )
        .route("/evolution", get(platform_evolution))
        .route("/evolution/{id}/rollback", post(platform_rollback))
        .route("/playground", post(playground))
        .route("/playground/stream", post(playground_stream));
    let protected = Router::new()
        .nest("/api/v1", management)
        .nest("/api/v1/admin", admin)
        .route_layer(middleware::from_fn_with_state(app.clone(), protect));
    let consumer_routes = Router::new()
        .route(
            "/health",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "application/json")],
                    r#"{"ok":true,"service":"anxinya-harness","runtime":"rust"}"#,
                )
            }),
        )
        .route("/api/v1/inventory/jd-page", post(jd_page))
        .route("/api/v1/chat", post(chat))
        .route("/api/v1/chat/stream", post(stream));
    let mut root = Router::new()
        .merge(protected)
        .merge(consumer_routes.clone())
        .nest("/v1/cloudrun/anxinya-harness", consumer_routes)
        .route("/", get(|| async { Redirect::temporary("/admin") }))
        .route("/admin", get(console))
        .route("/api/v1/admin/login", post(login))
        .route("/api/v1/admin/logout", post(logout))
        .route("/api/v1/admin/session", get(session));
    if app.selfhost().is_some() {
        let storages = Router::new()
            .route(
                "/object/{bucket}/{code}/{name}",
                post(selfhost::storage_upload),
            )
            .route("/object/sign/{bucket}", post(selfhost::storage_sign))
            .route(
                "/signed/{bucket}/{code}/{name}",
                get(selfhost::storage_signed_get),
            )
            .fallback(selfhost::storage_invalid_path);
        root = root
            .route(
                "/auth/v1/provider/token",
                post(selfhost::auth_provider_token),
            )
            .route(
                "/auth/v1/signin/with/provider",
                post(selfhost::auth_signin_with_provider),
            )
            .route("/auth/v1/token", post(selfhost::auth_refresh_token))
            .route(
                "/v1/rdb/rest/rpc/anxinya_rpc",
                post(selfhost::rdb_anxinya_rpc),
            )
            .nest("/v1/storages", storages);
    }
    root.layer(DefaultBodyLimit::max(22 * 1024 * 1024))
        .layer(middleware::from_fn(headers))
        .with_state(app)
}
async fn console(State(app): State<App>, h: HeaderMap) -> Html<&'static str> {
    Html(if authenticated(&app, &h) {
        include_str!("admin.html")
    } else {
        include_str!("login.html")
    })
}
async fn login(
    State(app): State<App>,
    uri: Uri,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Response> {
    if !app
        .security
        .password_matches(v["password"].as_str().unwrap_or(""))
    {
        return Err(Error::admin());
    }
    let token = app.security.session(chrono::Utc::now().timestamp())?;
    Ok((
        [(header::SET_COOKIE, cookie(&uri, &h, &token, SESSION_TTL)?)],
        Json(json!({"authenticated":true})),
    )
        .into_response())
}
async fn logout(uri: Uri, h: HeaderMap) -> Result<Response> {
    Ok((
        [(header::SET_COOKIE, cookie(&uri, &h, "", 0)?)],
        Json(json!({"authenticated":false})),
    )
        .into_response())
}
async fn session(State(a): State<App>, h: HeaderMap) -> Json<Value> {
    Json(json!({"authenticated":authenticated(&a,&h)}))
}
// Each hop is checked here; the shared client never follows redirects or forwards caller headers.
fn jd_url(raw: &str) -> Result<reqwest::Url> {
    let url = reqwest::Url::parse(raw).map_err(|_| Error::bad("Invalid product link"))?;
    if raw.len() > 4096
        || url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || !matches!(
            url.host_str(),
            Some(
                "3.cn"
                    | "u.jd.com"
                    | "item.m.jd.com"
                    | "item.jd.com"
                    | "item.m.jd.hk"
                    | "m.jd.com"
                    | "mitem.jd.com"
                    | "union-click.jd.com"
                    | "pro.m.jd.com"
                    | "wqs.jd.com"
                    | "wq.jd.com"
            )
        )
    {
        return Err(Error::bad("Invalid product link"));
    }
    Ok(url)
}
async fn jd_page(State(a): State<App>, h: HeaderMap, Json(v): Json<Value>) -> Api {
    let jwt = bearer(&h).ok_or_else(Error::wechat)?;
    let family = a.caller(field(&v, "familyCode")?, jwt)?;
    let url = jd_url(field(&v, "url")?)?;
    family.rpc("readMemory", json!({})).await?;
    let mut reply = a
        .http
        .get(url)
        .timeout(std::time::Duration::from_secs(4))
        .header(header::USER_AGENT, "Mozilla/5.0 (iPhone)")
        .send()
        .await?;
    if reply.status().is_redirection() {
        return Ok(Json(
            json!({"location":reply.headers().get(header::LOCATION).and_then(|v| v.to_str().ok())}),
        ));
    }
    let mut body = Vec::new();
    if reply.status().is_success() {
        while let Some(bytes) = reply.chunk().await? {
            let count = bytes.len().min(98304 - body.len());
            body.extend_from_slice(&bytes[..count]);
            if body.len() == 98304 {
                break;
            }
        }
    }
    Ok(Json(json!({"body":String::from_utf8_lossy(&body)})))
}

async fn prepare_consumer(app: &App, h: &HeaderMap, v: Value) -> Result<Prepared> {
    let jwt = bearer(h).ok_or_else(Error::wechat)?;
    let q: Chat = serde_json::from_value(v)?;
    let family = app.caller(&q.family_code, jwt)?;
    agent::prepare(family, q.into()).await
}
fn consumer(v: Value) -> Value {
    json!({"sessionId":v["sessionId"],"message":v["message"],"provider":v["provider"],"model":v["model"],
        "proposedActions":v["proposedActions"],"followUps":v["followUps"]})
}
async fn chat(State(a): State<App>, h: HeaderMap, Json(q): Json<Value>) -> Api {
    let turn = prepare_consumer(&a, &h, q).await?;
    Ok(Json(consumer(agent::chat(turn, None).await?)))
}
async fn stream(State(a): State<App>, h: HeaderMap, Json(q): Json<Value>) -> Result<Response> {
    Ok(stream_response(prepare_consumer(&a, &h, q).await?, false))
}
fn stream_response(turn: Prepared, admin: bool) -> Response {
    let keys = turn.keys.clone();
    let stream = async_stream::stream! {
        let (tx,mut rx)=tokio::sync::mpsc::channel(32);
        let work=async move {let sink=Sink{tx,secrets:keys,include_trace:admin}; agent::chat(turn,Some(&sink)).await};
        tokio::pin!(work);
        let result=loop {tokio::select!{
            Some((kind,v))=rx.recv()=>yield Ok::<_,Infallible>(Event::default().event(kind).data(v.to_string())),
            result=&mut work=>break result
        }};
        while let Ok((kind,v))=rx.try_recv(){yield Ok(Event::default().event(kind).data(v.to_string()));}
        let (kind,data)=match result {
            Ok(v)=>("done",if admin{v}else{consumer(v)}),
            Err(e) if e.1 == crate::store::AI_NOT_ENABLED_CODE => (
                "error",
                json!({"code":crate::store::AI_NOT_ENABLED_CODE,"error":crate::store::AI_NOT_ENABLED_MSG}),
            ),
            Err(e)=>("error",if admin {json!({"error":e.1})} else {json!({"error":"回复中断，请重试"})}),
        };
        yield Ok(Event::default().event(kind).data(data.to_string()));
    };
    (
        [("x-accel-buffering", "no")],
        Sse::new(stream).keep_alive(KeepAlive::default()),
    )
        .into_response()
}
async fn preview(app: &App, v: Value) -> Result<Prepared> {
    let q: Playground = serde_json::from_value(v)?;
    agent::prepare(app.playground()?, q).await
}
async fn playground(State(a): State<App>, Json(v): Json<Value>) -> Api {
    Ok(Json(agent::chat(preview(&a, v).await?, None).await?))
}
async fn playground_stream(State(a): State<App>, Json(v): Json<Value>) -> Result<Response> {
    Ok(stream_response(preview(&a, v).await?, true))
}

fn safe(mut v: Value, keys: &[String]) -> Api {
    crate::secrets::scrub(&mut v, keys);
    Ok(Json(v))
}
async fn list_providers(State(a): State<App>) -> Api {
    let p = Platform::load(&a).await?;
    safe(p.config.public(), &p.secrets(&a))
}
async fn configure(State(a): State<App>, Json(v): Json<Value>) -> Api {
    let changed = providers::configure(&a, v).await?;
    safe(changed, &a.secrets())
}
async fn ping(State(a): State<App>, Json(v): Json<Value>) -> Api {
    Ok(Json(
        providers::ping(&a, v["provider"].as_str(), v["model"].as_str()).await?,
    ))
}
async fn get_prompts(State(a): State<App>) -> Api {
    let p = Platform::load(&a).await?;
    safe(
        json!({"guardrails":prompts::SAFETY,"operatorPrompt":p.config.operator_prompt}),
        &p.secrets(&a),
    )
}
async fn put_prompts(State(a): State<App>, Json(v): Json<Value>) -> Api {
    if v.get("guardrails").is_some() {
        return Err(Error::bad("Pediatric guardrails are immutable"));
    }
    let text = field(&v, "operatorPrompt")?;
    let out = platform::change_config(&a, |cfg| {
        let mut keys = cfg.secrets();
        keys.extend(a.secrets());
        evolution::eval(prompts::OPERATOR, text, &keys)?;
        cfg.operator_prompt = text.into();
        Ok(json!({"operatorPrompt":text,"guardrails":prompts::SAFETY}))
    })
    .await?;
    Ok(Json(out))
}
async fn list_skills(State(a): State<App>) -> Api {
    let p = Platform::load(&a).await?;
    safe(json!(p.index()?), &p.secrets(&a))
}
async fn view_skill(State(a): State<App>, Path(n): Path<String>) -> Api {
    let p = Platform::load(&a).await?;
    safe(json!({"name":n,"content":p.view(&n)?}), &p.secrets(&a))
}
async fn edit_skill(State(a): State<App>, Path(n): Path<String>, Json(v): Json<Value>) -> Api {
    Ok(Json(
        platform::edit_skill(
            &a,
            &n,
            v["content"]
                .as_str()
                .ok_or_else(|| Error::bad("Expected skill content"))?,
        )
        .await?,
    ))
}
async fn get_mcp(State(a): State<App>) -> Api {
    let p = Platform::load(&a).await?;
    safe(json!(p.config.mcp), &p.secrets(&a))
}
async fn put_mcp(State(a): State<App>, Json(v): Json<Value>) -> Api {
    Ok(Json(mcp::put(&a, serde_json::from_value(v)?).await?))
}
async fn test_mcp(State(a): State<App>, Json(v): Json<Value>) -> Api {
    safe(
        mcp::test(&a, &v).await?,
        &Platform::load(&a).await?.secrets(&a),
    )
}
#[derive(Deserialize)]
struct FamilyAiAccessPatch {
    #[serde(rename = "aiEnabled", alias = "ai_enabled")]
    ai_enabled: bool,
}
async fn families(State(a): State<App>) -> Api {
    safe(
        a.platform_rpc("listFamilies", json!({})).await?,
        &Platform::load(&a).await?.secrets(&a),
    )
}
async fn set_family_ai_access(
    State(a): State<App>,
    Path(c): Path<String>,
    Json(body): Json<FamilyAiAccessPatch>,
) -> Api {
    let family = a.admin_family(&c)?;
    let _lock = a.lock(&format!("family:{}", family.code)).await?;
    safe(
        a.platform_rpc(
            "setFamilyAiAccess",
            json!({"code": family.code, "aiEnabled": body.ai_enabled}),
        )
        .await?,
        &Platform::load(&a).await?.secrets(&a),
    )
}
async fn family_memory(State(a): State<App>, Path(c): Path<String>) -> Api {
    safe(
        memory::show(&a.admin_family(&c)?).await?,
        &Platform::load(&a).await?.secrets(&a),
    )
}
#[derive(Deserialize)]
struct Search {
    q: String,
    limit: Option<usize>,
}
async fn family_search(
    State(a): State<App>,
    Path(c): Path<String>,
    Query(q): Query<Search>,
) -> Api {
    safe(
        memory::search(&a.admin_family(&c)?, &q.q, q.limit.unwrap_or(10)).await?,
        &Platform::load(&a).await?.secrets(&a),
    )
}
async fn family_evolution(State(a): State<App>, Path(c): Path<String>) -> Api {
    safe(
        a.admin_family(&c)?.rpc("listEvolution", json!({})).await?,
        &Platform::load(&a).await?.secrets(&a),
    )
}
async fn family_rollback(State(a): State<App>, Path((c, id)): Path<(String, i64)>) -> Api {
    let family = a.admin_family(&c)?;
    let _lock = a.lock(&format!("family:{}", family.code)).await?;
    Ok(Json(
        family.rpc("rollbackEvolution", json!({"id":id})).await?,
    ))
}
async fn platform_evolution(State(a): State<App>) -> Api {
    let p = Platform::load(&a).await?;
    safe(p.evolution.clone(), &p.secrets(&a))
}
async fn platform_rollback(State(a): State<App>, Path(id): Path<i64>) -> Api {
    let _lock = a.lock("platform").await?;
    Ok(Json(
        a.platform_rpc("rollbackEvolution", json!({"id":id}))
            .await?,
    ))
}
pub async fn serve(app: App, bind: SocketAddr) -> Result<()> {
    let listener = tokio::net::TcpListener::bind(bind).await.map_err(|_| {
        Error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Cannot bind HTTP listener".into(),
        )
    })?;
    axum::serve(listener, router(app))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}

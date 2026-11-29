use crate::{
    App, Error, Result, agent, evolution, mcp, memory, prompts, providers, skills, store::field,
    wire::Sink,
};
use axum::{
    Extension, Json, Router,
    body::Body,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderValue, Method, StatusCode, header},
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
fn output(app: &App, mut v: Value) -> Api {
    crate::secrets::scrub(&mut v, &providers::load(app)?.secrets());
    Ok(Json(v))
}
pub fn router(app: App) -> Router {
    let token = std::env::var("ANXINYA_LAN_TOKEN")
        .ok()
        .filter(|s| !s.trim().is_empty());
    router_with_token(app, token)
}
fn router_with_token(app: App, token: Option<String>) -> Router {
    Router::new()
        .route("/", get(|| async { Redirect::temporary("/admin") }))
        .route("/admin", get(|| async { Html(include_str!("admin.html")) }))
        .route(
            "/health",
            get(|| async { Json(json!({"ok":true,"service":"anxinya-harness","runtime":"rust"})) }),
        )
        .route("/api/v1/providers", get(list_providers))
        .route("/api/v1/providers/config", put(configure))
        .route("/api/v1/providers/sync-loom", post(sync))
        .route("/api/v1/providers/ping", post(ping))
        // Three 5 MiB photos expand to 20 MiB in base64, plus the journal and message.
        .route(
            "/api/v1/chat",
            post(chat).layer(DefaultBodyLimit::max(22 * 1024 * 1024)),
        )
        .route(
            "/api/v1/chat/stream",
            post(stream).layer(DefaultBodyLimit::max(22 * 1024 * 1024)),
        )
        .route("/api/v1/prompts", get(get_prompts).put(put_prompts))
        .route("/api/v1/skills", get(list_skills))
        .route("/api/v1/skills/{name}", get(view_skill).put(edit_skill))
        .route("/api/v1/mcp", get(get_mcp).put(put_mcp))
        .route("/api/v1/mcp/test", post(test_mcp))
        .route("/api/v1/memory", get(get_memory).put(put_memory))
        .route("/api/v1/memory/search", get(search))
        .route("/api/v1/evolution", get(ledger))
        .route("/api/v1/evolution/reflect", post(reflect))
        .route("/api/v1/evolution/{id}/rollback", post(rollback))
        .layer(DefaultBodyLimit::max(16 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(token, local_access))
        .with_state(app)
}

// Desktop-only mutations share paths with some mobile reads. Match both path and verb.
fn mobile_method(path: &str) -> Option<Method> {
    match path {
        "/health"
        | "/api/v1/providers"
        | "/api/v1/skills"
        | "/api/v1/memory"
        | "/api/v1/memory/search"
        | "/api/v1/evolution" => Some(Method::GET),
        "/api/v1/chat"
        | "/api/v1/chat/stream"
        | "/api/v1/providers/ping"
        | "/api/v1/providers/sync-loom" => Some(Method::POST),
        "/api/v1/providers/config" => Some(Method::PUT),
        _ if path
            .strip_prefix("/api/v1/skills/")
            .is_some_and(crate::store::slug) =>
        {
            Some(Method::GET)
        }
        _ if path
            .strip_prefix("/api/v1/evolution/")
            .and_then(|tail| tail.strip_suffix("/rollback"))
            .is_some_and(|id| id.parse::<i64>().is_ok_and(|n| n > 0)) =>
        {
            Some(Method::POST)
        }
        _ => None,
    }
}

#[derive(Clone, Copy)]
struct MobileAccess;

async fn local_access(
    State(token): State<Option<String>>,
    mut req: Request,
    next: Next,
) -> Response {
    let lan = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .is_some_and(|c| !c.0.ip().is_loopback());
    let mobile = mobile_method(req.uri().path());
    let preflight = req.method() == Method::OPTIONS;
    let origin = req.headers().get(header::ORIGIN).cloned();
    let deny = || {
        (
            StatusCode::FORBIDDEN,
            Json(json!({"error":"Local harness access only"})),
        )
            .into_response()
    };
    if let Some(h) = req.headers().get(header::HOST) {
        let host = h
            .to_str()
            .ok()
            .and_then(|s| s.parse::<axum::http::uri::Authority>().ok());
        if !host.is_some_and(|h| {
            h.host() == "localhost"
                || h.host()
                    .trim_matches(['[', ']'])
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| mobile.is_some() || ip.is_loopback())
        }) {
            return deny();
        }
    }
    let mut restricted = lan;
    if let Some(value) = &origin {
        let Ok(raw) = value.to_str() else {
            return deny();
        };
        let Ok(url) = reqwest::Url::parse(raw) else {
            return deny();
        };
        if url.path() != "/"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return deny();
        }
        let own = req
            .headers()
            .get(header::HOST)
            .and_then(|h| h.to_str().ok())
            .and_then(|host| reqwest::Url::parse(&format!("http://{host}")).ok());
        let same_origin =
            providers::local_host(&url) && own.is_some_and(|own| own.origin() == url.origin());
        if !same_origin {
            let local_chat = matches!(req.uri().path(), "/api/v1/chat" | "/api/v1/chat/stream")
                && matches!(url.scheme(), "http" | "https")
                && providers::local_host(&url);
            let devtools = local_chat
                || (url.scheme() == "http"
                    && matches!(url.host_str(), Some("127.0.0.1" | "localhost")))
                || matches!(
                    raw,
                    "https://servicewechat.com" | "https://developers.weixin.qq.com"
                );
            if !devtools {
                return deny();
            }
            restricted = true;
        }
    }
    if restricted {
        let Some(method) = &mobile else { return deny() };
        let permitted = if preflight {
            req.headers()
                .get(header::ACCESS_CONTROL_REQUEST_METHOD)
                .is_none_or(|h| h.as_bytes() == method.as_str().as_bytes())
        } else {
            req.method() == method
        };
        if !permitted {
            return deny();
        }
        req.extensions_mut().insert(MobileAccess);
    }
    let supplied = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "));
    let mut res = if lan && (token.is_none() || (!preflight && supplied != token.as_deref())) {
        deny()
    } else if preflight {
        Response::builder()
            .status(StatusCode::NO_CONTENT)
            .body(Body::empty())
            .unwrap()
    } else {
        next.run(req).await
    };
    let h = res.headers_mut();
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(o) = origin {
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o);
    }
    if preflight {
        h.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            if restricted {
                HeaderValue::from_str(mobile.as_ref().unwrap().as_str()).unwrap()
            } else {
                HeaderValue::from_static("GET, PUT, POST, OPTIONS")
            },
        );
        h.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Content-Type, Accept, Authorization"),
        );
        h.insert(
            "access-control-allow-private-network",
            HeaderValue::from_static("true"),
        );
    }
    res
}
async fn list_providers(State(a): State<App>) -> Api {
    output(&a, providers::list(&a).await?)
}
async fn configure(
    State(a): State<App>,
    mobile: Option<Extension<MobileAccess>>,
    Json(v): Json<Value>,
) -> Api {
    if mobile.is_some()
        && !v.as_object().is_some_and(|obj| {
            obj.keys()
                .all(|k| matches!(k.as_str(), "defaultProvider" | "defaultModel"))
        })
    {
        return Err(Error(
            StatusCode::FORBIDDEN,
            "Use the local console for provider credentials and endpoints".into(),
        ));
    }
    output(&a, providers::configure(&a, v)?)
}
async fn sync(State(a): State<App>) -> Api {
    output(&a, providers::sync(&a).await?)
}
async fn ping(State(a): State<App>, v: Option<Json<Value>>) -> Api {
    let v = v.map(|j| j.0).unwrap_or_default();
    output(
        &a,
        providers::ping(&a, v["provider"].as_str(), v["model"].as_str()).await?,
    )
}
async fn chat(State(a): State<App>, Json(q): Json<Value>) -> Api {
    Ok(Json(
        agent::chat(&a, serde_json::from_value(q)?, None).await?,
    ))
}
async fn stream(State(a): State<App>, Json(q): Json<Value>) -> Result<impl IntoResponse> {
    let q = serde_json::from_value::<agent::Chat>(q)?;
    let keys = providers::load(&a)?.secrets();
    let stream = async_stream::stream! {
        let(tx,mut rx)=tokio::sync::mpsc::channel(32);
        let work=async move{let sink=Sink{tx,secrets:keys};agent::chat(&a,q,Some(&sink)).await};tokio::pin!(work);
        let result=loop{tokio::select!{Some((kind,v))=rx.recv()=>yield Ok::<_,Infallible>(Event::default().event(kind).data(v.to_string())),result=&mut work=>break result}};
        while let Ok((kind,v))=rx.try_recv(){yield Ok(Event::default().event(kind).data(v.to_string()));}
        let (kind,data)=match result{Ok(v)=>("done",v),Err(e)=>("error",json!({"error":e.1}))};yield Ok(Event::default().event(kind).data(data.to_string()));
    };
    Ok(Sse::new(stream).keep_alive(KeepAlive::default()))
}
async fn get_prompts(State(a): State<App>) -> Api {
    output(&a, prompts::get(&a)?)
}
async fn put_prompts(State(a): State<App>, Json(v): Json<Value>) -> Api {
    output(&a, prompts::put(&a, &v)?)
}
async fn list_skills(State(a): State<App>) -> Api {
    output(&a, json!(skills::list(&a)?))
}
async fn view_skill(State(a): State<App>, Path(n): Path<String>) -> Api {
    output(&a, json!({"name":n,"content":skills::view(&a,&n)?}))
}
async fn edit_skill(State(a): State<App>, Path(n): Path<String>, Json(v): Json<Value>) -> Api {
    output(
        &a,
        evolution::edit(
            &a,
            &skills::path(&n)?,
            field(&v, "content")?,
            "Operator skill edit",
            "admin",
            false,
        )?,
    )
}
async fn get_mcp(State(a): State<App>) -> Api {
    output(&a, json!(mcp::config(&a)?))
}
async fn put_mcp(State(a): State<App>, Json(v): Json<Value>) -> Api {
    output(&a, mcp::put(&a, serde_json::from_value(v)?)?)
}
async fn test_mcp(State(a): State<App>, Json(v): Json<Value>) -> Api {
    output(&a, mcp::test(&a, &v).await?)
}
async fn get_memory(State(a): State<App>) -> Api {
    output(&a, memory::show(&a)?)
}
async fn put_memory(State(a): State<App>, Json(v): Json<Value>) -> Api {
    output(
        &a,
        memory::write(
            &a,
            field(&v, "file")?,
            field(&v, "content")?,
            v["mode"] == "append",
            "admin",
        )?,
    )
}
#[derive(Deserialize)]
struct Search {
    #[serde(alias = "query")]
    q: String,
    limit: Option<usize>,
}
async fn search(State(a): State<App>, Query(q): Query<Search>) -> Api {
    output(&a, memory::search(&a, &q.q, q.limit.unwrap_or(10))?)
}
async fn ledger(State(a): State<App>) -> Api {
    output(&a, evolution::list(&a)?)
}
async fn reflect(State(a): State<App>, v: Option<Json<Value>>) -> Api {
    let v = v.map(|j| j.0).unwrap_or_default();
    output(
        &a,
        evolution::reflect(&a, v["sessionId"].as_str(), true, None).await?,
    )
}
async fn rollback(State(a): State<App>, Path(id): Path<i64>) -> Api {
    output(&a, evolution::rollback(&a, id)?)
}
pub async fn serve(a: App, bind: SocketAddr) -> Result<()> {
    if !bind.ip().is_loopback() {
        eprintln!(
            "LAN assistant requests require Authorization: Bearer with ANXINYA_LAN_TOKEN. The desktop console is loopback-only."
        );
    }
    let listener = tokio::net::TcpListener::bind(bind).await.map_err(|e| {
        Error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Cannot bind {bind}: {e}"),
        )
    })?;
    eprintln!("安心芽 admin: http://{}/admin", listener.local_addr()?);
    axum::serve(
        listener,
        router(a).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use tower::ServiceExt;

    #[tokio::test]
    async fn lan_assistant_requires_token_and_keeps_desktop_management_local() {
        let dir = tempfile::tempdir().unwrap();
        let router = router_with_token(App::open(dir.path()).unwrap(), Some("fixture".into()));
        for (method, path, token, body, expected) in [
            ("OPTIONS", "/health", "", "", StatusCode::NO_CONTENT),
            ("GET", "/health", "", "", StatusCode::FORBIDDEN),
            ("GET", "/health", "incorrect", "", StatusCode::FORBIDDEN),
            ("GET", "/health", "fixture", "", StatusCode::OK),
            ("GET", "/admin", "fixture", "", StatusCode::FORBIDDEN),
            ("GET", "/api/v1/memory", "fixture", "", StatusCode::OK),
            (
                "PUT",
                "/api/v1/memory",
                "fixture",
                "{}",
                StatusCode::FORBIDDEN,
            ),
            (
                "PUT",
                "/api/v1/providers/config",
                "fixture",
                r#"{"defaultProvider":"glm"}"#,
                StatusCode::OK,
            ),
            (
                "PUT",
                "/api/v1/providers/config",
                "fixture",
                r#"{"maxSteps":4}"#,
                StatusCode::FORBIDDEN,
            ),
        ] {
            let req = Request::builder()
                .uri(path)
                .method(method)
                .extension(ConnectInfo(
                    "192.168.1.2:5500".parse::<SocketAddr>().unwrap(),
                ))
                .header(header::HOST, "192.168.1.10:4399")
                .header(header::ORIGIN, "https://servicewechat.com")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::AUTHORIZATION, format!("Bearer {token}"))
                .body(Body::from(body))
                .unwrap();
            let res = router.clone().oneshot(req).await.unwrap();
            assert_eq!(res.status(), expected, "{method} {path}");
            if path == "/health" && expected == StatusCode::OK {
                let value: Value =
                    serde_json::from_slice(&to_bytes(res.into_body(), 256).await.unwrap()).unwrap();
                assert_eq!(
                    value,
                    json!({"ok":true,"service":"anxinya-harness","runtime":"rust"})
                );
            }
        }
    }
}

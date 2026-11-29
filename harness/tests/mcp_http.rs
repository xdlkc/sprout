use anxinya_harness::{App, mcp};
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::any,
};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

#[derive(Clone, Default)]
struct Peer(Arc<Mutex<Vec<(String, Value)>>>);
async fn peer(
    State(s): State<Peer>,
    method: Method,
    h: HeaderMap,
    bytes: axum::body::Bytes,
) -> Response {
    if method == Method::DELETE {
        assert_eq!(h["mcp-session-id"], "session-mcp");
        s.0.lock().unwrap().push(("DELETE".into(), Value::Null));
        return StatusCode::NO_CONTENT.into_response();
    }
    let v: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(v["jsonrpc"], "2.0");
    let method = v["method"].as_str().unwrap();
    let p = &v["params"];
    s.0.lock().unwrap().push((method.into(), p.clone()));
    if method != "initialize" {
        assert_eq!(h["mcp-session-id"], "session-mcp");
        assert_eq!(h["mcp-protocol-version"], "2025-03-26");
    }
    assert!(h["accept"].to_str().unwrap().contains("text/event-stream"));
    let res = match method {
        "initialize" => {
            json!({"protocolVersion":"2025-03-26","capabilities":{"tools":{},"prompts":{}},"serverInfo":{"name":"fixture","version":"1"}})
        }
        "notifications/initialized" => return StatusCode::ACCEPTED.into_response(),
        "tools/list" if p.get("cursor").is_none() => {
            json!({"tools":[{"name":"first","inputSchema":{"type":"object"}}],"nextCursor":"page2"})
        }
        "tools/list" => {
            assert_eq!(p["cursor"], "page2");
            json!({"tools":[{"name":"echo","description":"Echo input","inputSchema":{"type":"object","properties":{"text":{"type":"string"}}}}]})
        }
        "prompts/list" => {
            json!({"prompts":[{"name":"review","arguments":[{"name":"topic","required":true}]}]})
        }
        "prompts/get" => {
            json!({"messages":[{"role":"user","content":{"type":"text","text":format!("Review {}",p["arguments"]["topic"].as_str().unwrap())}}]})
        }
        "tools/call" => json!({"content":[{"type":"text","text":p["arguments"]["text"]}]}),
        _ => return StatusCode::BAD_REQUEST.into_response(),
    };
    let envelope = json!({"jsonrpc":"2.0","id":v["id"],"result":res});
    if method == "initialize" {
        return ([("mcp-session-id", "session-mcp")], Json(envelope)).into_response();
    }
    if method == "tools/call" {
        let notification = json!({"jsonrpc":"2.0","method":"notifications/progress","params":{}});
        return (
            [("content-type", "text/event-stream")],
            format!("data: {notification}\r\n\r\ndata: {envelope}\r\n\r\n"),
        )
            .into_response();
    }
    Json(envelope).into_response()
}
#[tokio::test]
async fn http_session_negotiation_pagination_tool_sse_and_prompts() {
    let dir = tempfile::tempdir().unwrap();
    let a = App::open(dir.path()).unwrap();
    let state = Peer::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let mock = Router::new()
        .route("/mcp", any(peer))
        .with_state(state.clone());
    tokio::spawn(async move { axum::serve(listener, mock).await.unwrap() });
    mcp::put(&a,serde_json::from_value(json!({"servers":[{"name":"demo","transport":"http","url":format!("http://{addr}/mcp")}]})).unwrap()).await.unwrap();
    let mut pool = mcp::Pool::open(
        &a,
        &anxinya_harness::platform::Platform::load(&a)
            .await
            .unwrap()
            .config
            .mcp,
    )
    .await
    .unwrap();
    assert!(pool.errors.is_empty(), "{:?}", pool.errors);
    assert_eq!(pool.tools.len(), 2);
    assert_eq!(pool.prompts[0]["template"], "Review {topic}");
    assert_eq!(
        pool.call("mcp__demo__echo", &json!({"text":"核对日记"}))
            .await
            .unwrap()["content"][0]["text"],
        "核对日记"
    );
    pool.close().await;
    let v = mcp::test(
        &a,
        &json!({"name":"demo","prompt":"review","arguments":{"topic":"lunch"}}),
    )
    .await
    .unwrap();
    assert_eq!(
        v["prompt"]["messages"][0]["content"]["text"],
        "Review lunch"
    );
    let log = state.0.lock().unwrap();
    assert_eq!(log.iter().filter(|(m, _)| m == "DELETE").count(), 2);
    assert_eq!(log[1].0, "notifications/initialized");
}

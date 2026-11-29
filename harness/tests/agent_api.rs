use anxinya_harness::{App, providers, server};
use axum::{
    Json, Router,
    body::{Body, to_bytes},
    extract::State,
    http::{HeaderMap, Request, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::any,
};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};
use tower::ServiceExt;

#[derive(Clone)]
struct Seen {
    path: String,
    headers: HeaderMap,
    body: Value,
}
enum MockReply {
    Json(Value),
    Sse(String),
    Fail,
}
#[derive(Clone, Default)]
struct Mock {
    seen: Arc<Mutex<Vec<Seen>>>,
    replies: Arc<Mutex<VecDeque<MockReply>>>,
}
impl Mock {
    async fn start(replies: Vec<MockReply>) -> (Self, String) {
        let s = Self::default();
        s.replies.lock().unwrap().extend(replies);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let app = Router::new().fallback(any(mock)).with_state(s.clone());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (s, format!("http://{addr}/v1"))
    }
    fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}
async fn mock(
    State(s): State<Mock>,
    uri: Uri,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let v: Value = serde_json::from_slice(&body).unwrap_or_default();
    s.seen.lock().unwrap().push(Seen {
        path: uri.path().into(),
        headers,
        body: v,
    });
    match s.replies.lock().unwrap().pop_front() {
        Some(MockReply::Json(v)) => Json(v).into_response(),
        Some(MockReply::Sse(data)) => {
            ([("content-type", "text/event-stream")], data).into_response()
        }
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}
fn oa(msg: Value) -> MockReply {
    MockReply::Json(json!({"choices":[{"message":msg}]}))
}
fn text(s: &str) -> MockReply {
    oa(json!({"role":"assistant","content":s}))
}
fn tool(name: &str, args: Value) -> MockReply {
    oa(
        json!({"role":"assistant","content":null,"reasoning_content":"opaque reasoning to replay","tool_calls":[{"id":"t1","type":"function","function":{"name":name,"arguments":args.to_string()}}]}),
    )
}
fn app(base: &str) -> (tempfile::TempDir, App) {
    let d = tempfile::tempdir().unwrap();
    let a = App::open(d.path()).unwrap();
    providers::configure(
        &a,
        json!({"loomBaseUrl":base,"loomApiKey":"fixture-local-gateway"}),
    )
    .unwrap();
    (d, a)
}
async fn request(a: &App, method: &str, path: &str, data: Option<Value>) -> (StatusCode, String) {
    let mut b = Request::builder().method(method).uri(path);
    if data.is_some() {
        b = b.header("content-type", "application/json");
    }
    let req = b
        .body(Body::from(data.map(|v| v.to_string()).unwrap_or_default()))
        .unwrap();
    let res = server::router(a.clone()).oneshot(req).await.unwrap();
    let status = res.status();
    (
        status,
        String::from_utf8(
            to_bytes(res.into_body(), usize::MAX)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap(),
    )
}
async fn api(a: &App, method: &str, path: &str, data: Option<Value>) -> Value {
    let (status, text) = request(a, method, path, data).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    serde_json::from_str(&text).unwrap()
}
fn pic() -> Value {
    json!({"dataUrl":"data:image/png;base64,AQID","mimeType":"image/png","caption":"Label"})
}
#[tokio::test]
async fn meal_skill_trace_and_pump_proposal_use_the_mobile_chat_contract() {
    let (up, base) = Mock::start(vec![
        tool("skill_view", json!({"name":"postpartum-diet-lactation"})),
        tool("baby_context_analyze", json!({})),
        tool(
            "propose_journal_entry",
            json!({"type":"breast","fields":{"way":"吸奶器","side":"双侧","pumpedMl":130}}),
        ),
        text("请核对吸奶记录。"),
    ])
    .await;
    let (_dir, app) = app(&base);
    let reply = api(&app, "POST", "/api/v1/chat", Some(json!({
        "message":"请记吸奶","babyContext":{"baby":{"id":"baby"},"day":"2026-06-14",
          "records":[{"type":"breast","way":"吸奶器","pumpedMl":80,"day":"2026-06-14","duration":900000}]}
    }))).await;
    let seen = up.seen();
    // Kimi validates every advertised property, including tools it never calls.
    for tool in seen[0].body["tools"].as_array().unwrap() {
        let properties = tool["function"]["parameters"]["properties"]
            .as_object()
            .unwrap();
        assert!(properties.values().all(|p| p["type"].is_string()), "{tool}");
    }
    let result_after = |index: usize| -> Value {
        let last = seen[index].body["messages"]
            .as_array()
            .unwrap()
            .last()
            .unwrap();
        serde_json::from_str(last["content"].as_str().unwrap()).unwrap()
    };
    let skill = result_after(1);
    let foods = skill["catalogFoods"].as_array().unwrap();
    assert_eq!(foods.len(), 100);
    assert!(foods.contains(&json!("无糖酸奶")));
    assert!(reply["trace"].as_array().unwrap().iter().any(
        |event| event["type"] == "tool.result" && event["skill"] == "postpartum-diet-lactation"
    ));
    let daily = &result_after(2)["daily"];
    assert_eq!(daily["feedingCount"], 0);
    assert_eq!(daily["pumpedMl"], 80.);
    assert_eq!(daily["breastMinutes"], 0.);
    let card = &reply["proposedActions"][0];
    assert_eq!(card["babyId"], "baby");
    assert_eq!(
        card["fields"],
        json!({"way":"吸奶器","side":"双侧","pumpedMl":130})
    );
}
#[tokio::test]
async fn openai_replays_reasoning_and_cards_history_and_fts_survive_reopen() {
    let (up, base) = Mock::start(vec![
        tool(
            "propose_journal_entry",
            json!({"type":"growth","fields":{"weight":5.7}}),
        ),
        text("记录卡已准备好。"),
        text("这里有之前的体重。"),
    ])
    .await;
    let (dir, a) = app(&base);
    let v = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"请记录体重","sessionId":"family","images":[pic()]})),
    )
    .await;
    assert_eq!(
        v["proposedActions"][0]["fields"],
        json!({"weight":5.7,"growthKeys":["weight"]})
    );
    assert_eq!(v["status"], "completed");
    let calls = up.seen();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0].path, "/v1/chat/completions");
    assert_eq!(calls[0].headers["x-loom-harness"], "anxinya-harness");
    assert_eq!(calls[0].headers["x-loom-session-id"], "family");
    let ms = calls[1].body["messages"].as_array().unwrap();
    assert_eq!(ms[1]["content"][2]["image_url"]["url"], pic()["dataUrl"]);
    assert_eq!(ms[2]["reasoning_content"], "opaque reasoning to replay");
    assert_eq!(ms[3]["tool_call_id"], "t1");
    drop(a);
    let b = App::open(dir.path()).unwrap();
    let search = api(
        &b,
        "GET",
        "/api/v1/memory/search?q=%E4%BD%93%E9%87%8D",
        None,
    )
    .await;
    assert_eq!(search[0]["sessionId"], "family");
    api(
        &b,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"再说一次","sessionId":"family"})),
    )
    .await;
    assert!(
        up.seen()[2].body["messages"][1]["content"]
            .as_str()
            .unwrap()
            .contains("请记录体重")
    );
    let db = rusqlite::Connection::open(dir.path().join("harness.sqlite3")).unwrap();
    let trace: String = db
        .query_row("SELECT trace FROM turns LIMIT 1", [], |r| r.get(0))
        .unwrap();
    assert!(trace.contains("tool.result"));
    assert!(!trace.contains("opaque reasoning"));
    assert!(!trace.contains("base64"));
}
#[tokio::test]
async fn text_only_providers_receive_structured_vision_observations() {
    for id in ["glm", "minimax", "deepseek"] {
        let (up, base) = Mock::start(vec![
            text(r#"{"ingredients":["tofu"],"uncertainties":["portion"]}"#),
            text("Visible tofu"),
        ])
        .await;
        let (_d, a) = app(&base);
        let v = api(
            &a,
            "POST",
            "/api/v1/chat",
            Some(json!({"provider":id,"images":[pic()],"message":"What's visible?"})),
        )
        .await;
        assert_eq!(v["trace"][0]["type"], "vision.routed");
        let seen = up.seen();
        assert_eq!(seen.len(), 2);
        assert_eq!(seen[0].body["model"], "kimi/k3.1-pro");
        assert!(seen[0].body.to_string().contains("data:image/png"));
        assert!(seen[0].body.get("tools").is_none());
        assert!(!seen[1].body.to_string().contains("base64"));
        assert!(
            seen[1].body["messages"][1]["content"]
                .as_str()
                .unwrap()
                .contains("tofu")
        );
        assert_eq!(seen[1].body["model"], v["model"]);
    }
}
#[tokio::test]
async fn anthropic_native_images_signed_thinking_and_batched_tool_results() {
    let blocks = json!([{"type":"thinking","thinking":"opaque","signature":"signed"},{"type":"tool_use","id":"a","name":"skill_list","input":{}},{"type":"tool_use","id":"b","name":"memory_read","input":{}}]);
    let (up, base) = Mock::start(vec![
        MockReply::Json(json!({"content":blocks})),
        MockReply::Json(json!({"content":[{"type":"text","text":"Done"}]})),
    ])
    .await;
    let (d, a) = app(&base);
    let patch = json!({"providers":[{"id":"custom","protocol":"anthropic","baseUrl":base,"apiKey":"opaque-private-value","models":[{"id":"vision","vision":true}]}],"defaultProvider":"custom"});
    let public = api(&a, "PUT", "/api/v1/providers/config", Some(patch)).await;
    assert!(!public.to_string().contains("opaque-private-value"));
    assert_eq!(public["providers"][4]["hasKey"], true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(d.path().join("providers.private.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
    let v = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"inspect","images":[pic(),{"url":"https://example.org/label.jpg"}]})),
    )
    .await;
    assert_eq!(v["message"], "Done");
    let s = up.seen();
    assert_eq!(s.len(), 2);
    assert_eq!(s[0].path, "/v1/messages");
    assert_eq!(s[0].headers["x-api-key"], "opaque-private-value");
    assert_eq!(s[0].headers["anthropic-version"], "2023-06-01");
    let first = &s[0].body["messages"][0]["content"];
    assert_eq!(
        first[2]["source"],
        json!({"type":"base64","media_type":"image/png","data":"AQID"})
    );
    assert_eq!(first[3]["source"]["type"], "url");
    assert!(s[0].body["tools"][0]["input_schema"].is_object());
    let ms = &s[1].body["messages"];
    assert_eq!(ms[1]["content"], blocks);
    assert_eq!(ms[2]["content"][0]["tool_use_id"], "a");
    assert_eq!(ms[2]["content"][1]["tool_use_id"], "b");
}
#[tokio::test]
async fn discovery_ping_and_provider_errors_are_public_and_bounded() {
    let catalog = json!({"data":[{"id":"kimi/k3.1-pro"},{"id":"glm/new","input":["text","image"]},{"id":"longcat/lc"},{"id":"zenmux/z"},{"id":"foreign/unlisted"}]});
    let (up, base) = Mock::start(vec![
        MockReply::Json(catalog.clone()),
        MockReply::Json(catalog),
        text("ok"),
        MockReply::Fail,
    ])
    .await;
    let (_d, a) = app(&base);
    let v = api(&a, "GET", "/api/v1/providers", None).await;
    assert_eq!(v["loomHealth"]["ok"], true);
    let v = api(&a, "POST", "/api/v1/providers/sync-loom", None).await;
    let ps = v["providers"].as_array().unwrap();
    assert_eq!(ps.len(), 6);
    assert!(
        ps.iter().find(|p| p["id"] == "glm").unwrap()["models"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| m["id"] == "glm/new" && m["vision"] == true)
    );
    let v = api(
        &a,
        "POST",
        "/api/v1/providers/ping",
        Some(json!({"provider":"deepseek"})),
    )
    .await;
    assert_eq!(v["ok"], true);
    assert_eq!(up.seen()[2].body["max_tokens"], 8);
    let v = api(
        &a,
        "POST",
        "/api/v1/providers/ping",
        Some(json!({"provider":"kimi"})),
    )
    .await;
    assert_eq!(v["ok"], false);
    assert!(v["error"].as_str().unwrap().contains("503"));
    let (s, _) = request(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({"visionProvider":"glm","visionModel":"glm/glm-5.3"})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}
fn sse(rows: &[Value]) -> MockReply {
    MockReply::Sse(
        rows.iter()
            .map(|v| format!("data: {v}\r\n\r\n"))
            .collect::<String>()
            + "data: [DONE]\r\n\r\n",
    )
}
#[tokio::test]
async fn live_sse_reassembles_fragmented_tool_arguments_reasoning_and_reply() {
    let upstream = sse(&[
        json!({"choices":[{"delta":{"reasoning_content":"think ","tool_calls":[{"index":0,"id":"q","function":{"name":"skill_view","arguments":"{\"name\":"}}]}}]}),
        json!({"choices":[{"delta":{"reasoning_content":"again","tool_calls":[{"index":0,"function":{"arguments":"\"infant-care-routines\"}"}}]},"finish_reason":"tool_calls"}]}),
    ]);
    let final_text = sse(&[
        json!({"choices":[{"delta":{"content":"第一句。"}}]}),
        json!({"choices":[{"delta":{"content":"More."},"finish_reason":"stop"}]}),
    ]);
    let (up, base) = Mock::start(vec![upstream, final_text]).await;
    let (_d, a) = app(&base);
    let (s, body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"provider":"deepseek","message":"hello"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    for name in ["tool.call", "tool.result", "delta", "done"] {
        assert!(body.contains(&format!("event: {name}")), "{body}");
    }
    assert!(!body.contains("think again"));
    assert!(body.contains("第一句。More."));
    let calls = up.seen();
    assert_eq!(calls[0].body["stream"], true);
    assert_eq!(
        calls[1].body["messages"][2]["reasoning_content"],
        "think again"
    );
}
#[tokio::test]
async fn invalid_images_and_disabled_providers_never_reach_upstream() {
    let (up, base) = Mock::start(vec![]).await;
    let (_d, a) = app(&base);
    api(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({"providers":[{"id":"glm","enabled":false}]})),
    )
    .await;
    for q in [
        json!({"message":"x","provider":"glm"}),
        json!({"images":[{"dataUrl":"data:image/png;base64,??"}]}),
        json!({"images":[{"url":"file:///invalid"}]}),
        json!({"message":"x","maxSteps":0}),
    ] {
        assert_eq!(
            request(&a, "POST", "/api/v1/chat", Some(q)).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    assert!(up.seen().is_empty());
}
#[tokio::test]
async fn tool_failure_is_recoverable_and_max_steps_is_enforced() {
    let (up, base) = Mock::start(vec![
        tool("skill_view", json!({"name":"missing"})),
        tool("skill_list", json!({})),
    ])
    .await;
    let (_d, a) = app(&base);
    let v = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"hello","maxSteps":2})),
    )
    .await;
    assert_eq!(v["status"], "max_steps");
    assert!(
        v["trace"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["isError"] == true)
    );
    assert_eq!(up.seen().len(), 2);
}
#[tokio::test]
async fn mcp_stdio_tool_and_prompt_are_discovered_and_used_in_chat() {
    let (up, base) = Mock::start(vec![
        tool(
            "mcp__journal__skill_view",
            json!({"name":"postpartum-diet-lactation"}),
        ),
        text("Loaded"),
    ])
    .await;
    let (d, a) = app(&base);
    let binary = env!("CARGO_BIN_EXE_anxinya-harness");
    api(&a,"PUT","/api/v1/mcp",Some(json!({"servers":[{"name":"journal","transport":"stdio","command":binary,"args":["mcp-serve","--data-dir",d.path()]}]}))).await;
    let v = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"use journal skill"})),
    )
    .await;
    assert_eq!(v["message"], "Loaded");
    let seen = up.seen();
    assert!(
        seen[0].body["tools"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["function"]["name"] == "mcp__journal__skill_view")
    );
    assert!(
        seen[0].body["messages"][0]["content"]
            .as_str()
            .unwrap()
            .contains("请核对宝宝照护记录")
    );
    assert!(
        seen[1].body["messages"][3]["content"]
            .as_str()
            .unwrap()
            .contains("产后饮食")
    );
}

#[tokio::test]
async fn anthropic_sse_replays_signed_thinking_and_fragmented_tool_input() {
    let frames = |events: Vec<Value>| {
        MockReply::Sse(
            events
                .iter()
                .map(|v| format!("event: {}\ndata: {v}\n\n", v["type"].as_str().unwrap()))
                .collect(),
        )
    };
    let first = frames(vec![
        json!({"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}),
        json!({"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"internal"}}),
        json!({"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"abc"}}),
        json!({"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"t1","name":"memory_search","input":{}}}),
        json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"query\":"}}),
        json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\"test\"}"}}),
        json!({"type":"message_stop"}),
    ]);
    let second = frames(vec![
        json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}),
        json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"No previous entries."}}),
        json!({"type":"message_stop"}),
    ]);
    let (up, base) = Mock::start(vec![first, second]).await;
    let (_d, a) = app(&base);
    providers::configure(
        &a,
        json!({"providers":[{"id":"kimi","protocol":"anthropic"}]}),
    )
    .unwrap();
    let (_, body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"message":"show past entries"})),
    )
    .await;
    assert!(body.contains("event: done"), "{body}");
    assert!(!body.contains("internal"));
    let seen = up.seen();
    assert_eq!(seen[0].headers["x-api-key"], "fixture-local-gateway");
    assert_eq!(seen[0].path, "/v1/messages");
    assert_eq!(
        seen[1].body["messages"][1]["content"][0]["signature"],
        "abc"
    );
    assert_eq!(
        seen[1].body["messages"][1]["content"][1]["input"],
        json!({"query":"test"})
    );
}
#[tokio::test]
async fn admin_routes_and_guarded_llm_reflection_work_through_http() {
    let reflect = json!({"facts":["Use grams"],"proposal":{"target":"prompt","content":"Verify the package unit before preparing the inventory card.","reason":"Family unit preference"}});
    let (up, base) = Mock::start(vec![text("Understood."), text(&reflect.to_string())]).await;
    let (_d, a) = app(&base);
    let (s, html) = request(&a, "GET", "/admin", None).await;
    assert_eq!(s, StatusCode::OK);
    assert!(html.contains("安心芽"));
    api(
        &a,
        "PUT",
        "/api/v1/prompts",
        Some(json!({"operatorPrompt":"Use short sentences."})),
    )
    .await;
    api(
        &a,
        "PUT",
        "/api/v1/memory",
        Some(json!({"file":"MEMORY.md","content":"Prefer morning summaries."})),
    )
    .await;
    let snapshot = json!({"active":"a","day":"2026-10-03","utcOffsetMinutes":480,"babies":[{"id":"a","days":{"2026-10-03":{"meals":[{"foods":["西兰花"],"time":"12:15"}]}}},{"id":"b","name":"other-sibling"}]});
    let v=api(&a,"POST","/api/v1/chat",Some(json!({"message":"Remember: Use grams","sessionId":"reflect-me","babyContext":snapshot}))).await;
    assert_eq!(v["reflection"]["source"], "model");
    let prompt = up.seen()[0].body["messages"][0]["content"]
        .as_str()
        .unwrap()
        .to_owned();
    for expected in [
        "Use short sentences.",
        "Prefer morning summaries.",
        "西兰花",
        "pediatric safety",
        "infant-care-routines",
    ] {
        assert!(prompt.contains(expected), "{expected}");
    }
    assert!(!prompt.contains("other-sibling"));
    let p = api(&a, "GET", "/api/v1/prompts", None).await;
    assert_eq!(p["guidance"], reflect["proposal"]["content"]);
    let ledger = api(&a, "GET", "/api/v1/evolution", None).await;
    let id = ledger[0]["id"].as_i64().unwrap();
    assert_eq!(ledger[0]["trigger_session_id"], "reflect-me");
    let rollback = api(
        &a,
        "POST",
        &format!("/api/v1/evolution/{id}/rollback"),
        None,
    )
    .await;
    assert_eq!(rollback["status"], "rolled_back");
    let empty = api(
        &a,
        "POST",
        "/api/v1/evolution/reflect",
        Some(json!({"sessionId":"reflect-me"})),
    )
    .await;
    assert_eq!(empty["status"], "idle");
    assert_eq!(
        request(
            &a,
            "PUT",
            "/api/v1/prompts",
            Some(json!({"guardrails":"replace","operatorPrompt":"ok"}))
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
}
#[tokio::test]
async fn cross_origin_preflight_is_scoped_to_the_assistant() {
    let (_d, a) = app("http://127.0.0.1:0/v1");
    let router = server::router(a);
    for (path, method, origin, allowed) in [
        ("/health", "GET", "https://developers.weixin.qq.com", true),
        ("/api/v1/providers", "GET", "http://localhost:8000", true),
        (
            "/api/v1/providers/config",
            "PUT",
            "http://127.0.0.1:8000",
            true,
        ),
        (
            "/api/v1/providers/ping",
            "POST",
            "http://localhost:8000",
            true,
        ),
        (
            "/api/v1/providers/sync-loom",
            "POST",
            "http://localhost:8000",
            true,
        ),
        ("/api/v1/skills", "GET", "http://localhost:8000", true),
        (
            "/api/v1/skills/infant-care-routines",
            "GET",
            "http://localhost:8000",
            true,
        ),
        (
            "/api/v1/skills/infant-care-routines",
            "PUT",
            "http://localhost:8000",
            false,
        ),
        ("/api/v1/mcp", "GET", "http://localhost:8000", false),
        ("/api/v1/chat", "POST", "https://servicewechat.com", true),
        ("/api/v1/chat/stream", "POST", "http://localhost:8000", true),
        ("/api/v1/memory", "GET", "https://servicewechat.com", true),
        ("/api/v1/memory", "PUT", "https://servicewechat.com", false),
        (
            "/api/v1/memory/search",
            "GET",
            "https://servicewechat.com",
            true,
        ),
        (
            "/api/v1/evolution",
            "GET",
            "https://servicewechat.com",
            true,
        ),
        (
            "/api/v1/evolution/5/rollback",
            "POST",
            "https://servicewechat.com",
            true,
        ),
        (
            "/api/v1/evolution/reflect",
            "POST",
            "https://servicewechat.com",
            false,
        ),
        ("/api/v1/chat", "POST", "https://unrelated.example", false),
        ("/admin", "GET", "http://127.0.0.1:8000", false),
    ] {
        let res = router
            .clone()
            .oneshot(
                Request::builder()
                    .method("OPTIONS")
                    .uri(path)
                    .header("host", "127.0.0.1:4399")
                    .header("origin", origin)
                    .header("access-control-request-method", method)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        if allowed {
            assert_eq!(res.status(), StatusCode::NO_CONTENT);
            assert_eq!(res.headers()["access-control-allow-origin"], origin);
            assert_eq!(res.headers()["access-control-allow-methods"], method);
        } else {
            assert_eq!(res.status(), StatusCode::FORBIDDEN);
        }
    }
}
#[tokio::test]
async fn evolution_tool_rejects_credentials_and_request_cannot_raise_step_budget() {
    let bad = "---\nname: test-skill\ndescription: fixture\n---\napi_key=opaque-bad";
    let (up, base) = Mock::start(vec![
        tool(
            "evolve_skill",
            json!({"name":"test-skill","content":bad,"reason":"fixture"}),
        ),
        text("Kept the original."),
    ])
    .await;
    let (_d, a) = app(&base);
    providers::configure(&a, json!({"maxSteps":2})).unwrap();
    assert_eq!(
        request(
            &a,
            "POST",
            "/api/v1/chat",
            Some(json!({"message":"hello","maxSteps":3}))
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    let r = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"improve this skill"})),
    )
    .await;
    assert!(!r.to_string().contains("opaque-bad"));
    assert_eq!(up.seen().len(), 2);
    let rows = api(&a, "GET", "/api/v1/evolution", None).await;
    assert_eq!(rows[0]["status"], "rejected");
    assert!(!rows.to_string().contains("opaque-bad"));
}

#[tokio::test]
async fn eight_token_probe_accepts_reasoning_only_completions() {
    let(up,base)=Mock::start(vec![MockReply::Json(json!({"choices":[{"finish_reason":"length","message":{"role":"assistant","content":null,"reasoning_content":"reasoning only"}}]}))]).await;
    let (_d, a) = app(&base);
    let v = api(
        &a,
        "POST",
        "/api/v1/providers/ping",
        Some(json!({"provider":"kimi"})),
    )
    .await;
    assert_eq!(v["ok"], true);
    assert_eq!(up.seen()[0].body["max_tokens"], 8);
    assert!(!v.to_string().contains("reasoning only"));
}

#[tokio::test]
async fn ask_cli_encodes_local_images_and_prints_the_structured_response() {
    let (up, base) = Mock::start(vec![text("Read the label.")]).await;
    let (d, _app) = app(&base);
    let image = d.path().join("tray.png");
    std::fs::write(&image, [1_u8, 2, 3]).unwrap();
    let output = tokio::process::Command::new(env!("CARGO_BIN_EXE_anxinya-harness"))
        .args(["ask", "What is visible?", "--provider", "kimi", "--image"])
        .arg(image)
        .arg("--data-dir")
        .arg(d.path())
        .output()
        .await
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let v: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(v["message"], "Read the label.");
    assert_eq!(
        up.seen()[0].body["messages"][1]["content"][1]["image_url"]["url"],
        "data:image/png;base64,AQID"
    );
}

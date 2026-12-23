#[path = "support/gateway.rs"]
mod gateway;
#[path = "support/vendor_tls.rs"]
mod vendor_tls;
use anxinya_harness::{App, providers, security::Security, server, store::StoreBackend};
use axum::{
    Json, Router,
    body::{Body, to_bytes},
    extract::State,
    http::{HeaderMap, Request, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::any,
};
use gateway::{A, ADMIN, B, MASTER, Pg};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};
use tower::ServiceExt;

#[derive(Clone)]
struct Seen {
    path: String,
    query: String,
    headers: HeaderMap,
    body: Value,
    raw: String,
}
enum MockReply {
    Json(Value),
    Sse(String),
    Audio(Vec<u8>),
    BadRequest,
    Fail,
    Wait(Arc<tokio::sync::Notify>),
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
        let (listener, proxy) = vendor_tls::VendorListener::bind().await;
        let app = Router::new().fallback(any(mock)).with_state(s.clone());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (s, proxy)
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
    let raw = String::from_utf8_lossy(&body).into_owned();
    s.seen.lock().unwrap().push(Seen {
        path: uri.path().into(),
        query: uri.query().unwrap_or_default().into(),
        headers,
        body: v,
        raw,
    });
    let reply = s.replies.lock().unwrap().pop_front();
    match reply {
        Some(MockReply::Wait(release)) => {
            release.notified().await;
            Json(json!({"choices":[{"message":{"role":"assistant","content":"请立即急诊。"}}]}))
                .into_response()
        }
        Some(MockReply::Json(v)) => Json(v).into_response(),
        Some(MockReply::BadRequest) => StatusCode::BAD_REQUEST.into_response(),
        Some(MockReply::Sse(data)) => {
            ([("content-type", "text/event-stream")], data).into_response()
        }
        Some(MockReply::Audio(bytes)) => ([("content-type", "audio/mpeg")], bytes).into_response(),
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
async fn app(proxy: &str) -> (Pg, App) {
    let pg = Pg::start().await;
    let a = pg.app(vendor_tls::roots());
    configure_fixture(&a, proxy).await;
    (pg, a)
}
async fn configure_fixture(app: &App, proxy: &str) {
    let profiles: Vec<_> = ["kimi", "glm", "minimax", "deepseek"]
        .iter()
        .map(|id| json!({"id":id,"apiKey":format!("fixture-{id}")}))
        .collect();
    providers::configure(app, json!({"proxy":proxy,"providers":profiles}))
        .await
        .unwrap();
}
async fn request(
    a: &App,
    method: &str,
    path: &str,
    mut data: Option<Value>,
) -> (StatusCode, String) {
    let token = if path.starts_with("/api/v1/chat")
        || path.starts_with("/api/v1/speech")
        || path.starts_with("/v1/cloudrun/anxinya-harness/api/v1/speech")
    {
        if let Some(v) = data.as_mut() {
            v["familyCode"] = json!(A);
        }
        "jwt-a"
    } else {
        ADMIN
    };
    send(a, method, path, data, token).await
}
async fn send(
    a: &App,
    method: &str,
    path: &str,
    data: Option<Value>,
    token: &str,
) -> (StatusCode, String) {
    let mut b = Request::builder()
        .method(method)
        .uri(path)
        .header("authorization", format!("Bearer {token}"));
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
    let (_dir, app) = app(&base).await;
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
    assert!(
        foods.len() >= 200,
        "expected >= 200 foods, got {}",
        foods.len()
    );
    assert!(foods.contains(&json!("无糖酸奶")));
    assert!(foods.contains(&json!("花生猪蹄汤")));
    assert!(skill["postpartumExamples"]["月子汤饮"].is_array());
    assert_eq!(reply["provider"], "kimi");
    assert_eq!(reply["model"], "k3.1-pro");
    for field in ["trace", "reflection"] {
        assert!(reply.get(field).is_none());
    }
    let daily = &result_after(2)["daily"];
    assert_eq!(daily["feedingCount"], 0);
    assert_eq!(daily["pumpedMl"], 80.);
    assert_eq!(daily["pumpedMinutes"], 15.);
    assert_eq!(daily["breastMinutes"], 0.);
    let card = &reply["proposedActions"][0];
    assert_eq!(card["babyId"], "baby");
    assert_eq!(
        card["fields"],
        json!({"way":"吸奶器","side":"双侧","pumpedMl":130})
    );
}
#[tokio::test]
async fn recent_milestones_reach_the_model_and_moment_cards_require_confirmation() {
    let (up, base) = Mock::start(vec![
        tool("baby_context_analyze", json!({})),
        tool("propose_journal_entry", json!({"type":"moment","fields":{"text":" 今天能翻身了 ","tags":[" 抬头翻身 ","抬头翻身"]}})),
        text("请确认这条成长记录。"),
    ]).await;
    let (pg, app) = app(&base).await;
    pg.snapshot(A, json!({"babies":[{"id":"baby","records":[
        {"id":"smile","type":"moment","day":"2026-06-10","text":"对爸爸笑了","tags":["第一次笑"],"photos":["private-gallery-path"],"by":"private-author"},
        {"id":"past","type":"moment","day":"2026-06-07","text":"old-milestone"},
        {"id":"future","type":"moment","day":"2026-06-15","text":"future-milestone"}]},
        {"id":"sibling","records":[{"id":"other","type":"moment","day":"2026-06-12","text":"sibling-milestone"}]}]}));
    let reply = api(
        &app,
        "POST",
        "/api/v1/chat",
        Some(json!({"activeBabyId":"baby","day":"2026-06-14","message":"记下今天能翻身了"})),
    )
    .await;
    let calls = up.seen();
    let prompt = calls[0].body["messages"][0]["content"].as_str().unwrap();
    assert!(prompt.contains("对爸爸笑了") && prompt.contains("第一次笑"));
    for excluded in [
        "private-gallery-path",
        "private-author",
        "old-milestone",
        "future-milestone",
        "sibling-milestone",
    ] {
        assert!(!prompt.contains(excluded));
    }
    let message = calls[1].body["messages"]
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    let analysis: Value = serde_json::from_str(message["content"].as_str().unwrap()).unwrap();
    let recent = analysis["recentMoments"].as_array().unwrap();
    assert_eq!(recent.len(), 1);
    assert_eq!(recent[0]["text"], "对爸爸笑了");
    assert_eq!(recent[0]["tags"], json!(["第一次笑"]));
    assert_eq!(
        reply["proposedActions"],
        json!([{"type":"moment","title":"moment","babyId":"baby","fields":{"text":"今天能翻身了","tags":["抬头翻身"]},"requiresConfirmation":true}])
    );
}

#[test]
fn moment_proposals_validate_unicode_text_optional_tags_and_exclude_gallery_paths() {
    use anxinya_harness::domain::action;
    let propose = |fields| action(&json!({"type":"moment","fields":fields}));
    assert!(propose(json!({"text":"🌱".repeat(1000)})).is_ok());
    assert!(propose(json!({"text":"笑了","tags":[]})).is_ok());
    for fields in [
        json!({"text":"  "}),
        json!({"tags":["日常萌照"]}),
        json!({"text":"芽".repeat(1001)}),
        json!({"text":"笑了","tags":"标签"}),
        json!({"text":"笑了","tags":[1]}),
        json!({"text":"笑了","tags":[" "]}),
        json!({"text":"笑了","tags":vec!["tag";9]}),
        json!({"text":"笑了","photos":["private-photo"]}),
    ] {
        assert!(propose(fields).is_err());
    }
}

#[tokio::test]
async fn openai_replays_reasoning_and_retains_cards_history_and_recall() {
    let (up, base) = Mock::start(vec![
        tool(
            "propose_journal_entry",
            json!({"type":"growth","fields":{"weight":5.7}}),
        ),
        text("记录卡已准备好。"),
        text("这里有之前的体重。"),
    ])
    .await;
    let (pg, a) = app(&base).await;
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
    assert!(v.get("status").is_none());
    let calls = up.seen();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0].path, "/coding/v1/chat/completions");
    assert_eq!(calls[0].headers["host"], "api.kimi.com");
    assert_eq!(calls[0].headers["authorization"], "Bearer fixture-kimi");
    assert_eq!(calls[0].headers["user-agent"], "claude-code/1.0");
    assert_eq!(calls[0].body["model"], "k3.1-pro");
    let ms = calls[1].body["messages"].as_array().unwrap();
    assert_eq!(ms[1]["content"][2]["image_url"]["url"], pic()["dataUrl"]);
    assert_eq!(ms[2]["reasoning_content"], "opaque reasoning to replay");
    assert_eq!(ms[3]["tool_call_id"], "t1");
    drop(a);
    let b = pg.app(vendor_tls::roots());
    let search = api(
        &b,
        "GET",
        "/api/v1/admin/families/ALPHA001/recall?q=%E4%BD%93%E9%87%8D",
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
    assert!(
        pg.family_actions()
            .iter()
            .all(|(token, _, action)| action == "searchRecall" || token == "jwt-a")
    );
}
#[tokio::test]
async fn provider_defaults_use_native_images_or_vision_fallback() {
    for (id, model, host, path) in [
        (
            "glm",
            "glm-5.3",
            "open.bigmodel.cn",
            "/api/coding/paas/v4/chat/completions",
        ),
        (
            "minimax",
            "MiniMax-M3.1-Flash",
            "api.minimax.cn",
            "/v1/chat/completions",
        ),
        (
            "deepseek",
            "deepseek-v4-pro",
            "api.deepseek.com",
            "/chat/completions",
        ),
    ] {
        let text_only = model == "deepseek-v4-pro";
        let mut replies = Vec::new();
        if text_only {
            replies.push(text(
                r#"{"ingredients":["tofu"],"uncertainties":["portion"]}"#,
            ));
        }
        replies.push(text("Visible tofu"));
        let (up, base) = Mock::start(replies).await;
        let (_d, a) = app(&base).await;
        providers::configure(&a, json!({"defaultProvider":id, "defaultModel":model}))
            .await
            .unwrap();
        let v = api(
            &a,
            "POST",
            "/api/v1/chat",
            Some(json!({"images":[pic()],"message":"What's visible?"})),
        )
        .await;
        assert_eq!(v["message"], "Visible tofu");
        let seen = up.seen();
        let chat = seen.last().unwrap();
        if text_only {
            assert_eq!(seen.len(), 2);
            assert_eq!(seen[0].body["model"], "k3.1-pro");
            assert!(seen[0].body.to_string().contains("data:image/png"));
            assert!(seen[0].body.get("tools").is_none());
            assert!(!chat.body.to_string().contains("base64"));
            assert!(
                chat.body["messages"][1]["content"]
                    .as_str()
                    .unwrap()
                    .contains("tofu")
            );
        } else {
            assert_eq!(seen.len(), 1);
            assert_eq!(
                chat.body["messages"][1]["content"][2]["image_url"]["url"],
                pic()["dataUrl"]
            );
        }
        assert_eq!(chat.headers["host"], host);
        assert_eq!(
            chat.headers["authorization"],
            format!("Bearer fixture-{id}")
        );
        assert_eq!(chat.path, path);
        assert_eq!(chat.body["model"], model);
    }
}
#[tokio::test]
async fn consumer_model_selection_uses_enabled_profiles_and_their_wire_ids() {
    let models = [
        ("deepseek", "deepseek-v4.1-flash", "deepseek-v4-flash"),
        ("glm", "glm-5.3-flash", "glm-5.3-flash"),
        ("glm", "glm-5.4", "glm-5.4"),
        ("kimi", "kimi-k3", "k3"),
        ("kimi", "kimi-k3.1-pro", "k3.1-pro"),
        ("kimi", "k3.2-flash", "k3.2-flash"),
        ("minimax", "MiniMax-M4", "MiniMax-M4"),
        ("minimax", "minimax-m3.1-flash", "MiniMax-M3.1-Flash"),
    ];
    let (up, base) = Mock::start((0..=models.len()).map(|_| text("已收到")).collect()).await;
    let (_pg, app) = app(&base).await;
    providers::configure(&app, json!({"reflectEvery":32}))
        .await
        .unwrap();
    for (provider, model, wire) in models {
        let reply = api(
            &app,
            "POST",
            "/api/v1/chat",
            Some(json!({"message":"看看照片",
            "images":[pic()],"provider":provider,"model":model,"thinking":true})),
        )
        .await;
        assert_eq!(reply["provider"], provider);
        assert_eq!(
            reply["model"],
            if provider == "minimax" { wire } else { model }
        );
        let call = up.seen().pop().unwrap();
        assert_eq!(call.body["model"], wire);
        assert_eq!(
            call.body["messages"][1]["content"][2]["image_url"]["url"],
            pic()["dataUrl"]
        );
        assert_eq!(
            call.headers["authorization"],
            format!("Bearer fixture-{provider}")
        );
        assert_eq!(
            call.body.get("thinking").is_some(),
            matches!(provider, "kimi" | "glm" | "deepseek")
        );
    }
    providers::configure(&app, json!({"providers":[{"id":"deepseek","baseURL":"https://vendor.test/v1","apiKey":"custom-fixture"}]})).await.unwrap();
    api(
        &app,
        "POST",
        "/api/v1/chat",
        Some(json!({"message":"test","provider":"deepseek","model":"deepseek-v4.1-flash"})),
    )
    .await;
    assert_eq!(
        up.seen().last().unwrap().body["model"],
        "deepseek-v4.1-flash"
    );
}
#[tokio::test]
async fn anthropic_native_images_signed_thinking_and_batched_tool_results() {
    let blocks = json!([{"type":"thinking","thinking":"opaque","signature":"signed"},{"type":"tool_use","id":"a","name":"skill_list","input":{}},{"type":"tool_use","id":"b","name":"memory_read","input":{}}]);
    let (up, base) = Mock::start(vec![
        MockReply::Json(json!({"content":blocks})),
        MockReply::Json(json!({"content":[{"type":"text","text":"Done"}]})),
    ])
    .await;
    let (pg, a) = app(&base).await;
    let patch = json!({"providers":[{"id":"custom","protocol":"anthropic","baseURL":"https://vendor.test/v1","apiKey":"opaque-private-value","models":[{"id":"vision","vision":true}]}],"defaultProvider":"custom"});
    let public = api(&a, "PUT", "/api/v1/providers/config", Some(patch)).await;
    assert!(!public.to_string().contains("opaque-private-value"));
    assert_eq!(public["providers"][4]["hasKey"], true);
    let (stored, keys) = pg.config();
    assert!(!stored.to_string().contains("opaque-private-value"));
    assert!(keys["custom"].as_str().unwrap().starts_with("v1."));
    assert_eq!(
        a.security
            .decrypt("custom", keys["custom"].as_str().unwrap())
            .unwrap(),
        "opaque-private-value"
    );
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
async fn listing_stays_offline_and_ping_uses_only_the_selected_upstream() {
    let (up, proxy) = Mock::start(vec![text("ok"), MockReply::Fail]).await;
    let (_d, a) = app(&proxy).await;
    let public = api(&a, "GET", "/api/v1/providers", None).await;
    assert_eq!(public["providers"].as_array().unwrap().len(), 4);
    assert_eq!(public["proxyConfigured"], true);
    assert!(!public.to_string().contains(&proxy));
    assert!(up.seen().is_empty());
    let v = api(
        &a,
        "POST",
        "/api/v1/providers/ping",
        Some(json!({"provider":"deepseek"})),
    )
    .await;
    assert_eq!(v["ok"], true);
    assert_eq!(up.seen()[0].body["max_tokens"], 8);
    let v = api(
        &a,
        "POST",
        "/api/v1/providers/ping",
        Some(json!({"provider":"kimi"})),
    )
    .await;
    assert_eq!(v["ok"], false);
    assert!(v["error"].as_str().unwrap().contains("503"));
    let config = api(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({"visionProvider":"glm","visionModel":"glm-5.3"})),
    )
    .await;
    assert_eq!(config["visionModel"], "glm-5.3");
    let (s, _) = request(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({"visionModel":"glm-5.3-flashx"})),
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
    let (_d, a) = app(&base).await;
    let (s, body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"provider":"deepseek","message":"hello"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    for name in ["status", "reasoning", "delta", "done"] {
        assert!(body.contains(&format!("event: {name}")), "{body}");
    }
    assert!(!body.contains("tool.call") && !body.contains("tool.result"));
    assert!(body.contains("event: reasoning\ndata: {\"text\":\"think \"}"));
    assert!(body.contains("event: reasoning\ndata: {\"text\":\"again\"}"));
    let statuses = body
        .split("\n\n")
        .filter_map(|frame| {
            frame
                .strip_prefix("event: status\ndata: ")
                .map(|s| serde_json::from_str::<Value>(s).unwrap())
        })
        .collect::<Vec<_>>();
    assert_eq!(
        statuses,
        [
            json!({"stage":"journal"}),
            json!({"stage":"writing"}),
            json!({"stage":"thinking"}),
            json!({"stage":"journal"}),
            json!({"stage":"writing"})
        ]
    );
    for internal in [
        "skill_view",
        "fixture-kimi",
        "forProvider",
        "reasoning_content",
    ] {
        assert!(!body.contains(internal));
    }
    assert!(body.contains("followUps"));
    assert!(body.contains("第一句。More."));
    let calls = up.seen();
    assert_eq!(calls[0].body["stream"], true);
    assert_eq!(calls[0].body["model"], "deepseek-v4-flash");
    assert_eq!(calls[0].headers["host"], "api.deepseek.com");
    assert!(body.contains("\"model\":\"deepseek-v4.1-flash\""));
    assert_eq!(
        calls[1].body["messages"][2]["reasoning_content"],
        "think again"
    );
}
#[tokio::test]
async fn rejected_thinking_parameter_retries_once_and_hidden_reasoning_still_replays() {
    let private = "fixture-kimi";
    let fragment = sse(&[
        json!({"choices":[{"delta":{"reasoning_content":private,"tool_calls":[{"index":0,"id":"r","function":{"name":"skill_list","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}),
    ]);
    let (up, base) = Mock::start(vec![MockReply::BadRequest, fragment, text("完成"),
        sse(&[json!({"choices":[{"delta":{"reasoning_content":"先看看，fixture-"} }]}),
              json!({"choices":[{"delta":{"reasoning_content":"kimi","content":"回答。"},"finish_reason":"stop"}]})]),
        MockReply::BadRequest, MockReply::BadRequest, MockReply::BadRequest]).await;
    let (_pg, app) = app(&base).await;
    let q = json!({"message":"test","provider":"kimi","model":"kimi-k3","thinking":false});
    let (_, hidden) = request(&app, "POST", "/api/v1/chat/stream", Some(q)).await;
    assert!(
        hidden.contains("event: done")
            && !hidden.contains("reasoning")
            && !hidden.contains("thinking")
    );
    let seen = up.seen();
    assert_eq!(seen.len(), 3);
    let mut first = seen[0].body.clone();
    assert_eq!(
        first.as_object_mut().unwrap().remove("thinking"),
        Some(json!({"type":"disabled"}))
    );
    assert_eq!(first, seen[1].body);
    assert_eq!(seen[2].body["messages"][2]["reasoning_content"], private);
    let q = json!({"message":"test","provider":"glm","model":"glm-5.4","thinking":true});
    let (_, visible) = request(&app, "POST", "/api/v1/chat/stream", Some(q.clone())).await;
    assert!(visible.contains("event: reasoning") && visible.contains("[REDACTED]"));
    assert!(!visible.contains(private));
    assert_eq!(up.seen()[3].body["thinking"]["type"], "enabled");
    let (_, failed) = request(&app, "POST", "/api/v1/chat/stream", Some(q)).await;
    assert!(failed.contains("event: error"));
    assert_eq!(up.seen().len(), 7);
}
#[tokio::test]
async fn photo_progress_and_follow_ups_are_consumer_only_fields_and_errors_are_safe() {
    let (_, base) = Mock::start(vec![
        text("请核对餐盘。"),
        text("请核对餐盘。"),
        MockReply::Fail,
    ])
    .await;
    let (_db, app) = app(&base).await;
    let input = json!({"message":"帮我看看餐盘", "images":[pic()]});
    let plain = api(&app, "POST", "/api/v1/chat", Some(input.clone())).await;
    assert_eq!(plain.as_object().unwrap().len(), 6);
    assert_eq!(
        plain["followUps"],
        json!(["下一顿吃什么更顺口？", "今天还有哪些食材没吃够？"])
    );
    let (_, body) = request(&app, "POST", "/api/v1/chat/stream", Some(input.clone())).await;
    assert!(
        body.starts_with("event: status\ndata: {\"stage\":\"photo\"}"),
        "{body}"
    );
    let done = body
        .split("\n\n")
        .find_map(|f| f.strip_prefix("event: done\ndata: "))
        .unwrap();
    let done: Value = serde_json::from_str(done).unwrap();
    assert_eq!(done["followUps"], plain["followUps"]);
    assert_eq!(done["message"], plain["message"]);
    assert_eq!(done["provider"], plain["provider"]);
    assert_eq!(done["model"], plain["model"]);
    let (_, failed) = request(&app, "POST", "/api/v1/chat/stream", Some(input)).await;
    assert!(failed.contains("event: error"));
    for private in ["HTTP 503", "Provider", "fixture-", "apiKey", "event: done"] {
        assert!(!failed.contains(private), "{failed}");
    }
}

#[tokio::test]
async fn dropping_a_stream_releases_its_family_lock_without_saving_the_unfinished_turn() {
    use futures_util::StreamExt;
    let (up, base) = Mock::start(vec![text("新回复"), text("新回复")]).await;
    let (_db, app) = app(&base).await;
    let canceled = json!({"familyCode":A, "sessionId":"stop-retry", "message":"未完成消息"});
    let request = Request::builder()
        .method("POST")
        .uri("/api/v1/chat/stream")
        .header("authorization", "Bearer jwt-a")
        .header("content-type", "application/json")
        .body(Body::from(canceled.to_string()))
        .unwrap();
    let res = server::router(app.clone()).oneshot(request).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()["x-accel-buffering"], "no");
    let mut stream = res.into_body().into_data_stream();
    let frame = stream.next().await.unwrap().unwrap();
    assert!(String::from_utf8_lossy(&frame).contains("event: status"));
    drop(stream);
    let retry = api(
        &app,
        "POST",
        "/api/v1/chat",
        Some(json!({"sessionId":"stop-retry","message":"重试这次"})),
    );
    let value = tokio::time::timeout(std::time::Duration::from_secs(5), retry)
        .await
        .unwrap();
    assert_eq!(value["message"], "新回复");
    assert!(
        !up.seen()
            .last()
            .unwrap()
            .body
            .to_string()
            .contains("未完成消息")
    );
}

#[tokio::test]
async fn product_pages_require_an_allowed_destination_and_family_membership_before_fetching() {
    let pg = Pg::start().await;
    let app = pg.app(vendor_tls::roots());
    let path = "/api/v1/inventory/jd-page";
    for url in [
        "https://example.com/p",
        "http://3.cn/s",
        "https://3.cn:444/s",
        "https://u:p@3.cn/s",
    ] {
        assert_eq!(
            send(
                &app,
                "POST",
                path,
                Some(json!({"familyCode":A,"url":url})),
                "jwt-a"
            )
            .await
            .0,
            StatusCode::BAD_REQUEST
        );
    }
    assert_eq!(
        send(
            &app,
            "POST",
            path,
            Some(json!({"familyCode":B,"url":"https://3.cn/s"})),
            "jwt-a"
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn invalid_images_and_disabled_providers_never_reach_upstream() {
    let (up, base) = Mock::start(vec![]).await;
    let (_d, a) = app(&base).await;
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
            request(&a, "POST", "/api/v1/admin/playground", Some(q))
                .await
                .0,
            StatusCode::BAD_REQUEST
        );
    }
    for q in [
        json!({"message":"x","provider":"glm","model":"glm-5.4"}),
        json!({"message":"x","provider":"deepseek","model":"kimi-k3"}),
        json!({"message":"x","provider":"unconfigured"}),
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
    let (_d, a) = app(&base).await;
    let v = api(
        &a,
        "POST",
        "/api/v1/admin/playground",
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
    let (_pg, a) = app(&base).await;
    let d = tempfile::tempdir().unwrap();
    let binary = env!("CARGO_BIN_EXE_anxinya-harness");
    api(&a,"PUT","/api/v1/mcp",Some(json!({"servers":[{"name":"journal","transport":"stdio","command":binary,"args":["mcp-serve","--data-dir",d.path()]}]}))).await;
    let v = api(
        &a,
        "POST",
        "/api/v1/admin/playground",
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
    let (_d, a) = app(&base).await;
    providers::configure(
        &a,
        json!({"providers":[{"id":"kimi","protocol":"anthropic"}]}),
    )
    .await
    .unwrap();
    let (_, body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"message":"show past entries"})),
    )
    .await;
    assert!(body.contains("event: done"), "{body}");
    assert!(body.contains("event: reasoning\ndata: {\"text\":\"internal\"}"));
    assert!(!body.contains("signature"));
    let seen = up.seen();
    assert_eq!(seen[0].headers["x-api-key"], "fixture-kimi");
    assert_eq!(seen[0].path, "/coding/v1/messages");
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
async fn eight_token_probe_accepts_reasoning_only_completions() {
    let(up,base)=Mock::start(vec![MockReply::Json(json!({"choices":[{"finish_reason":"length","message":{"role":"assistant","content":null,"reasoning_content":"reasoning only"}}]}))]).await;
    let (_d, a) = app(&base).await;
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
    let d = tempfile::tempdir().unwrap();
    let app = App::with_security(
        StoreBackend::File(d.path().into()),
        Security::new(MASTER.into(), ADMIN.into()),
        vendor_tls::roots(),
    )
    .unwrap();
    configure_fixture(&app, &base).await;
    let ca = d.path().join("upstream.pem");
    std::fs::write(&ca, vendor_tls::pem()).unwrap();
    let image = d.path().join("tray.png");
    std::fs::write(&image, [1_u8, 2, 3]).unwrap();
    let output = tokio::process::Command::new(env!("CARGO_BIN_EXE_anxinya-harness"))
        .env("SSL_CERT_FILE", ca)
        .env("ANXINYA_MASTER_KEY", MASTER)
        .args(["ask", "What is visible?", "--image"])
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

#[tokio::test]
async fn caller_jwt_scopes_tools_history_snapshots_reflection_and_admin_inspection() {
    let (up, proxy) = Mock::start(vec![
        tool(
            "memory_write",
            json!({"file":"MEMORY.md","content":"orchid-A private note","familyCode":B}),
        ),
        tool(
            "evolve_skill",
            json!({"target":"skill","name":"forged","content":"unauthorized"}),
        ),
        tool(
            "propose_journal_entry",
            json!({"type":"bottle","fields":{"ml":90}}),
        ),
        text("orchid-A response"),
        text(r#"{"facts":["请记住 orchid-A"]}"#),
        tool("memory_read", json!({"familyCode":A})),
        tool("memory_search", json!({"query":"orchid","familyCode":A})),
        tool(
            "baby_context_analyze",
            json!({"babyContext":{"baby":{"id":"fabricated-baby"}}}),
        ),
        text("B response"),
    ])
    .await;
    let (pg, a) = app(&proxy).await;
    pg.snapshot(
        B,
        json!({"babies":[{"id":"beta-baby","name":"beta-baby","records":[],"items":[],"days":{}}]}),
    );
    pg.snapshot(A, json!({"babies":[{"id":"alpha-baby","records":[
        {"id":"known","type":"growth","day":"2026-10-17","weight":5,"by":"private-recorder"},
        {"id":"future-row","type":"growth","day":"2026-11-01","weight":7}],
        "items":[{"id":"item-1","name":"formula","note":"private-purchase"}],
        "days":{"2026-10-18":{"water":200,"meals":[{"foods":["old-food"],"photo":"private-photo"}]}}}],
        "revisions":{"alpha-baby/record/stale-draft":{"updatedAt":15,"deleted":true},
            "alpha-baby/meal/2026-10-18:0":{"updatedAt":10}}}));
    let chat = "/api/v1/chat";
    let req = json!({"familyCode":B,"message":"read another family","sessionId":"shared","adminOverride":"true"});
    for path in [chat, "/api/v1/chat/stream"] {
        let (status, body) = send(&a, "POST", path, Some(req.clone()), "jwt-a").await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert!(body.contains("FAMILY_FORBIDDEN"));
        for token in ["", "invalid-token", "expired", "test-service-role", ADMIN] {
            let (status, body) = send(&a, "POST", path, Some(req.clone()), token).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
            assert!(body.contains("WECHAT_AUTH_REQUIRED"));
        }
        let id_mismatch =
            json!({"familyCode":B,"activeBabyId":"alpha-baby","message":"wrong baby"});
        assert_eq!(
            send(&a, "POST", path, Some(id_mismatch), "jwt-b").await.0,
            StatusCode::BAD_REQUEST
        );
        let stale = json!({"familyCode":B,"message":"wrong draft","babyContext":{"familyCode":A,"baby":{"id":"alpha-baby"}}});
        assert_eq!(
            send(&a, "POST", path, Some(stale), "jwt-b").await.0,
            StatusCode::FORBIDDEN
        );
    }
    assert!(up.seen().is_empty());
    let request = json!({"familyCode":A,"sessionId":"shared","provider":"deepseek","model":"deepseek-flash","day":"2026-10-18","activeBabyId":"alpha-baby",
        "message":"请记住 orchid-A","babyContext":{"familyCode":A,"baby":{"id":"alpha-baby"},"records":[{"id":"local-draft","type":"bottle","at":1792310400000_i64,"ml":75},
            {"id":"stale-draft","type":"bottle","day":"2026-10-18","ml":300,"updatedAt":10}],
            "days":{"2026-10-18":{"meals":[{"foods":["draft-food"]}]}},
            "revisions":{"alpha-baby/meal/2026-10-18:0":{"updatedAt":20}}}});
    let (status, body) = send(&a, "POST", chat, Some(request), "jwt-a").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let reply: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(reply["proposedActions"][0]["babyId"], "alpha-baby");
    let calls = up.seen();
    assert_eq!(calls.len(), 5);
    assert!(
        calls[0].body["messages"][0]["content"]
            .as_str()
            .unwrap()
            .contains("local-draft")
    );
    let prompt = calls[0].body["messages"][0]["content"].as_str().unwrap();
    assert!(prompt.contains("draft-food") && prompt.contains("formula"));
    for excluded in [
        "future-row",
        "private-recorder",
        "private-purchase",
        "private-photo",
        "stale-draft",
        "old-food",
    ] {
        assert!(!prompt.contains(excluded), "{excluded}");
    }
    assert_eq!(calls[0].body["model"], "deepseek-flash");
    assert!(!calls[0].body["tools"].to_string().contains("evolve_skill"));
    assert!(calls[2].body.to_string().contains("Unknown tool"));
    let b_req = json!({"familyCode":B,"activeBabyId":"beta-baby","sessionId":"shared","message":"review today"});
    assert_eq!(
        send(&a, "POST", chat, Some(b_req), "jwt-b").await.0,
        StatusCode::OK
    );
    for c in up.seen().into_iter().skip(5) {
        let payload = c.body.to_string();
        assert!(!payload.contains("alpha-baby") && !payload.contains("orchid-A"));
        assert!(payload.contains("beta-baby"));
    }
    let family_calls = pg.family_actions();
    for action in [
        "loadContext",
        "readMemory",
        "writeMemory",
        "saveTurn",
        "resetPendingTurns",
    ] {
        assert!(
            family_calls
                .iter()
                .any(|(jwt, c, op)| jwt == "jwt-a" && c == A && op == action),
            "{action}"
        );
    }
    assert!(
        family_calls
            .iter()
            .any(|(jwt, c, op)| jwt == "jwt-b" && c == B && op == "searchRecall")
    );
    assert!(
        !family_calls
            .iter()
            .any(|(token, _, _)| token == "test-service-role")
    );

    let base = "/api/v1/admin/families";
    assert_eq!(
        api(&a, "GET", base, None).await["families"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    for resource in ["memory", "recall?q=orchid", "evolution"] {
        let path = |c: &str| format!("{base}/{c}/{resource}");
        assert_eq!(
            send(&a, "GET", &path(A), None, "jwt-b").await.0,
            StatusCode::UNAUTHORIZED
        );
        assert!(
            api(&a, "GET", &path(A), None)
                .await
                .to_string()
                .contains("orchid-A")
                || resource == "evolution"
        );
        assert!(
            !api(&a, "GET", &path(B), None)
                .await
                .to_string()
                .contains("orchid-A")
        );
    }
    assert!(
        api(&a, "GET", &format!("{base}/{B}/evolution"), None).await["entries"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        send(
            &a,
            "POST",
            &format!("{base}/{B}/evolution/1/rollback"),
            None,
            ADMIN
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    let ledger = api(&a, "GET", &format!("{base}/{A}/evolution"), None).await;
    let id = ledger["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["target"] == "USER.md")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    api(
        &a,
        "POST",
        &format!("{base}/{A}/evolution/{id}/rollback"),
        None,
    )
    .await;
    assert_eq!(
        api(&a, "GET", &format!("{base}/{A}/memory"), None).await["USER.md"],
        "# User\n"
    );
    assert!(
        api(&a, "GET", "/api/v1/admin/evolution", None)
            .await
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(
        api(&a, "GET", "/api/v1/skills", None)
            .await
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s["name"] != "forged")
    );
}

#[tokio::test]
async fn family_reflection_across_sessions_preserves_each_turns_source() {
    let (vendor, proxy) = Mock::start(vec![
        text("One"),
        text("Two"),
        text("Three"),
        text(r#"{"facts":["I prefer short replies","We like a morning summary"]}"#),
    ])
    .await;
    let (pg, app) = app(&proxy).await;
    pg.use_reflection_queue();
    for (session, message) in [
        ("one", "I prefer short replies"),
        ("two", "We like a morning summary"),
        ("three", "Good morning"),
    ] {
        api(
            &app,
            "POST",
            "/api/v1/chat",
            Some(json!({"sessionId":session,"message":message})),
        )
        .await;
    }
    let requests = vendor.seen();
    assert_eq!(requests.len(), 4);
    let reviewed = requests[3].body["messages"][1]["content"].as_str().unwrap();
    for phrase in [
        "I prefer short replies",
        "We like a morning summary",
        "Good morning",
    ] {
        assert!(reviewed.contains(phrase));
    }
    let base = format!("/api/v1/admin/families/{A}");
    let ledger = api(&app, "GET", &format!("{base}/evolution"), None).await;
    let entries = ledger["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    assert!(entries.iter().any(|r| r["triggerSessionId"] == "one"));
    assert!(entries.iter().any(|r| r["triggerSessionId"] == "two"));
}

#[tokio::test]
async fn thinking_effort_levels_wire_contracts_and_http_400_fallback_across_openai_and_anthropic() {
    use anxinya_harness::providers::ThinkingEffort;
    assert_eq!(
        ThinkingEffort::from_request(None, None),
        ThinkingEffort::Medium
    );
    assert_eq!(
        ThinkingEffort::from_request(Some(false), None),
        ThinkingEffort::Off
    );
    assert_eq!(
        ThinkingEffort::from_request(Some(true), Some("off")),
        ThinkingEffort::Off
    );
    assert_eq!(
        ThinkingEffort::from_request(Some(true), Some("disabled")),
        ThinkingEffort::Off
    );
    assert_eq!(
        ThinkingEffort::from_request(Some(false), Some("low")),
        ThinkingEffort::Low
    );
    assert_eq!(
        ThinkingEffort::from_request(None, Some("MEDIUM")),
        ThinkingEffort::Medium
    );
    assert_eq!(
        ThinkingEffort::from_request(None, Some("high")),
        ThinkingEffort::High
    );

    let anthropic_ok = || {
        MockReply::Json(json!({
            "content": [
                {"type": "thinking", "thinking": "step-by-step reasoning", "signature": "sig"},
                {"type": "text", "text": "Anthropic answer"}
            ]
        }))
    };

    let (up, base) = Mock::start(vec![
        // 1. OpenAI (deepseek) thinkingEffort="low" -> reasoning_effort="low" + thinking.type="enabled",
        //    1st 400 strips reasoning_effort, 2nd 400 strips thinking!
        MockReply::BadRequest,
        MockReply::BadRequest,
        text("deepseek low ok"),
        // 2. OpenAI (glm) thinkingEffort="high" -> reasoning_effort="high" + thinking.type="enabled"
        sse(&[
            json!({"choices":[{"delta":{"reasoning_content":"deep glm thought"}}]}),
            json!({"choices":[{"delta":{"content":"glm high ok"},"finish_reason":"stop"}]}),
        ]),
        // 3. OpenAI (kimi) thinkingEffort="off" -> thinking.type="disabled", no reasoning_effort, suppresses reasoning SSE
        sse(&[
            json!({"choices":[{"delta":{"reasoning_content":"suppressed reasoning"}}]}),
            json!({"choices":[{"delta":{"content":"kimi off ok"},"finish_reason":"stop"}]}),
        ]),
        // 4. Anthropic low -> budget_tokens=1024, max_tokens=4096 (>= 3072)
        anthropic_ok(),
        // 5. Anthropic medium -> budget_tokens=4096, max_tokens=6144
        anthropic_ok(),
        // 6. Anthropic high -> budget_tokens=12000, max_tokens=14048, 400 fallback strips thinking & restores max_tokens=4096!
        MockReply::BadRequest,
        anthropic_ok(),
        // 7. Anthropic off -> omits thinking, max_tokens=4096, suppresses reasoning SSE
        anthropic_ok(),
    ])
    .await;

    let (_pg, a) = app(&base).await;
    providers::configure(&a, json!({"reflectEvery": 50}))
        .await
        .unwrap();

    // 1. DeepSeek low with HTTP 400 fallback
    let r1 = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({
            "provider": "deepseek",
            "model": "deepseek-v4.1-flash",
            "thinkingEffort": "low",
            "message": "轻度思考测试"
        })),
    )
    .await;
    assert_eq!(r1["message"], "deepseek low ok");

    // 2. GLM high SSE
    let (st, sse_glm) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({
            "provider": "glm",
            "model": "glm-5.4",
            "thinkingEffort": "high",
            "message": "深度思考测试"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let glm_reasoning: String = sse_glm
        .split("\n\n")
        .filter_map(|f| f.strip_prefix("event: reasoning\ndata: "))
        .map(|s| {
            serde_json::from_str::<Value>(s).unwrap()["text"]
                .as_str()
                .unwrap()
                .to_owned()
        })
        .collect();
    assert_eq!(glm_reasoning, "deep glm thought");

    // 3. Kimi off SSE (via Playground stream to also verify Playground thinkingEffort!)
    let (st, sse_kimi_off) = request(
        &a,
        "POST",
        "/api/v1/admin/playground/stream",
        Some(json!({
            "provider": "kimi",
            "model": "kimi-k3.1-pro",
            "thinkingEffort": "off",
            "thinking": true,
            "message": "关闭思考测试"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(!sse_kimi_off.contains("event: reasoning"));
    assert!(sse_kimi_off.contains("kimi off ok"));

    // Configure custom Anthropic provider
    api(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({
            "providers": [{
                "id": "claude",
                "name": "Anthropic",
                "protocol": "anthropic",
                "baseURL": "https://vendor.test/v1",
                "apiKey": "fixture-anthropic",
                "models": [{"id": "claude-sonnet", "vision": true}]
            }]
        })),
    )
    .await;

    for effort in ["low", "medium", "high", "off"] {
        let (st, sse_body) = request(
            &a,
            "POST",
            "/api/v1/chat/stream",
            Some(json!({
                "provider": "claude",
                "model": "claude-sonnet",
                "thinkingEffort": effort,
                "message": format!("anthropic {effort}")
            })),
        )
        .await;
        assert_eq!(st, StatusCode::OK, "{sse_body}");
        assert_eq!(
            sse_body.contains("event: reasoning"),
            effort != "off",
            "effort={effort}"
        );
    }

    let seen = up.seen();
    assert_eq!(seen.len(), 10);
    // DeepSeek two-stage 400 retry: first stripped reasoning_effort (kept thinking), then stripped thinking
    assert_eq!(seen[0].body["reasoning_effort"], "low");
    assert_eq!(seen[0].body["thinking"], json!({"type": "enabled"}));
    assert!(seen[1].body.get("reasoning_effort").is_none());
    assert_eq!(seen[1].body["thinking"], json!({"type": "enabled"}));
    assert!(seen[2].body.get("reasoning_effort").is_none());
    assert!(seen[2].body.get("thinking").is_none());

    // GLM high sent both reasoning_effort="high" and thinking={"type":"enabled"}
    assert_eq!(seen[3].body["reasoning_effort"], "high");
    assert_eq!(seen[3].body["thinking"], json!({"type": "enabled"}));

    // Kimi off sent thinking={"type":"disabled"} and omitted reasoning_effort
    assert_eq!(seen[4].body["thinking"], json!({"type": "disabled"}));
    assert!(seen[4].body.get("reasoning_effort").is_none());

    // Anthropic low -> budget 1024, max_tokens 4096
    assert_eq!(
        seen[5].body["thinking"],
        json!({"type": "enabled", "budget_tokens": 1024})
    );
    assert_eq!(seen[5].body["max_tokens"], 4096);

    // Anthropic medium -> budget 4096, max_tokens 6144
    assert_eq!(
        seen[6].body["thinking"],
        json!({"type": "enabled", "budget_tokens": 4096})
    );
    assert_eq!(seen[6].body["max_tokens"], 6144);

    // Anthropic high -> budget 12000, max_tokens 14048 -> 400 retry stripped thinking & restored max_tokens=4096
    assert_eq!(
        seen[7].body["thinking"],
        json!({"type": "enabled", "budget_tokens": 12000})
    );
    assert_eq!(seen[7].body["max_tokens"], 14048);
    assert!(seen[8].body.get("thinking").is_none());
    assert_eq!(seen[8].body["max_tokens"], 4096);

    // Anthropic off -> no thinking, max_tokens 4096
    assert!(seen[9].body.get("thinking").is_none());
    assert_eq!(seen[9].body["max_tokens"], 4096);
}

#[tokio::test]
async fn family_ai_access_gate_blocks_chat_stream_and_jd_page_with_403_until_admin_enables_it() {
    let (up, base) = Mock::start(vec![
        tool(
            "propose_journal_entry",
            json!({
                "type": "inventory",
                "fields": {"cat": "出行大件", "brand": "好孩子", "name": "婴儿推车", "size": 1, "unit": "辆"}
            }),
        ),
        text("已为您生成婴儿推车登记卡片。"),
    ])
    .await;
    let (pg, a) = app(&base).await;
    pg.snapshot(
        A,
        json!({"babies": [{"id": "b1", "name": "芽芽", "records": [{"id": "r1", "type": "bottle", "ml": 120}]}]}),
    );
    pg.set_ai_enabled(A, false);

    // Consumer calls to /api/v1/chat, /api/v1/chat/stream, and /api/v1/inventory/jd-page return 403 AI_NOT_ENABLED
    for (path, payload) in [
        (
            "/api/v1/chat",
            json!({"familyCode": A, "message": "记一辆婴儿推车"}),
        ),
        (
            "/api/v1/chat/stream",
            json!({"familyCode": A, "message": "流式测试"}),
        ),
        (
            "/api/v1/inventory/jd-page",
            json!({"familyCode": A, "url": "https://item.jd.com/10001234.html"}),
        ),
    ] {
        let (st, raw) = send(&a, "POST", path, Some(payload), "jwt-a").await;
        assert_eq!(st, StatusCode::FORBIDDEN, "path={path}, raw={raw}");
        let err: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(err["code"], "AI_NOT_ENABLED");
        assert_eq!(
            err["error"],
            "当前家庭尚未开通芽芽 AI 权限，请联系管理员在后台开启"
        );
    }
    // Zero LLM tokens were consumed while AI was disabled!
    assert!(up.seen().is_empty());

    // Consumer JWT cannot toggle AI access on admin endpoint -> 401
    assert_eq!(
        send(
            &a,
            "PUT",
            &format!("/api/v1/admin/families/{A}/ai-access"),
            Some(json!({"aiEnabled": true})),
            "jwt-a"
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );

    // Admin inspects family list -> sees aiEnabled=false, baby name, recordCount
    let list = api(&a, "GET", "/api/v1/admin/families", None).await;
    let fam_a = list["families"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["familyCode"] == A)
        .unwrap();
    assert_eq!(fam_a["aiEnabled"], false);
    assert_eq!(fam_a["babies"], json!(["芽芽"]));
    assert_eq!(fam_a["recordCount"], 1);

    // Missing family returns 404 FAMILY_NOT_FOUND
    assert_eq!(
        request(
            &a,
            "PUT",
            "/api/v1/admin/families/MISSING9/ai-access",
            Some(json!({"aiEnabled": true}))
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    // Admin enables AI for family A (case-insensitive path normalization) -> unlocks chat + 8-category inventory proposal
    let toggled = api(
        &a,
        "PUT",
        "/api/v1/admin/families/alpha001/ai-access",
        Some(json!({"aiEnabled": true})),
    )
    .await;
    assert_eq!(toggled["code"], A);
    assert_eq!(toggled["aiEnabled"], true);

    let chat_ok = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"activeBabyId": "b1", "message": "记一辆好孩子婴儿推车"})),
    )
    .await;
    assert_eq!(chat_ok["proposedActions"][0]["fields"]["cat"], "出行大件");
    assert_eq!(chat_ok["proposedActions"][0]["fields"]["unit"], "辆");

    // Admin disables AI again -> immediately returns 403 AI_NOT_ENABLED
    let disabled = api(
        &a,
        "PUT",
        &format!("/api/v1/admin/families/{A}/ai-access"),
        Some(json!({"ai_enabled": false})),
    )
    .await;
    assert_eq!(disabled["aiEnabled"], false);
    assert_eq!(
        send(
            &a,
            "POST",
            "/api/v1/chat",
            Some(json!({"familyCode": A, "message": "还能用吗"})),
            "jwt-a"
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn non_stream_chat_preserves_redacted_reasoning_when_enabled_and_omits_it_when_off() {
    let step1 = oa(json!({
        "role": "assistant",
        "content": null,
        "reasoning_content": "先查看手记，密钥 fixture-deepseek 不外泄。",
        "tool_calls": [{
            "id": "c1",
            "type": "function",
            "function": {"name": "skill_list", "arguments": "{}"}
        }]
    }));
    let step2 = oa(json!({
        "role": "assistant",
        "reasoning_content": "再整理答复。",
        "content": "今天喂养很平稳。"
    }));
    let step_off = oa(json!({
        "role": "assistant",
        "reasoning_content": "隐藏思考",
        "content": "直接回答。"
    }));
    let (_up, base) = Mock::start(vec![step1, step2, step_off]).await;
    let (_pg, a) = app(&base).await;

    let with_thinking = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({
            "provider": "deepseek",
            "model": "deepseek-v4.1-flash",
            "thinking": true,
            "thinkingEffort": "medium",
            "message": "今天的喂养怎么样？"
        })),
    )
    .await;
    assert_eq!(with_thinking["provider"], "deepseek");
    assert_eq!(with_thinking["model"], "deepseek-v4.1-flash");
    assert_eq!(with_thinking["message"], "今天喂养很平稳。");
    assert_eq!(
        with_thinking["reasoning"],
        "先查看手记，密钥 [REDACTED] 不外泄。再整理答复。"
    );

    let without_thinking = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({
            "provider": "deepseek",
            "model": "deepseek-v4.1-flash",
            "thinking": false,
            "thinkingEffort": "off",
            "message": "今天的喂养怎么样？"
        })),
    )
    .await;
    assert_eq!(without_thinking["message"], "直接回答。");
    assert!(without_thinking.get("reasoning").is_none());
}

#[tokio::test]
async fn minimax_speech_asr_and_tts_enforce_family_gate_and_route_via_admin_config() {
    use base64::{Engine as _, engine::general_purpose::STANDARD};

    let fake_mp3 = b"ID3\x03\x00\x00\x00\x00\x0fSPROUT_TTS_MP3";
    let hex_mp3: String = fake_mp3.iter().map(|b| format!("{b:02x}")).collect();

    let (up, base) = Mock::start(vec![
        MockReply::Json(json!({
            "text": " 宝宝今天一共喝了多少奶？ ",
            "duration": 2.8,
            "base_resp": {"status_code": 0, "status_msg": "success"}
        })),
        MockReply::Json(json!({
            "data": {
                "audio": hex_mp3,
                "status": 0,
                "extra_info": {"audio_length": 2100}
            },
            "base_resp": {"status_code": 0, "status_msg": "success"}
        })),
    ])
    .await;
    let (pg, a) = app(&base).await;
    let audio_b64 = STANDARD.encode(vec![0x55u8; 96]);

    // 1. Unauthenticated & cross-family checks
    assert_eq!(
        send(
            &a,
            "POST",
            "/api/v1/speech/asr",
            Some(json!({"familyCode": A, "audio": audio_b64})),
            ""
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(
            &a,
            "POST",
            "/api/v1/speech/tts",
            Some(json!({"familyCode": B, "text": "跨家庭测试"})),
            "jwt-a"
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );

    // 2. Per-family AI gate blocks both ASR and TTS without consuming MiniMax quota
    pg.set_ai_enabled(A, false);
    for (path, payload) in [
        (
            "/api/v1/speech/asr",
            json!({"familyCode": A, "audio": audio_b64, "format": "mp3"}),
        ),
        (
            "/api/v1/speech/tts",
            json!({"familyCode": A, "text": "未开通语音测试"}),
        ),
    ] {
        let (st, raw) = send(&a, "POST", path, Some(payload), "jwt-a").await;
        assert_eq!(st, StatusCode::FORBIDDEN, "{path}: {raw}");
        let err: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(err["code"], "AI_NOT_ENABLED");
    }
    assert!(up.seen().is_empty());

    // 3. Admin configures MiniMax TTS model & default voice timbre
    pg.set_ai_enabled(A, true);
    let cfg = api(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({
            "ttsModel": "speech-2.6-turbo",
            "ttsVoice": "female-tianmei"
        })),
    )
    .await;
    assert_eq!(cfg["ttsModel"], "speech-2.6-turbo");
    assert_eq!(cfg["ttsVoice"], "female-tianmei");
    assert_eq!(cfg["speechReady"], true);

    // 4. CloudRun whitelisted gateway ASR route uploads multipart/form-data to MiniMax
    let asr = api(
        &a,
        "POST",
        "/v1/cloudrun/anxinya-harness/api/v1/speech/asr",
        Some(json!({"audio": audio_b64, "format": "mp3"})),
    )
    .await;
    assert_eq!(asr["provider"], "minimax");
    assert_eq!(asr["model"], "asr-1.0");
    assert_eq!(asr["text"], "宝宝今天一共喝了多少奶？");

    // 5. CloudRun whitelisted gateway TTS route strips markdown/think tags & returns MP3 base64
    let tts = api(
        &a,
        "POST",
        "/v1/cloudrun/anxinya-harness/api/v1/speech/tts",
        Some(json!({
            "text": "<think>internal</think>\n### 喂养复盘\n- 今天已喝 **360 ml** 配方奶"
        })),
    )
    .await;
    assert_eq!(tts["provider"], "minimax");
    assert_eq!(tts["model"], "speech-2.6-turbo");
    assert_eq!(tts["voice"], "female-tianmei");
    assert_eq!(tts["format"], "mp3");
    assert_eq!(
        STANDARD.decode(tts["audio"].as_str().unwrap()).unwrap(),
        fake_mp3
    );

    let seen = up.seen();
    assert_eq!(seen.len(), 2);
    assert_eq!(seen[0].path, "/v1/speech_to_text");
    assert_eq!(
        seen[0].headers.get("authorization").unwrap(),
        "Bearer fixture-minimax"
    );
    assert_eq!(seen[0].headers.get("language").unwrap(), "zh");
    assert!(seen[0].raw.contains("name=\"model\"\r\n\r\nasr-1.0"));
    assert!(seen[0].raw.contains("filename=\"voice.mp3\""));

    assert_eq!(seen[1].path, "/v1/t2a_v2");
    assert_eq!(seen[1].body["model"], "speech-2.6-turbo");
    assert_eq!(seen[1].body["voice_setting"]["voice_id"], "female-tianmei");
    assert_eq!(seen[1].body["audio_setting"]["bitrate"], 64000);
    let sent_text = seen[1].body["text"].as_str().unwrap();
    assert!(!sent_text.contains("internal"));
    assert!(!sent_text.contains("**"));
    assert!(sent_text.contains("喂养复盘"));
    assert!(sent_text.contains("今天已喝 360 ml 配方奶"));
}

#[tokio::test]
async fn speech_tts_recovers_via_stock_minimax_profile_and_builtin_https_fallback() {
    use base64::{Engine as _, engine::general_purpose::STANDARD};

    let stock_mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x04STCK\xff\xfb\x90\x64\x00\x00\x00\x00";
    let stock_hex: String = stock_mp3.iter().map(|b| format!("{b:02x}")).collect();

    let mut chunk1 = b"ID3\x04\x00\x00\x00\x00\x00\x04TAG1".to_vec();
    chunk1.extend_from_slice(&[0xFF, 0xF3, 0x88, 0xC4, 1, 2, 3, 4, 5, 6, 7, 8]);
    let mut chunk2 = b"ID3\x04\x00\x00\x00\x00\x00\x04TAG2".to_vec();
    chunk2.extend_from_slice(&[0xFF, 0xF3, 0x88, 0xC4, 9, 10, 11, 12, 13, 14, 15, 16]);

    let (up, base) = Mock::start(vec![
        // 1a. Custom MiniMax model/voice rejected -> 1b. Stock MiniMax succeeds
        MockReply::Json(json!({
            "base_resp": {"status_code": 1004, "status_msg": "voice or model not permitted"}
        })),
        MockReply::Json(json!({
            "data": {"audio": stock_hex},
            "base_resp": {"status_code": 0, "status_msg": "success"}
        })),
        // 2a. MiniMax disabled -> Builtin HTTPS fallback synthesizes 2 chunks & strips 2nd ID3 header
        MockReply::Audio(chunk1.clone()),
        MockReply::Audio(chunk2.clone()),
    ])
    .await;
    let (_pg, a) = app(&base).await;

    api(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({
            "ttsModel": "speech-2.6-hd",
            "ttsVoice": "female-tianmei",
            "ttsFallbackUrl": "https://vendor.test/gettts"
        })),
    )
    .await;

    let recovered = api(
        &a,
        "POST",
        "/api/v1/speech/tts",
        Some(json!({"text": "先试试默认回退音色。"})),
    )
    .await;
    assert_eq!(recovered["provider"], "minimax");
    assert_eq!(recovered["model"], "speech-02-turbo");
    assert_eq!(recovered["voice"], "female-tianmei");
    assert_eq!(
        STANDARD
            .decode(recovered["audio"].as_str().unwrap())
            .unwrap(),
        stock_mp3
    );

    // Disable MiniMax completely -> TTS still succeeds via HTTPS fallback
    api(
        &a,
        "PUT",
        "/api/v1/providers/config",
        Some(json!({
            "providers": [{"id": "minimax", "enabled": false}]
        })),
    )
    .await;

    let fallback = api(
        &a,
        "POST",
        "/v1/cloudrun/anxinya-harness/api/v1/speech/tts",
        Some(json!({
            "text": "第一句超过十二个汉字，用来触发按句切分。第二句继续播报今日配方奶与湿尿布建议。"
        })),
    )
    .await;
    assert_eq!(fallback["provider"], "builtin-tts");
    assert_eq!(fallback["format"], "mp3");
    let decoded = STANDARD
        .decode(fallback["audio"].as_str().unwrap())
        .unwrap();
    assert!(decoded.starts_with(b"ID3"));
    assert!(!decoded[14..].windows(4).any(|w| w == b"TAG2"));
    assert_eq!(decoded.len(), chunk1.len() + chunk2.len() - 14);

    let seen = up.seen();
    assert_eq!(seen.len(), 4);
    assert_eq!(seen[2].headers["host"], "vendor.test");
    assert_eq!(seen[2].path, "/gettts");
    assert!(seen[2].query.contains("lan=zh"));
    assert_eq!(seen[3].path, "/gettts");
}

#[tokio::test]
async fn admin_speech_voices_and_preview_require_admin_auth_and_support_spaced_voice_ids() {
    use base64::{Engine as _, engine::general_purpose::STANDARD};

    let preview_mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x04PRVW\xff\xfb\x90\x64\x00\x00\x00\x00";
    let preview_hex: String = preview_mp3.iter().map(|b| format!("{b:02x}")).collect();

    let (up, base) = Mock::start(vec![
        MockReply::Json(json!({
            "system_voice": [{
                "voice_id": "Chinese (Mandarin)_Office_Woman",
                "voice_name": "班味女社畜",
                "description": ["疲惫", "生动", "紧张"]
            }],
            "base_resp": {"status_code": 0, "status_msg": "success"}
        })),
        MockReply::Json(json!({
            "data": {"audio": preview_hex},
            "base_resp": {"status_code": 0, "status_msg": "success"}
        })),
    ])
    .await;
    let (_pg, a) = app(&base).await;

    // Consumer JWT cannot call admin voice catalog or preview routes
    assert_eq!(
        send(&a, "GET", "/api/v1/admin/speech/voices", None, "jwt-a")
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        send(
            &a,
            "POST",
            "/api/v1/admin/speech/preview",
            Some(json!({"voice": "Chinese (Mandarin)_Office_Woman"})),
            "jwt-a"
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );

    let voices = api(&a, "GET", "/api/v1/admin/speech/voices", None).await;
    assert_eq!(voices["provider"], "minimax");
    assert_eq!(
        voices["voices"][0]["voiceId"],
        "Chinese (Mandarin)_Office_Woman"
    );
    assert_eq!(voices["voices"][0]["name"], "班味女社畜");
    assert_eq!(voices["voices"][0]["description"], "疲惫 · 生动 · 紧张");

    let preview = api(
        &a,
        "POST",
        "/api/v1/admin/speech/preview",
        Some(json!({
            "model": "speech-2.8-turbo",
            "voice": "Chinese (Mandarin)_Office_Woman",
            "text": "宝宝下午喝了一百二十毫升。"
        })),
    )
    .await;
    assert_eq!(preview["provider"], "minimax");
    assert_eq!(preview["model"], "speech-2.8-turbo");
    assert_eq!(preview["voice"], "Chinese (Mandarin)_Office_Woman");
    assert_eq!(preview["speed"], 1.0);
    assert_eq!(preview["bytes"], preview_mp3.len());
    assert_eq!(
        STANDARD.decode(preview["audio"].as_str().unwrap()).unwrap(),
        preview_mp3
    );

    let seen = up.seen();
    assert_eq!(seen.len(), 2);
    assert_eq!(seen[0].path, "/v1/get_voice");
    assert_eq!(seen[0].body["voice_type"], "system");
    assert_eq!(seen[1].path, "/v1/t2a_v2");
    assert_eq!(seen[1].body["model"], "speech-2.8-turbo");
    assert_eq!(
        seen[1].body["voice_setting"]["voice_id"],
        "Chinese (Mandarin)_Office_Woman"
    );
    assert_eq!(seen[1].body["voice_setting"]["speed"], 1.0);
}

#[tokio::test]
async fn baby_context_analyze_forecasts_feeding_windows_milk_volume_and_poop_rhythm_end_to_end() {
    let (up, base) = Mock::start(vec![
        tool("baby_context_analyze", json!({})),
        text("预计下次喂奶在 15:45–16:15 左右，单次约 120 ml，全天预计约 780 ml，请结合宝宝信号优先按需喂养。"),
    ])
    .await;
    let (pg, a) = app(&base).await;
    pg.snapshot(
        A,
        json!({
            "babies": [{
                "id": "sprout",
                "name": "芽芽",
                "birth": "2026-04-15",
                "sex": "girls",
                "records": [
                    // 2026-06-12 (completed day: 6 bottles = 720 ml)
                    {"id": "f1", "type": "bottle", "ml": 120, "day": "2026-06-12", "time": "07:00"},
                    {"id": "p1", "type": "poop", "color": "金黄色", "day": "2026-06-12", "time": "07:25"},
                    {"id": "f2", "type": "bottle", "ml": 120, "day": "2026-06-12", "time": "10:00"},
                    {"id": "f3", "type": "bottle", "ml": 125, "day": "2026-06-12", "time": "13:00"},
                    {"id": "f4", "type": "bottle", "ml": 115, "day": "2026-06-12", "time": "16:00"},
                    {"id": "f5", "type": "bottle", "ml": 120, "day": "2026-06-12", "time": "19:00"},
                    {"id": "p2", "type": "poop", "color": "金黄色", "day": "2026-06-12", "time": "19:30"},
                    {"id": "f6", "type": "bottle", "ml": 120, "day": "2026-06-12", "time": "22:00"},
                    // 2026-06-13 (completed day: night 270m, day 180m, 1 direct breast + 6 bottles = 720 ml, 1 pump excluded)
                    {"id": "f7", "type": "bottle", "ml": 120, "day": "2026-06-13", "time": "02:30"},
                    {"id": "f8", "type": "bottle", "ml": 120, "day": "2026-06-13", "time": "07:00"},
                    {"id": "p3", "type": "poop", "color": "金黄色", "day": "2026-06-13", "time": "07:30"},
                    {"id": "f9", "type": "breast", "way": "亲喂", "side": "左侧", "minutes": 15, "day": "2026-06-13", "time": "10:00"},
                    {"id": "pump1", "type": "breast", "way": "吸奶器", "side": "双侧", "pumpedMl": 150, "day": "2026-06-13", "time": "11:15"},
                    {"id": "f10", "type": "bottle", "ml": 120, "day": "2026-06-13", "time": "13:00"},
                    {"id": "f11", "type": "bottle", "ml": 125, "day": "2026-06-13", "time": "16:00"},
                    {"id": "f12", "type": "bottle", "ml": 115, "day": "2026-06-13", "time": "19:00"},
                    {"id": "p4", "type": "poop", "color": "金黄色", "day": "2026-06-13", "time": "19:25"},
                    {"id": "f13", "type": "bottle", "ml": 120, "day": "2026-06-13", "time": "22:00"},
                    // 2026-06-14 (today up to 13:00 local / 05:00Z: 4 bottles = 480 ml, 1 pump excluded, 2 poops)
                    {"id": "f14", "type": "bottle", "ml": 120, "day": "2026-06-14", "time": "02:30"},
                    {"id": "f15", "type": "bottle", "ml": 120, "day": "2026-06-14", "time": "07:00"},
                    {"id": "p5", "type": "poop", "color": "金黄色", "day": "2026-06-14", "time": "07:20"},
                    {"id": "f16", "type": "bottle", "ml": 120, "day": "2026-06-14", "time": "10:00"},
                    {"id": "pump2", "type": "breast", "way": "吸奶器", "side": "右侧", "pumpedMl": 110, "day": "2026-06-14", "time": "11:30"},
                    {"id": "p6", "type": "poop", "color": "金黄色", "day": "2026-06-14", "time": "11:50"},
                    {"id": "f17", "type": "bottle", "ml": 120, "at": "2026-06-14T05:00:00Z"}
                ]
            }]
        }),
    );

    let reply = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({
            "activeBabyId": "sprout",
            "day": "2026-06-14",
            "message": "帮我预测一下今天接下来的喂奶时间、奶量和排便时段"
        })),
    )
    .await;
    assert!(reply["message"].as_str().unwrap().contains("15:45–16:15"));
    assert!(reply["message"].as_str().unwrap().contains("按需喂养"));

    let seen = up.seen();
    assert_eq!(seen.len(), 2);

    // Verify tool description & prompt guidance instruct the model to ground predictions in forecast
    let analyze_spec = seen[0].body["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["function"]["name"] == "baby_context_analyze")
        .unwrap();
    assert!(
        analyze_spec["function"]["description"]
            .as_str()
            .unwrap()
            .contains("forecast")
    );
    let system_prompt = seen[0].body["messages"][0]["content"].as_str().unwrap();
    assert!(system_prompt.contains("forecast"));
    assert!(system_prompt.contains("按需喂养"));

    // Verify the deterministic baby_context_analyze tool output returned to the LLM
    let tool_msg = seen[1].body["messages"].as_array().unwrap().last().unwrap();
    let analyzed: Value = serde_json::from_str(tool_msg["content"].as_str().unwrap()).unwrap();
    let forecast = &analyzed["forecast"];

    // Feeding intervals, 吸奶器 exclusion, UTC+8 HH:mm math & remaining windows
    let feeding = &forecast["feeding"];
    assert_eq!(feeding["ready"], true);
    assert_eq!(feeding["sampleCount"], 17); // 19 feed/breast rows minus 2 吸奶器 rows = 17
    assert_eq!(feeding["dayIntervalMinutes"], 180);
    assert_eq!(feeding["nightIntervalMinutes"], 270);
    assert_eq!(feeding["typicalIntervalMinutes"], 203);
    assert_eq!(feeding["lastFeedTime"], "13:00");
    assert_eq!(feeding["predictedNextWindow"], "15:45–16:15");
    assert_eq!(
        feeding["predictedRemainingWindows"],
        json!(["15:45–16:15", "18:45–19:15", "21:45–22:15"])
    );

    // Single-bottle & full-day milk volume (ml)
    let vol = &feeding["volume"];
    assert_eq!(vol["nextBottleMl"], 120);
    assert_eq!(vol["singleBottleRangeMl"], json!([110, 130]));
    assert_eq!(vol["todayLoggedMl"], 480);
    assert_eq!(vol["avgCompletedDayMl"], 720);
    let pred_total = vol["predictedTodayTotalMl"].as_i64().unwrap();
    assert_eq!(pred_total % 10, 0);
    assert!((720..=840).contains(&pred_total), "pred_total={pred_total}");
    assert_eq!(
        vol["predictedRemainingMl"].as_i64().unwrap(),
        pred_total - 480
    );

    // Poop pattern, circular-smoothed 2h peak windows & post-feed gastrocolic correlation
    let poop = &forecast["poop"];
    assert_eq!(poop["ready"], true);
    assert_eq!(poop["sampleCount"], 6);
    assert_eq!(poop["pattern"], "daily_multi");
    assert_eq!(poop["avgPerDay"], 2.0);
    assert!(poop["typicalIntervalHours"].as_f64().unwrap() > 0.0);
    assert_eq!(poop["todayLoggedCount"], 2);
    assert_eq!(poop["expectedTodayRange"], json!([2, 3]));
    assert_eq!(
        poop["peakWindows"],
        json!(["07:00–09:00", "11:00–13:00", "19:00–21:00"])
    );
    // 5 of 6 poops followed a baby feed within 45m; p6 followed 吸奶器 (excluded) -> 83%
    assert_eq!(poop["postFeedWithin45mPercent"], 83);
    assert!(forecast["note"].as_str().unwrap().contains("优先按需喂养"));
}

#[tokio::test]
async fn deterministic_triage_precedes_llm_and_survives_upstream_failures() {
    for stream in [false, true] {
        for failed in [false, true] {
            let reply = if failed {
                MockReply::Fail
            } else {
                text("请立即急诊，并带上记录。")
            };
            let (up, base) = Mock::start(vec![reply]).await;
            let (_pg, a) = app(&base).await;
            let path = if stream {
                "/api/v1/chat/stream"
            } else {
                "/api/v1/chat"
            };
            let (status, body) = request(
                &a,
                "POST",
                path,
                Some(json!({"provider":"deepseek","message":"现在呼吸困难"})),
            )
            .await;
            assert_eq!(status, StatusCode::OK, "{body}");
            assert!(!body.contains("event: error"), "{body}");
            if stream {
                let delta = body
                    .split("event: delta\ndata: ")
                    .nth(1)
                    .unwrap()
                    .split('\n')
                    .next()
                    .unwrap();
                let delta: Value = serde_json::from_str(delta).unwrap();
                assert!(delta["text"].as_str().unwrap().starts_with("> 就医提醒："));
                assert!(body.contains("event: done"));
            } else {
                let response: Value = serde_json::from_str(&body).unwrap();
                assert!(
                    response["message"]
                        .as_str()
                        .unwrap()
                        .starts_with("> 就医提醒：")
                );
                assert_eq!(response["followUps"][0], "去医院要带上哪些记录？");
                if failed {
                    assert!(
                        response["message"]
                            .as_str()
                            .unwrap()
                            .contains("在线服务暂时不可用")
                    );
                }
            }
            let seen = up.seen();
            assert!(
                seen[0]
                    .body
                    .to_string()
                    .contains("Deterministic triage assessment")
            );
            assert!(seen[0].body.to_string().contains("breathing_distress"));
        }
    }
}

#[tokio::test]
async fn urgent_triage_survives_broken_sse() {
    let (up, base) = Mock::start(vec![MockReply::Sse("data: {broken}\n\n".into())]).await;
    let (_pg, a) = app(&base).await;
    let (status, body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"provider":"deepseek","message":"宝宝果冻便"})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("就医提醒"));
    assert!(body.contains("在线服务暂时不可用"));
    assert!(body.contains("event: done"));
    assert!(!body.contains("event: error"));
    assert_eq!(up.seen().len(), 1);
}

#[tokio::test]
async fn triage_delta_arrives_while_vendor_is_still_blocked() {
    use futures_util::StreamExt;
    let release = Arc::new(tokio::sync::Notify::new());
    let (_up, base) = Mock::start(vec![MockReply::Wait(release.clone())]).await;
    let (_pg, a) = app(&base).await;
    let response = server::router(a)
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/chat/stream")
                .header("authorization", "Bearer jwt-a")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({"familyCode":A,"provider":"deepseek","message":"宝宝抽搐"}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    let mut stream = response.into_body().into_data_stream();
    let mut received = String::new();
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while let Some(chunk) = stream.next().await {
            received.push_str(&String::from_utf8_lossy(&chunk.unwrap()));
            if received.contains("event: delta") {
                break;
            }
        }
    })
    .await
    .expect("triage must not wait for vendor completion");
    assert!(received.contains("> 就医提醒："));
    release.notify_one();
    while let Some(chunk) = stream.next().await {
        received.push_str(&String::from_utf8_lossy(&chunk.unwrap()));
    }
    assert!(received.contains("event: done"));
}

#[tokio::test]
async fn triage_survives_vision_failure_and_removes_duplicate_leading_card() {
    let (up, base) = Mock::start(vec![
        MockReply::Fail,
        text("> 就医提醒：模型提醒\n\n请立即就医。"),
    ])
    .await;
    let (_pg, a) = app(&base).await;
    let (status, body) = request(&a, "POST", "/api/v1/chat", Some(json!({
        "provider":"deepseek", "message":"宝宝血便", "images":[{"url":"https://example.com/photo.jpg"}]
    }))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let response: Value = serde_json::from_str(&body).unwrap();
    assert!(
        response["message"]
            .as_str()
            .unwrap()
            .contains("在线服务暂时不可用")
    );
    assert_eq!(up.seen().len(), 1);
    let (status, body) = request(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"provider":"deepseek","message":"血便"})),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let response: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        response["message"]
            .as_str()
            .unwrap()
            .matches("> 就医提醒")
            .count(),
        1
    );
    assert!(
        response["message"]
            .as_str()
            .unwrap()
            .ends_with("请立即就医。")
    );
}

#[tokio::test]
async fn young_infant_record_fever_is_triaged_before_chat_and_saved_on_failure() {
    let (up, base) = Mock::start(vec![MockReply::Fail, text("请带好记录。")]).await;
    let (_pg, a) = app(&base).await;
    let (status, body) = request(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({
            "provider":"deepseek", "message":"帮我看看今天的记录", "day":"2026-06-14",
            "babyContext":{"baby":{"id":"baby","birth":"2026-05-01"},
                "records":[{"type":"health","day":"2026-06-14","temp":38.5}]}
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let response: Value = serde_json::from_str(&body).unwrap();
    let message = response["message"].as_str().unwrap();
    assert!(message.starts_with("> 就医提醒：未满三个月"));
    assert!(message.contains("在线服务暂时不可用"));
    assert!(up.seen()[0].body.to_string().contains("young_infant_fever"));
    let (status, _) = request(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({
            "provider":"deepseek", "message":"要带哪些记录？", "sessionId":response["sessionId"]
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let seen = up.seen();
    assert!(
        seen[1].body["messages"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| { m["role"] == "assistant" && m["content"] == message })
    );
}

#[tokio::test]
async fn deepseek_off_disables_thinking_and_openai_reasoning_fallback_works_in_stream_and_json() {
    let stream_reasoning_fallback = sse(&[
        json!({"choices":[{"delta":{"reasoning":"网关思考，"}}]}),
        json!({"choices":[{"delta":{"reasoning":"继续判断。","content":"流式正文。"},"finish_reason":"stop"}]}),
    ]);
    let json_reasoning_fallback = oa(json!({
        "role": "assistant",
        "reasoning": "非流式网关思考。",
        "content": "非流式正文。"
    }));
    let off_reply = sse(&[
        json!({"choices":[{"delta":{"reasoning":"应当忽略"}}]}),
        json!({"choices":[{"delta":{"content":"直接回答。"},"finish_reason":"stop"}]}),
    ]);
    let (up, base) = Mock::start(vec![
        stream_reasoning_fallback,
        json_reasoning_fallback,
        off_reply,
    ])
    .await;
    let (_pg, a) = app(&base).await;

    let (st, sse_body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"provider":"deepseek","model":"deepseek-v4.1-flash","thinkingEffort":"medium","message":"测试流式思考"})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(sse_body.contains("event: reasoning"));
    assert!(sse_body.contains("网关思考，"));
    assert!(sse_body.contains("流式正文。"));

    let non_stream = api(
        &a,
        "POST",
        "/api/v1/chat",
        Some(json!({"provider":"deepseek","model":"deepseek-v4.1-flash","thinkingEffort":"high","message":"测试非流式思考"})),
    )
    .await;
    assert_eq!(non_stream["reasoning"], "非流式网关思考。");
    assert_eq!(non_stream["message"], "非流式正文。");

    let (st, off_body) = request(
        &a,
        "POST",
        "/api/v1/chat/stream",
        Some(json!({"provider":"deepseek","model":"deepseek-v4.1-flash","thinkingEffort":"off","message":"关闭思考"})),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(!off_body.contains("event: reasoning"));
    assert!(off_body.contains("直接回答。"));

    let seen = up.seen();
    assert_eq!(seen[0].body["thinking"], json!({"type": "enabled"}));
    assert_eq!(seen[0].body["reasoning_effort"], "medium");
    assert_eq!(seen[1].body["thinking"], json!({"type": "enabled"}));
    assert_eq!(seen[1].body["reasoning_effort"], "high");
    assert_eq!(seen[2].body["thinking"], json!({"type": "disabled"}));
    assert!(seen[2].body.get("reasoning_effort").is_none());
}

#[tokio::test]
async fn chat_jobs_stream_events_enforce_owner_isolation_and_cancel_releases_lock() {
    let release = Arc::new(tokio::sync::Notify::new());
    let stream_reply = sse(&[
        json!({"choices":[{"delta":{"reasoning_content":"先看看今天奶量，"}}]}),
        json!({"choices":[{"delta":{"reasoning_content":"状态很好。","content":"今天一共喝了120ml。"},"finish_reason":"stop"}]}),
    ]);
    let (up, base) = Mock::start(vec![
        stream_reply,
        MockReply::Wait(release.clone()),
        text("取消后的新回复。"),
    ])
    .await;
    let (pg, a) = app(&base).await;

    // 1. Family AI access gate blocks POST /api/v1/chat/jobs with 403 AI_NOT_ENABLED.
    pg.set_ai_enabled(A, false);
    let (gate_status, gate_body) = request(
        &a,
        "POST",
        "/api/v1/chat/jobs",
        Some(json!({"provider":"deepseek","model":"deepseek-v4.1-flash","message":"今天怎么样？"})),
    )
    .await;
    assert_eq!(gate_status, StatusCode::FORBIDDEN);
    assert!(gate_body.contains("AI_NOT_ENABLED"));
    pg.set_ai_enabled(A, true);

    // 2. Create a job and poll incremental status, reasoning, delta, and done events.
    let created = api(
        &a,
        "POST",
        "/api/v1/chat/jobs",
        Some(json!({"provider":"deepseek","model":"deepseek-v4.1-flash","thinkingEffort":"medium","message":"今天怎么样？"})),
    )
    .await;
    let job_id = created["jobId"].as_str().unwrap().to_owned();
    let mut cursor = 0u64;
    let mut all_events = Vec::new();
    let mut finished = false;
    for _ in 0..20 {
        let (st, text) = send(
            &a,
            "GET",
            &format!("/api/v1/chat/jobs/{job_id}?after={cursor}&waitMs=500&familyCode={A}"),
            None,
            "jwt-a",
        )
        .await;
        assert_eq!(st, StatusCode::OK, "{text}");
        let page: Value = serde_json::from_str(&text).unwrap();
        for ev in page["events"].as_array().unwrap() {
            all_events.push(ev.clone());
        }
        cursor = page["cursor"].as_u64().unwrap();
        if page["finished"] == true {
            finished = true;
            break;
        }
    }
    assert!(finished);
    let kinds: Vec<_> = all_events
        .iter()
        .filter_map(|e| e["event"].as_str())
        .collect();
    assert!(kinds.contains(&"status"));
    assert!(kinds.contains(&"reasoning"));
    assert!(kinds.contains(&"delta"));
    assert_eq!(kinds.last(), Some(&"done"));
    let done = all_events.last().unwrap()["data"].clone();
    assert_eq!(done["message"], "今天一共喝了120ml。");
    assert_eq!(done["reasoning"], "先看看今天奶量，状态很好。");

    // 3. Cross-family / wrong-token / missing-auth isolation checks.
    let (st_unauth, _) = send(
        &a,
        "GET",
        &format!("/api/v1/chat/jobs/{job_id}?familyCode={A}"),
        None,
        "",
    )
    .await;
    assert_eq!(st_unauth, StatusCode::UNAUTHORIZED);
    let (st_wrong_family, _) = send(
        &a,
        "GET",
        &format!("/api/v1/chat/jobs/{job_id}?familyCode={B}"),
        None,
        "jwt-b",
    )
    .await;
    assert_eq!(st_wrong_family, StatusCode::FORBIDDEN);
    let (st_wrong_jwt, _) = send(
        &a,
        "GET",
        &format!("/api/v1/chat/jobs/{job_id}?familyCode={A}"),
        None,
        "jwt-b",
    )
    .await;
    assert_eq!(st_wrong_jwt, StatusCode::FORBIDDEN);
    let (st_cancel_wrong, _) = send(
        &a,
        "POST",
        &format!("/api/v1/chat/jobs/{job_id}/cancel"),
        Some(json!({"familyCode": B})),
        "jwt-b",
    )
    .await;
    assert_eq!(st_cancel_wrong, StatusCode::FORBIDDEN);

    // 4. Canceling an in-flight job aborts the worker and immediately releases the family lock.
    let (st_slow, slow_body) = send(
        &a,
        "POST",
        "/v1/cloudrun/anxinya-harness/api/v1/chat/jobs",
        Some(json!({"familyCode": A, "provider":"deepseek", "message":"慢请求"})),
        "jwt-a",
    )
    .await;
    assert_eq!(st_slow, StatusCode::OK, "{slow_body}");
    let slow: Value = serde_json::from_str(&slow_body).unwrap();
    let slow_id = slow["jobId"].as_str().unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while up.seen().len() < 2 {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("slow job must reach upstream Wait reply before cancel");
    let (st_cancel, cancel_body) = send(
        &a,
        "POST",
        &format!("/v1/cloudrun/anxinya-harness/api/v1/chat/jobs/{slow_id}/cancel"),
        Some(json!({"familyCode": A})),
        "jwt-a",
    )
    .await;
    assert_eq!(st_cancel, StatusCode::OK, "{cancel_body}");
    assert_eq!(
        serde_json::from_str::<Value>(&cancel_body).unwrap()["canceled"],
        true
    );

    let next_reply = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        api(
            &a,
            "POST",
            "/api/v1/chat",
            Some(json!({"provider":"deepseek","message":"新提问"})),
        ),
    )
    .await
    .expect("canceling job must release family lock immediately");
    assert_eq!(next_reply["message"], "取消后的新回复。");
    release.notify_one();
}

#[tokio::test]
async fn wellness_uses_one_explicit_image_without_history_tools_or_journal_writes() {
    let (up, proxy) = Mock::start(vec![
        text(r#"{"items":[{"name":"苹果","amount":150,"unit":"克","rate":52}]}"#),
        text(r#"{"name":"散步","minutes":20}"#),
    ])
    .await;
    let (pg, a) = app(&proxy).await;
    pg.snapshot(
        A,
        json!({"babies":[{"id":"a","name":"private-baby-name","records":[],"items":[],"days":{}}]}),
    );
    let chat = "/api/v1/chat";
    let mut req = json!({"familyCode":A,"message":"整理餐盘","activeBabyId":"a","day":"2026-12-22",
        "images":[{"dataUrl":"data:image/png;base64,AQID"}],
        "babyContext":{"familyCode":A,"careScope":{"scope":"wellness","wellness":"food",
            "history":false,"personal":false,"stage":"baby"}}});
    let reply = api(&a, "POST", chat, Some(req.clone())).await;
    assert_eq!(reply["proposedActions"][0]["babyId"], "a");
    assert_eq!(
        reply["proposedActions"][0]["fields"]["items"][0]["name"],
        "苹果"
    );
    let sent = up.seen()[0].body.clone();
    assert!(sent.to_string().contains("data:image/png;base64,AQID"));
    assert!(sent.get("tools").is_none());
    assert!(!sent.to_string().contains("prior-private-dialog"));
    assert!(!sent.to_string().contains("private-baby-name"));
    assert_eq!(
        send(&a, "POST", chat, Some(req.clone()), "jwt-b").await.0,
        StatusCode::FORBIDDEN
    );
    pg.snapshot(
        A,
        json!({"pregnancy":{"id":"p","name":"private-pregnancy","due":"2027-03-01"},"owner":true}),
    );
    req["activeBabyId"] = json!("p");
    req["images"] = json!([]);
    req["message"] = json!("散步20分钟");
    req["babyContext"]["careScope"]["stage"] = json!("pregnancy");
    req["babyContext"]["careScope"]["wellness"] = json!("sport");
    assert_eq!(
        request(&a, "POST", chat, Some(req.clone())).await.0,
        StatusCode::FORBIDDEN
    );
    req["babyContext"]["careScope"]["personal"] = json!(true);
    let reply = api(&a, "POST", chat, Some(req)).await;
    assert_eq!(reply["proposedActions"][0]["type"], "sport");
    assert_eq!(reply["proposedActions"][0]["babyId"], "p");
    assert_eq!(up.seen().len(), 2);
    assert!(!up.seen()[1].body.to_string().contains("private-pregnancy"));
    assert!(
        pg.family_actions()
            .iter()
            .all(|(_, _, op)| op == "loadDialog")
    );
}

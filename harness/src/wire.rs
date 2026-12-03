pub use crate::providers::ThinkingEffort;
use crate::{
    App, Error, Result,
    providers::{Protocol, Route},
    secrets::StreamText,
};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use tokio::sync::mpsc;

const MAX_REPLY: usize = 8 * 1024 * 1024;
pub async fn json_response(mut r: reqwest::Response) -> Result<Value> {
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await? {
        if bytes.len() + chunk.len() > MAX_REPLY {
            return Err(Error::upstream("Upstream reply too large"));
        }
        bytes.extend(chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::upstream("Invalid upstream JSON"))
}
/// Incremental SSE framing across arbitrary network and UTF-8 boundaries.
pub fn events(r: reqwest::Response) -> impl futures_util::Stream<Item = Result<String>> {
    async_stream::try_stream! {
        let mut stream=r.bytes_stream();
        let mut buf=Vec::new();
        let mut data=String::new();
        let mut total=0;
        while let Some(chunk)=stream.next().await {
            let chunk=chunk?;
            total+=chunk.len();
            if total>MAX_REPLY { Err(Error::upstream("Stream exceeded size limit"))?; }
            buf.extend(chunk);
            let mut start=0;
            while let Some(offset)=buf[start..].iter().position(|&byte|byte==b'\n') {
                let end=start+offset;
                let line=std::str::from_utf8(&buf[start..end])
                    .map_err(|_|Error::upstream("Invalid UTF-8 frame"))?.trim_end_matches('\r');
                start=end+1;
                if line.is_empty() && !data.is_empty() {
                    data.pop();
                    yield std::mem::take(&mut data);
                } else if let Some(value)=line.strip_prefix("data:") {
                    data.push_str(value.strip_prefix(' ').unwrap_or(value));
                    data.push('\n');
                }
            }
            buf.drain(..start);
        }
        let final_line=std::str::from_utf8(&buf).map_err(|_|Error::upstream("Invalid final frame"))?;
        if let Some(value)=final_line.trim_end_matches('\r').strip_prefix("data:") {
            data.push_str(value.strip_prefix(' ').unwrap_or(value));
            data.push('\n');
        }
        if !data.is_empty() {data.pop();yield data;}
    }
}
pub struct Completion<'a> {
    pub system: &'a str,
    pub messages: &'a [Value],
    pub tools: &'a [Value],
    pub max_tokens: u32,
    pub effort: Option<ThinkingEffort>,
}
pub type TurnRequest<'a> = Completion<'a>;
/// Consumer progress is a closed vocabulary, independent of operator trace payloads.
pub enum Stage {
    Journal,
    Photo,
    Thinking,
    Writing,
}
impl Stage {
    pub async fn emit(self, sink: Option<&Sink>) -> Result<()> {
        let Some(sink) = sink else { return Ok(()) };
        let name = match self {
            Self::Journal => "journal",
            Self::Photo => "photo",
            Self::Thinking => "thinking",
            Self::Writing => "writing",
        };
        sink.tx
            .send(("status".into(), json!({"stage": name})))
            .await
            .map_err(|_| Error::conflict("Stream closed"))
    }
}
#[derive(Clone)]
pub struct Sink {
    pub tx: mpsc::Sender<(String, Value)>,
    pub secrets: Vec<String>,
    pub include_trace: bool,
}
impl Sink {
    pub async fn event(&self, kind: &str, mut data: Value) -> Result<()> {
        if !self.include_trace && !matches!(kind, "delta" | "reasoning") {
            return Ok(());
        }
        crate::secrets::scrub(&mut data, &self.secrets);
        self.tx
            .send((kind.into(), data))
            .await
            .map_err(|_| Error::conflict("Stream closed"))
    }
}
pub struct Call {
    pub id: String,
    pub name: String,
    pub args: Result<Value>,
}
pub struct Reply {
    pub assistant: Value,
    pub text: String,
    pub reasoning: String,
    pub calls: Vec<Call>,
}
fn reply(protocol: Protocol, assistant: Value) -> Result<Reply> {
    let mut calls = Vec::new();
    let mut text = String::new();
    let mut reasoning = String::new();
    match protocol {
        Protocol::Openai => {
            text = assistant["content"].as_str().unwrap_or("").into();
            reasoning = assistant["reasoning_content"]
                .as_str()
                .filter(|s| !s.is_empty())
                .or_else(|| assistant["reasoning"].as_str())
                .unwrap_or("")
                .into();
            if let Some(list) = assistant["tool_calls"].as_array() {
                for v in list {
                    calls.push(Call {
                        id: req_str(v, "id")?.into(),
                        name: req_str(&v["function"], "name")?.into(),
                        args: serde_json::from_str(
                            v["function"]["arguments"].as_str().unwrap_or(""),
                        )
                        .map_err(|_| Error::bad("Invalid tool arguments JSON")),
                    });
                }
            }
        }
        Protocol::Anthropic => {
            for b in assistant["content"]
                .as_array()
                .ok_or_else(|| Error::upstream("Missing Anthropic content blocks"))?
            {
                if let Some(s) = b["thinking"].as_str() {
                    reasoning.push_str(s);
                }
                match b["type"].as_str() {
                    Some("text") => text.push_str(b["text"].as_str().unwrap_or("")),
                    Some("tool_use") => calls.push(Call {
                        id: req_str(b, "id")?.into(),
                        name: req_str(b, "name")?.into(),
                        args: Ok(b["input"].clone()),
                    }),
                    _ => {}
                }
            }
        }
    }
    if text.trim().is_empty() && calls.is_empty() {
        return Err(Error::upstream("Provider returned no answer or tool calls"));
    }
    if calls.len() > 32 {
        return Err(Error::upstream("Provider requested too many tools"));
    }
    let mut ids = std::collections::HashSet::new();
    if calls
        .iter()
        .any(|c| c.id.len() > 256 || c.name.len() > 128 || !ids.insert(&c.id))
    {
        return Err(Error::upstream("Invalid or duplicate tool call"));
    }
    Ok(Reply {
        assistant,
        text,
        reasoning,
        calls,
    })
}
fn req_str<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| Error::upstream("Invalid provider tool call"))
}
pub(crate) async fn send(
    app: &App,
    r: &Route,
    c: &Completion<'_>,
    stream: bool,
) -> Result<reqwest::Response> {
    let mut body = match r.protocol {
        Protocol::Openai => {
            let mut ms = Vec::new();
            if !c.system.is_empty() {
                ms.push(json!({"role":"system","content":c.system}));
            }
            ms.extend_from_slice(c.messages);
            json!({"model":r.wire_model,"messages":ms,"max_tokens":c.max_tokens})
        }
        Protocol::Anthropic => {
            let budget = c.effort.and_then(ThinkingEffort::anthropic_budget_tokens);
            let max_tokens = match budget {
                Some(b) => c.max_tokens.max(b + 2048),
                None => c.max_tokens,
            };
            let mut b = json!({"model":r.wire_model,"messages":c.messages,"max_tokens":max_tokens});
            if !c.system.is_empty() {
                b["system"] = json!(c.system);
            }
            if let Some(tokens) = budget {
                b["thinking"] = json!({"type":"enabled","budget_tokens":tokens});
            }
            b
        }
    };
    if !c.tools.is_empty() {
        body["tools"]=json!(c.tools.iter().map(|t|match r.protocol{
        Protocol::Openai=>json!({"type":"function","function":{"name":t["name"],"description":t["description"],"parameters":t["inputSchema"]}}),
        Protocol::Anthropic=>json!({"name":t["name"],"description":t["description"],"input_schema":t["inputSchema"]})
    }).collect::<Vec<_>>());
    }
    body["stream"] = json!(stream);
    if r.protocol == Protocol::Openai
        && let Some(effort) = c.effort
    {
        match effort {
            ThinkingEffort::Off => {
                if r.supports_openai_thinking() {
                    body["thinking"] = json!({"type":"disabled"});
                }
            }
            ThinkingEffort::Low | ThinkingEffort::Medium | ThinkingEffort::High => {
                body["reasoning_effort"] = json!(effort.as_str());
                if r.supports_openai_thinking() {
                    body["thinking"] = json!({"type":"enabled"});
                }
            }
        }
    }
    let mut response = r.request(app)?.json(&body).send().await?;
    if response.status() == reqwest::StatusCode::BAD_REQUEST
        && r.protocol == Protocol::Openai
        && body.get("thinking").is_some()
        && body.get("reasoning_effort").is_some()
        && let Some(obj) = body.as_object_mut()
    {
        obj.remove("reasoning_effort");
        response = r.request(app)?.json(&body).send().await?;
    }
    if response.status() == reqwest::StatusCode::BAD_REQUEST
        && let Some(obj) = body.as_object_mut()
    {
        let mut stripped = false;
        stripped |= obj.remove("thinking").is_some();
        stripped |= obj.remove("reasoning_effort").is_some();
        if stripped {
            if r.protocol == Protocol::Anthropic {
                obj.insert("max_tokens".into(), json!(c.max_tokens));
            }
            response = r.request(app)?.json(&body).send().await?;
        }
    }
    if !response.status().is_success() {
        return Err(Error::upstream(format!(
            "Provider returned HTTP {}",
            response.status().as_u16()
        )));
    }
    Ok(response)
}
pub async fn complete(
    app: &App,
    r: &Route,
    c: &Completion<'_>,
    sink: Option<&Sink>,
) -> Result<Reply> {
    Stage::Writing.emit(sink).await?;
    let emit_reasoning = c.effort.is_none_or(ThinkingEffort::emit_reasoning);
    let response = send(app, r, c, sink.is_some()).await?;
    if response
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .is_some_and(|s| s.starts_with("text/event-stream"))
    {
        assemble(r.protocol, response, sink, emit_reasoning).await
    } else {
        let v = json_response(response).await?;
        let a = match r.protocol {
            Protocol::Openai => v["choices"][0]["message"].clone(),
            Protocol::Anthropic => json!({"role":"assistant","content":v["content"]}),
        };
        let reply = reply(r.protocol, a)?;
        if let Some(s) = sink {
            // Some providers honor the chat request but return one JSON message.
            if emit_reasoning && !reply.reasoning.is_empty() {
                Stage::Thinking.emit(sink).await?;
                s.event("reasoning", json!({"text":reply.reasoning}))
                    .await?;
                if !reply.text.is_empty() {
                    Stage::Writing.emit(sink).await?;
                }
            }
            if !reply.text.is_empty() {
                s.event("delta", json!({"text":reply.text})).await?;
            }
        }
        Ok(reply)
    }
}
fn add(target: &mut Value, key: &str, fragment: &Value) {
    if let Some(s) = fragment.as_str() {
        if target[key].is_null() {
            target[key] = json!("");
        }
        if let Value::String(t) = &mut target[key] {
            t.push_str(s);
        }
    }
}
async fn assemble(
    protocol: Protocol,
    response: reqwest::Response,
    sink: Option<&Sink>,
    emit_reasoning: bool,
) -> Result<Reply> {
    let stream = events(response);
    futures_util::pin_mut!(stream);
    let mut a = json!({"role":"assistant","content":null});
    let mut parts = BTreeMap::<u64, Value>::new();
    let mut inputs = BTreeMap::<u64, String>::new();
    let mut pending = StreamText::default();
    let mut pending_reasoning = StreamText::default();
    let mut started_thinking = false;
    let mut started_writing = false;
    let mut finished = false;
    while let Some(frame) = stream.next().await {
        let frame = frame?;
        if frame == "[DONE]" {
            finished = true;
            break;
        }
        let v: Value = serde_json::from_str(&frame)
            .map_err(|_| Error::upstream("Invalid upstream stream event"))?;
        if v.get("error").is_some() {
            return Err(Error::upstream("Provider interrupted the stream"));
        }
        let mut fragment = None;
        let mut reasoning = None;
        match protocol {
            Protocol::Openai => {
                let choice = &v["choices"][0];
                let d = &choice["delta"];
                finished |= !choice["finish_reason"].is_null();
                fragment = d["content"].as_str();
                reasoning = d["reasoning_content"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .or_else(|| d["reasoning"].as_str());
                add(&mut a, "content", &d["content"]);
                add(&mut a, "reasoning_content", &d["reasoning_content"]);
                if d["reasoning"].is_string() {
                    add(&mut a, "reasoning", &d["reasoning"]);
                }
                if let Some(calls) = d["tool_calls"].as_array() {
                    for c in calls {
                        let part = parts
                            .entry(c["index"].as_u64().unwrap_or(0))
                            .or_insert_with(|| json!({"type":"function","function":{}}));
                        add(part, "id", &c["id"]);
                        for key in ["name", "arguments"] {
                            add(&mut part["function"], key, &c["function"][key]);
                        }
                    }
                }
            }
            Protocol::Anthropic => {
                let i = v["index"].as_u64().unwrap_or(0);
                match v["type"].as_str() {
                    Some("content_block_start") => {
                        fragment = v["content_block"]["text"].as_str();
                        reasoning = v["content_block"]["thinking"].as_str();
                        parts.insert(i, v["content_block"].clone());
                    }
                    Some("content_block_delta") => {
                        let d = &v["delta"];
                        let p = parts
                            .get_mut(&i)
                            .ok_or_else(|| Error::upstream("Unexpected content block"))?;
                        fragment = d["text"].as_str();
                        reasoning = d["thinking"].as_str();
                        for k in ["text", "thinking", "signature"] {
                            add(p, k, &d[k]);
                        }
                        if let Some(s) = d["partial_json"].as_str() {
                            inputs.entry(i).or_default().push_str(s);
                        }
                    }
                    Some("message_stop") => {
                        finished = true;
                        break;
                    }
                    _ => {}
                }
            }
        }
        if let Some(s) = sink {
            if let Some(f) = reasoning.filter(|f| !f.is_empty() && emit_reasoning) {
                if !started_thinking && !started_writing {
                    Stage::Thinking.emit(sink).await?;
                    started_thinking = true;
                }
                if let Some(text) = pending_reasoning.push(f, &s.secrets) {
                    s.event("reasoning", json!({"text":text})).await?;
                }
            }
            if let Some(f) = fragment.filter(|f| !f.is_empty()) {
                if !started_writing {
                    if let Some(text) = pending_reasoning.flush_boundary(&s.secrets) {
                        s.event("reasoning", json!({"text":text})).await?;
                    }
                    if started_thinking {
                        Stage::Writing.emit(sink).await?;
                    }
                    started_writing = true;
                }
                if let Some(text) = pending.push(f, &s.secrets) {
                    s.event("delta", json!({"text":text})).await?;
                }
            }
        }
    }
    if !finished {
        return Err(Error::upstream("Provider stream ended before completion"));
    }
    if let Some(s) = sink {
        for (kind, buffer) in [("reasoning", pending_reasoning), ("delta", pending)] {
            let tail = buffer.finish(&s.secrets);
            if !tail.is_empty() {
                s.event(kind, json!({"text":tail})).await?;
            }
        }
    }
    match protocol {
        Protocol::Openai if !parts.is_empty() => {
            a["tool_calls"] = json!(parts.into_values().collect::<Vec<_>>())
        }
        Protocol::Anthropic => {
            for (i, s) in inputs {
                parts
                    .get_mut(&i)
                    .ok_or_else(|| Error::upstream("Invalid block index"))?["input"] =
                    serde_json::from_str(&s)?;
            }
            a["content"] = json!(parts.into_values().collect::<Vec<_>>());
        }
        _ => {}
    }
    reply(protocol, a)
}

use crate::{
    App, Error, Result,
    network::endpoint,
    platform::Platform,
    store::{clipped, slug},
    tools,
};
use futures_util::{StreamExt, future::join_all};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufRead, AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    time::timeout,
};

const VERSION: &str = "2025-11-25";
const VERSIONS: &[&str] = &[VERSION, "2025-06-18", "2025-03-26", "2024-11-05"];
const LIMIT: usize = 1024 * 1024;
fn yes() -> bool {
    true
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Server {
    #[serde(alias = "id")]
    pub name: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(flatten)]
    pub transport: Transport,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "transport", rename_all = "lowercase")]
pub enum Transport {
    Stdio {
        command: String,
        #[serde(default)]
        args: Vec<String>,
    },
    Http {
        url: String,
    },
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Config {
    pub servers: Vec<Server>,
}
impl Config {
    fn validate(&self) -> Result<()> {
        let mut names = HashSet::new();
        if self.servers.len() > 16 {
            return Err(Error::bad("At most 16 MCP servers"));
        }
        for s in &self.servers {
            if !slug(&s.name)
                || s.name.len() > 32
                || s.name.contains("__")
                || !names.insert(&s.name)
            {
                return Err(Error::bad("Invalid or duplicate MCP server name"));
            }
            match &s.transport {
                Transport::Http { url } => {
                    endpoint(url)?;
                }
                Transport::Stdio { command, args } => {
                    if command.trim().is_empty()
                        || command.contains('\0')
                        || args.len() > 64
                        || args.iter().any(|s| s.len() > 4096 || s.contains('\0'))
                    {
                        return Err(Error::bad("Invalid MCP command or arguments"));
                    }
                }
            }
        }
        Ok(())
    }
}
pub async fn put(app: &App, cfg: Config) -> Result<Value> {
    cfg.validate()?;
    crate::platform::change_config(app, |c| {
        c.mcp = cfg;
        Ok(json!(c.mcp))
    })
    .await
}
async fn line(reader: &mut (impl AsyncBufRead + Unpin)) -> Result<Option<Vec<u8>>> {
    let mut out = Vec::new();
    loop {
        let buf = reader.fill_buf().await?;
        if buf.is_empty() {
            return Ok((!out.is_empty()).then_some(out));
        }
        let n = buf
            .iter()
            .position(|v| *v == b'\n')
            .map_or(buf.len(), |n| n + 1);
        if out.len() + n > LIMIT {
            return Err(Error::bad("MCP frame too large"));
        }
        out.extend_from_slice(&buf[..n]);
        reader.consume(n);
        if out.last() == Some(&b'\n') {
            return Ok(Some(out));
        }
    }
}
enum Io {
    Stdio {
        _child: Box<Child>,
        stdin: ChildStdin,
        stdout: BufReader<ChildStdout>,
    },
    Http {
        client: reqwest::Client,
        url: String,
        session: Option<String>,
    },
}
struct Client {
    io: Io,
    next: u64,
    version: String,
    capabilities: Value,
}
impl Drop for Client {
    fn drop(&mut self) {
        if let Some(request) = self.termination()
            && let Ok(rt) = tokio::runtime::Handle::try_current()
        {
            rt.spawn(async move {
                let _ = request.send().await;
            });
        }
    }
}
impl Client {
    fn termination(&mut self) -> Option<reqwest::RequestBuilder> {
        let Io::Http {
            client,
            url,
            session,
        } = &mut self.io
        else {
            return None;
        };
        Some(
            client
                .delete(url.as_str())
                .header("Mcp-Session-Id", session.take()?)
                .header("MCP-Protocol-Version", &self.version)
                .timeout(Duration::from_secs(2)),
        )
    }
    async fn close(&mut self) {
        if let Some(request) = self.termination() {
            let _ = request.send().await;
        }
    }
    async fn connect(app: &App, s: &Server) -> Result<Self> {
        let io = match &s.transport {
            Transport::Stdio { command, args } => {
                let mut cmd = Command::new(command);
                cmd.args(args).env_clear();
                // Configured servers receive the normal executable search path; provider tokens stay in the host.
                for key in ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "SystemRoot"] {
                    if let Some(v) = std::env::var_os(key) {
                        cmd.env(key, v);
                    }
                }
                let mut child = cmd
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null())
                    .kill_on_drop(true)
                    .spawn()
                    .map_err(|_| Error::upstream("Could not start MCP process"))?;
                Io::Stdio {
                    stdin: child.stdin.take().unwrap(),
                    stdout: BufReader::new(child.stdout.take().unwrap()),
                    _child: Box::new(child),
                }
            }
            Transport::Http { url } => Io::Http {
                client: app.http.clone(),
                url: url.clone(),
                session: None,
            },
        };
        let mut c = Self {
            io,
            next: 0,
            version: VERSION.into(),
            capabilities: Value::Null,
        };
        let init=c.call("initialize",json!({"protocolVersion":VERSION,"capabilities":{},"clientInfo":{"name":"anxinya-harness","version":env!("CARGO_PKG_VERSION")}})).await?;
        let version = init["protocolVersion"]
            .as_str()
            .filter(|v| VERSIONS.contains(v))
            .ok_or_else(|| Error::upstream("Unsupported MCP protocol version"))?;
        c.version = version.into();
        c.capabilities = init["capabilities"].clone();
        c.send(
            json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
            None,
        )
        .await?;
        Ok(c)
    }
    async fn call(&mut self, method: &str, params: Value) -> Result<Value> {
        self.next += 1;
        let id = self.next;
        self.send(
            json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}),
            Some(id),
        )
        .await
    }
    async fn send(&mut self, msg: Value, id: Option<u64>) -> Result<Value> {
        timeout(Duration::from_secs(10), self.exchange(msg, id))
            .await
            .map_err(|_| Error::upstream("MCP request timed out"))?
    }
    async fn exchange(&mut self, msg: Value, id: Option<u64>) -> Result<Value> {
        let response = match &mut self.io {
            Io::Stdio { stdin, stdout, .. } => {
                let mut bytes = serde_json::to_vec(&msg)?;
                bytes.push(b'\n');
                stdin.write_all(&bytes).await?;
                stdin.flush().await?;
                let Some(id) = id else { return Ok(Value::Null) };
                loop {
                    let line = line(stdout)
                        .await?
                        .ok_or_else(|| Error::upstream("MCP process closed stdout"))?;
                    let v: Value = serde_json::from_slice(&line)?;
                    if v["id"] == id && v.get("method").is_none() {
                        break v;
                    }
                    if v.get("id").is_some() && v["method"] == "ping" {
                        let mut s = json!({"jsonrpc":"2.0","id":v["id"],"result":{}}).to_string();
                        s.push('\n');
                        stdin.write_all(s.as_bytes()).await?;
                        stdin.flush().await?;
                    }
                }
            }
            Io::Http {
                client,
                url,
                session,
            } => {
                let mut r = client
                    .post(url.as_str())
                    .header("accept", "application/json, text/event-stream")
                    .json(&msg);
                if msg["method"] != "initialize" {
                    r = r.header("MCP-Protocol-Version", &self.version);
                }
                if let Some(s) = session.as_deref() {
                    r = r.header("Mcp-Session-Id", s);
                }
                let res = r.send().await?;
                if !res.status().is_success() {
                    return Err(Error::upstream(format!(
                        "MCP HTTP {}",
                        res.status().as_u16()
                    )));
                }
                if msg["method"] == "initialize" {
                    *session = res
                        .headers()
                        .get("mcp-session-id")
                        .and_then(|s| s.to_str().ok())
                        .map(str::to_owned);
                }
                let Some(id) = id else { return Ok(Value::Null) };
                if res
                    .headers()
                    .get("content-type")
                    .and_then(|s| s.to_str().ok())
                    .is_some_and(|s| s.starts_with("text/event-stream"))
                {
                    let st = crate::wire::events(res);
                    futures_util::pin_mut!(st);
                    loop {
                        let event = st
                            .next()
                            .await
                            .ok_or_else(|| Error::upstream("MCP stream closed before reply"))??;
                        let v: Value = serde_json::from_str(&event)?;
                        if v["id"] == id && v.get("method").is_none() {
                            break v;
                        }
                    }
                } else {
                    crate::wire::json_response(res).await?
                }
            }
        };
        if response["jsonrpc"] != "2.0" || response["id"] != json!(id) {
            return Err(Error::upstream("Mismatched MCP response ID or version"));
        }
        response.get("result").cloned().ok_or_else(|| {
            Error::upstream(format!(
                "MCP error {}",
                response["error"]["code"].as_i64().unwrap_or(-32603)
            ))
        })
    }
    async fn list(&mut self, kind: &str) -> Result<Vec<Value>> {
        if self.capabilities.get(kind).is_none() {
            return Ok(Vec::new());
        }
        let mut params = json!({});
        let mut out = Vec::new();
        for _ in 0..16 {
            let r = self.call(&format!("{kind}/list"), params).await?;
            out.extend_from_slice(
                r[kind]
                    .as_array()
                    .ok_or_else(|| Error::upstream("Invalid MCP list result"))?,
            );
            if out.len() > 256 {
                return Err(Error::upstream("MCP catalog too large"));
            }
            let Some(cursor) = r["nextCursor"].as_str() else {
                return Ok(out);
            };
            params = json!({"cursor":cursor});
        }
        Err(Error::upstream("MCP pagination limit exceeded"))
    }
}
struct Remote {
    client: Client,
    tools: Vec<Value>,
    prompts: Vec<Value>,
}
async fn discover(app: &App, s: &Server) -> Result<Remote> {
    let mut client = Client::connect(app, s).await?;
    let tools = client.list("tools").await?;
    let prompts = client.list("prompts").await?;
    Ok(Remote {
        client,
        tools,
        prompts,
    })
}
async fn template(client: &mut Client, server: &str, prompt: &Value) -> Value {
    let mut args = json!({});
    for arg in prompt["arguments"].as_array().into_iter().flatten() {
        if arg["required"] == true
            && let Some(name) = arg["name"].as_str()
        {
            args[name] = json!(format!("{{{name}}}"));
        }
    }
    let response = client
        .call(
            "prompts/get",
            json!({"name":prompt["name"],"arguments":args}),
        )
        .await;
    let mut text = String::new();
    if let Ok(v) = response {
        for message in v["messages"].as_array().into_iter().flatten() {
            if let Some(part) = message["content"]["text"].as_str() {
                text.push_str(part);
                text.push('\n');
            }
        }
    }
    json!({"server":server,"name":prompt["name"],"template":clipped(text.trim_end(),1500)})
}
/// Providers restrict function names to 64 ASCII identifier characters. Keep the
/// original MCP tool name for the RPC, even when it needs a provider-safe alias.
fn tool_alias(server: &str, tool: &str) -> String {
    let full = format!("mcp__{server}__{tool}");
    if slug(&full) {
        return full;
    }
    use sha2::{Digest, Sha256};
    let suffix: String = Sha256::digest(full.as_bytes())
        .iter()
        .take(5)
        .map(|b| format!("{b:02x}"))
        .collect();
    let readable: String = full
        .chars()
        .take(53)
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("{readable}_{suffix}")
}
pub struct Pool {
    servers: HashMap<String, Remote>,
    names: HashMap<String, (String, String)>,
    pub tools: Vec<Value>,
    pub prompts: Vec<Value>,
    pub errors: Vec<Value>,
}
impl Pool {
    pub async fn open(app: &App, cfg: &Config) -> Result<Self> {
        let mut pool = Self {
            servers: HashMap::new(),
            names: HashMap::new(),
            tools: vec![],
            prompts: vec![],
            errors: vec![],
        };
        let discoveries = join_all(
            cfg.servers
                .iter()
                .filter(|s| s.enabled)
                .map(|s| async move {
                    let fetch = async {
                        let mut remote = discover(app, s).await?;
                        let mut templates = Vec::new();
                        for prompt in remote.prompts.iter().take(6) {
                            templates.push(template(&mut remote.client, &s.name, prompt).await);
                        }
                        Ok::<_, Error>((remote, templates))
                    };
                    let result = timeout(Duration::from_secs(15), fetch)
                        .await
                        .unwrap_or_else(|_| Err(Error::upstream("MCP discovery timed out")));
                    (&s.name, result)
                }),
        )
        .await;
        for (server, result) in discoveries {
            match result {
                Ok((remote, templates)) => {
                    for t in &remote.tools {
                        let Some(name) = t["name"].as_str() else {
                            continue;
                        };
                        let full = tool_alias(server, name);
                        if name.is_empty()
                            || pool.names.contains_key(&full)
                            || !t["inputSchema"].is_object()
                            || pool.tools.len() >= 120
                        {
                            continue;
                        }
                        pool.names
                            .insert(full.clone(), (server.clone(), name.into()));
                        pool.tools.push(json!({"name":full,"description":clipped(t["description"].as_str().unwrap_or(name),1000),"inputSchema":t["inputSchema"]}));
                    }
                    pool.prompts.extend(templates);
                    pool.servers.insert(server.clone(), remote);
                }
                Err(e) => pool.errors.push(json!({"server":server,"error":e.1})),
            }
        }
        Ok(pool)
    }
    pub async fn close(&mut self) {
        join_all(self.servers.values_mut().map(|s| s.client.close())).await;
        self.servers.clear();
    }
    pub async fn call(&mut self, name: &str, args: &Value) -> Result<Value> {
        let (server, tool) = self
            .names
            .get(name)
            .ok_or_else(|| Error::bad("Unknown MCP tool"))?;
        let remote = self.servers.get_mut(server).unwrap();
        remote
            .client
            .call("tools/call", json!({"name":tool,"arguments":args}))
            .await
    }
}
pub async fn test(app: &App, v: &Value) -> Result<Value> {
    let c = Platform::load(app).await?.config.mcp;
    let name = crate::store::field(v, "name")?;
    let server = c
        .servers
        .iter()
        .find(|s| s.name == name)
        .ok_or_else(|| Error::missing("MCP server not found"))?;
    let mut r = discover(app, server).await?;
    let mut result =
        json!({"ok":true,"tools":r.tools,"prompts":r.prompts,"protocolVersion":r.client.version});
    if let Some(tool) = v["tool"].as_str() {
        result["result"] = r
            .client
            .call(
                "tools/call",
                json!({"name":tool,"arguments":v.get("arguments").cloned().unwrap_or(json!({}))}),
            )
            .await?;
    }
    if let Some(prompt) = v["prompt"].as_str() {
        result["prompt"] = r
            .client
            .call(
                "prompts/get",
                json!({"name":prompt,"arguments":v.get("arguments").cloned().unwrap_or(json!({}))}),
            )
            .await?;
    }
    r.client.close().await;
    Ok(result)
}
const PROMPT: &str = "care-journal-review";
fn rpc_error(id: &Value, code: i32, msg: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":msg}})
}
#[derive(PartialEq)]
enum Phase {
    New,
    Negotiated,
    Ready,
}
async fn dispatch(app: &App, v: &Value, phase: &mut Phase) -> Option<Value> {
    let id = &v["id"];
    let method = v["method"].as_str();
    let p = &v["params"];
    if v["jsonrpc"] != "2.0" || method.is_none() {
        return Some(rpc_error(id, -32600, "Invalid request"));
    }
    if id.is_null() {
        if method == Some("notifications/initialized") && *phase == Phase::Negotiated {
            *phase = Phase::Ready;
        }
        return None;
    }
    let value = match method.unwrap() {
        "initialize" => {
            if *phase != Phase::New {
                return Some(rpc_error(id, -32600, "Already initialized"));
            }
            *phase = Phase::Negotiated;
            let version = p["protocolVersion"]
                .as_str()
                .filter(|s| VERSIONS.contains(s))
                .unwrap_or(VERSION);
            json!({"protocolVersion":version,"serverInfo":{"name":"anxinya-harness","version":env!("CARGO_PKG_VERSION")},"capabilities":{"tools":{},"prompts":{}}})
        }
        "ping" => json!({}),
        _ if *phase != Phase::Ready => {
            return Some(rpc_error(id, -32002, "Server not initialized"));
        }
        "tools/list" => {
            let mut specs: Vec<_> = tools::specs()
                .into_iter()
                .filter(|v| tools::MCP_READ.contains(&v["name"].as_str().unwrap()))
                .collect();
            if let Some(spec) = specs
                .iter_mut()
                .find(|s| s["name"] == "baby_context_analyze")
            {
                spec["inputSchema"]["properties"] = json!({"babyContext":{"type":"object"}});
                spec["inputSchema"]["required"] = json!(["babyContext"]);
            }
            json!({"tools":specs})
        }
        "tools/call" => {
            let name = p["name"].as_str().unwrap_or("");
            if !tools::MCP_READ.contains(&name) {
                return Some(rpc_error(id, -32602, "Unknown tool"));
            }
            let args = p.get("arguments").cloned().unwrap_or(json!({}));
            let result = async {
                let family = app.offline_family()?;
                let platform = Platform::load(app).await?;
                let ctx = args.get("babyContext").cloned().unwrap_or_default();
                tools::execute(&family, &platform, name, &args, &ctx, "mcp", &mut vec![]).await
            }
            .await;
            match result {
                Ok(result) => {
                    json!({"content":[{"type":"text","text":result.to_string()}],"isError":false})
                }
                Err(e) => json!({"content":[{"type":"text","text":e.1}],"isError":true}),
            }
        }
        "prompts/list" => {
            json!({"prompts":[{"name":PROMPT,"description":"Review the active care journal","arguments":[{"name":"focus","description":"Topic for the review","required":false}]}]})
        }
        "prompts/get" if p["name"] == PROMPT => {
            json!({"messages":[{"role":"user","content":{"type":"text","text":format!("请核对宝宝照护记录、标记缺项并优先说明就医信号。关注：{}",p["arguments"]["focus"].as_str().unwrap_or("当日记录"))}}]})
        }
        "prompts/get" => return Some(rpc_error(id, -32602, "Unknown prompt")),
        _ => return Some(rpc_error(id, -32601, "Method not found")),
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":value}))
}
pub async fn serve(app: &App) -> Result<()> {
    let mut stdin = BufReader::new(tokio::io::stdin());
    let mut stdout = tokio::io::stdout();
    let mut phase = Phase::New;
    while let Some(bytes) = line(&mut stdin).await? {
        let response = match serde_json::from_slice::<Value>(&bytes) {
            Ok(v) => dispatch(app, &v, &mut phase).await,
            Err(_) => Some(rpc_error(&Value::Null, -32700, "Parse error")),
        };
        if let Some(mut v) = response {
            crate::secrets::scrub(&mut v, &Platform::load(app).await?.secrets(app));
            let mut bytes = serde_json::to_vec(&v)?;
            bytes.push(b'\n');
            stdout.write_all(&bytes).await?;
            stdout.flush().await?;
        }
    }
    Ok(())
}

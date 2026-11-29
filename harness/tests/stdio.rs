use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    process::{Command, Stdio},
};

#[test]
fn stdio_server_negotiates_then_lists_calls_and_renders_prompts() {
    let dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_anxinya-harness"))
        .args(["mcp-serve", "--data-dir"])
        .arg(dir.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut send = child.stdin.take().unwrap();
    let mut read = BufReader::new(child.stdout.take().unwrap());
    let mut call = |id: i32, method: &str, params: Value| {
        writeln!(
            send,
            "{}",
            json!({"jsonrpc":"2.0","id":id,"method":method,"params":params})
        )
        .unwrap();
        let mut line = String::new();
        read.read_line(&mut line).unwrap();
        let reply: Value = serde_json::from_str(&line).expect("MCP JSON-RPC response");
        assert_eq!(reply["id"], id);
        assert!(reply.get("error").is_none(), "{reply}");
        if method == "initialize" {
            writeln!(
                send,
                "{}",
                json!({"jsonrpc":"2.0","method":"notifications/initialized"})
            )
            .unwrap();
        }
        reply["result"].clone()
    };
    let init = call(
        1,
        "initialize",
        json!({"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"fixture","version":"1"}}),
    );
    assert_eq!(init["protocolVersion"], "2025-03-26");
    let list = call(2, "tools/list", json!({}));
    assert_eq!(list["tools"].as_array().unwrap().len(), 4);
    let result = call(
        3,
        "tools/call",
        json!({"name":"skill_view","arguments":{"name":"infant-care-routines"}}),
    );
    assert!(
        result["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("清醒窗")
    );
    let ps = call(4, "prompts/list", json!({}));
    let p = call(
        5,
        "prompts/get",
        json!({"name":ps["prompts"][0]["name"],"arguments":{}}),
    );
    assert!(
        p["messages"][0]["content"]["text"]
            .as_str()
            .unwrap()
            .contains("宝宝")
    );
    drop(send);
    assert!(child.wait().unwrap().success());
}

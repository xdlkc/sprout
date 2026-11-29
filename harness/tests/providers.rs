use serde_json::Value;
use std::process::Command;

#[test]
fn offline_cli_lists_official_https_presets_and_bare_models() {
    let dir = tempfile::tempdir().unwrap();
    let out = Command::new(env!("CARGO_BIN_EXE_anxinya-harness"))
        .args(["providers", "list", "--data-dir"])
        .arg(dir.path())
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let v: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(v["defaultModel"], "k3.1-pro");
    assert_eq!(v["visionProvider"], "kimi");
    assert_eq!(v["proxyConfigured"], false);
    let ps = v["providers"].as_array().unwrap();
    assert_eq!(ps.len(), 4);
    for (p, (id, base, anthropic, count)) in ps.iter().zip([
        (
            "kimi",
            "https://api.kimi.com/coding/v1",
            "https://api.kimi.com/coding",
            6,
        ),
        (
            "glm",
            "https://open.bigmodel.cn/api/coding/paas/v4",
            "https://open.bigmodel.cn/api/anthropic",
            11,
        ),
        (
            "minimax",
            "https://api.minimax.cn/v1",
            "https://api.minimax.cn/anthropic",
            1,
        ),
        (
            "deepseek",
            "https://api.deepseek.com",
            "https://api.deepseek.com/anthropic",
            2,
        ),
    ]) {
        assert_eq!(p["id"], id);
        assert_eq!(p["baseURL"], base);
        assert_eq!(p["anthropicBaseURL"], anthropic);
        assert_eq!(p["enabled"], true);
        assert_eq!(p["hasKey"], false);
        assert!(p.get("apiKey").is_none());
        let models = p["models"].as_array().unwrap();
        assert_eq!(models.len(), count);
        assert!(
            models
                .iter()
                .all(|m| !m["id"].as_str().unwrap().contains('/') && m["vision"] == (id == "kimi"))
        );
    }
}

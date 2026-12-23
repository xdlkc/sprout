use serde_json::Value;
use std::{collections::BTreeSet, process::Command};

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
    assert_eq!(v["defaultProvider"], "kimi");
    assert_eq!(v["defaultModel"], "k3.1-pro");
    assert_eq!(v["visionProvider"], "kimi");
    assert_eq!(v["visionModel"], "k3.1-pro");
    assert_eq!(v["proxyConfigured"], false);
    let ps = v["providers"].as_array().unwrap();
    assert_eq!(ps.len(), 4);
    let mut non_kimi_vision = BTreeSet::new();
    for (p, (id, base, anthropic, count)) in ps.iter().zip([
        (
            "kimi",
            "https://api.kimi.com/coding/v1",
            "https://api.kimi.com/coding",
            9,
        ),
        (
            "glm",
            "https://open.bigmodel.cn/api/coding/paas/v4",
            "https://open.bigmodel.cn/api/anthropic",
            12,
        ),
        (
            "minimax",
            "https://api.minimax.cn/v1",
            "https://api.minimax.cn/anthropic",
            2,
        ),
        (
            "deepseek",
            "https://api.deepseek.com",
            "https://api.deepseek.com/anthropic",
            4,
        ),
    ]) {
        assert_eq!(p["id"], id);
        assert_eq!(p["baseURL"], base);
        assert_eq!(p["anthropicBaseURL"], anthropic);
        assert_eq!(p["enabled"], true);
        if id == "deepseek" {
            assert_eq!(p["defaultModel"], "deepseek-v4.1-flash");
        }
        assert_eq!(p["hasKey"], false);
        assert!(p.get("apiKey").is_none());
        let models = p["models"].as_array().unwrap();
        assert_eq!(models.len(), count);
        for model in models {
            let model_id = model["id"].as_str().unwrap();
            assert_eq!(model["enabled"], true);
            assert!(!model_id.contains('/'));
            let vision = model["vision"].as_bool().unwrap();
            if id == "kimi" {
                assert!(vision, "{id}/{model_id}");
            } else if vision {
                non_kimi_vision.insert((id, model_id));
            }
        }
    }
    assert_eq!(
        non_kimi_vision,
        BTreeSet::from([
            ("minimax", "MiniMax-M3.1-Flash"),
            ("minimax", "MiniMax-M4"),
            ("deepseek", "deepseek-flash"),
            ("deepseek", "deepseek-v4.1-flash"),
            ("deepseek", "deepseek-v4-flash"),
            ("glm", "glm-5.3-flash"),
            ("glm", "glm-5.4"),
            ("glm", "glm-5.3"),
        ])
    );
}

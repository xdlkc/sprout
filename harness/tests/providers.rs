use serde_json::Value;
use std::process::Command;

#[test]
fn offline_cli_has_four_enabled_loom_profiles() {
    let dir = tempfile::tempdir().unwrap();
    let a = anxinya_harness::App::open(dir.path()).unwrap();
    anxinya_harness::providers::configure(
        &a,
        serde_json::json!({"loomBaseUrl":"http://127.0.0.1:0/v1"}),
    )
    .unwrap();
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
    assert_eq!(v["defaultModel"], "kimi/k3.1-pro");
    assert_eq!(v["visionProvider"], "kimi");
    let ps = v["providers"].as_array().unwrap();
    assert_eq!(ps.len(), 4);
    for p in ps {
        assert_eq!(p["enabled"], true);
        assert!(p["hasKey"].is_boolean());
        assert!(p.get("apiKey").is_none());
    }
}

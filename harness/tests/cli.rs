use serde_json::Value;
use std::process::Command;

#[test]
fn offline_skills_are_installed_and_listed() {
    let dir = tempfile::tempdir().unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_anxinya-harness"))
        .args(["skills", "list", "--data-dir"])
        .arg(dir.path())
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let list: Value = serde_json::from_slice(&output.stdout).expect("skills list prints JSON");
    assert_eq!(list.as_array().unwrap().len(), 4);
    for skill in list.as_array().unwrap() {
        assert!(!skill["description"].as_str().unwrap().is_empty());
        let name = skill["name"].as_str().unwrap();
        let view = Command::new(env!("CARGO_BIN_EXE_anxinya-harness"))
            .args(["skills", "view", name, "--data-dir"])
            .arg(dir.path())
            .output()
            .unwrap();
        assert!(view.status.success());
        assert!(
            String::from_utf8(view.stdout)
                .unwrap()
                .contains(&format!("name: {name}"))
        );
    }
}

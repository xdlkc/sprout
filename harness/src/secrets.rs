use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;
static CREDENTIAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?ix)(?:\b(?:sk-|hub-|gh[pousr]_|github_pat_|xox[baprs]-)[a-z0-9_-]{6,}|\bAKIA[A-Z0-9]{16}|\bbearer\s+[a-z0-9._~+/=-]+|(?:api[_ -]?key|access[_ -]?token|password|secret|密码|密钥)["']?\s*[:=：]\s*["']?[^"',\s}\]]+|-----BEGIN\ [^-]*PRIVATE\ KEY-----[\s\S]*?(?:-----END\ [^-]*PRIVATE\ KEY-----|$))"#).unwrap()
});
pub fn redact(s: &str, keys: &[String]) -> String {
    let mut out = s.to_owned();
    for k in keys.iter().filter(|k| !k.is_empty()) {
        out = out.replace(k, "[REDACTED]");
    }
    CREDENTIAL.replace_all(&out, "[REDACTED]").into_owned()
}
pub fn scrub(v: &mut Value, keys: &[String]) {
    match v {
        Value::String(s) => *s = redact(s, keys),
        Value::Array(a) => a.iter_mut().for_each(|v| scrub(v, keys)),
        Value::Object(o) => {
            for (name, v) in o {
                let name = name.to_ascii_lowercase().replace(['_', '-'], "");
                if matches!(
                    name.as_str(),
                    "apikey"
                        | "loomapikey"
                        | "accesstoken"
                        | "refreshtoken"
                        | "authorization"
                        | "password"
                        | "secret"
                        | "clientsecret"
                        | "privatekey"
                ) {
                    *v = Value::String("[REDACTED]".into());
                } else {
                    scrub(v, keys);
                }
            }
        }
        _ => {}
    }
}

/// Emit complete words while they are safe. From a credential introducer onward, keep
/// the rest of this provider message together so assignments and PEM blocks spanning
/// multiple deltas/lines are redacted with their original context.
#[derive(Default)]
pub struct StreamText {
    pending: String,
    holding: bool,
}
static INTRODUCER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)\b(?:api\b|api[_ -]?key|access\b|access[_ -]?token|bearer|password|secret|sk-|hub-|AKIA|gh[pousr]_|github_pat_|xox[baprs]-)|密钥|密码|-----BEGIN"
).unwrap()
});
impl StreamText {
    pub fn push(&mut self, fragment: &str, keys: &[String]) -> Option<String> {
        let offset = self.pending.len();
        self.pending.push_str(fragment);
        if self.holding {
            return None;
        }
        let delimiter = |c: char| c.is_whitespace() || matches!(c, '。' | '！' | '？');
        let (index, ch) = fragment.char_indices().rfind(|(_, c)| delimiter(*c))?;
        if INTRODUCER.is_match(&self.pending)
            || keys.iter().any(|k| {
                k.split(delimiter)
                    .next()
                    .is_some_and(|prefix| !prefix.is_empty() && self.pending.contains(prefix))
            })
        {
            self.holding = true;
            return None;
        }
        let tail = self.pending.split_off(offset + index + ch.len_utf8());
        Some(std::mem::replace(&mut self.pending, tail))
    }
    pub fn finish(self, keys: &[String]) -> String {
        redact(&self.pending, keys)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn streaming_redacts_credentials_across_chunks_and_lines_but_emits_ordinary_words() {
        let keys = vec!["opaque-fixture".into()];
        let mut s = StreamText::default();
        assert_eq!(
            s.push("First words ", &keys).as_deref(),
            Some("First words ")
        );
        for part in [
            "opaque-",
            "fixture and ",
            "api_",
            "key=abcdef ",
            "-----BEGIN PRIVATE KEY-----\n",
            "sensitive-material\n",
            "-----END PRIVATE KEY-----",
        ] {
            s.push(part, &keys);
        }
        let output = s.finish(&keys);
        for secret in ["opaque-fixture", "abcdef", "sensitive-material"] {
            assert!(!output.contains(secret));
        }
        let mut structured = serde_json::json!({"nested":[{"access_token":"opaque-original"}]});
        scrub(&mut structured, &[]);
        assert_eq!(structured["nested"][0]["access_token"], "[REDACTED]");
    }
}

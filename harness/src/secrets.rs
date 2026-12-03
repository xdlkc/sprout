use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;
static CREDENTIAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?ix)(?:(?-u:\b)(?:sk-|hub-|gh[pousr]_|github_pat_|xox[baprs]-)[a-z0-9_-]{6,}|(?-u:\b)AKIA[A-Z0-9]{16}|(?-u:\b)bearer\s+[a-z0-9._~+/=-]+|(?:api[_ -]?key|access[_ -]?token|password|secret|密码|密钥)["']?\s*[:=：]\s*["']?[^"',\s}\]]+|-----BEGIN\ [^-]*PRIVATE\ KEY-----[\s\S]*?(?:-----END\ [^-]*PRIVATE\ KEY-----|$))"#).unwrap()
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

/// Emit complete words and short CJK runs. From a credential introducer onward, keep
/// the rest of this provider message together so assignments and PEM blocks spanning
/// multiple deltas/lines are redacted with their original context.
#[derive(Default)]
pub struct StreamText {
    pending: String,
    holding: bool,
    safe_end: usize,
}
static INTRODUCER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)(?-u:\b)(?:bearer|sk-|hub-|AKIA|gh[pousr]_|github_pat_|xox[baprs]-)|api\b|api[_ -]?key|access\b|access[_ -]?token|password|secret|密钥|密码|-----BEGIN"
).unwrap()
});
fn safe_boundary(c: char) -> bool {
    // A dash, underscore or 密 may still be part of a fragmented credential introducer.
    !c.is_ascii_alphanumeric() && !matches!(c, '-' | '_' | '密')
}
impl StreamText {
    pub fn push(&mut self, fragment: &str, keys: &[String]) -> Option<String> {
        let offset = self.pending.len();
        self.pending.push_str(fragment);
        if self.holding {
            return None;
        }
        if let Some((index, ch)) = fragment.char_indices().rfind(|(_, c)| safe_boundary(*c)) {
            self.safe_end = offset + index + ch.len_utf8();
        }
        let delimiter = |c: char| {
            c.is_whitespace()
                || matches!(
                    c,
                    '。' | '！' | '？' | '，' | '、' | '：' | '；' | '）' | '】' | ',' | ':' | ';'
                )
        };
        if self.safe_end > 0
            && (fragment.contains(delimiter) || self.pending.chars().nth(3).is_some())
        {
            return self.flush_boundary(keys);
        }
        None
    }
    pub fn flush_boundary(&mut self, keys: &[String]) -> Option<String> {
        if self.holding || self.safe_end == 0 {
            return None;
        }
        if INTRODUCER.is_match(&self.pending)
            || keys.iter().any(|k| {
                k.split_inclusive(safe_boundary)
                    .next()
                    .is_some_and(|prefix| self.pending.contains(prefix))
            })
        {
            self.holding = true;
            return None;
        }
        let tail = self.pending.split_off(std::mem::take(&mut self.safe_end));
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
    fn cjk_streams_before_sentence_end_without_splitting_credentials() {
        let keys = vec!["test.value-fixture".into()];
        let mut s = StreamText::default();
        assert_eq!(s.push("先观察，", &keys).as_deref(), Some("先观察，"));
        let run = "一起看看宝宝今天记下的喂养量";
        let mut flushed = String::new();
        for c in run.chars() {
            if let Some(piece) = s.push(&c.to_string(), &keys) {
                flushed.push_str(&piece);
            }
        }
        assert!(
            flushed.chars().count() >= 12,
            "expected incremental 4-char CJK flushes, got: {flushed}"
        );
        if let Some(piece) = s.push("api_", &keys) {
            flushed.push_str(&piece);
        }
        assert_eq!(flushed, run);
        assert!(s.push("key=hidden ", &keys).is_none());
        assert_eq!(s.finish(&keys), "[REDACTED] ");

        for secret in [
            "sk-fixture123",
            "github_pat_fixture123",
            "密码：hidden",
            "test.value-fixture",
        ] {
            let mut s = StreamText::default();
            let mut chunks = String::new();
            for c in format!("{run}{secret} 结束。").chars() {
                chunks.push_str(&s.push(&c.to_string(), &keys).unwrap_or_default());
            }
            chunks.push_str(&s.finish(&keys));
            assert_eq!(chunks, format!("{run}[REDACTED] 结束。"));
        }
    }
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

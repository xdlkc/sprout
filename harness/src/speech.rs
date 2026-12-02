use crate::{
    App, Error, Result,
    platform::Platform,
    providers::valid_model_token,
    security,
    store::{Family, clipped, field},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::header::CONTENT_TYPE;
use serde_json::{Value, json};

const MAX_AUDIO_BYTES: usize = 10 * 1024 * 1024;
const MAX_UPSTREAM_JSON: usize = 16 * 1024 * 1024;
const MAX_TTS_CHARS: usize = 2400;

fn audio_mime(format: &str) -> Result<(&'static str, &'static str)> {
    Ok(match format.trim().trim_start_matches('.').to_ascii_lowercase().as_str() {
        "" | "mp3" => ("mp3", "audio/mpeg"),
        "m4a" | "mp4" => ("m4a", "audio/mp4"),
        "aac" => ("aac", "audio/aac"),
        "wav" => ("wav", "audio/wav"),
        "ogg" => ("ogg", "audio/ogg"),
        "opus" => ("opus", "audio/opus"),
        "flac" => ("flac", "audio/flac"),
        _ => return Err(Error::bad("Unsupported audio format")),
    })
}

fn decode_audio_base64(raw: &str) -> Result<Vec<u8>> {
    let trimmed = raw.trim();
    let payload = match trimmed.strip_prefix("data:") {
        Some(rest) => rest
            .split_once(";base64,")
            .map(|(_, b64)| b64)
            .ok_or_else(|| Error::bad("Expected base64 audio data"))?,
        None => trimmed,
    };
    if payload.is_empty() || payload.len() > MAX_AUDIO_BYTES.div_ceil(3) * 4 {
        return Err(Error::bad("Invalid or oversized audio payload"));
    }
    let bytes = STANDARD
        .decode(payload)
        .map_err(|_| Error::bad("Invalid base64 audio encoding"))?;
    if bytes.len() < 32 || bytes.len() > MAX_AUDIO_BYTES {
        return Err(Error::bad("Audio recording is too short or exceeds 10 MiB"));
    }
    Ok(bytes)
}

fn decode_hex(hex: &str) -> Result<Vec<u8>> {
    let bytes = hex.trim().as_bytes();
    if bytes.is_empty() || !bytes.len().is_multiple_of(2) {
        return Err(Error::upstream("Invalid hex audio stream"));
    }
    let nibble = |b: u8| -> Option<u8> {
        match b {
            b'0'..=b'9' => Some(b - b'0'),
            b'a'..=b'f' => Some(b - b'a' + 10),
            b'A'..=b'F' => Some(b - b'A' + 10),
            _ => None,
        }
    };
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks_exact(2) {
        let hi = nibble(pair[0]).ok_or_else(|| Error::upstream("Invalid hex audio byte"))?;
        let lo = nibble(pair[1]).ok_or_else(|| Error::upstream("Invalid hex audio byte"))?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}

async fn read_upstream_json(mut r: reqwest::Response) -> Result<(reqwest::StatusCode, Value)> {
    let status = r.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await? {
        if bytes.len() + chunk.len() > MAX_UPSTREAM_JSON {
            return Err(Error::upstream("Upstream speech response too large"));
        }
        bytes.extend(chunk);
    }
    let v: Value =
        serde_json::from_slice(&bytes).map_err(|_| Error::upstream("Invalid upstream speech JSON"))?;
    Ok((status, v))
}

fn check_minimax_status(status: reqwest::StatusCode, v: &Value, err_msg: &'static str) -> Result<()> {
    if !status.is_success() {
        return Err(Error::upstream(err_msg));
    }
    if v["base_resp"]["status_code"]
        .as_i64()
        .is_some_and(|code| code != 0)
    {
        return Err(Error::upstream(err_msg));
    }
    Ok(())
}

pub fn plain_speech_text(raw: &str) -> String {
    let mut cleaned = raw.to_string();
    while let Some(start) = cleaned.find("<think>") {
        if let Some(rel_end) = cleaned[start + 7..].find("</think>") {
            cleaned.replace_range(start..start + 7 + rel_end + 8, "");
        } else {
            cleaned.truncate(start);
            break;
        }
    }
    let mut lines = Vec::new();
    for raw_line in cleaned.lines() {
        let mut line = raw_line.trim();
        if line.is_empty()
            || line.starts_with("```")
            || (line.len() >= 3 && line.bytes().all(|b| matches!(b, b'-' | b'*' | b'_' | b' ')))
        {
            continue;
        }
        line = line.trim_start_matches('#').trim();
        if let Some(rest) = line.strip_prefix('>') {
            line = rest.trim();
            for marker in ["[!WARNING]", "[!CAUTION]", "[!NOTE]", "[!TIP]"] {
                if let Some(after) = line.strip_prefix(marker) {
                    line = after.trim();
                }
            }
        }
        for prefix in ["- ", "* ", "+ ", "• "] {
            if let Some(after) = line.strip_prefix(prefix) {
                line = after.trim();
                break;
            }
        }
        let plain = line.replace("**", "").replace("__", "").replace('`', "");
        let plain = plain.trim();
        if !plain.is_empty() {
            lines.push(plain.to_string());
        }
    }
    clipped(&lines.join("。").replace("。。", "。"), MAX_TTS_CHARS)
}

fn build_asr_multipart(
    boundary: &str,
    model: &str,
    ext: &str,
    mime: &str,
    audio: &[u8],
) -> Vec<u8> {
    let mut body = Vec::with_capacity(audio.len() + 512);
    let push_field = |buf: &mut Vec<u8>, name: &str, val: &str| {
        buf.extend_from_slice(b"--");
        buf.extend_from_slice(boundary.as_bytes());
        buf.extend_from_slice(b"\r\nContent-Disposition: form-data; name=\"");
        buf.extend_from_slice(name.as_bytes());
        buf.extend_from_slice(b"\"\r\n\r\n");
        buf.extend_from_slice(val.as_bytes());
        buf.extend_from_slice(b"\r\n");
    };
    push_field(&mut body, "model", model);
    push_field(&mut body, "response_format", "json");

    body.extend_from_slice(b"--");
    body.extend_from_slice(boundary.as_bytes());
    body.extend_from_slice(
        format!(
            "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"voice.{ext}\"\r\nContent-Type: {mime}\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(audio);
    body.extend_from_slice(b"\r\n--");
    body.extend_from_slice(boundary.as_bytes());
    body.extend_from_slice(b"--\r\n");
    body
}

pub async fn transcribe(app: &App, family: Family, v: Value) -> Result<Value> {
    let audio = decode_audio_base64(field(&v, "audio")?)?;
    let (ext, mime) = audio_mime(v["format"].as_str().unwrap_or("mp3"))?;
    family.rpc("readMemory", json!({})).await?;

    let route = Platform::load(app).await?.config.speech()?;
    let boundary = format!("sprout-{}", security::random_id()?);
    let body = build_asr_multipart(&boundary, &route.asr_model, ext, mime, &audio);

    let resp = route
        .post(app, &route.asr_url)?
        .header("language", "zh")
        .header(CONTENT_TYPE, format!("multipart/form-data; boundary={boundary}"))
        .body(body)
        .send()
        .await?;

    let (status, payload) = read_upstream_json(resp).await?;
    check_minimax_status(status, &payload, "语音识别服务暂不可用")?;

    let text = payload["text"].as_str().unwrap_or("").trim();
    Ok(json!({
        "text": text,
        "provider": route.id,
        "model": route.asr_model,
    }))
}

pub async fn synthesize(app: &App, family: Family, v: Value) -> Result<Value> {
    let clean = plain_speech_text(field(&v, "text")?);
    if clean.is_empty() {
        return Err(Error::bad("Empty speech text"));
    }
    let requested_voice = v["voice"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(voice) = requested_voice
        && !valid_model_token(voice)
    {
        return Err(Error::bad("Invalid voice ID"));
    }
    let speed = v["speed"].as_f64().unwrap_or(1.0).clamp(0.75, 1.35);

    family.rpc("readMemory", json!({})).await?;

    let route = Platform::load(app).await?.config.speech()?;
    let voice = requested_voice.unwrap_or(&route.tts_voice);

    let resp = route
        .post(app, &route.tts_url)?
        .json(&json!({
            "model": route.tts_model,
            "text": clean,
            "stream": false,
            "voice_setting": {
                "voice_id": voice,
                "speed": speed,
                "vol": 1.0,
                "pitch": 0,
            },
            "audio_setting": {
                "sample_rate": 32000,
                "bitrate": 128000,
                "format": "mp3",
                "channel": 1,
            },
            "output_format": "hex",
        }))
        .send()
        .await?;

    let (status, payload) = read_upstream_json(resp).await?;
    check_minimax_status(status, &payload, "语音合成服务暂不可用")?;

    let hex_audio = payload["data"]["audio"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| Error::upstream("语音合成未返回音频"))?;
    let mp3 = decode_hex(hex_audio)?;
    if mp3.is_empty() {
        return Err(Error::upstream("语音合成返回空音频"));
    }

    Ok(json!({
        "audio": STANDARD.encode(&mp3),
        "format": "mp3",
        "mimeType": "audio/mpeg",
        "provider": route.id,
        "model": route.tts_model,
        "voice": voice,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_markdown_and_think_blocks_for_tts() {
        let raw = "<think>private reasoning</think>\n### 喂养建议\n> [!WARNING] **就医提醒**：若发热立即就诊\n- 按需亲喂 **15** 分钟";
        let out = plain_speech_text(raw);
        assert!(!out.contains("private"));
        assert!(!out.contains("**"));
        assert!(!out.contains("###"));
        assert!(out.contains("喂养建议"));
        assert!(out.contains("就医提醒：若发热立即就诊"));
        assert!(out.contains("按需亲喂 15 分钟"));
    }

    #[test]
    fn decodes_hex_and_validates_audio_base64() {
        assert_eq!(decode_hex("49443303").unwrap(), vec![0x49, 0x44, 0x33, 0x03]);
        assert!(decode_hex("494").is_err());
        assert!(decode_hex("ZZZZ").is_err());

        let valid = STANDARD.encode(vec![0x55u8; 64]);
        assert_eq!(decode_audio_base64(&valid).unwrap().len(), 64);
        assert_eq!(
            decode_audio_base64(&format!("data:audio/mpeg;base64,{valid}"))
                .unwrap()
                .len(),
            64
        );
        assert!(decode_audio_base64(&STANDARD.encode(vec![0u8; 8])).is_err());
    }
}

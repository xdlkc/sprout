use crate::{
    App, Error, Result,
    platform::Platform,
    providers::{SpeechRoute, valid_model_token, valid_voice_id},
    security,
    store::{Family, clipped, field},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use reqwest::header::{CONTENT_TYPE, USER_AGENT};
use serde_json::{Value, json};

const MAX_AUDIO_BYTES: usize = 10 * 1024 * 1024;
const MAX_UPSTREAM_JSON: usize = 16 * 1024 * 1024;
const MAX_TTS_CHARS: usize = 2400;
const FALLBACK_CHUNK_CHARS: usize = 120;

fn audio_mime(format: &str) -> Result<(&'static str, &'static str)> {
    Ok(
        match format
            .trim()
            .trim_start_matches('.')
            .to_ascii_lowercase()
            .as_str()
        {
            "" | "mp3" => ("mp3", "audio/mpeg"),
            "m4a" | "mp4" => ("m4a", "audio/mp4"),
            "aac" => ("aac", "audio/aac"),
            "wav" => ("wav", "audio/wav"),
            "ogg" => ("ogg", "audio/ogg"),
            "opus" => ("opus", "audio/opus"),
            "flac" => ("flac", "audio/flac"),
            _ => return Err(Error::bad("Unsupported audio format")),
        },
    )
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
    for pair in bytes.as_chunks::<2>().0 {
        let hi = nibble(pair[0]).ok_or_else(|| Error::upstream("Invalid hex audio byte"))?;
        let lo = nibble(pair[1]).ok_or_else(|| Error::upstream("Invalid hex audio byte"))?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}

pub(crate) fn is_valid_mp3(bytes: &[u8]) -> bool {
    bytes.len() >= 16
        && (bytes.starts_with(b"ID3") || (bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0))
}

fn strip_id3v2(bytes: &[u8]) -> &[u8] {
    if bytes.starts_with(b"ID3") && bytes.len() > 10 {
        let size = (((bytes[6] & 0x7F) as usize) << 21)
            | (((bytes[7] & 0x7F) as usize) << 14)
            | (((bytes[8] & 0x7F) as usize) << 7)
            | ((bytes[9] & 0x7F) as usize);
        let end = 10usize.saturating_add(size);
        if end < bytes.len() {
            return &bytes[end..];
        }
    }
    bytes
}

fn split_tts_chunks(text: &str, max_chars: usize) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut cur_len = 0usize;

    let flush = |buf: &mut String, len: &mut usize, out: &mut Vec<String>| {
        let trimmed = buf.trim();
        if !trimmed.is_empty() {
            out.push(trimmed.to_string());
        }
        buf.clear();
        *len = 0;
    };

    for ch in text.chars() {
        current.push(ch);
        cur_len += 1;
        let sentence_end = matches!(ch, '。' | '！' | '？' | '；' | '\n' | '!' | '?');
        if sentence_end && cur_len >= 12 {
            flush(&mut current, &mut cur_len, &mut chunks);
        } else if cur_len >= max_chars {
            if let Some((idx, sep)) = current
                .char_indices()
                .rev()
                .find(|(_, c)| matches!(c, '。' | '！' | '？' | '；' | '，' | '、' | ',' | ' '))
            {
                let split_at = idx + sep.len_utf8();
                let rest = current[split_at..].to_string();
                current.truncate(split_at);
                flush(&mut current, &mut cur_len, &mut chunks);
                cur_len = rest.chars().count();
                current = rest;
            } else {
                flush(&mut current, &mut cur_len, &mut chunks);
            }
        }
    }
    flush(&mut current, &mut cur_len, &mut chunks);
    chunks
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
    let v: Value = serde_json::from_slice(&bytes)
        .map_err(|_| Error::upstream("Invalid upstream speech JSON"))?;
    Ok((status, v))
}

async fn read_upstream_bytes(
    mut r: reqwest::Response,
    max_bytes: usize,
) -> Result<(reqwest::StatusCode, Vec<u8>)> {
    let status = r.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await? {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(Error::upstream("Upstream audio stream too large"));
        }
        bytes.extend(chunk);
    }
    Ok((status, bytes))
}

fn check_minimax_status(
    status: reqwest::StatusCode,
    v: &Value,
    err_msg: &'static str,
) -> Result<()> {
    if !status.is_success() {
        return Err(Error::upstream(format!(
            "{err_msg} (http {})",
            status.as_u16()
        )));
    }
    if let Some(code) = v["base_resp"]["status_code"].as_i64()
        && code != 0
    {
        let detail = v["base_resp"]["status_msg"].as_str().unwrap_or("").trim();
        let msg = if detail.is_empty() {
            format!("{err_msg} (minimax code={code})")
        } else {
            format!("{err_msg} (minimax code={code}: {})", clipped(detail, 80))
        };
        return Err(Error::upstream(msg));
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
    let mut lines: Vec<String> = Vec::new();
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
    let mut joined = String::new();
    for line in lines {
        if !joined.is_empty()
            && !joined.ends_with(['。', '！', '？', '；', '：', '.', '!', '?', ';', ':'])
        {
            joined.push('。');
        }
        joined.push_str(&line);
    }
    clipped(&joined.replace("。。", "。"), MAX_TTS_CHARS)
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
        .header(
            CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        )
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

async fn minimax_t2a_once(
    app: &App,
    route: &SpeechRoute,
    url: &str,
    model: &str,
    voice: &str,
    text: &str,
    speed: f64,
) -> Result<Vec<u8>> {
    let resp = route
        .post(app, url)?
        .json(&json!({
            "model": model,
            "text": text,
            "stream": false,
            "voice_setting": {
                "voice_id": voice,
                "speed": speed,
                "vol": 1.0,
                "pitch": 0,
            },
            "audio_setting": {
                "sample_rate": 32000,
                "bitrate": 64000,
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
    if !is_valid_mp3(&mp3) {
        return Err(Error::upstream("语音合成返回无效音频"));
    }
    Ok(mp3)
}

async fn try_minimax_tts(
    app: &App,
    route: &SpeechRoute,
    requested_voice: Option<&str>,
    text: &str,
    speed: f64,
) -> Result<(Vec<u8>, String, String)> {
    let primary_voice = requested_voice.unwrap_or(&route.tts_voice);
    match minimax_t2a_once(
        app,
        route,
        &route.tts_url,
        &route.tts_model,
        primary_voice,
        text,
        speed,
    )
    .await
    {
        Ok(mp3) => Ok((mp3, route.tts_model.clone(), primary_voice.to_string())),
        Err(first_err) => {
            if route.tts_model != "speech-02-turbo" {
                if let Ok(mp3) = minimax_t2a_once(
                    app,
                    route,
                    &route.tts_url,
                    "speech-02-turbo",
                    primary_voice,
                    text,
                    speed,
                )
                .await
                {
                    return Ok((mp3, "speech-02-turbo".into(), primary_voice.to_string()));
                }
            }
            for fallback_voice in [
                "lovely_girl",
                "cute_boy",
                "qiaopi_mengmei",
                "female-tianmei",
            ] {
                if fallback_voice == primary_voice {
                    continue;
                }
                if let Ok(mp3) = minimax_t2a_once(
                    app,
                    route,
                    &route.tts_url,
                    "speech-02-turbo",
                    fallback_voice,
                    text,
                    speed,
                )
                .await
                {
                    return Ok((mp3, "speech-02-turbo".into(), fallback_voice.into()));
                }
            }
            if let Some(alt_url) = route.alternate_tts_url()
                && let Ok(mp3) = minimax_t2a_once(
                    app,
                    route,
                    alt_url,
                    &route.tts_model,
                    primary_voice,
                    text,
                    speed,
                )
                .await
            {
                return Ok((mp3, route.tts_model.clone(), primary_voice.to_string()));
            }
            eprintln!(
                "[speech] minimax t2a_v2 failed (model={}, voice={}): {}",
                route.tts_model, primary_voice, first_err.1
            );
            Err(first_err)
        }
    }
}

fn default_tts_speed(model: &str, voice: &str) -> f64 {
    match voice {
        "lovely_girl" | "cute_boy" | "clever_boy" => 1.18,
        _ if model.starts_with("speech-2.8") => 1.0,
        "qiaopi_mengmei" | "female-tianmei" => 1.12,
        _ => 1.05,
    }
}

fn parse_voice_description(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return clipped(s.trim(), 160);
    }
    if let Some(arr) = v.as_array() {
        let joined: Vec<&str> = arr
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        return clipped(&joined.join(" · "), 160);
    }
    String::new()
}

pub async fn list_voices(app: &App) -> Result<Value> {
    let route = Platform::load(app).await?.config.speech()?;
    let payload = match fetch_voices_once(app, &route, &route.voices_url).await {
        Ok(v) => v,
        Err(first_err) => {
            if let Some(alt_url) = route.alternate_voices_url()
                && let Ok(v) = fetch_voices_once(app, &route, alt_url).await
            {
                v
            } else {
                return Err(first_err);
            }
        }
    };
    let raw_list = payload["system_voice"]
        .as_array()
        .or_else(|| payload["voices"].as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let voices: Vec<Value> = raw_list
        .iter()
        .filter_map(|item| {
            let voice_id = item["voice_id"].as_str()?.trim();
            if voice_id.is_empty() {
                return None;
            }
            let name = item["voice_name"]
                .as_str()
                .or_else(|| item["name"].as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(voice_id);
            let description = parse_voice_description(&item["description"]);
            Some(json!({
                "voiceId": voice_id,
                "name": name,
                "description": description,
            }))
        })
        .collect();
    Ok(json!({
        "provider": route.id,
        "voices": voices,
    }))
}

async fn fetch_voices_once(app: &App, route: &SpeechRoute, url: &str) -> Result<Value> {
    let resp = route
        .post(app, url)?
        .json(&json!({"voice_type": "system"}))
        .send()
        .await?;
    let (status, payload) = read_upstream_json(resp).await?;
    check_minimax_status(status, &payload, "获取 MiniMax 音色列表失败")?;
    Ok(payload)
}

pub async fn preview(app: &App, v: Value) -> Result<Value> {
    let raw_text = v["text"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("宝宝今天喝奶很规律，精神也不错哦。");
    let clean = plain_speech_text(raw_text);
    if clean.is_empty() {
        return Err(Error::bad("Empty speech text"));
    }
    let requested_model = v["model"].as_str().map(str::trim).filter(|s| !s.is_empty());
    if let Some(model) = requested_model
        && !valid_model_token(model)
    {
        return Err(Error::bad("Invalid speech model ID"));
    }
    let requested_voice = v["voice"].as_str().map(str::trim).filter(|s| !s.is_empty());
    if let Some(voice) = requested_voice
        && !valid_voice_id(voice)
    {
        return Err(Error::bad("Invalid voice ID"));
    }
    let route = Platform::load(app).await?.config.speech()?;
    let effective_model = requested_model.unwrap_or(&route.tts_model);
    let effective_voice = requested_voice.unwrap_or(&route.tts_voice);
    let speed = v["speed"]
        .as_f64()
        .unwrap_or_else(|| default_tts_speed(effective_model, effective_voice))
        .clamp(0.75, 1.5);

    let mp3 = match minimax_t2a_once(
        app,
        &route,
        &route.tts_url,
        effective_model,
        effective_voice,
        &clean,
        speed,
    )
    .await
    {
        Ok(mp3) => mp3,
        Err(first_err) => {
            if let Some(alt_url) = route.alternate_tts_url()
                && let Ok(mp3) = minimax_t2a_once(
                    app,
                    &route,
                    alt_url,
                    effective_model,
                    effective_voice,
                    &clean,
                    speed,
                )
                .await
            {
                mp3
            } else {
                return Err(first_err);
            }
        }
    };
    Ok(json!({
        "audio": STANDARD.encode(&mp3),
        "format": "mp3",
        "mimeType": "audio/mpeg",
        "provider": route.id,
        "model": effective_model,
        "voice": effective_voice,
        "speed": speed,
        "bytes": mp3.len(),
    }))
}

pub async fn tts_check(
    app: &App,
    model: Option<&str>,
    voice: Option<&str>,
    speed: Option<f64>,
) -> Result<Value> {
    let cfg = Platform::load(app).await?.config;
    let effective_model = model
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&cfg.tts_model);
    let effective_voice = voice
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&cfg.tts_voice);
    let effective_speed = speed
        .unwrap_or_else(|| default_tts_speed(effective_model, effective_voice))
        .clamp(0.75, 1.5);
    match preview(
        app,
        json!({
            "model": effective_model,
            "voice": effective_voice,
            "speed": effective_speed,
        }),
    )
    .await
    {
        Ok(res) => Ok(json!({
            "ok": true,
            "provider": res["provider"],
            "model": res["model"],
            "voice": res["voice"],
            "speed": res["speed"],
            "bytes": res["bytes"],
        })),
        Err(err) => Ok(json!({
            "ok": false,
            "provider": "minimax",
            "model": effective_model,
            "voice": effective_voice,
            "speed": effective_speed,
            "error": err.1,
        })),
    }
}

async fn synthesize_https_fallback(
    http: &reqwest::Client,
    base_url: &reqwest::Url,
    text: &str,
    speed: f64,
) -> Result<Vec<u8>> {
    let chunks = split_tts_chunks(text, FALLBACK_CHUNK_CHARS);
    if chunks.is_empty() {
        return Err(Error::bad("Empty speech text"));
    }
    let spd = (speed * 5.2).round().clamp(4.0, 7.0) as u8;
    eprintln!("[speech] using builtin-tts fallback (spd={spd})");
    let spd_str = spd.to_string();
    let mut combined = Vec::new();
    for (idx, chunk) in chunks.iter().enumerate() {
        let mut url = base_url.clone();
        url.query_pairs_mut()
            .append_pair("lan", "zh")
            .append_pair("text", chunk)
            .append_pair("spd", &spd_str)
            .append_pair("source", "web");
        let resp = http
            .get(url)
            .header(USER_AGENT, "Mozilla/5.0 SproutTTS/1.0")
            .send()
            .await?;
        let remaining = MAX_AUDIO_BYTES.saturating_sub(combined.len());
        if remaining < 64 {
            break;
        }
        let (status, bytes) = read_upstream_bytes(resp, remaining).await?;
        if !status.is_success() || !is_valid_mp3(&bytes) {
            return Err(Error::upstream("语音合成服务暂不可用"));
        }
        let slice = if idx == 0 {
            bytes.as_slice()
        } else {
            strip_id3v2(&bytes)
        };
        combined.extend_from_slice(slice);
    }
    if !is_valid_mp3(&combined) {
        return Err(Error::upstream("语音合成未返回有效音频"));
    }
    Ok(combined)
}

pub async fn synthesize(app: &App, family: Family, v: Value) -> Result<Value> {
    let clean = plain_speech_text(field(&v, "text")?);
    if clean.is_empty() {
        return Err(Error::bad("Empty speech text"));
    }
    let requested_voice = v["voice"].as_str().map(str::trim).filter(|s| !s.is_empty());
    if let Some(voice) = requested_voice
        && !valid_voice_id(voice)
    {
        return Err(Error::bad("Invalid voice ID"));
    }
    let explicit_speed = v["speed"].as_f64();

    family.rpc("readMemory", json!({})).await?;

    let config = Platform::load(app).await?.config;
    let effective_voice = requested_voice.unwrap_or(&config.tts_voice);
    let speed = explicit_speed
        .unwrap_or_else(|| default_tts_speed(&config.tts_model, effective_voice))
        .clamp(0.75, 1.5);
    let mut primary_err: Option<Error> = None;

    if let Ok(route) = config.speech()
        && route.has_key()
    {
        match try_minimax_tts(app, &route, requested_voice, &clean, speed).await {
            Ok((mp3, model, voice)) => {
                return Ok(json!({
                    "audio": STANDARD.encode(&mp3),
                    "format": "mp3",
                    "mimeType": "audio/mpeg",
                    "provider": route.id,
                    "model": model,
                    "voice": voice,
                }));
            }
            Err(err) => primary_err = Some(err),
        }
    }

    if let Some((http, fallback_url)) = config.fallback_tts_client(app)?
        && let Ok(mp3) = synthesize_https_fallback(&http, &fallback_url, &clean, speed).await
    {
        return Ok(json!({
            "audio": STANDARD.encode(&mp3),
            "format": "mp3",
            "mimeType": "audio/mpeg",
            "provider": "builtin-tts",
            "model": "zh-standard",
            "voice": requested_voice.unwrap_or(&config.tts_voice),
        }));
    }

    Err(primary_err.unwrap_or_else(|| Error::upstream("语音合成服务暂不可用")))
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
    fn decodes_hex_and_validates_audio_base64_and_mp3_headers() {
        assert_eq!(
            decode_hex("49443303").unwrap(),
            vec![0x49, 0x44, 0x33, 0x03]
        );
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

        let mut id3_mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x04ABCD".to_vec();
        id3_mp3.extend_from_slice(&[0xFF, 0xFB, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0]);
        assert!(is_valid_mp3(&id3_mp3));
        assert_eq!(strip_id3v2(&id3_mp3)[..2], [0xFF, 0xFB]);

        let mut mpeg_frame = vec![0xFF, 0xF3, 0x88, 0xC4];
        mpeg_frame.resize(32, 0);
        assert!(is_valid_mp3(&mpeg_frame));
        assert!(!is_valid_mp3(b"<html>error</html>"));
    }

    #[test]
    fn splits_long_mandarin_text_on_sentence_boundaries() {
        let text = "第一句已经超过十二个汉字方便自然断句。第二句包含配方奶一百二十毫升与湿尿布记录！第三句也很温暖平稳。";
        let chunks = split_tts_chunks(text, 28);
        assert!(chunks.len() >= 2);
        assert!(chunks.iter().all(|c| c.chars().count() <= 28));
        assert_eq!(chunks.concat(), text);
    }

    #[test]
    fn resolves_natural_default_tts_speed_for_speech28_and_child_voices() {
        assert_eq!(
            default_tts_speed("speech-2.8-turbo", "Chinese_worker_female"),
            1.0
        );
        assert_eq!(default_tts_speed("speech-2.8-turbo", "lovely_girl"), 1.18);
        assert_eq!(default_tts_speed("speech-2.8-turbo", "cute_boy"), 1.18);
        assert_eq!(
            default_tts_speed("speech-2.8-turbo", "Chinese (Mandarin)_Office_Woman"),
            1.0
        );
        assert_eq!(default_tts_speed("speech-2.8-hd", "female-chengshu"), 1.0);
        assert_eq!(default_tts_speed("speech-02-turbo", "qiaopi_mengmei"), 1.12);
        assert_eq!(default_tts_speed("speech-02-turbo", "female-chengshu"), 1.05);
    }
}

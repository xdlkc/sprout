use crate::{Error, Result};
use axum::http::header;
use regex::Regex;
use reqwest::{Client, Url};
use serde_json::{Value, json};
use std::{sync::LazyLock, time::Duration};

const MAX_BODY_BYTES: usize = 98_304;
const REQ_TIMEOUT: Duration = Duration::from_secs(4);
const GBK_TABLE: &[u8; 47_880] = include_bytes!("gbk.bin");

const MOBILE_UA: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x1800323d) NetType/WIFI Language/zh_CN";
const DESKTOP_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

static SKU_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:/(?:product/|cps/item/)?(\d{6,16})\.html|[?&](?:wareId|sku|skuId)=(\d{6,16})(?:[&#]|$))").unwrap()
});
static BODY_SKU_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)\b(?:skuId|wareId)["']?\s*:\s*["']?(\d{6,16})\b"#).unwrap());
static JSON_NAME_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"["'](?:skuName|wareName|wname)["']\s*:\s*"((?:\\.|[^"\\]){2,400})""#).unwrap()
});
static SHARE_TITLE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#""shareInfo"\s*:\s*\{[^{}]{0,400}?"title"\s*:\s*"((?:\\.|[^"\\]){2,400})""#)
        .unwrap()
});
static TITLE_TAG_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title\b[^>]*>([^<]*)</title>").unwrap());
static META_TAG_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<meta\b[^>]*>").unwrap());
static META_KEY_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)\s(?:name|property)\s*=\s*(?:["'](og:title|keywords)["'])"#).unwrap()
});
static META_CONTENT_DQ_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?is)\scontent\s*=\s*"([^"]*)""#).unwrap());
static META_CONTENT_SQ_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)\scontent\s*=\s*'([^']*)'").unwrap());
static CHARSET_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)charset\s*=\s*["']?\s*([a-z0-9_-]+)"#).unwrap());
static BRACKET_SEO_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\s*【[^】]*(?:图片|价格|品牌|评论|行情|报价|评测|正品|导购|参数)[^】]*】\s*")
        .unwrap()
});
static TRAILING_JD_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\s*[-—_|｜【]\s*京东.*$").unwrap());
static TRAILING_KW_JD_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s*[,，]\s*京东\s*$").unwrap());
static JUNK_TITLE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(?:(?:京东(?:商城)?|jd\.com|网页版|商品详情页?|正品低价|网上购物)(?:[\s,，、|｜—_-]+|$))+|^(?:京东(?:商城)?(?:\s*[（(]?\s*jd\.com\s*[)）]?)?(?:\s*[-—_].*)?|jd\.com|京东登录|京东注册|京东(?:安全)?验证|安全验证|风险验证|访问受限|商品详情页?|抱歉[，,]?您访问的商品不存在.*|您所访问的页面不存在.*|页面不存在.*|error\b.*|[345]\d\d(?:\s+.*)?|(?:正在|页面)?跳转中?[….\s]*)$",
    )
    .unwrap()
});

pub fn allowed_jd_host(host: Option<&str>) -> bool {
    matches!(
        host,
        Some(
            "3.cn"
                | "u.jd.com"
                | "item.m.jd.com"
                | "item.jd.com"
                | "item.m.jd.hk"
                | "m.jd.com"
                | "mitem.jd.com"
                | "union-click.jd.com"
                | "pro.m.jd.com"
                | "wqs.jd.com"
                | "wq.jd.com"
                | "wqitem.jd.com"
        )
    )
}

// Each hop is checked here; the shared client never follows redirects or forwards caller headers.
pub fn jd_url(raw: &str) -> Result<Url> {
    let url = Url::parse(raw).map_err(|_| Error::bad("Invalid product link"))?;
    if raw.len() > 4096
        || url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || !allowed_jd_host(url.host_str())
    {
        return Err(Error::bad("Invalid product link"));
    }
    Ok(url)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            )
        {
            out.push(((hi << 4) | lo) as u8);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn match_sku(raw: &str) -> Option<String> {
    let cap = SKU_RE.captures(raw)?;
    cap.get(1)
        .or_else(|| cap.get(2))
        .map(|m| m.as_str().to_owned())
}

pub fn sku_of(raw: &str) -> Option<String> {
    if let Ok(u) = Url::parse(raw) {
        if !allowed_jd_host(u.host_str()) {
            for (k, v) in u.query_pairs() {
                if k.eq_ignore_ascii_case("returnurl") || k.eq_ignore_ascii_case("url") {
                    let decoded = percent_decode(&v);
                    if jd_url(&decoded).is_ok()
                        && let Some(sku) = match_sku(&decoded)
                    {
                        return Some(sku);
                    }
                }
            }
            if u.host_str() != Some("127.0.0.1") && u.host_str() != Some("localhost") {
                return None;
            }
        }
        if let Some(sku) = match_sku(raw) {
            return Some(sku);
        }
        for (k, v) in u.query_pairs() {
            if k.eq_ignore_ascii_case("returnurl") || k.eq_ignore_ascii_case("url") {
                let decoded = percent_decode(&v);
                if jd_url(&decoded).is_ok()
                    && let Some(sku) = match_sku(&decoded)
                {
                    return Some(sku);
                }
            }
        }
        return None;
    }
    match_sku(raw)
}

pub fn decode_gb18030(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let b1 = bytes[i];
        if b1 < 0x80 {
            out.push(b1 as char);
            i += 1;
            continue;
        }
        if (0x81..=0xFE).contains(&b1) && i + 1 < bytes.len() {
            let b2 = bytes[i + 1];
            if (0x40..=0xFE).contains(&b2) && b2 != 0x7F {
                let lead_idx = (b1 - 0x81) as usize;
                let trail_idx = if b2 < 0x7F {
                    (b2 - 0x40) as usize
                } else {
                    (b2 - 0x41) as usize
                };
                let offset = (lead_idx * 190 + trail_idx) * 2;
                let cp = u16::from_le_bytes([GBK_TABLE[offset], GBK_TABLE[offset + 1]]);
                out.push(char::from_u32(u32::from(cp)).unwrap_or('\u{FFFD}'));
                i += 2;
                continue;
            }
            if (0x30..=0x39).contains(&b2)
                && i + 3 < bytes.len()
                && (0x81..=0xFE).contains(&bytes[i + 2])
                && (0x30..=0x39).contains(&bytes[i + 3])
            {
                if b1 >= 0x90 {
                    let ptr = u32::from(b1 - 0x90) * 12_600
                        + u32::from(b2 - 0x30) * 1_260
                        + u32::from(bytes[i + 2] - 0x81) * 10
                        + u32::from(bytes[i + 3] - 0x30);
                    out.push(char::from_u32(0x10000 + ptr).unwrap_or('\u{FFFD}'));
                } else {
                    out.push('\u{FFFD}');
                }
                i += 4;
                continue;
            }
        }
        out.push('\u{FFFD}');
        i += 1;
    }
    out
}

fn declared_gb_charset(bytes: &[u8], content_type: Option<&str>) -> bool {
    let check = |s: &str| {
        CHARSET_RE.captures(s).is_some_and(|c| {
            let cs = c[1].to_ascii_lowercase();
            cs.starts_with("gb") || cs == "chinese"
        })
    };
    if content_type.is_some_and(check) {
        return true;
    }
    let head_len = bytes.len().min(2048);
    let head = String::from_utf8_lossy(&bytes[..head_len]);
    check(&head)
}

pub fn decode_body(bytes: &[u8], content_type: Option<&str>) -> String {
    if declared_gb_charset(bytes, content_type) {
        return decode_gb18030(bytes);
    }
    match std::str::from_utf8(bytes) {
        Ok(s) => s.to_owned(),
        Err(e) if e.error_len().is_none() => {
            // Only trailing incomplete multi-byte UTF-8 sequence at MAX_BODY_BYTES cutoff.
            std::str::from_utf8(&bytes[..e.valid_up_to()])
                .unwrap_or_default()
                .to_owned()
        }
        Err(_) => decode_gb18030(bytes),
    }
}

fn unescape_json_str(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\\' && i + 1 < chars.len() {
            match chars[i + 1] {
                '"' | '\\' | '/' => {
                    out.push(chars[i + 1]);
                    i += 2;
                    continue;
                }
                'n' | 'r' | 't' => {
                    out.push(' ');
                    i += 2;
                    continue;
                }
                'u' if i + 5 < chars.len() => {
                    let hex: String = chars[i + 2..i + 6].iter().collect();
                    if let Ok(hi) = u16::from_str_radix(&hex, 16) {
                        if (0xD800..=0xDBFF).contains(&hi)
                            && i + 11 < chars.len()
                            && chars[i + 6] == '\\'
                            && chars[i + 7] == 'u'
                        {
                            let low_hex: String = chars[i + 8..i + 12].iter().collect();
                            if let Ok(lo) = u16::from_str_radix(&low_hex, 16)
                                && (0xDC00..=0xDFFF).contains(&lo)
                            {
                                let cp = 0x10000
                                    + (((u32::from(hi) - 0xD800) << 10) | (u32::from(lo) - 0xDC00));
                                if let Some(ch) = char::from_u32(cp) {
                                    out.push(ch);
                                    i += 12;
                                    continue;
                                }
                            }
                        }
                        if let Some(ch) = char::from_u32(u32::from(hi)) {
                            out.push(ch);
                            i += 6;
                            continue;
                        }
                    }
                }
                _ => {}
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

pub fn clean_title(raw: &str) -> Option<String> {
    let no_seo = BRACKET_SEO_RE.replace_all(raw, " ");
    let no_jd = TRAILING_JD_RE.replace(&no_seo, "");
    let unescaped = no_jd
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ");
    let collapsed = unescaped.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed: String = collapsed.chars().take(120).collect();
    let trimmed = trimmed.trim();
    if trimmed.chars().count() < 2 || JUNK_TITLE_RE.is_match(trimmed) {
        None
    } else {
        Some(trimmed.to_owned())
    }
}

pub fn extract_clean_title(body: &str) -> Option<String> {
    let mut best_json: Option<String> = None;
    for re in [&*JSON_NAME_RE, &*SHARE_TITLE_RE] {
        for cap in re.captures_iter(body) {
            let candidate = unescape_json_str(&cap[1]);
            let Some(cleaned) = clean_title(&candidate) else {
                continue;
            };
            let replace = match &best_json {
                None => true,
                Some(prev) => {
                    let prev_trunc = prev.ends_with("...") || prev.ends_with('…');
                    let cur_trunc = cleaned.ends_with("...") || cleaned.ends_with('…');
                    if prev_trunc && !cur_trunc {
                        true
                    } else if !prev_trunc && cur_trunc {
                        false
                    } else {
                        cleaned.chars().count() > prev.chars().count()
                    }
                }
            };
            if replace {
                best_json = Some(cleaned);
            }
        }
    }
    if let Some(ref t) = best_json
        && !t.ends_with("...")
        && !t.ends_with('…')
    {
        return Some(t.clone());
    }

    let html_title = TITLE_TAG_RE.captures(body).and_then(|c| clean_title(&c[1]));
    let mut og_title = None;
    let mut kw_title = None;
    for tag_match in META_TAG_RE.find_iter(body) {
        let tag = tag_match.as_str();
        let Some(key_cap) = META_KEY_RE.captures(tag) else {
            continue;
        };
        let Some(val) = META_CONTENT_DQ_RE
            .captures(tag)
            .or_else(|| META_CONTENT_SQ_RE.captures(tag))
            .map(|c| c[1].to_owned())
        else {
            continue;
        };
        if key_cap[1].eq_ignore_ascii_case("og:title") {
            og_title = clean_title(&val);
        } else {
            let stripped = TRAILING_KW_JD_RE.replace(&val, "");
            kw_title = clean_title(&stripped);
        }
    }

    best_json.or(html_title).or(og_title).or(kw_title)
}

fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

pub fn synthetic_page(title: &str, sku: Option<&str>) -> Value {
    let escaped = escape_html(title);
    let body = match sku.filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())) {
        Some(s) => format!(
            "<meta charset=\"utf-8\"><title>{escaped}</title><script>/*{{\"skuId\":\"{s}\"}}*/</script>"
        ),
        None => format!("<meta charset=\"utf-8\"><title>{escaped}</title>"),
    };
    json!({
        "status": 200,
        "location": "",
        "body": body,
    })
}

fn is_blocked_redirect(loc: &str, base: &Url) -> bool {
    let lower = loc.to_ascii_lowercase();
    if lower.contains("plogin.")
        || lower.contains("passport.jd.")
        || lower.contains("risk_handler")
        || lower.contains("cfe.m.jd.com")
        || lower.contains("error2.aspx")
    {
        return true;
    }
    match base.join(loc) {
        Ok(next) => jd_url(next.as_str()).is_err(),
        Err(_) => true,
    }
}

struct RawFetch {
    status: u16,
    location: Option<String>,
    body: String,
}

async fn send_once(
    http: &Client,
    url: Url,
    ua: &str,
    referer: Option<&str>,
) -> std::result::Result<RawFetch, reqwest::Error> {
    let mut req = http
        .get(url)
        .timeout(REQ_TIMEOUT)
        .header(header::USER_AGENT, ua)
        .header(
            header::ACCEPT,
            "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        )
        .header(header::ACCEPT_LANGUAGE, "zh-CN,zh;q=0.9")
        .header(header::ACCEPT_ENCODING, "identity");
    if let Some(r) = referer {
        req = req.header(header::REFERER, r);
    }
    let mut reply = req.send().await?;
    let status = reply.status().as_u16();
    if reply.status().is_redirection() {
        let loc = reply
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);
        return Ok(RawFetch {
            status,
            location: loc,
            body: String::new(),
        });
    }
    let ct = reply
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);
    let mut raw = Vec::new();
    if reply.status().is_success() {
        while let Some(bytes) = reply.chunk().await? {
            let count = bytes.len().min(MAX_BODY_BYTES - raw.len());
            raw.extend_from_slice(&bytes[..count]);
            if raw.len() == MAX_BODY_BYTES {
                break;
            }
        }
    }
    let body = decode_body(&raw, ct.as_deref());
    Ok(RawFetch {
        status,
        location: None,
        body,
    })
}

pub struct Candidate {
    pub url: Url,
    pub ua: &'static str,
    pub referer: Option<&'static str>,
}

fn default_fallbacks(sku: &str) -> Vec<Candidate> {
    [
        (
            format!("https://item.m.jd.com/ware/view.action?wareId={sku}"),
            MOBILE_UA,
            Some("https://item.m.jd.com/"),
        ),
        (
            format!("https://item.m.jd.com/product/{sku}.html"),
            MOBILE_UA,
            Some("https://m.jd.com/"),
        ),
        (
            format!("https://item.jd.com/{sku}.html"),
            DESKTOP_UA,
            Some("https://www.jd.com/"),
        ),
        (
            format!("https://wq.jd.com/commodity/itembranch/get?sku={sku}"),
            MOBILE_UA,
            Some("https://wq.jd.com/"),
        ),
        (
            format!("https://wqitem.jd.com/item/view?sku={sku}"),
            MOBILE_UA,
            Some("https://wq.jd.com/"),
        ),
    ]
    .into_iter()
    .filter_map(|(raw, ua, referer)| {
        Url::parse(&raw)
            .ok()
            .map(|url| Candidate { url, ua, referer })
    })
    .collect()
}

pub async fn fetch_page(http: &Client, url: Url) -> Result<Value> {
    fetch_page_with(http, url, default_fallbacks).await
}

pub async fn fetch_page_with<F>(http: &Client, url: Url, make_fallbacks: F) -> Result<Value>
where
    F: FnOnce(&str) -> Vec<Candidate>,
{
    let primary_str = url.as_str().to_owned();
    let initial_sku = sku_of(&primary_str);
    let primary_ua = if url.host_str() == Some("item.jd.com") {
        DESKTOP_UA
    } else {
        MOBILE_UA
    };

    let primary = send_once(http, url.clone(), primary_ua, None).await;
    let mut sku = initial_sku.clone();

    if let Ok(ref res) = primary {
        if let Some(ref loc) = res.location {
            if sku.is_none() {
                sku = sku_of(loc).or_else(|| {
                    url.join(loc)
                        .ok()
                        .and_then(|joined| sku_of(joined.as_str()))
                });
            }
            // Preserve shortlink (e.g. 3.cn / u.jd.com) redirect hop when heading to an allowed JD URL.
            if initial_sku.is_none() && !is_blocked_redirect(loc, &url) {
                return Ok(json!({
                    "status": res.status,
                    "location": loc,
                }));
            }
        } else {
            if sku.is_none() {
                sku = BODY_SKU_RE.captures(&res.body).map(|c| c[1].to_owned());
            }
            if let Some(title) = extract_clean_title(&res.body) {
                return Ok(synthetic_page(&title, sku.as_deref()));
            }
            if sku.is_none() {
                return Ok(json!({
                    "status": res.status,
                    "location": "",
                    "body": res.body,
                }));
            }
        }
    }

    if let Some(ref known_sku) = sku {
        for cand in make_fallbacks(known_sku) {
            if cand.url.as_str() == primary_str {
                continue;
            }
            if let Ok(res) = send_once(http, cand.url, cand.ua, cand.referer).await
                && res.location.is_none()
                && let Some(title) = extract_clean_title(&res.body)
            {
                return Ok(synthetic_page(&title, Some(known_sku)));
            }
        }
    }

    match primary {
        Ok(res) => match res.location {
            Some(loc) => Ok(json!({
                "status": res.status,
                "location": loc,
            })),
            None => Ok(json!({
                "status": res.status,
                "location": "",
                "body": res.body,
            })),
        },
        Err(e) => Err(e.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, response::IntoResponse, routing::get};

    #[test]
    fn url_allowlist_and_sku_extraction_cover_all_jd_variants_and_risk_redirects() {
        for valid in [
            "https://3.cn/3elc-COc",
            "https://item.jd.com/100106700122.html?pcdk=abc",
            "https://item.m.jd.com/product/100106700122.html",
            "https://wq.jd.com/commodity/itembranch/get?sku=100106700122",
            "https://wqitem.jd.com/item/view?sku=100106700122",
        ] {
            assert!(jd_url(valid).is_ok(), "expected valid: {valid}");
        }
        for invalid in [
            "http://item.jd.com/100106700122.html",
            "https://item.jd.com:8443/100106700122.html",
            "https://user:pass@item.jd.com/100106700122.html",
            "https://plogin.m.jd.com/login/login",
            "https://evil.example.com/100106700122.html",
        ] {
            assert!(jd_url(invalid).is_err(), "expected invalid: {invalid}");
        }

        assert_eq!(
            sku_of("https://item.jd.com/100106700122.html?pcdk=KNm"),
            Some("100106700122".into())
        );
        assert_eq!(
            sku_of("https://wq.jd.com/commodity/itembranch/get?sku=999502"),
            Some("999502".into())
        );
        assert_eq!(
            sku_of("https://item.m.jd.com/ware/view.action?wareId=230820"),
            Some("230820".into())
        );
        assert_eq!(
            sku_of(
                "https://cfe.m.jd.com/privatedomain/risk_handler/03101900/?returnurl=https%3A%2F%2Fitem.m.jd.com%2Fproduct%2F100106700122.html"
            ),
            Some("100106700122".into())
        );
    }

    #[test]
    fn gbk_and_truncated_utf8_decoding_and_untruncated_skuname_extraction() {
        // GBK bytes for: <meta charset="gbk"><title>贝亲（Pigeon）玻璃奶瓶160ml - 京东</title>
        let gbk_bytes: &[u8] = b"<meta charset=\"gbk\"><title>\xb1\xb4\xc7\xd7\xa3\xa8Pigeon\xa3\xa9\xb2\xa3\xc1\xa7\xc4\xcc\xc6\xbf160ml - \xbe\xaa\xb6\xab</title>";
        let decoded = decode_body(gbk_bytes, Some("text/html; charset=GBK"));
        assert!(decoded.contains("贝亲（Pigeon）玻璃奶瓶160ml"));

        // Truncated multi-byte UTF-8 sequence at end of buffer does not produce U+FFFD
        let valid_prefix = "<title>小米智能摄像机母婴看护版</title>中";
        let cut = &valid_prefix.as_bytes()[..valid_prefix.len() - 1];
        let cut_decoded = decode_body(cut, Some("text/html; charset=utf-8"));
        assert_eq!(cut_decoded, "<title>小米智能摄像机母婴看护版</title>");

        // Rejects generic JD homepage, login wall, verification, and 404 titles
        for junk in [
            "<title>京东(JD.COM)-正品低价、品质保障、配送及时、轻松购物！</title><meta name=\"keywords\" content=\"京东,京东商品详情页,京东网页版商品详情\" />",
            "<title>商品详情</title>",
            "<title>京东登录</title>",
            "<title>京东验证</title>",
            "<title>抱歉，您访问的商品不存在</title>",
            "<title>302 Found</title>",
        ] {
            assert_eq!(extract_clean_title(junk), None, "should reject {junk}");
        }

        // Prefers full untruncated JSON skuName over ellipsis-truncated HTML <title>
        let body = r#"
            <title>摩飞电器（Morphyrichards）全玻璃养生壶家用恒温壶烧水壶电热水壶多功...【图片 价格 品牌 评论】-京东</title>
            <script>window._item = {"skuName":"摩飞电器（Morphyrichards）全玻璃养生壶家用恒温壶烧水壶电热水壶多功...","other":{"skuName":"摩飞电器（Morphyrichards）全玻璃养生壶家用恒温壶烧水壶电热水壶多功能煮茶壶花茶壶母婴调奶器炖燕窝1.5升0胶水 MR5606"}};</script>
        "#;
        assert_eq!(
            extract_clean_title(body).as_deref(),
            Some(
                "摩飞电器（Morphyrichards）全玻璃养生壶家用恒温壶烧水壶电热水壶多功能煮茶壶花茶壶母婴调奶器炖燕窝1.5升0胶水 MR5606"
            )
        );

        // Decodes \uXXXX JSON escapes in wareName
        let json_body = r#"{"data":{"wareName":"\u5c0f\u7c73\u667a\u80fd\u6444\u50cf\u673a\u6bcd\u5a74\u770b\u62a4\u7248"}}"#;
        assert_eq!(
            extract_clean_title(json_body).as_deref(),
            Some("小米智能摄像机母婴看护版")
        );
    }

    #[tokio::test]
    async fn fallback_chain_recovers_when_mobile_page_redirects_to_login_or_pc_returns_shell() {
        let router = Router::new()
            .route(
                "/product/100106700122.html",
                get(|| async {
                    (
                        axum::http::StatusCode::FOUND,
                        [(
                            header::LOCATION,
                            "https://plogin.m.jd.com/login/login?returnurl=https%3A%2F%2Fitem.m.jd.com%2Fproduct%2F100106700122.html",
                        )],
                        "",
                    )
                }),
            )
            .route(
                "/100106700122.html",
                get(|| async {
                    (
                        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
                        "<title>京东(JD.COM)-正品低价、品质保障、配送及时、轻松购物！</title>",
                    )
                }),
            )
            .route(
                "/ware/view",
                get(|| async {
                    let gbk_json: &[u8] = b"{\"wareName\":\"\xd0\xa1\xc3\xd7\xd6\xc7\xc4\xdc\xc9\xe3\xcf\xf1\xbb\xfa\xc4\xb8\xd3\xa4\xbf\xb4\xbb\xa4\xb0\xe6\"}";
                    (
                        [(header::CONTENT_TYPE, "application/json; charset=gbk")],
                        gbk_json,
                    )
                        .into_response()
                }),
            );

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        let primary = Url::parse(&format!("http://{addr}/product/100106700122.html")).unwrap();
        let out = fetch_page_with(&client, primary, |_sku| {
            vec![
                Candidate {
                    url: Url::parse(&format!("http://{addr}/100106700122.html")).unwrap(),
                    ua: DESKTOP_UA,
                    referer: None,
                },
                Candidate {
                    url: Url::parse(&format!("http://{addr}/ware/view")).unwrap(),
                    ua: MOBILE_UA,
                    referer: None,
                },
            ]
        })
        .await
        .unwrap();

        assert_eq!(out["status"], 200);
        assert_eq!(out["location"], "");
        let body = out["body"].as_str().unwrap();
        assert!(
            body.contains("<title>小米智能摄像机母婴看护版</title>"),
            "{body}"
        );
        assert!(body.contains("\"skuId\":\"100106700122\""), "{body}");
    }
}

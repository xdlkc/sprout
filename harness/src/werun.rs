//! The caller exchanges a fresh wx.login code. Return only the selected day,
//! never the session key, the full step history or a second user's count.
use crate::{Error, Result};
use aes::cipher::{BlockDecryptMut, KeyIvInit, block_padding::Pkcs7};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;

pub(crate) fn read(
    session: &Value,
    subject: &str,
    app_id: &str,
    request: &Value,
    now: i64,
) -> Result<u64> {
    if subject.is_empty() || app_id.is_empty() || session["openid"] != subject {
        return Err(Error::forbidden());
    }
    let invalid = || Error::bad("请重新授权读取微信运动");
    let decode = |v: &Value| {
        let s = v
            .as_str()
            .filter(|s| s.len() <= 16384)
            .ok_or_else(invalid)?;
        STANDARD.decode(s).map_err(|_| invalid())
    };
    let key = decode(&session["session_key"])?;
    let iv = decode(&request["iv"])?;
    let mut bytes = decode(&request["encryptedData"])?;
    let plain = cbc::Decryptor::<aes::Aes128>::new_from_slices(&key, &iv)
        .map_err(|_| invalid())?
        .decrypt_padded_mut::<Pkcs7>(&mut bytes)
        .map_err(|_| invalid())?;
    let data: Value = serde_json::from_slice(plain).map_err(|_| invalid())?;
    let mark = &data["watermark"];
    let ts = mark["timestamp"].as_i64().ok_or_else(invalid)?;
    if mark["appid"] != app_id || !(now - 600..=now + 60).contains(&ts) {
        return Err(invalid());
    }
    let day = request["day"].as_str().ok_or_else(invalid)?;
    let zone = chrono::FixedOffset::east_opt(8 * 3600).unwrap();
    data["stepInfoList"]
        .as_array()
        .ok_or_else(invalid)?
        .iter()
        .find_map(|row| {
            let date = chrono::DateTime::from_timestamp(row["timestamp"].as_i64()?, 0)?
                .with_timezone(&zone)
                .date_naive()
                .to_string();
            (date == day)
                .then(|| row["step"].as_u64().filter(|&s| s <= 999999))
                .flatten()
        })
        .ok_or_else(|| Error::bad("微信运动没有这一天的步数"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes::cipher::BlockEncryptMut;
    use serde_json::json;

    #[test]
    fn returns_one_local_day_only_for_a_matching_account_application_and_time() {
        let key = [1; 16];
        let iv = [2; 16];
        let payload = br#"{"stepInfoList":[{"timestamp":1699977600,"step":531}],"watermark":{"appid":"demo","timestamp":1700000000}}"#;
        let mut buf = [0; 256];
        buf[..payload.len()].copy_from_slice(payload);
        let bytes = cbc::Encryptor::<aes::Aes128>::new(&key.into(), &iv.into())
            .encrypt_padded_mut::<Pkcs7>(&mut buf, payload.len())
            .unwrap();
        let session = json!({"openid":"me","session_key":STANDARD.encode(key)});
        let mut req = json!({"day":"2023-11-15","iv":STANDARD.encode(iv),"encryptedData":STANDARD.encode(bytes)});
        let now = 1700000001;
        assert_eq!(read(&session, "me", "demo", &req, now).unwrap(), 531);
        assert!(read(&session, "other", "demo", &req, now).is_err());
        assert!(read(&session, "me", "other", &req, now).is_err());
        assert!(read(&session, "me", "demo", &req, now + 800).is_err());
        req["day"] = json!("2023-11-14");
        assert!(read(&session, "me", "demo", &req, now).is_err());
        req["iv"] = json!("bad");
        assert!(read(&session, "me", "demo", &req, now).is_err());
    }
}

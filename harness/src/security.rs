use crate::{Error, Result};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use ring::{
    aead, digest, hmac,
    rand::{SecureRandom, SystemRandom},
};
use subtle::ConstantTimeEq;

pub const SESSION_TTL: i64 = 12 * 60 * 60;
pub const COOKIE: &str = "anxinya_admin_session";

pub struct Security {
    master: String,
    password: String,
}
impl Security {
    pub fn new(master: String, password: String) -> Self {
        Self { master, password }
    }
    pub(crate) fn secrets(&self) -> impl Iterator<Item = &String> {
        [&self.master, &self.password]
            .into_iter()
            .filter(|s| !s.is_empty())
    }
    pub fn password_matches(&self, supplied: &str) -> bool {
        !self.password.is_empty() && constant_match(&self.password, supplied)
    }
    fn signature(&self, message: &str) -> hmac::Tag {
        let key = hmac::Key::new(hmac::HMAC_SHA256, self.password.as_bytes());
        hmac::sign(&key, message.as_bytes())
    }
    pub fn session(&self, now: i64) -> Result<String> {
        if self.password.is_empty() {
            return Err(Error::admin());
        }
        let payload = format!("v1.{}.{}", now + SESSION_TTL, B64.encode(random::<16>()?));
        Ok(format!(
            "{payload}.{}",
            B64.encode(self.signature(&payload))
        ))
    }
    pub fn valid_session(&self, token: &str, now: i64) -> bool {
        if self.password.is_empty() || token.len() > 200 {
            return false;
        }
        let Some((payload, tag)) = token.rsplit_once('.') else {
            return false;
        };
        let Ok(tag) = B64.decode(tag) else {
            return false;
        };
        let parts: Vec<_> = payload.split('.').collect();
        parts.len() == 3
            && parts[0] == "v1"
            && parts[1]
                .parse::<i64>()
                .is_ok_and(|exp| exp > now && exp <= now + SESSION_TTL)
            && bool::from(self.signature(payload).as_ref().ct_eq(&tag))
    }
    fn cipher(&self) -> Result<aead::LessSafeKey> {
        if self.master.is_empty() {
            return Err(Error::bad("Configure the master encryption key"));
        }
        let key = digest::digest(&digest::SHA256, self.master.as_bytes());
        let unbound =
            aead::UnboundKey::new(&aead::AES_256_GCM, key.as_ref()).map_err(|_| crypto_error())?;
        Ok(aead::LessSafeKey::new(unbound))
    }
    pub fn encrypt(&self, provider: &str, secret: &str) -> Result<String> {
        let nonce = random::<12>()?;
        let mut bytes = secret.as_bytes().to_vec();
        self.cipher()?
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(nonce),
                aead::Aad::from(provider.as_bytes()),
                &mut bytes,
            )
            .map_err(|_| crypto_error())?;
        Ok(format!(
            "v1.{}",
            B64.encode([nonce.as_slice(), &bytes].concat())
        ))
    }
    pub fn decrypt(&self, provider: &str, value: &str) -> Result<String> {
        let mut bytes = B64
            .decode(value.strip_prefix("v1.").ok_or_else(crypto_error)?)
            .map_err(|_| crypto_error())?;
        let (nonce, sealed) = bytes.split_at_mut_checked(12).ok_or_else(crypto_error)?;
        let plain = self
            .cipher()?
            .open_in_place(
                aead::Nonce::try_assume_unique_for_key(nonce).map_err(|_| crypto_error())?,
                aead::Aad::from(provider.as_bytes()),
                sealed,
            )
            .map_err(|_| crypto_error())?;
        String::from_utf8(plain.to_vec()).map_err(|_| crypto_error())
    }
}
pub(crate) fn constant_match(a: &str, b: &str) -> bool {
    let hash = |s: &str| digest::digest(&digest::SHA256, s.as_bytes());
    bool::from(hash(a).as_ref().ct_eq(hash(b).as_ref()))
}
fn crypto_error() -> Error {
    Error::bad("Could not authenticate encrypted vendor credential")
}
pub(crate) fn random_id() -> Result<String> {
    Ok(B64.encode(random::<16>()?))
}
fn random<const N: usize>() -> Result<[u8; N]> {
    let mut buf = [0; N];
    SystemRandom::new()
        .fill(&mut buf)
        .map_err(|_| crypto_error())?;
    Ok(buf)
}

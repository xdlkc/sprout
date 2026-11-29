use crate::{Error, Result};
use reqwest::{Client, Url};
use std::{net::IpAddr, sync::OnceLock, time::Duration};

pub(crate) fn system_roots() -> rustls::RootCertStore {
    static ROOTS: OnceLock<rustls::RootCertStore> = OnceLock::new();
    ROOTS
        .get_or_init(|| {
            let mut roots = rustls::RootCertStore::empty();
            roots.add_parsable_certificates(rustls_native_certs::load_native_certs().certs);
            roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            roots
        })
        .clone()
}

pub(crate) fn tls_config(roots: rustls::RootCertStore) -> rustls::ClientConfig {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut tls = rustls::ClientConfig::builder()
        .with_root_certificates(roots)
        .with_no_client_auth();
    tls.alpn_protocols = vec![b"http/1.1".to_vec()];
    tls
}

pub(crate) fn client(tls: &rustls::ClientConfig, proxy: &str) -> Result<Client> {
    let mut builder = Client::builder()
        .use_preconfigured_tls(tls.clone())
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(100));
    if !proxy.is_empty() {
        builder = builder.proxy(reqwest::Proxy::all(proxy)?);
    }
    Ok(builder.build()?)
}

pub fn endpoint(url: &str) -> Result<Url> {
    let u = Url::parse(url).map_err(|_| Error::bad("Invalid endpoint URL"))?;
    if !matches!(u.scheme(), "http" | "https")
        || u.host().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err(Error::bad(
            "Expected HTTP(S) URL without credentials, query or fragment",
        ));
    }
    Ok(u)
}

pub fn local_host(u: &Url) -> bool {
    let host = u.host_str().unwrap_or("").trim_end_matches('.');
    host == "localhost" || host.ends_with(".localhost") ||
        host.trim_matches(['[', ']']).parse::<IpAddr>().is_ok_and(|ip| {
            ip.is_loopback() || ip.is_unspecified() || matches!(ip, IpAddr::V6(v) if v.to_ipv4_mapped().is_some_and(|v| v.is_loopback() || v.is_unspecified()))
        })
}

pub(crate) fn upstream(url: &str) -> Result<Url> {
    let u = endpoint(url)?;
    if u.scheme() != "https" || local_host(&u) {
        return Err(Error::bad("Vendor endpoint must use non-loopback HTTPS"));
    }
    Ok(u)
}

pub(crate) fn validate_proxy(value: &str) -> Result<()> {
    if value.is_empty()
        || endpoint(value).is_ok_and(|u| u.path() == "/" && reqwest::Proxy::all(value).is_ok())
    {
        Ok(())
    } else {
        Err(Error::bad(
            "Expected an HTTP(S) proxy without path or credentials",
        ))
    }
}

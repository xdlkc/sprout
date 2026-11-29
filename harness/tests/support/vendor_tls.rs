use rcgen::{CertifiedKey, KeyPair};
use rustls::pki_types::PrivatePkcs8KeyDer;
use std::{
    io,
    net::SocketAddr,
    sync::{Arc, LazyLock},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
};
use tokio_rustls::{TlsAcceptor, server::TlsStream};

const HOSTS: &[&str] = &[
    "api.kimi.com",
    "open.bigmodel.cn",
    "api.minimax.cn",
    "api.deepseek.com",
    "vendor.test",
];
static IDENTITY: LazyLock<CertifiedKey<KeyPair>> = LazyLock::new(|| {
    rcgen::generate_simple_self_signed(HOSTS.iter().map(|s| s.to_string()).collect::<Vec<_>>())
        .unwrap()
});

pub fn roots() -> rustls::RootCertStore {
    let mut roots = rustls::RootCertStore::empty();
    roots.add(IDENTITY.cert.der().clone()).unwrap();
    roots
}
pub fn pem() -> String {
    IDENTITY.cert.pem()
}

// A hermetic outbound CONNECT proxy terminates verified TLS for fixture hosts.
// Requests retain their real vendor authority, SNI, path, headers and body.
pub struct VendorListener {
    socket: TcpListener,
    acceptor: TlsAcceptor,
}
impl VendorListener {
    pub async fn bind() -> (Self, String) {
        let socket = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", socket.local_addr().unwrap());
        let tls = rustls::ServerConfig::builder_with_provider(Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![IDENTITY.cert.der().clone()],
            PrivatePkcs8KeyDer::from(IDENTITY.signing_key.serialize_der()).into(),
        )
        .unwrap();
        (
            Self {
                socket,
                acceptor: TlsAcceptor::from(Arc::new(tls)),
            },
            url,
        )
    }
}

impl axum::serve::Listener for VendorListener {
    type Io = TlsStream<TcpStream>;
    type Addr = SocketAddr;
    fn local_addr(&self) -> io::Result<SocketAddr> {
        self.socket.local_addr()
    }
    async fn accept(&mut self) -> (Self::Io, SocketAddr) {
        'connections: loop {
            let (tcp, addr) = self.socket.accept().await.unwrap();
            let mut input = BufReader::new(tcp);
            let mut line = String::new();
            // Stopping a stream can disconnect at any point in the CONNECT handshake.
            if !matches!(input.read_line(&mut line).await, Ok(n) if n > 0) {
                continue;
            }
            let host = line
                .strip_prefix("CONNECT ")
                .unwrap()
                .split(':')
                .next()
                .unwrap()
                .to_owned();
            assert!(
                HOSTS.contains(&host.as_str()),
                "Unexpected destination {host}"
            );
            loop {
                line.clear();
                match input.read_line(&mut line).await {
                    Ok(0) | Err(_) => continue 'connections,
                    Ok(_) if line == "\r\n" => break,
                    Ok(_) => {}
                }
            }
            let mut tcp = input.into_inner();
            if tcp
                .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                .await
                .is_err()
            {
                continue;
            }
            if let Ok(tls) = self.acceptor.accept(tcp).await {
                assert_eq!(tls.get_ref().1.server_name(), Some(host.as_str()));
                return (tls, addr);
            }
        }
    }
}

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, Transaction, TransactionBehavior};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

pub type Result<T> = std::result::Result<T, Error>;
#[derive(Debug)]
pub struct Error(pub StatusCode, pub String);
impl Error {
    pub fn bad(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }
    pub fn missing(msg: &str) -> Self {
        Self(StatusCode::NOT_FOUND, msg.into())
    }
    pub fn upstream(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_GATEWAY, msg.into())
    }
    pub fn conflict(msg: &str) -> Self {
        Self(StatusCode::CONFLICT, msg.into())
    }
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.1)
    }
}
impl std::error::Error for Error {}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Local storage I/O: {}", e.kind()),
        )
    }
}
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!(
                "SQLite: {}",
                e.sqlite_error_code()
                    .map(|c| format!("{c:?}"))
                    .unwrap_or_else(|| "invalid stored data".into())
            ),
        )
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Self::bad("Invalid JSON or unexpected field type")
    }
}
impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        Self::upstream(if e.is_timeout() {
            "Upstream timed out"
        } else {
            "Could not complete upstream request"
        })
    }
}

pub fn slug(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}
pub fn clipped(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

static SEQ: AtomicU64 = AtomicU64::new(0);
pub fn unique() -> String {
    format!(
        "{:x}-{:x}-{:x}",
        chrono::Utc::now().timestamp_micros(),
        std::process::id(),
        SEQ.fetch_add(1, Ordering::Relaxed)
    )
}

pub fn private_dir(path: &Path) -> Result<()> {
    let mut b = fs::DirBuilder::new();
    b.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(0o700);
    }
    b.create(path)?;
    Ok(())
}
fn sync_directory(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        fs::File::open(path)?.sync_all()?;
    }
    Ok(())
}
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| Error::bad("Invalid storage path"))?;
    private_dir(parent)?;
    let tmp = parent.join(format!(".write-{}", unique()));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(&tmp)?;
    let result = (|| -> io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&tmp, path)?;
        sync_directory(parent)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(result?)
}
pub fn optional_text(path: &Path) -> Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}
#[derive(Clone)]
pub struct App(pub Arc<Inner>);
pub struct Inner {
    pub dir: PathBuf,
    db: Mutex<Connection>,
    pub http: reqwest::Client,
}
impl std::ops::Deref for App {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}
impl App {
    pub fn open(dir: impl AsRef<Path>) -> Result<Self> {
        let dir = dir.as_ref().to_path_buf();
        private_dir(&dir)?;
        let file = dir.join("harness.sqlite3");
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create(true).truncate(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        opts.open(&file)?;
        let db = Connection::open(file)?;
        db.busy_timeout(Duration::from_secs(8))?;
        db.execute_batch(include_str!("schema.sql"))?;
        let _ = rustls::crypto::ring::default_provider().install_default();
        let mut roots = rustls::RootCertStore::empty();
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        roots.add_parsable_certificates(rustls_native_certs::load_native_certs().certs);
        let tls = rustls::ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth();
        let http = reqwest::Client::builder()
            .use_preconfigured_tls(tls)
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(100))
            .build()?;
        let app = App(Arc::new(Inner {
            dir,
            db: Mutex::new(db),
            http,
        }));
        app.change(|tx| {
            crate::skills::seed(&app, tx)?;
            for (path, body) in [
                ("memory/USER.md", "# User\n"),
                ("memory/MEMORY.md", "# Memory\n"),
            ] {
                if !app.dir.join(path).exists() {
                    stage(tx, path, Some(body))?;
                }
            }
            Ok(())
        })?;
        Ok(app)
    }
    /// OS advisory locks also serialize CLI and HTTP processes, and are released on exit.
    pub async fn session(&self, purpose: &str, sid: &str) -> Result<fs::File> {
        use sha2::{Digest, Sha256};
        let hash: String = Sha256::digest(sid.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let dir = self.dir.join("locks");
        private_dir(&dir)?;
        let mut opts = fs::OpenOptions::new();
        opts.create(true).truncate(false).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let file = opts.open(dir.join(format!("{purpose}-{hash}")))?;
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(file),
                Err(fs::TryLockError::WouldBlock) => {
                    tokio::time::sleep(Duration::from_millis(40)).await
                }
                Err(fs::TryLockError::Error(e)) => return Err(e.into()),
            }
        }
    }
    pub fn read<T>(&self, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let db = self
            .db
            .lock()
            .map_err(|_| Error::conflict("Storage unavailable"))?;
        f(&db)
    }
    /// SQLite serializes writers across serve, CLI and MCP processes. The outbox makes a
    /// committed document revision recoverable if the process stops before the rename.
    pub fn change<T>(&self, f: impl FnOnce(&Transaction<'_>) -> Result<T>) -> Result<T> {
        let mut db = self
            .db
            .lock()
            .map_err(|_| Error::conflict("Storage unavailable"))?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        self.flush(&tx)?;
        let result = f(&tx)?;
        tx.commit()?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        self.flush(&tx)?;
        tx.commit()?;
        Ok(result)
    }
    fn flush(&self, tx: &Transaction<'_>) -> Result<()> {
        let mut q = tx.prepare("SELECT path,content FROM file_outbox")?;
        let rows = q.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
        })?;
        for row in rows {
            let (path, content) = row?;
            let p = self.dir.join(path);
            match content {
                Some(s) => {
                    use sha2::{Digest, Sha256};
                    atomic_write(&p, s.as_bytes())?;
                    if Sha256::digest(fs::read(&p)?) != Sha256::digest(s.as_bytes()) {
                        return Err(Error::conflict(
                            "Document SHA-256 verification failed after write",
                        ));
                    }
                }
                None if p.exists() => {
                    fs::remove_file(&p)?;
                    sync_directory(p.parent().unwrap())?;
                }
                None => {}
            }
        }
        tx.execute("DELETE FROM file_outbox", [])?;
        Ok(())
    }
    pub fn text(&self, path: &str) -> Result<String> {
        Ok(optional_text(&self.dir.join(path))?.unwrap_or_default())
    }
}
pub fn stage(tx: &Transaction<'_>, path: &str, content: Option<&str>) -> Result<()> {
    tx.execute("INSERT INTO file_outbox(path,content) VALUES(?1,?2) ON CONFLICT(path) DO UPDATE SET content=excluded.content",(path,content))?;
    Ok(())
}
pub fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| Error::bad(format!("Expected a non-empty {k}")))
}

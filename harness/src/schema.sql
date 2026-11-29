PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS file_outbox(path TEXT PRIMARY KEY, content TEXT);
CREATE TABLE IF NOT EXISTS turns (
 id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, user_message TEXT NOT NULL,
 assistant_message TEXT NOT NULL, trace TEXT NOT NULL, profile TEXT NOT NULL,
 friction TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS turns_by_session ON turns(session_id,id);
CREATE VIRTUAL TABLE IF NOT EXISTS session_recall_fts USING fts5(session_id, role, summary, tags);
CREATE TABLE IF NOT EXISTS reflections(session_id TEXT PRIMARY KEY, last_turn INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS evolution_ledger(
 id INTEGER PRIMARY KEY, target TEXT NOT NULL, before_content TEXT, after_content TEXT,
 before_sha256 TEXT NOT NULL, after_sha256 TEXT NOT NULL, reason TEXT NOT NULL,
 trigger_session_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('applied','rejected','rolled_back')),
 rollback_of INTEGER UNIQUE REFERENCES evolution_ledger(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS ledger_no_updates BEFORE UPDATE ON evolution_ledger
 BEGIN SELECT RAISE(ABORT,'append-only ledger'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_deletes BEFORE DELETE ON evolution_ledger
 BEGIN SELECT RAISE(ABORT,'append-only ledger'); END;

-- session-records: one record per session (with skills or without). No text, paths,
-- commands or raw session ids. Repeat (reporter, source, session_key) replaces the row.
CREATE TABLE session_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter TEXT NOT NULL,
  source TEXT NOT NULL,
  session_key TEXT NOT NULL,
  started_at TEXT NOT NULL,
  duration_s INTEGER NOT NULL,
  turns INTEGER NOT NULL,
  model TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('pass', 'fail', 'none')),
  failed_checks INTEGER NOT NULL,
  context_tokens INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_session_records_idempotent
  ON session_records (reporter, source, session_key);

CREATE INDEX idx_session_records_started_at
  ON session_records (started_at);

CREATE INDEX idx_session_records_reporter
  ON session_records (reporter);

CREATE TABLE session_record_skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id INTEGER NOT NULL REFERENCES session_records(id) ON DELETE CASCADE,
  artifact_id TEXT,
  name TEXT NOT NULL,
  fingerprint TEXT,
  basis TEXT NOT NULL CHECK (basis IN ('invoked', 'preloaded'))
);

CREATE INDEX idx_session_record_skills_record
  ON session_record_skills (record_id);

CREATE INDEX idx_session_record_skills_artifact
  ON session_record_skills (artifact_id, record_id);

CREATE INDEX idx_session_records_source_model
  ON session_records (source, model);

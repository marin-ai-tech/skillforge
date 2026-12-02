-- skill-value-evidence: shadow skill facts — a skill name and an optional fingerprint of the
-- SKILL.md body (the same function as artifact_versions.body_sha256). No text, paths, or people
-- in the admin summary. Idempotency is (reporter, name, fingerprint, session_key, used_at).
-- SQLite UNIQUE treats NULLs as distinct, so the unique index uses COALESCE(fingerprint, '')
-- (an empty string is not a valid fingerprint).
CREATE TABLE shadow_skill_facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter TEXT NOT NULL,
  name TEXT NOT NULL,
  fingerprint TEXT,
  session_key TEXT NOT NULL,
  used_at TEXT NOT NULL,
  verification TEXT NOT NULL CHECK (verification IN ('pass', 'fail', 'none')),
  basis TEXT NOT NULL CHECK (basis IN ('invoked', 'preloaded')),
  model TEXT,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_shadow_skill_facts_idempotent
  ON shadow_skill_facts (reporter, name, COALESCE(fingerprint, ''), session_key, used_at);

CREATE INDEX idx_shadow_skill_facts_used_at
  ON shadow_skill_facts (used_at);

CREATE INDEX idx_shadow_skill_facts_reporter
  ON shadow_skill_facts (reporter);

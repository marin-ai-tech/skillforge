-- session-fact-installed-version: why a session fact stands on its version. installed — the version the person's machine
-- reported; unknown — the machine could not tell (the version column keeps the version by time); time — no report (an
-- older client and every fact written before), the version by publication time as before.
ALTER TABLE session_facts ADD COLUMN version_basis TEXT NOT NULL DEFAULT 'time'
  CHECK (version_basis IN ('installed', 'unknown', 'time'));

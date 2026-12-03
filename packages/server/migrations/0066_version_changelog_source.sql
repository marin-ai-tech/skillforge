-- version-release-notes: source, model name and attempt counters for version notes.
ALTER TABLE artifact_versions ADD COLUMN changelog_source TEXT NULL
  CHECK (changelog_source IN ('author', 'auto', 'model', 'pending'));
ALTER TABLE artifact_versions ADD COLUMN changelog_model TEXT NULL;
ALTER TABLE artifact_versions ADD COLUMN changelog_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE artifact_versions ADD COLUMN changelog_attempt_at TEXT NULL;

UPDATE artifact_versions
   SET changelog_source = 'author'
 WHERE changelog IS NOT NULL AND trim(changelog) != '';

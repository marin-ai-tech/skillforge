-- usage-breakdown: a repeat of a report key from another event (a repeated sdlc check of the same change) adds to
-- `repeats` instead of writing a second report; `occurrence_id` is the last event that sent the report.
ALTER TABLE artifact_usage_reports ADD COLUMN repeats INTEGER NOT NULL DEFAULT 0;
ALTER TABLE artifact_usage_reports ADD COLUMN occurrence_id TEXT;

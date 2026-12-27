-- usage-not-assessed: a report may say that the benefit was not measured (`helped: null` in the API). It is stored as
-- helped 0 with assessed 0; helped 0 with assessed 1 still means «did not help», and every older report is assessed.
ALTER TABLE artifact_usage_reports ADD COLUMN assessed INTEGER NOT NULL DEFAULT 1
  CHECK (assessed IN (0, 1)) CHECK (assessed = 1 OR helped = 0);
-- The part of use_count that came without an assessment: Transfer Rate = help_count / (use_count - unassessed_count).
ALTER TABLE artifact_versions ADD COLUMN unassessed_count INTEGER NOT NULL DEFAULT 0;

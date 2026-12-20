-- Provenance and one undo for explicit edits to SQLite report drafts.
CREATE TABLE report_body_history (
 report_id TEXT PRIMARY KEY NOT NULL REFERENCES reports(id),
 generated_block TEXT NOT NULL,
 prior_block TEXT,
 prior_body TEXT,
 applied_revision INTEGER,
 CHECK((prior_body IS NULL AND applied_revision IS NULL) OR (prior_body IS NOT NULL AND applied_revision>0))
) STRICT;

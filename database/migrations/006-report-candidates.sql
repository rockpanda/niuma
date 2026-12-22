CREATE TABLE report_candidates (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('daily','weekly')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  material_key TEXT NOT NULL,
  base_revision INTEGER NOT NULL CHECK(base_revision>=0),
  state TEXT NOT NULL CHECK(state IN ('ready','adopted','discarded')),
  body TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES automation_jobs(id),
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  UNIQUE(kind,period_start)
) STRICT;

-- Intake, hearing and read-side foundations. No credentials or automatic sends.
CREATE TABLE messages (
 id TEXT PRIMARY KEY NOT NULL, channel TEXT NOT NULL, source_scope TEXT NOT NULL, source_id TEXT NOT NULL,
 received_at INTEGER NOT NULL, body TEXT, state TEXT NOT NULL, deleted_at INTEGER,
 UNIQUE(channel,source_scope,source_id),
 CHECK(deleted_at IS NULL OR body IS NULL)
) STRICT;
CREATE INDEX messages_by_state ON messages(state,received_at,id);
CREATE TABLE meetings (
 id TEXT PRIMARY KEY NOT NULL, source_key TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
 recorded_at TEXT, summary TEXT, source_url TEXT, deleted_at INTEGER
) STRICT;
CREATE TABLE reports (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('daily','weekly')),
 period_start TEXT NOT NULL, edited_at INTEGER NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 body TEXT NOT NULL, UNIQUE(kind,period_start)
) STRICT;
CREATE TABLE report_items (
 report_id TEXT NOT NULL REFERENCES reports(id), item_key TEXT NOT NULL,
 task_id TEXT REFERENCES tasks(id), occurred_on TEXT, snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 PRIMARY KEY(report_id,item_key)
) STRICT;
CREATE INDEX report_items_by_task ON report_items(task_id);
CREATE TABLE reviews (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('daily','project')),
 project_id TEXT REFERENCES projects(id), occurred_on TEXT NOT NULL, body_json TEXT NOT NULL CHECK(json_valid(body_json)),
 CHECK(kind<>'project' OR project_id IS NOT NULL)
) STRICT;
CREATE INDEX reviews_by_period ON reviews(kind,occurred_on);
CREATE TABLE attachments (
 id TEXT PRIMARY KEY NOT NULL, task_id TEXT NOT NULL REFERENCES tasks(id),
 name TEXT NOT NULL, mime TEXT NOT NULL, byte_length INTEGER NOT NULL CHECK(byte_length>=0),
 digest TEXT NOT NULL, storage_key TEXT NOT NULL
) STRICT;
CREATE INDEX attachments_by_task ON attachments(task_id);
CREATE TABLE automation_jobs (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, idempotency_key TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','running','succeeded','failed','cancelled')),
 attempt INTEGER NOT NULL DEFAULT 0 CHECK(attempt>=0), run_after INTEGER NOT NULL, lease_until INTEGER,
 last_error_code TEXT, UNIQUE(kind,idempotency_key),
 CHECK((state='running')=(lease_until IS NOT NULL))
) STRICT;
CREATE INDEX automation_jobs_due ON automation_jobs(state,run_after,id);
CREATE TABLE ai_runs (
 id TEXT PRIMARY KEY NOT NULL, job_id TEXT REFERENCES automation_jobs(id),
 provider_ref TEXT NOT NULL, model TEXT NOT NULL, state TEXT NOT NULL, started_at INTEGER NOT NULL,
 elapsed_ms INTEGER CHECK(elapsed_ms>=0), input_tokens INTEGER CHECK(input_tokens>=0), output_tokens INTEGER CHECK(output_tokens>=0)
) STRICT;
CREATE TABLE notifications (
 id TEXT PRIMARY KEY NOT NULL, channel TEXT NOT NULL, binding_ref TEXT NOT NULL, schedule_key TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','sent','unknown','failed','cancelled')),
 attempt INTEGER NOT NULL DEFAULT 0 CHECK(attempt>=0), attempted_at INTEGER, provider_receipt TEXT, failure_code TEXT,
 UNIQUE(channel,binding_ref,schedule_key)
) STRICT;
CREATE INDEX notifications_by_state ON notifications(state,attempted_at);
CREATE TABLE audit_logs (
 id TEXT PRIMARY KEY NOT NULL, operation TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
 occurred_at INTEGER NOT NULL, detail_json TEXT CHECK(detail_json IS NULL OR json_valid(detail_json))
) STRICT;
CREATE INDEX audit_logs_by_entity ON audit_logs(entity_type,entity_id,occurred_at);

-- Authoritative task, project and list records. Keep existing text identifiers.
CREATE TABLE projects (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)>0), name TEXT NOT NULL CHECK(length(trim(name))>0),
 status TEXT NOT NULL DEFAULT 'active', aliases_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(aliases_json) AND json_type(aliases_json)='array'),
 deleted_at INTEGER, legacy_json TEXT CHECK(legacy_json IS NULL OR json_valid(legacy_json))
) STRICT;
CREATE TABLE lists (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)>0), name TEXT NOT NULL CHECK(length(trim(name))>0),
 position INTEGER NOT NULL DEFAULT 0, archived_at INTEGER, deleted_at INTEGER,
 legacy_json TEXT CHECK(legacy_json IS NULL OR json_valid(legacy_json))
) STRICT;
-- The registry may contain IDs missing from the old browser export. Never prune it.
CREATE TABLE task_number_sequence (
 id INTEGER PRIMARY KEY CHECK(id=1), high_water INTEGER NOT NULL CHECK(high_water>=0)
) STRICT;
INSERT INTO task_number_sequence VALUES(1,0);
CREATE TABLE task_numbers (
 task_id TEXT PRIMARY KEY NOT NULL CHECK(length(task_id)>0),
 number INTEGER NOT NULL UNIQUE CHECK(number BETWEEN 1 AND 9007199254740991)
) STRICT;
CREATE TRIGGER task_number_advance AFTER INSERT ON task_numbers BEGIN
 UPDATE task_number_sequence SET high_water=max(high_water,NEW.number) WHERE id=1;
END;
CREATE TRIGGER task_number_immutable BEFORE UPDATE ON task_numbers BEGIN SELECT RAISE(ABORT,'task number is immutable'); END;
CREATE TRIGGER task_number_no_delete BEFORE DELETE ON task_numbers BEGIN SELECT RAISE(ABORT,'task number cannot be reused'); END;
CREATE TRIGGER task_number_sequence_monotone BEFORE UPDATE ON task_number_sequence WHEN NEW.id<>OLD.id OR NEW.high_water<OLD.high_water
BEGIN SELECT RAISE(ABORT,'task sequence cannot decrease'); END;
CREATE TRIGGER task_number_sequence_no_delete BEFORE DELETE ON task_number_sequence BEGIN SELECT RAISE(ABORT,'task sequence cannot be deleted'); END;

CREATE TABLE tasks (
 id TEXT PRIMARY KEY NOT NULL REFERENCES task_numbers(task_id),
 title TEXT NOT NULL CHECK(length(trim(title))>0), notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL CHECK(status IN ('todo','doing','waiting','done','closed')),
 list_id TEXT REFERENCES lists(id), project_id TEXT REFERENCES projects(id),
 priority TEXT NOT NULL DEFAULT '', start_date TEXT, start_time TEXT, due_date TEXT, due_time TEXT,
 completed_date TEXT, closed_at INTEGER, deleted_at INTEGER,
 created_at INTEGER NOT NULL CHECK(created_at>=0), updated_at INTEGER NOT NULL CHECK(updated_at>=created_at),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 legacy_json TEXT CHECK(legacy_json IS NULL OR json_valid(legacy_json)),
 CHECK(start_time IS NULL OR start_date IS NOT NULL), CHECK(due_time IS NULL OR due_date IS NOT NULL),
 CHECK((status='done')=(completed_date IS NOT NULL)), CHECK((status='closed')=(closed_at IS NOT NULL))
) STRICT;
CREATE INDEX tasks_project_status ON tasks(project_id,status,due_date) WHERE deleted_at IS NULL;
CREATE INDEX tasks_list_status ON tasks(list_id,status,due_date) WHERE deleted_at IS NULL;
CREATE INDEX tasks_due ON tasks(due_date,id) WHERE deleted_at IS NULL AND status IN ('todo','doing','waiting');
CREATE TABLE task_activities (
 id TEXT PRIMARY KEY NOT NULL, task_id TEXT NOT NULL REFERENCES tasks(id),
 kind TEXT NOT NULL, actor TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '',
 occurred_at INTEGER, recorded_at INTEGER NOT NULL
) STRICT;
CREATE INDEX task_activities_by_task ON task_activities(task_id,recorded_at,id);
CREATE TABLE task_sources (
 source_kind TEXT NOT NULL CHECK(source_kind IN ('web','weixin','dingtalk','feishu','hearing','harness','mcp','legacy')),
 source_scope TEXT NOT NULL CHECK(length(source_scope)>0), source_id TEXT NOT NULL CHECK(length(source_id)>0),
 item_key TEXT NOT NULL CHECK(length(item_key)>0), task_id TEXT NOT NULL REFERENCES tasks(id),
 receipt_json TEXT CHECK(receipt_json IS NULL OR json_valid(receipt_json)),
 PRIMARY KEY(source_kind,source_scope,source_id,item_key)
) STRICT;
CREATE INDEX task_sources_by_task ON task_sources(task_id);

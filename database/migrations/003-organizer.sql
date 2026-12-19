CREATE TABLE task_templates (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, fields_json TEXT NOT NULL CHECK(json_valid(fields_json)),
 revision INTEGER NOT NULL CHECK(revision>0), updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE idea_categories (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL COLLATE NOCASE UNIQUE, revision INTEGER NOT NULL CHECK(revision>0)
) STRICT;
INSERT INTO idea_categories VALUES
 ('idea','方案灵感',1),('need','客户需求',1),('case','技术案例',1),('trend','行业观察',1),('memo','备忘',1);
CREATE TABLE ideas (
 id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, category_id TEXT REFERENCES idea_categories(id) ON DELETE SET NULL,
 body TEXT NOT NULL, tags TEXT NOT NULL, url TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0), updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX ideas_category_recent ON ideas(category_id,updated_at,id);

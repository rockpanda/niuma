-- Shared task/calendar filter definitions. Keep original import audit immutable.
CREATE TABLE saved_filters (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(trim(id)) BETWEEN 1 AND 240),
 fields_json TEXT NOT NULL CHECK(json_valid(fields_json) AND json_type(fields_json)='object'),
 revision INTEGER NOT NULL CHECK(revision>0), updated_at INTEGER NOT NULL
) STRICT;
-- An existing v3 preview may already have the legacy filter backup. The original
-- snapshot stays in audit_logs even if an old duplicate or invalid row is skipped.
INSERT OR IGNORE INTO saved_filters(id,fields_json,revision,updated_at)
SELECT CASE WHEN item.type='object' THEN json_extract(item.value,'$.id') END,item.value,1,CAST(item.key AS INTEGER)
FROM audit_logs AS a, json_each(a.detail_json,'$.customFilters') AS item
WHERE a.id='migration:browser-extras' AND a.operation='import'
 AND json_type(a.detail_json,'$.customFilters')='array' AND item.type='object'
 AND CASE WHEN item.type='object' THEN json_type(item.value,'$.id')='text' AND json_type(item.value,'$.name')='text' ELSE 0 END;

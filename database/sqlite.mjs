import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const readMigration = (id, name) => Object.freeze({
  id, name, sql: readFileSync(new URL('./migrations/' + name + '.sql', import.meta.url), 'utf8')
});
export const migrations = Object.freeze([
  readMigration(1, '001-task-core'),
  readMigration(2, '002-workflow-records'),
  readMigration(3, '003-organizer'),
  readMigration(4, '004-saved-filters'),
  readMigration(5, '005-notification-settings'),
  readMigration(6, '006-report-candidates'),
  readMigration(7, '007-report-body-history'),
  readMigration(8, '008-report-delivery-settings')
]);
const digest = text => createHash('sha256').update(text, 'utf8').digest('hex');
const ledgerSql = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, checksum TEXT NOT NULL, applied_at INTEGER NOT NULL
) STRICT`;
const appId = 0x4e49554d; // NIUM. Do not open unknown or newer databases as writable workspaces.

const active = new WeakMap();

// Only nested calls in a transaction owned by this helper use a savepoint.
export function inTransaction(db, fn) {
  if (typeof fn !== 'function' || fn.constructor?.name === 'AsyncFunction') throw new TypeError('SQLite transaction callback must be synchronous');
  const outer = active.get(db);
  const name = outer ? 'niuma_nested_' + (++outer.sequence) : null;
  db.exec(name ? 'SAVEPOINT '+name : 'BEGIN IMMEDIATE');
  if (!outer) active.set(db,{sequence:0});
  try {
    const result = fn(db);
    if (typeof result?.then === 'function') throw new TypeError('SQLite transaction callback must be synchronous');
    db.exec(name ? 'RELEASE '+name : 'COMMIT');
    return result;
  } catch (error) {
    try { db.exec(name ? 'ROLLBACK TO '+name+'; RELEASE '+name : 'ROLLBACK'); } catch {}
    throw error;
  } finally {
    if (!outer) active.delete(db);
  }
}

export function applyMigrations(db, plan = migrations) {
  if (!plan.every((m,i) => m.id === i + 1 && typeof m.name === 'string' && typeof m.sql === 'string') ||
      new Set(plan.map(m => m.name)).size !== plan.length) throw new Error('Invalid migration order');
  if (db.prepare('PRAGMA foreign_keys').get().foreign_keys !== 1) throw new Error('Foreign keys must be enabled');
  // One immediate transaction serializes upgrades and rolls the whole attempt back on failure.
  return inTransaction(db, () => {
    const currentApp = db.prepare('PRAGMA application_id').get().application_id;
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (currentApp !== appId) {
      const populated = db.prepare("SELECT 1 FROM sqlite_schema WHERE substr(name,1,7)<>'sqlite_' LIMIT 1").get();
      if (currentApp || version || populated) throw new Error('Not a Niuma SQLite database');
      db.exec('PRAGMA application_id=' + appId);
    }
    if (version > plan.length) throw new Error('Database schema is newer than this build');
    if (version && !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='schema_migrations'").get()) {
      throw new Error('Missing migration ledger');
    }
    db.exec(ledgerSql);
    const present = db.prepare('SELECT id,name,checksum FROM schema_migrations ORDER BY id').all();
    if (present.length !== version) throw new Error('Migration ledger disagrees with schema version');
    for (const [i,row] of present.entries()) {
      const expected=plan[i];
      if (!expected || row.id !== expected.id || row.name !== expected.name || row.checksum !== digest(expected.sql)) {
        throw new Error('Applied migration does not match this build: ' + row.id);
      }
    }
    const insert=db.prepare('INSERT INTO schema_migrations (id,name,checksum,applied_at) VALUES(?,?,?,?)');
    const applied=[];
    for (const entry of plan.slice(version)) {
      db.exec(entry.sql);
      insert.run(entry.id,entry.name,digest(entry.sql),Date.now());
      applied.push(entry.id);
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Unresolved foreign key after migration');
    if (applied.length) db.exec('PRAGMA user_version=' + plan.length);
    return { version:plan.length, applied };
  });
}

// Read-only verification for isolated previews and older recovery snapshots.
// An opened workspace must match every applied migration, including checksums.
export function verifyMigrationHistory(db,{minimum=1}={}) {
  const application=db.prepare('PRAGMA application_id').get().application_id;
  const version=db.prepare('PRAGMA user_version').get().user_version;
  if(application!==appId||version<minimum||version>migrations.length)throw Error('Invalid database schema');
  const ledger=db.prepare('SELECT id,name,checksum FROM schema_migrations ORDER BY id').all();
  if(ledger.length!==version||ledger.some((row,i)=>row.id!==migrations[i].id||row.name!==migrations[i].name||row.checksum!==digest(migrations[i].sql))) {
    throw Error('Database schema migration ledger mismatch');
  }
  return version;
}

export function openDatabase(path) {
  if (typeof path !== 'string' || !path) throw new TypeError('A SQLite path is required');
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA busy_timeout=3000');
    applyMigrations(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

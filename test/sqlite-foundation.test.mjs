import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

let Driver, api;
try {
  ({ DatabaseSync:Driver } = await import('node:sqlite'));
  api = await import('../database/sqlite.mjs');
} catch (error) {
  if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE' || !error.message.includes('node:sqlite')) throw error;
  if (Number(process.versions.node.split('.')[0]) >= 24) throw error;
}

const gate = { skip:!Driver && 'SQLite development requires Node 24+; legacy runtime is not hooked up' };
const temp = t => {
  const dir=mkdtempSync(join(tmpdir(),'niuma-d02-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return join(dir,'local.sqlite');
};
const raw = path => {
  const db=new Driver(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON');
  return db;
};
const value=(db,sql)=>Object.values(db.prepare(sql).get())[0];
function task(db,id,number) {
  db.prepare('INSERT INTO task_numbers VALUES(?,?)').run(id,number);
  db.prepare("INSERT INTO tasks(id,title,status,created_at,updated_at) VALUES(?,?,'todo',1,1)").run(id,'示例任务');
}

test('SQLite 空库初始化、重开和重跑均保持同一迁移记录',gate,t=>{
  const path=temp(t);
  const db=api.openDatabase(path);
  assert.equal(value(db,'PRAGMA user_version'),8);
  const ledger=db.prepare('SELECT * FROM schema_migrations ORDER BY id').all();
  assert.equal(ledger.length,8);
  assert.equal(value(db,"SELECT count(*) FROM sqlite_schema WHERE name='tasks'"),1);
  assert.deepEqual(api.applyMigrations(db),{version:8,applied:[]});
  db.close();
  const next=api.openDatabase(path);
  try { assert.deepEqual(next.prepare('SELECT * FROM schema_migrations ORDER BY id').all(),ledger); }
  finally { next.close(); }
});

test('旧版升级失败回滚全部本轮迁移；修正后可继续升级',gate,t=>{
  const db=raw(temp(t));
  t.after(()=>db.close());
  const [first,second]=api.migrations;
  assert.deepEqual(api.applyMigrations(db,[first]),{version:1,applied:[1]});
  task(db,'legacy-a',7);
  const third={id:3,name:'003-broken',sql:'CREATE TABLE partial (id INTEGER); INSERT INTO missing VALUES(1)'};
  assert.throws(()=>api.applyMigrations(db,[first,second,third]),/no such table/);
  assert.equal(value(db,'PRAGMA user_version'),1);
  assert.equal(value(db,'SELECT count(*) FROM schema_migrations'),1);
  assert.equal(value(db,"SELECT count(*) FROM sqlite_schema WHERE name IN ('messages','partial')"),0);
  assert.deepEqual(api.applyMigrations(db),{version:8,applied:[2,3,4,5,6,7,8]});
  assert.equal(value(db,"SELECT number FROM task_numbers WHERE task_id='legacy-a'"),7);
  assert.equal(value(db,"SELECT count(*) FROM tasks WHERE id='legacy-a'"),1);
});

test('拒绝打开其他应用、更高 schema 或变动的历史迁移',gate,t=>{
  const foreign=raw(temp(t));
  t.after(()=>foreign.close());
  foreign.exec('CREATE TABLE elses_data (id INTEGER)');
  assert.throws(()=>api.applyMigrations(foreign),/Not a Niuma/);
  assert.equal(value(foreign,'PRAGMA application_id'),0);
  const db=api.openDatabase(temp(t));
  t.after(()=>db.close());
  assert.throws(()=>api.applyMigrations(db,api.migrations.slice(0,1)),/newer/);
  const [first,...rest]=api.migrations;
  assert.throws(()=>api.applyMigrations(db,[{...first,sql:first.sql+'\n-- changed'},...rest]),/does not match/);
  assert.equal(value(db,'PRAGMA user_version'),8);
});

test('编号保留已删除映射，不可重排或复用；来源同条多事项但禁止重复',gate,t=>{
  const db=api.openDatabase(temp(t));
  t.after(()=>db.close());
  db.exec("INSERT INTO task_numbers VALUES('legacy-missing',42); UPDATE task_number_sequence SET high_water=50");
  task(db,'a',51);
  task(db,'b',52);
  db.exec("UPDATE tasks SET deleted_at=4 WHERE id='a'");
  assert.equal(value(db,'SELECT high_water FROM task_number_sequence'),52);
  assert.throws(()=>db.exec("DELETE FROM task_numbers WHERE task_id='legacy-missing'"),/cannot be reused/);
  assert.throws(()=>db.exec("INSERT OR REPLACE INTO task_numbers VALUES('stolen',42)"),/cannot be reused/);
  assert.throws(()=>db.exec("UPDATE task_numbers SET number=99 WHERE task_id='a'"),/immutable/);
  assert.throws(()=>db.exec('UPDATE task_number_sequence SET high_water=3'),/cannot decrease/);
  const insert=db.prepare("INSERT INTO task_sources VALUES('weixin',?, 'message-1', ?, ?, NULL)");
  insert.run('device-a','part-1','a');
  insert.run('device-a','part-2','b');
  insert.run('device-b','part-1','b');
  assert.throws(()=>insert.run('device-a','part-1','b'),/UNIQUE/);
  assert.throws(()=>insert.run('device-a','part-3','unknown'),/FOREIGN KEY/);
});

test('项目和清单独立；完成、关闭及失败事务不会留下半条记录',gate,t=>{
  const db=api.openDatabase(temp(t));
  t.after(()=>db.close());
  task(db,'a',1);
  assert.throws(()=>db.exec("UPDATE tasks SET project_id='missing' WHERE id='a'"),/FOREIGN KEY/);
  db.exec("INSERT INTO projects(id,name) VALUES('p','示例项目'); UPDATE tasks SET project_id='p' WHERE id='a'");
  assert.equal(value(db,"SELECT list_id FROM tasks WHERE id='a'"),null);
  assert.throws(()=>db.exec("UPDATE tasks SET status='done' WHERE id='a'"),/CHECK/);
  db.exec("UPDATE tasks SET status='closed',closed_at=3 WHERE id='a'");
  assert.equal(value(db,"SELECT completed_date FROM tasks WHERE id='a'"),null);
  db.exec("UPDATE tasks SET status='done',closed_at=NULL,completed_date='2026-12-18' WHERE id='a'");
  assert.throws(()=>api.inTransaction(db,()=>{
    task(db,'b',2);
    db.exec("INSERT INTO task_activities(id,task_id,kind,recorded_at) VALUES('log','b','created',7)");
    db.exec("INSERT INTO task_sources VALUES('web','device','new','part','invalid',NULL)");
  }),/FOREIGN KEY/);
  assert.equal(value(db,"SELECT count(*) FROM task_numbers WHERE task_id='b'"),0);
  assert.equal(value(db,"SELECT count(*) FROM task_activities WHERE id='log'"),0);
  assert.equal(value(db,'SELECT high_water FROM task_number_sequence'),1);
  assert.throws(()=>api.inTransaction(db,async()=>{}),/synchronous/);
});

test('持久化作业和通知用业务键去重；消息删除回执保留但不留正文',gate,t=>{
  const db=api.openDatabase(temp(t));
  t.after(()=>db.close());
  db.exec("INSERT INTO automation_jobs(id,kind,idempotency_key,state,run_after) VALUES('A','intake','k','queued',0)");
  assert.throws(()=>db.exec("INSERT INTO automation_jobs(id,kind,idempotency_key,state,run_after) VALUES('B','intake','k','queued',0)"),/UNIQUE/);
  assert.throws(()=>db.exec("UPDATE automation_jobs SET state='running' WHERE id='A'"),/CHECK/);
  db.exec("INSERT INTO notifications(id,channel,binding_ref,schedule_key,state) VALUES('A','weixin','self','daily:2026-12-19','unknown')");
  assert.throws(()=>db.exec("INSERT INTO notifications(id,channel,binding_ref,schedule_key,state) VALUES('B','weixin','self','daily:2026-12-19','queued')"),/UNIQUE/);
  db.exec("INSERT INTO messages VALUES('m','weixin','self','msg1',0,'合成消息','review',NULL)");
  assert.throws(()=>db.exec("UPDATE messages SET deleted_at=1 WHERE id='m'"),/CHECK/);
  db.exec("UPDATE messages SET deleted_at=1,body=NULL WHERE id='m'");
  assert.equal(value(db,"SELECT source_id FROM messages WHERE id='m'"),'msg1');
});

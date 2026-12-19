import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let dbApi, service;
try {
  dbApi=await import('../database/sqlite.mjs');
  service=await import('../database/report-service.mjs');
} catch(err) {
  if(err.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||!err.message.includes('node:sqlite')||+process.versions.node.split('.')[0]>=24) throw err;
}
const gate={skip:!service&&'requires Node SQLite'};
const ms=iso=>Date.parse(iso);
function setup(t) {
  const temp=mkdtempSync(join(tmpdir(),'niuma-reports-'));
  const db=dbApi.openDatabase(join(temp,'db.sqlite'));
  let counter=0;
  const api=service.createReportService(db,{clock:()=>ms('2026-12-18T16:30:00Z'),id:()=>String(++counter)});
  t.after(()=>{db.close();rmSync(temp,{recursive:true,force:true});});
  db.exec("INSERT INTO projects(id,name) VALUES('p','示例项目'); INSERT INTO lists(id,name) VALUES('l','示例清单')");
  return {db,api};
}
function insertTask(db,id,n,{status='todo',created=ms('2026-12-01T00:00Z'),completed=null,closed=null,due=null,deleted=null}={}) {
  db.prepare('INSERT INTO task_numbers VALUES(?,?)').run(id,n);
  db.prepare(`INSERT INTO tasks(id,title,status,list_id,project_id,created_at,updated_at,completed_date,closed_at,due_date,deleted_at)
    VALUES(?,?,?,'l','p',?,?,?,?,?,?)`).run(id,id,status,created,created,completed,closed,due,deleted);
}
test('资料按照北京时区、实际完成日及历史活动统计，不把关闭算成完成',gate,t=>{
  const {db,api}=setup(t);
  insertTask(db,'done',1,{status:'done',completed:'2026-12-18'});
  insertTask(db,'closed',2,{status:'closed',closed:ms('2026-12-17T16:30:00Z')});
  insertTask(db,'future',3,{due:'2026-12-26'});
  insertTask(db,'history',4,{status:'doing'});
  insertTask(db,'deleted',5,{due:'2026-12-18',deleted:1});
  insertTask(db,'family',6,{due:'2026-12-18'});
  db.exec("INSERT INTO lists(id,name) VALUES('family','家庭事务'); UPDATE tasks SET list_id='family' WHERE id='family'");
  db.prepare(`INSERT INTO task_activities(id,task_id,kind,detail,occurred_at,recorded_at)
    VALUES('a','history','progress','历史进展',?,?)`).run(ms('2026-12-17T16:15:00Z'),ms('2026-12-21T00:00Z'));
  db.exec("INSERT INTO task_sources VALUES('hearing','local','meeting-1','part-1','history',NULL)");
  const {items}=api.getMaterials('daily','2026-12-18');
  assert.deepEqual(items.map(i=>i.taskId),['done','closed','history']);
  assert.deepEqual(items.map(i=>i.completedInPeriod),[true,false,false]);
  assert.equal(items[1].closedInPeriod,true);
  assert.equal(items[2].occurredOn,'2026-12-18');
  assert.equal(items[2].activities[0].detail,'历史进展');
  assert.equal(items[2].projectName,'示例项目');
  assert.equal(items[2].listName,'示例清单');
  assert.equal(items[2].sources[0].id,'meeting-1');
  assert.deepEqual(api.getMaterials('day','2026-12-21').items,[]);
  assert.deepEqual(api.getMaterials('daily').items,[]);
  const week=api.getMaterials('weekly','2026-12-20');
  assert.equal(week.periodStart,'2026-12-14'); assert.equal(week.periodEnd,'2026-12-20');
  assert.equal(week.items.length,3);
});
test('历史草稿独立、素材只在明确提交时更新，编辑冲突或非法素材不会改正文',gate,t=>{
  const {db,api}=setup(t);
  insertTask(db,'t1',1);
  const row=api.saveReport({kind:'weekly',day:'2026-12-16',body:'手写正文',expectedRevision:0,items:[
    {itemKey:'task:t1',taskId:'t1',occurredOn:'2026-12-16',snapshot:{title:'既有素材'}}]});
  assert.equal(row.revision,1);
  assert.equal(api.getReport('week','2026-12-20').body,'手写正文');
  assert.equal(api.getReport('weekly','2026-12-21'),null);
  const edit=api.saveReport({kind:'week',day:'2026-12-18',body:'人工改稿',expectedRevision:1});
  assert.equal(edit.items[0].snapshot.title,'既有素材');
  assert.throws(()=>api.saveReport({kind:'weekly',day:'2026-12-18',body:'冲突',expectedRevision:1}),e=>e.status===409);
  assert.throws(()=>api.saveReport({kind:'weekly',day:'2026-12-18',body:'不保存',expectedRevision:2,items:[
    {itemKey:'bad',taskId:'missing'}]}),e=>e.status===400);
  assert.equal(api.getReport('weekly','2026-12-18').body,'人工改稿');
  assert.equal(api.getReport('weekly','2026-12-18').items.length,1);
  assert.deepEqual(api.listReports().map(r=>r.periodStart),['2026-12-14']);
  assert.throws(()=>api.getReport('daily','2026-02-30'),e=>e.status===400);
  assert.equal(api.saveReport({kind:'daily',body:'今天',expectedRevision:0}).periodStart,'2026-12-19');
});
test('项目复盘及每日复盘可以按历史日期和项目查阅',gate,t=>{
  const {api}=setup(t);
  const p=api.saveReview({kind:'project',projectId:'p',occurredOn:'2026-12-15',body:{summary:'项目复盘'}});
  api.saveReview({kind:'daily',occurredOn:'2026-12-17',body:'每日复盘'});
  api.saveReview({id:p.id,kind:'project',projectId:'p',occurredOn:'2026-12-16',body:{summary:'修订'}});
  assert.equal(api.listReviews({projectId:'p',from:'2026-12-16',to:'2026-12-16'})[0].body.summary,'修订');
  assert.equal(api.listReviews({projectId:'p'})[0].projectName,'示例项目');
  assert.equal(api.listReviews({kind:'daily'})[0].body,'每日复盘');
  assert.throws(()=>api.saveReview({id:p.id,kind:'daily',occurredOn:'2026-12-16',body:'变化'}),e=>e.status===409);
  assert.throws(()=>api.saveReview({kind:'project',occurredOn:'2026-12-16',body:'未关联'}),e=>e.status===400);
});

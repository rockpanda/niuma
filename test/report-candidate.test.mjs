import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createCatalogService} from '../database/catalog-service.mjs';
import {createReportService} from '../database/report-service.mjs';
import {createJobService} from '../database/job-service.mjs';
import {createReportCandidateWorker} from '../database/report-candidate-worker.mjs';

const day='2026-12-20';
function setup(t) {
  const db=openDatabase(':memory:');t.after(()=>db.close());
  let now=Date.parse('2026-12-20T21:55:00+08:00');
  const clock=()=>now;
  const tasks=createTaskService(db,{clock}),catalog=createCatalogService(db,{clock}),reports=createReportService(db,{clock});
  const start=opts=>createReportCandidateWorker(db,{clock,...opts});
  const list=catalog.createList({name:'个人事务'});
  tasks.create({title:'个人家宴',listId:list.id});
  const project=catalog.createProject({name:'演示项目'});
  const task=tasks.create({title:'检查部署',projectId:project.id,notes:'PRIVATE_DESCRIPTION_SHOULD_NOT_LEAVE'});
  tasks.recordProgress(task.id,'已完成启动检查',{expectedRevision:task.revision});
  return {db,start,task,tasks,reports,clock,move:ms=>{now+=ms;}};
}
test('周报候选只取已核素材，周内去重，明确采纳才写稿且不发送',async t=>{
  const f=setup(t);
  let calls=0;
  const worker=f.start({polish:async frame=>{
    calls++;assert.equal(frame.items.length,1);
    assert.equal(frame.items[0].status,'进行中');
    assert.equal(frame.items[0].project,'演示项目');
    assert.match(JSON.stringify(frame),/已完成启动检查/);
    assert.doesNotMatch(JSON.stringify(frame),/个人家宴|PRIVATE_DESCRIPTION_SHOULD_NOT_LEAVE/);
    return {state:'ok',body:'本周完成启动检查，部署仍在进行中。'};
  }});
  assert.deepEqual(worker.inspect({kind:'weekly',day}),{state:'idle',candidate:null});
  assert.equal(worker.inspect({kind:'daily',day:'2026-12-01'}).state,'empty');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM automation_jobs').get().n,0);
  const {candidate}=await worker.generate({kind:'weekly',day});
  assert.equal(worker.inspect({kind:'weekly',day}).candidate.id,candidate.id);
  assert.equal(candidate.periodStart,'2026-12-14');assert.equal(calls,1);
  assert.equal((await worker.generate({kind:'weekly',day:'2026-12-19'})).candidate.id,candidate.id);
  assert.equal(calls,1);
  assert.equal(f.reports.getReport('weekly',day),null);
  assert.equal(worker.decide({id:candidate.id,action:'adopt',expectedRevision:0}).state,'adopted');
  assert.equal(f.reports.getReport('weekly',day).body,candidate.body);
  assert.equal(worker.inspect({kind:'weekly',day}).state,'adopted');
  assert.throws(()=>worker.decide({id:candidate.id,action:'adopt',expectedRevision:1}),{status:409});
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,0);
});
test('保留人工稿及最新素材，过期候选只能手工参考或丢弃',async t=>{
  const f=setup(t),worker=f.start();
  f.reports.saveReport({kind:'daily',day,body:'人工保留',expectedRevision:0});
  const draft=(await worker.generate({kind:'daily',day})).candidate;
  assert.throws(()=>worker.decide({id:draft.id,action:'adopt',expectedRevision:1}),{status:409});
  f.tasks.create({title:'新素材'});
  assert.equal(worker.read({kind:'daily',day}).stale,true);
  assert.throws(()=>worker.decide({id:draft.id,action:'adopt',expectedRevision:1}),{status:409});
  assert.equal(f.reports.getReport('daily',day).body,'人工保留');
  assert.equal(worker.decide({id:draft.id,action:'discard'}).state,'discarded');
});
test('已租用时不重复调用；超时、进程掉线不重试；明确拒绝至多重试一次',async t=>{
  const f=setup(t);
  let calls=0;
  const worker=f.start({timeoutMs:20,polish:()=>{calls++;return new Promise(()=>{});}});
  const pending=worker.generate({kind:'daily',day});
  assert.equal((await worker.generate({kind:'daily',day})).state,'running');
  assert.equal((await pending).state,'failed');
  assert.equal(worker.inspect({kind:'daily',day}).errorCode,'GENERATION_UNCONFIRMED');
  assert.equal((await worker.generate({kind:'daily',day})).state,'failed');
  const jobs=createJobService(f.db,{clock:f.clock});
  jobs.enqueue({kind:'report-candidate',key:'weekly:2026-12-14'});
  jobs.claim({kind:'report-candidate',key:'weekly:2026-12-14'});
  f.move(60001);
  assert.equal((await worker.generate({kind:'weekly',day})).state,'cancelled');assert.equal(calls,1);
  f.tasks.create({title:'次日计划',dueDate:'2026-12-21'});
  const failWorker=f.start({polish:async()=>{calls++;return {state:'retryable'};}});
  const action={kind:'daily',day:'2026-12-21'};
  assert.equal((await failWorker.generate(action)).state,'queued');
  assert.equal((await failWorker.generate(action)).state,'queued');
  f.move(30001);
  assert.equal((await failWorker.generate(action)).state,'failed');
  assert.equal(calls,3);
});

test('模拟工作台需本机授权才允许生成候选，普通接口无此能力',async t=>{
  const {createPreviewServer}=await import('../database/preview-server.mjs');
  const {once}=await import('node:events');
  const {fileURLToPath}=await import('node:url');
  const f=setup(t);
  const directory=fileURLToPath(new URL('../dist/',import.meta.url));
  for(const enabled of [false,true]) {
    const key='isolated-report-auth-test';
    const server=createPreviewServer({db:f.db,key,clock:f.clock,workbenchDirectory:directory,notificationSimulation:enabled});
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    const path='/api/reports/candidate';
    try{
      const post=(route,body,cookie)=>fetch(origin+route,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
      assert.equal((await post(path,{action:'generate',kind:'daily',day})).status,401);
      const login=await post('/api/session',{key});
      const cookie=login.headers.get('set-cookie').split(';')[0];
      const snapshot=await (await fetch(origin+'/api/workspace?kind=daily&day='+day,{headers:{cookie}})).json();
      assert.equal(Object.hasOwn(snapshot.report,'candidateStatus'),enabled);
      if(enabled)assert.equal(snapshot.report.candidateStatus.state,'idle');
      const generated=await post(path,{action:'generate',kind:'daily',day},cookie);
      assert.equal(generated.status,enabled?200:404);
      if(!enabled) continue;
      const row=(await generated.json()).candidate;
      assert.match(row.body,/演示项目/);
      const reread=await fetch(origin+path+'?kind=daily&day='+day,{headers:{cookie}});
      assert.equal((await reread.json()).candidate.id,row.id);
      assert.equal(f.reports.getReport('daily',day),null);
      const adopted=await post(path,{action:'adopt',id:row.id,expectedRevision:0},cookie);
      assert.equal(adopted.status,200);
      const result=await adopted.json();
      assert.equal(result.report.body,row.body);assert.equal(result.report.revision,1);
      assert.equal(result.state,'adopted');
      assert.equal(f.reports.getReport('daily',day).body,row.body);
    }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
  }
});

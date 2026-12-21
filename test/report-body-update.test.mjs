import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createReportService} from '../database/report-service.mjs';
import {createReportBodyUpdate} from '../database/report-body-update.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';

const day='2026-12-20';
const clock=()=>Date.parse(day+'T22:00:00+08:00');
function setup(t) {
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const reports=createReportService(db,{clock}),tasks=createTaskService(db,{clock});
  const update=createReportBodyUpdate(db,reports);
  return {db,reports,tasks,update};
}
test('报告明确更新、保留前后人工文字、跨服务实例撤销、拒绝旧版本',t=>{
  const {db,reports,tasks,update}=setup(t);
  const task=tasks.create({title:'核对合成客户任务'});
  const args={kind:'weekly',day};
  const initial=reports.saveReport({...args,body:' 人工主文\n保留空行\n',expectedRevision:0});
  const first=update.update({...args,action:'refresh',expectedRevision:initial.revision});
  assert.ok(first.report.body.startsWith(initial.body+'\n\n'));
  assert.match(first.report.body,/#1 核对合成客户任务/);
  assert.equal(first.canUndo,true);
  assert.equal(update.update({...args,action:'refresh',expectedRevision:first.report.revision}).state,'unchanged');
  const manual=reports.saveReport({...args,body:first.report.body+'\n\n人工补充',expectedRevision:first.report.revision});
  assert.throws(()=>update.update({...args,action:'undo',expectedRevision:first.report.revision}),{status:409});
  assert.throws(()=>update.update({...args,action:'undo',expectedRevision:manual.revision}),{status:409});
  tasks.recordProgress(task.id,'已核对启动日志',{expectedRevision:task.revision});
  const second=update.update({...args,action:'refresh',expectedRevision:manual.revision});
  assert.match(second.report.body,/已核对启动日志/);
  assert.equal(second.report.body.split('【本期工作汇总】').length,2);
  assert.ok(second.report.body.endsWith('\n\n人工补充'));
  const resumed=createReportBodyUpdate(db,createReportService(db,{clock}));
  assert.equal(resumed.canUndo(second.report),true);
  const undone=resumed.update({...args,action:'undo',expectedRevision:second.report.revision});
  assert.equal(undone.report.body,manual.body);
  assert.equal(undone.canUndo,false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,0);
});

test('用户编辑了自动区块时拒绝覆盖，空期间不创建草稿',t=>{
  const {reports,update,tasks}=setup(t);
  const args={kind:'daily',day,action:'refresh',expectedRevision:0};
  assert.equal(update.update(args).state,'empty');
  assert.equal(reports.getReport('daily',day),null);
  tasks.create({title:'合成工作'});
  const first=update.update(args);
  const edited=reports.saveReport({...args,body:first.report.body.replace('合成工作','手工修改了汇总区'),expectedRevision:first.report.revision});
  assert.throws(()=>update.update({...args,expectedRevision:edited.revision}),{status:422});
  assert.equal(reports.getReport('daily',day).body,edited.body);
});
for(const formal of [true,false]) {
test((formal?'原 SQLite 工作台':'独立 Router 工作台')+'授权 API 更新及撤销，workspace 读回可撤销状态',async t=>{
  const {reports,db,tasks}=setup(t);
  tasks.create({title:'合成兼容检查'});
  const key='isolated-draft-regression';
  const server=createPreviewServer({db,key,clock,...(formal?{workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url))}:{})});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const origin='http://127.0.0.1:'+server.address().port;
  const post=(route,body,cookie)=>fetch(origin+route,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const route='/api/reports/body-update';
  const args={kind:'daily',day,action:'refresh',expectedRevision:0};
  assert.equal((await post(route,args)).status,401);
  const login=await post('/api/session',{key}),cookie=login.headers.get('set-cookie').split(';')[0];
  const updated=await (await post(route,args,cookie)).json();
  assert.equal(updated.state,'updated');
  assert.match(updated.report.body,/合成兼容检查/);
  const read=await fetch(origin+'/api/workspace?kind=daily&day='+day,{headers:{cookie}});
  const snapshot=await read.json();assert.equal(snapshot.report.canUndo,true);assert.equal(snapshot.report.manualAi,false);
  assert.equal((await post('/api/reports/manual-ai',{...args,action:'prepare'},cookie)).status,404);
  const undone=await (await post(route,{...args,action:'undo',expectedRevision:updated.report.revision},cookie)).json();
  assert.equal(undone.state,'undone');assert.equal(reports.getReport('daily',day).body,'');
});

}

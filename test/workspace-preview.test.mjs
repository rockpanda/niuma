import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createImIntake} from '../im-intake.mjs';
let runtime;
try {
 await import('node:sqlite');
 runtime=await Promise.all([import('../database/sqlite.mjs'),import('../database/preview-server.mjs'),import('../database/workspace-adapters.mjs'),import('../database/task-service.mjs'),import('../database/report-service.mjs')]);
} catch(e) {if(e.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||Number(process.versions.node.split('.')[0])>=24) throw e;}
const gate={skip:!runtime&&'Preview requires Node 24+'};
const secret='isolated-synthetic-key-not-live';
const now=()=>Date.parse('2026-12-19T18:00:00+08:00');

test('真实 HTTP 预览：登录、来源隔离、版本冲突和工作报告',gate,async t=>{
 const [{openDatabase},{createPreviewServer}]=runtime;
 const db=openDatabase(':memory:');
 const server=createPreviewServer({db,key:secret,clock:now});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
 const read=async(path,options)=>fetch(origin+path,options);
 const post=async(path,data,cookie,options={})=>read(path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{}),...options},body:JSON.stringify(data)});
 assert.equal((await read('/')).status,200);
 assert.equal((await read('/api/workspace')).status,401);
 assert.equal((await post('/api/session',{key:secret},null,{origin:'https://outside.invalid'})).status,403);
 const login=await post('/api/session',{key:secret});
 assert.equal(login.status,200);
 assert.match(login.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await read('/api/workspace',{headers:{cookie,'x-forwarded-host':'outside.invalid'}})).status,403);
 assert.equal((await post('/api/im/weixin/send',{text:'不会发送'},cookie)).status,404);
 const project=(await (await post('/api/projects/create',{name:'示例项目'},cookie)).json()).project;
 const list=(await (await post('/api/lists/create',{name:'客户项目测试'},cookie)).json()).list;
 const response=await post('/api/tasks/create',{title:'提交示例方案',projectId:project.id,listId:list.id,dueDate:'2026-12-21'},cookie);
 assert.equal(response.status,201);
 const {task}=await response.json();
 const result=await post('/api/tasks/progress',{id:task.id,text:'完成第一轮核对',expectedRevision:task.revision},cookie);
 assert.equal(result.status,200);
 const progressed=(await result.json()).task;
 assert.equal(progressed.status,'doing');
 assert.equal((await post('/api/tasks/update',{id:task.id,patch:{title:'旧页面改名'},expectedRevision:task.revision},cookie)).status,409);
 const done=(await (await post('/api/tasks/transition',{id:task.id,action:'complete',result:'示例验收材料齐全',expectedRevision:progressed.revision},cookie)).json()).task;
 assert.equal(done.completedDate,'2026-12-19');
 const written=await post('/api/reports/save',{kind:'weekly',day:'2026-12-19',body:'人工正文',expectedRevision:0},cookie);
 assert.equal(written.status,200);
 assert.equal((await post('/api/reports/save',{kind:'weekly',day:'2026-12-19',body:'旧页面改稿',expectedRevision:0},cookie)).status,409);
 const view=await (await read('/api/workspace?kind=weekly&day=2026-12-19',{headers:{cookie}})).json();
 assert.equal(view.report.draft.body,'人工正文');
 assert.equal(view.report.materials.items[0].number,task.number);
 assert.equal(view.tasks[0].status,'done');
 // Routed preview must carry archived catalog metadata too, so it can keep
 // completion history without showing archived tasks in active lists.
 const {createCatalogService}=await import('../database/catalog-service.mjs');
 createCatalogService(db,{clock:now}).archiveList(list.id);
 const archived=await (await read('/api/workspace',{headers:{cookie}})).json();
 assert.ok(archived.lists.find(row=>row.id===list.id)?.archivedAt);
 assert.equal(archived.tasks.find(row=>row.id===task.id)?.status,'done');
});

test('Vue 预览仅提供构建资源，沿用本机授权和业务 API',gate,async t=>{
 const [{openDatabase},{createPreviewServer}]=runtime;
 const directory=mkdtempSync(join(tmpdir(),'niuma-vue-assets-'));
 const db=openDatabase(':memory:');
 mkdirSync(join(directory,'assets'));
 writeFileSync(join(directory,'index.html'),'<script type="module" src="/assets/index-test.js"></script>');
 writeFileSync(join(directory,'assets','index-test.js'),'console.log("synthetic");');
 writeFileSync(join(directory,'assets','index-test.css'),'body{}');
 writeFileSync(join(directory,'assets','private.json'),'{}');
 writeFileSync(join(directory,'private.json'),'{}');
 const server=createPreviewServer({db,key:secret,frontendDirectory:directory});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();rmSync(directory,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const read=path=>fetch(origin+path);
 const index=await read('/');
 assert.equal(index.status,200);
 assert.match(index.headers.get('content-security-policy'),/script-src 'self'/);
 assert.match(await index.text(),/index-test.js/);
 const script=await read('/assets/index-test.js');
 assert.equal(script.status,200);
 assert.match(script.headers.get('content-type'),/^text\/javascript/);
 assert.match((await read('/assets/index-test.css')).headers.get('content-type'),/^text\/css/);
 for(const path of ['/assets/private.json','/private.json','/assets/%2e%2e/private.json','/app.js','/api/workspace']) {
  assert.equal((await read(path)).status,401);
 }
 const login=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key:secret})});
 assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await fetch(origin+'/api/workspace',{headers:{cookie}})).status,200);
 const create=(status)=>fetch(origin+'/api/tasks/create',{method:'POST',headers:{origin,'content-type':'application/json',cookie},body:JSON.stringify({title:'看板快速新建测试',milestone:true,status})});
 for (const status of ['todo','doing','waiting']) {
   const created=await create(status);
   assert.equal(created.status,201);
   const {task}=await created.json();
   assert.equal(task.status,status);
   assert.equal(task.milestone,true);
 }
 for (const status of ['done','closed','bad']) assert.equal((await create(status)).status,400);
 assert.equal((await fetch(origin+'/assets/private.json',{headers:{cookie}})).status,404);
});

test('同一库承接微信接收器、钉钉已验证草稿、听记和 Harness/MCP；重放只留一份',gate,t=>{
 const [{openDatabase},,{createWorkspaceAdapters},{createTaskService},{createReportService}]=runtime;
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const worker=createWorkspaceAdapters(db,{clock:now}), tasks=createTaskService(db,{clock:now});
 const actualState={weixin:{bot:'synthetic-bot',user:'synthetic-owner',token:'synthetic'}};
 const receiver=createImIntake({store:{read:()=>actualState,write:fn=>fn(actualState)},env:{}});
 const sample={message_type:1,from_user_id:'synthetic-owner',to_user_id:'synthetic-bot',message_id:'synthetic-01',create_time_ms:now(),item_list:[{type:1,text_item:{text:'昨天示例甲云平台迁移方案沟通，今天准备示例甲云平台迁移汇报材料'}}]};
 receiver.receiveWeixin(actualState,[sample,{...sample,message_id:'not-authorized',from_user_id:'someone-else'}]);
 const rows=worker.acceptLegacyState(actualState);
 assert.equal(rows.filter(r=>r.state==='created').length,2);
 assert.equal(rows.find(r=>r.task.status==='done').task.completedDate,'2026-12-18');
 assert.equal(worker.acceptLegacyState(actualState).filter(r=>r.state==='duplicate').length,2);
 for(const kind of ['dingtalk','hearing','harness','mcp']) {
  const input={kind,scope:'synthetic',id:'sample-02',itemKey:'p',confirmed:true,draft:{title:'跟进测试方案'}};
  const row=worker.acceptDraft(input);
  assert.equal(row.state,'created');
  assert.equal(worker.acceptDraft(input).task.id,row.task.id);
 }
 assert.throws(()=>worker.acceptDraft({kind:'hearing',scope:'synthetic',id:'unauthorized',draft:{title:'不能自动写'}}),{status:403});
 const active=rows.find(r=>r.task.status==='todo').task;
 const update={scope:'synthetic',id:'wx-update',body:'更新#'+active.number+' 已跟进需求'};
 assert.equal(worker.applyWechatCommand(update).state,'updated');
 assert.equal(worker.applyWechatCommand(update).duplicate,true);
 assert.equal(tasks.get(active.id).status,'doing');
 assert.equal(tasks.activities(active.id).filter(x=>x.kind==='progress').length,1);
 assert.equal(worker.applyWechatCommand({scope:'synthetic',id:'wx-query',body:'查询'}).state,'listed');
 assert.equal(worker.applyWechatCommand({scope:'synthetic',id:'wx-close',body:'关闭#'+active.number+' 重复事项'}).state,'closed');
 assert.equal(worker.applyWechatCommand({scope:'synthetic',id:'wx-finish',body:'完成#'+active.number+' 材料准备完毕',receivedAt:'2026-12-19T18:00:00+08:00'}).state,'finished');
 const material=createReportService(db,{clock:now}).getMaterials('weekly','2026-12-19');
 assert.equal(tasks.list({includeClosed:true}).length,6);
 assert.equal(material.items.filter(x=>x.taskId===active.id).length,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM notifications').get().n,0);
});

test('入口失败时消息、任务编号和事务一并回滚；已删除消息不能恢复建单',gate,t=>{
 const [{openDatabase},,{createWorkspaceAdapters}]=runtime;
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const worker=createWorkspaceAdapters(db,{clock:now});
 assert.throws(()=>worker.acceptDraft({kind:'weixin',scope:'s',id:'bad',draft:{title:'创建失败',projectId:'missing'}}),{status:400});
 assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get().n,0);
 assert.equal(db.prepare('SELECT high_water FROM task_number_sequence').get().high_water,0);
 db.exec("INSERT INTO messages VALUES ('legacy-tombstone','weixin','legacy-v1.2.3','wire-id',1,NULL,'deleted',1)");
 assert.equal(worker.acceptDraft({kind:'weixin',scope:'s',id:'wire-id',draft:{title:'不能复活'}}).state,'deleted');
});

test('指令回执在模拟通道超时后不可重发，重启不会重复修改任务',gate,async t=>{
 const [{openDatabase},,{createWorkspaceAdapters},{createTaskService}]=runtime;
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const task=createTaskService(db,{clock:now}).create({title:'模拟回执任务'});
 const event={scope:'synthetic-owner',id:'progress-01',body:'更新#'+task.number+' 已跟进'};
 let sends=0;
 const sender=async()=>{sends++;throw Error('timeout');};
 const first=await createWorkspaceAdapters(db,{clock:now}).deliverWechatReceipt(event,{send:sender});
 const replay=await createWorkspaceAdapters(db,{clock:now}).deliverWechatReceipt(event,{send:sender});
 assert.equal(first.delivery,'unknown');
 assert.equal(replay.delivery,'unknown');
 assert.equal(replay.result.duplicate,true);
 assert.equal(sends,1);
 assert.equal(createTaskService(db,{clock:now}).get(task.id).revision,2);
});

test('历史听记标题在任务与日周报一致，保留手写 JSON 和原始记录',gate,t=>{
 const [{openDatabase},,,{createTaskService},{createReportService}]=runtime;
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const tasks=createTaskService(db,{clock:now}), reports=createReportService(db,{clock:now});
 const raw=JSON.stringify([{mark:[],value:'云平台'},{mark:[],value:'迁移方案'}]);
 const hearing=tasks.create({title:raw,source:{kind:'hearing',scope:'synthetic',id:'minutes',itemKey:'point'}});
 const plain=tasks.create({title:raw});
 assert.equal(hearing.title,'云平台迁移方案');
 for(const kind of ['daily','weekly']){
  const {items}=reports.getMaterials(kind,'2026-12-19');
  const item=items.find(x=>x.taskId===hearing.id);
  assert.equal(item.title,hearing.title);
  assert.equal(item.sources[0].id,'minutes');
  assert.equal(items.find(x=>x.taskId===plain.id).title,raw);
 }
 assert.equal(db.prepare('SELECT title FROM tasks WHERE id=?').get(hearing.id).title,raw);
});

import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
let runtime;
try {
  await import('node:sqlite');
  runtime=await Promise.all([import('../database/sqlite.mjs'),import('../database/intake-service.mjs'),import('../database/workspace-adapters.mjs'),import('../database/task-service.mjs'),import('../database/preview-server.mjs'),import('../database/job-service.mjs')]);
} catch(error) {
  if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||Number(process.versions.node.split('.')[0])>=24) throw error;
}
const gate={skip:!runtime&&'Preview requires Node 24+'};
const clock=()=>Date.parse('2026-12-19T18:00:00+08:00');
const draft=title=>({title,notes:'合成示例',dueDate:'2026-12-19'});

test('听记分页、正文搜索、月份与校对修订；删除后拒绝来自不同键的同步',gate,t=>{
  const [{openDatabase},{createIntakeService},{createWorkspaceAdapters},{createTaskService}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const intake=createIntakeService(db,{clock}),adapters=createWorkspaceAdapters(db,{clock}),tasks=createTaskService(db,{clock});
  const write=db.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary,source_url) VALUES(?,?,?,?,?,?)');
  write.run('meeting','key-1','测试纪要','2026-12-01T00:10:00+08:00','测试正文：迁移工作','https://example.invalid/meeting');
  write.run('duplicate-source','key-2','同源纪要','2026-12-03T18:00:00+08:00','同源内容','https://example.invalid/meeting');
  write.run('nov','key-3','旧会议','2026-11-30T23:23:00+08:00','历史材料','javascript:alert(1)');
  for(let i=0;i<21;i++)write.run('m'+i,'k'+i,'示例 '+i,'2026-12-07T08:00:00+08:00','其他内容',null);
  assert.equal(intake.listMeetings({month:'2026-12',page:2}).items.length,3);
  assert.deepEqual(intake.listMeetings().months.map(x=>x.month),['2026-12','2026-11']);
  assert.equal(intake.listMeetings({q:'迁移工作'}).items[0].id,'meeting');
  assert.equal(intake.listMeetings({focus:'nov'}).page,2);
  assert.equal(intake.getMeeting('nov').sourceUrl,null);
  const original=intake.getMeeting('meeting');
  const updated=intake.updateMeeting({id:'meeting',title:'新标题',summary:'新正文',expectedRevision:original.revision});
  assert.notEqual(updated.revision,original.revision);
  assert.throws(()=>intake.updateMeeting({id:'meeting',title:'旧页面覆盖',summary:'旧正文',expectedRevision:original.revision}),{status:409});
  const manual=intake.createMeetingTask({id:'meeting',draft:draft('核对迁移清单')});
  assert.equal(intake.getMeeting('meeting').tasks[0].number,manual.number);
  tasks.transition(manual.id,'complete',{expectedRevision:manual.revision});
  assert.throws(()=>intake.createMeetingTask({id:'meeting',draft:draft('核对迁移清单')}),{status:409});
  const replay=adapters.acceptDraft({kind:'hearing',scope:'receiver',id:'key-1',itemKey:'new-item',recordId:'meeting',confirmed:true,draft:draft('核对迁移清单')});
  assert.equal(replay.state,'duplicate');assert.equal(replay.task.id,manual.id);
  intake.deleteMeeting({id:'meeting',expectedRevision:updated.revision});
  assert.throws(()=>intake.getMeeting('meeting'),{status:404});
  assert.throws(()=>intake.getMeeting('duplicate-source'),{status:404});
  assert.equal(adapters.acceptDraft({kind:'hearing',scope:'receiver',id:'key-1',confirmed:true,draft:draft('不能复活')}).state,'deleted');
  assert.equal(tasks.get(manual.id).status,'done');
});

test('消息确认、任务状态归档、复开、重放及旧数据对账边界',gate,t=>{
  const [{openDatabase},{createIntakeService},{createWorkspaceAdapters},{createTaskService}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const intake=createIntakeService(db,{clock}),adapters=createWorkspaceAdapters(db,{clock}),tasks=createTaskService(db,{clock});
  const write=db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state,deleted_at) VALUES(?,?,?,?,?,?,?,?)');
  write.run('pending','weixin','demo','wire',clock(),'需要整理方案','review',null);
  write.run('unresolved','weixin','legacy-v1.2.3','old',clock(),'旧任务投影','ready',null);
  write.run('legacy-pending','wechat','legacy-v1.2.3','old-paste',clock(),'历史手工消息','review',null);
  write.run('gone','weixin','demo','gone-key',clock(),null,'deleted',clock());
  for(let i=0;i<23;i++)write.run('other'+i,'dingtalk','demo','o'+i,clock(),'内容 '+i,'review',null);
  assert.equal(intake.listMessages({channel:'dingtalk',page:2}).items.length,3);
  assert.equal(intake.listMessages({group:'reconcile'}).items[0].id,'unresolved');
  assert.throws(()=>intake.convertMessage({id:'unresolved',expectedRevision:intake.getMessage('unresolved').revision,draft:draft('误建旧任务')}),{status:409});
  assert.throws(()=>intake.getMessage('gone'),{status:404});
  const message=intake.getMessage('pending');
  const task=intake.convertMessage({id:'pending',expectedRevision:message.revision,draft:draft('整理方案')});
  assert.equal(intake.getMessage('pending').group,'task');
  assert.equal(intake.listMessages({q:'整理',group:'task'}).items[0].tasks[0].number,task.number);
  assert.throws(()=>intake.convertMessage({id:'pending',expectedRevision:message.revision,draft:draft('重复')}),{status:409});
  const replay=adapters.acceptDraft({kind:'weixin',scope:'demo',id:'wire',itemKey:'different',draft:draft('整理方案')});
  assert.equal(replay.state,'duplicate');
  const second=adapters.acceptDraft({kind:'weixin',scope:'demo',id:'wire',itemKey:'second',draft:draft('发送方案')});
  assert.equal(second.state,'created');
  const done=tasks.transition(task.id,'complete',{expectedRevision:task.revision});
  assert.equal(intake.getMessage('pending').group,'task');
  tasks.transition(second.task.id,'complete',{expectedRevision:second.task.revision});
  assert.equal(intake.getMessage('pending').group,'archived');
  assert.equal(intake.getMessage('pending').canRestore,false);
  tasks.transition(task.id,'reopen',{expectedRevision:done.revision});
  assert.equal(intake.getMessage('pending').group,'task');
  const legacy=intake.getMessage('legacy-pending');
  assert.equal(intake.archiveMessage({id:legacy.id,expectedRevision:legacy.revision}).group,'archived');
  const archived=intake.getMessage(legacy.id);
  assert.equal(intake.archiveMessage({id:archived.id,expectedRevision:archived.revision,restore:true}).group,'pending');
  assert.equal(intake.convertMessage({id:legacy.id,expectedRevision:intake.getMessage(legacy.id).revision,draft:draft('老消息新任务')}).status,'todo');
});

test('永久删除只接受已归档的当前修订，墓碑不复活也不删除关联任务',gate,t=>{
  const [{openDatabase},{createIntakeService},{createWorkspaceAdapters},{createTaskService}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const intake=createIntakeService(db,{clock}),adapters=createWorkspaceAdapters(db,{clock}),tasks=createTaskService(db,{clock});
  const source={kind:'weixin',scope:'demo',id:'synthetic-wire',body:'仅测试消息正文',draft:draft('留存任务')};
  const task=adapters.acceptDraft(source).task;
  const {id}=db.prepare('SELECT id FROM messages').get();
  const active=intake.getMessage(id);
  assert.throws(()=>intake.deleteArchivedMessage({id,expectedRevision:active.revision,confirmed:true}),{status:409});
  const archived=intake.archiveMessage({id,expectedRevision:active.revision});
  assert.throws(()=>intake.deleteArchivedMessage({id,expectedRevision:active.revision,confirmed:true}),{status:409});
  assert.throws(()=>intake.deleteArchivedMessage({id,expectedRevision:archived.revision}),{status:400});
  assert.deepEqual(intake.deleteArchivedMessage({id,expectedRevision:archived.revision,confirmed:true}),{id,deleted:true});
  const saved=db.prepare('SELECT * FROM messages').get();
  assert.deepEqual([saved.id,saved.channel,saved.source_scope,saved.source_id,saved.body,saved.state,saved.deleted_at],
    [id,'weixin','demo','synthetic-wire',null,'deleted',clock()]);
  assert.throws(()=>intake.getMessage(id),{status:404});
  assert.throws(()=>intake.archiveMessage({id,expectedRevision:archived.revision,restore:true}),{status:404});
  assert.deepEqual(intake.listMessages({group:'archived',q:'仅测试消息正文'}).counts,{pending:0,task:0,archived:0,reconcile:0});
  for(const itemKey of ['original','new-candidate']) assert.equal(adapters.acceptDraft({...source,itemKey}).state,'deleted');
  assert.equal(tasks.get(task.id).number,task.number);
  assert.equal(tasks.get(task.id).deletedAt,null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM task_sources WHERE task_id=?').get(task.id).n,1);
});

test('HTTP 实时流授权及外部 SQLite 连接提交通知，运行记录不公开内部凭据',gate,async t=>{
  const [{openDatabase},,,{createTaskService},{createPreviewServer},{createJobService}]=runtime;
  const directory=mkdtempSync(join(tmpdir(),'niuma-events-')),path=join(directory,'test.sqlite');
  const db=openDatabase(path),other=openDatabase(path);
  const server=createPreviewServer({db,key:'synthetic-intake-secret',clock});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const controller=new AbortController();
  t.after(async()=>{controller.abort();server.closeEventStreams();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));other.close();db.close();rmSync(directory,{recursive:true,force:true});});
  assert.equal((await fetch(origin+'/api/events')).status,401);
  assert.equal((await fetch(origin+'/api/messages')).status,401);
  const login=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key:'synthetic-intake-secret'})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(origin+'/api/events',{headers:{cookie,origin:'https://outside.invalid'}})).status,403);
  const stream=await fetch(origin+'/api/events',{headers:{cookie},signal:controller.signal});
  assert.match(stream.headers.get('content-type'),/text\/event-stream/);
  const reader=stream.body.getReader();
  const decoder=new TextDecoder();
  assert.match(decoder.decode((await reader.read()).value),/event: ready/);
  const tasks=createTaskService(other,{clock});
  tasks.create(draft('跨连接写入'));
  const observed=await Promise.race([reader.read(),new Promise((_,reject)=>{const timeout=setTimeout(()=>reject(Error('实时更新超时')),3000);timeout.unref();})]);
  assert.match(decoder.decode(observed.value),/event: changed/);
  const jobs=createJobService(other,{clock});
  jobs.queueNotification({channel:'weixin',bindingRef:'synthetic-binding',scheduleKey:'synthetic-schedule'});
  const operations=await (await fetch(origin+'/api/operations',{headers:{cookie}})).json();
  assert.equal(operations.total,1);
  assert.doesNotMatch(JSON.stringify(operations),/synthetic-binding|synthetic-schedule|bindingRef/);
  const write=await fetch(origin+'/api/reviews/save',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({kind:'daily',occurredOn:'2026-12-19',body:{summary:'示例复盘'}})});
  assert.equal(write.status,200);
  const reviews=await (await fetch(origin+'/api/reviews?kind=daily&from=2026-12-01&to=2026-12-31',{headers:{cookie}})).json();
  assert.equal(reviews.total,1);assert.equal(reviews.items[0].body.summary,'示例复盘');
  assert.equal((await (await fetch(origin+'/api/reviews?kind=project',{headers:{cookie}})).json()).total,0);
  controller.abort();
});

test('同步端会议记录和待办联动，保留校对内容及同源删除回执',gate,t=>{
  const [{openDatabase},{createIntakeService},{createWorkspaceAdapters}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const adapters=createWorkspaceAdapters(db,{clock}),intake=createIntakeService(db,{clock});
  const meeting={id:'first',key:'first-key',title:'原纪要',summary:'原正文',recordedAt:'2026-12-19T08:00:00+08:00',sourceUrl:'https://example.invalid/same'};
  const state={hearingRecords:[meeting],hearing:[{id:'todo-1',key:'todo-key',recordId:'first',title:'跟进测试方案',status:'pending'}]};
  assert.equal(adapters.acceptLegacyState(state)[0].state,'created');
  assert.equal(intake.getMeeting('first').tasks.length,1);
  const original=intake.getMeeting('first');
  intake.updateMeeting({id:'first',expectedRevision:original.revision,title:'已校对',summary:'人工校对正文'});
  assert.equal(adapters.acceptLegacyState(state)[0].state,'duplicate');
  assert.equal(intake.getMeeting('first').summary,'人工校对正文');
  intake.deleteMeeting({id:'first',expectedRevision:intake.getMeeting('first').revision});
  const newState={hearingRecords:[{...meeting,id:'new-id',key:'new-key'}],hearing:[{...state.hearing[0],recordId:'new-id',key:'new-todo'}]};
  assert.equal(adapters.acceptLegacyState(newState).length,0);
  assert.equal(intake.listMeetings().total,0);
});

test('消息确认的统一任务编辑字段不丢失，旧单提醒字段继续兼容',gate,t=>{
  const [{openDatabase},{createIntakeService}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const intake=createIntakeService(db,{clock});
  const write=db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state,deleted_at) VALUES(?,?,?,?,?,?,?,?)');
  write.run('rich','weixin','demo','wire-rich',clock(),'安排核对','review',null);
  write.run('legacy-single','weixin','demo','wire-single',clock(),'提醒','review',null);
  const fields={...draft('安排核对'),priority:'high',milestone:true,tags:'合规',dueDate:'2026-12-21',repeat:'weekly',steps:[{id:'s1',title:'核对',done:false,alert:'2026-12-20T09:00'}],reminders:[{id:'rem1',kind:'due',at:''}]};
  const task=intake.convertMessage({id:'rich',expectedRevision:intake.getMessage('rich').revision,draft:fields});
  for(const field of ['priority','milestone','tags','dueDate','repeat','steps','reminders'])assert.deepEqual(task[field],fields[field]);
  const single=intake.convertMessage({id:'legacy-single',expectedRevision:intake.getMessage('legacy-single').revision,draft:{...draft('旧提醒'),remindAt:'2026-12-20T09:00'}});
  assert.deepEqual(single.reminders,[{id:'im',kind:'at',at:'2026-12-20T09:00'}]);
});

test('听记富文本待办只提取文字，旧标题参与去重，普通任务原样保留',gate,t=>{
  const [{openDatabase},{createIntakeService},{createWorkspaceAdapters},{createTaskService}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const intake=createIntakeService(db,{clock}),adapter=createWorkspaceAdapters(db,{clock}),tasks=createTaskService(db,{clock});
  adapter.acceptMeetingRecord({id:'record',key:'provider',title:'例会',summary:'核对',recordedAt:'2026-12-01T00:00:00Z'});
  const title=JSON.stringify({mark:[],value:'核对事项'});
  const plain=tasks.create({title});
  assert.equal(plain.title,title);
  const source={kind:'hearing',scope:'test',id:'record',confirmed:true};
  const item=adapter.acceptDraft({...source,draft:draft(title)}).task;
  assert.equal(db.prepare('SELECT title FROM tasks WHERE id=?').get(item.id).title,'核对事项');
  db.prepare('UPDATE tasks SET title=? WHERE id=?').run(title,item.id);
  assert.equal(intake.getMeeting('record').tasks[0].title,'核对事项');
  assert.equal(adapter.acceptDraft({...source,itemKey:'retry',draft:draft('核对事项')}).task.id,item.id);
  assert.equal(tasks.list().length,2);
});

test('微信与钉钉任务双向定位，跨页和状态变化保持来源隔离',gate,t=>{
  const [{openDatabase},{createIntakeService},,{createTaskService}]=runtime;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const intake=createIntakeService(db,{clock}),tasks=createTaskService(db,{clock});
  const add=db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)');
  for(const kind of ['weixin','dingtalk']){
    add.run(kind,kind,'same','one',clock(),'隐藏正文','ready');
    for(const itemKey of ['a','b'])tasks.create({title:kind+itemKey,source:{kind,scope:'same',id:'one',itemKey}});
  }
  for(let i=0;i<21;i++){
    const id='other'+i;
    add.run(id,'weixin','same',id,clock()+i+1,'隐藏正文','ready');
    tasks.create({title:id,source:{kind:'weixin',scope:'same',id,itemKey:'x'}});
  }
  const linked=intake.getMessage('weixin').tasks;
  assert.equal(linked.length,2);
  const verify=(group,page,n)=>{
    const links=intake.messageOrigins().filter(x=>x.messageId==='weixin');
    assert.equal(links.length,n);
    assert.ok(!JSON.stringify(links).includes('隐藏正文'));
    for(const row of links){
      assert.ok(linked.some(x=>x.id===row.taskId));
      assert.equal(row.inboxGroup,group);
      assert.equal(row.page,page);
      assert.ok(intake.listMessages({group,page}).items.some(m=>m.id===row.messageId));
    }
  };
  const move=(i,action)=>tasks.transition(linked[i].id,action,{expectedRevision:tasks.get(linked[i].id).revision});
  verify('task',2,2);
  move(0,'complete');verify('task',2,2);
  move(1,'close');verify('archived',1,2);
  move(1,'reopen');verify('task',2,2);
  move(1,'delete');verify('archived',1,1);
  move(1,'restore');verify('task',2,2);
});

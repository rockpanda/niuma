import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('original intake transport uses authenticated SQLite, edits and converts without legacy requests', {skip:Number(process.versions.node.split('.')[0])<24}, async t=>{
  const [{openDatabase},{createPreviewServer}]=await Promise.all([import('../database/sqlite.mjs'),import('../database/preview-server.mjs')]);
  const db=openDatabase(':memory:');
  const server=createPreviewServer({db,key:'synthetic-test'});
  t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const call=(path,body,cookie)=>fetch(origin+path,{headers:{origin,...(cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const session=await call('/api/session',{key:'synthetic-test'});
  assert.equal(session.status,200);
  const cookie=session.headers.get('set-cookie').split(';')[0];
  db.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary) VALUES (?,?,?,?,?)').run('meeting','demo','测试纪要','2026-12-11T03:00:00Z','待校对正文');
  db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES (?,?,?,?,?,?,?)').run('message','weixin','demo','mid',Date.parse('2026-11-30T17:00:00Z'),'测试任务来源原文','review');
  let refreshCount=0;
  const ctx={isWorkbenchSqlite:()=>true,URLSearchParams,toolsNav:[],panels:{},advanced:{},dialog:{},render(){},document:{addEventListener(){}},setInterval(){},window:{addEventListener(){}},
    workbenchSqliteRequest:async(path,body)=>{
      assert.doesNotMatch(path,/\/collab\//);
      const response=await call(path,body,cookie),result=await response.json();
      if(!response.ok) throw Object.assign(Error(result.error),{status:response.status});
      return result;
    },refreshWorkbenchSqlite:async()=>{refreshCount++;}};
  runInNewContext(readFileSync(new URL('../dist/collab.js',import.meta.url),'utf8')+'\nglobalThis.api=collabApi;globalThis.inbox=imInbox;',ctx);
  const {api,inbox}=ctx;
  const meetings=await api('hearing/records?months=1');
  assert.equal(meetings.items[0].title,'测试纪要');
  assert.equal(meetings.months[0],'2026-12');
  const selected=await api('hearing/records?id=meeting');
  const revised=await api('hearing/records/update',{id:'meeting',revision:selected.revision,title:'已校对',summary:'校对后正文',sourceUrl:'https://example.invalid/meeting'});
  assert.equal(revised.title,'已校对');
  assert.equal(revised.sourceUrl,'https://example.invalid/meeting');
  await assert.rejects(api('hearing/records/delete',{id:'meeting',revision:selected.revision}),{status:409});
  const {task:linked}=await ctx.workbenchSqliteRequest('/api/meetings/task',{id:'meeting',draft:{title:'手动关联任务',priority:'high',milestone:true}});
  assert.equal(linked.priority,'high');
  assert.equal(linked.milestone,true);
  assert.equal((await api('hearing/records?id=meeting')).taskIds[0],linked.id);

  assert.equal((await api('im/inbox?group=inbox&month=2026-11')).items.length,0);
  assert.equal((await api('im/inbox?group=inbox&month=2026-12')).items.length,1);
  const message=await api('im/task-source?id=message');
  inbox.items=[message];
  const archived=await api('im/archive',{id:message.id});
  assert.equal(archived.status,'archived');
  inbox.items=[archived];
  const restored=await api('im/restore',{id:message.id});
  assert.equal(restored.status,'review');
  inbox.items=[restored];
  await assert.rejects(api('im/confirm',{id:'message',title:'不应建成的任务',remindAt:'2026-02-30T12:00'}),{status:400});
  const result=await api('im/confirm',{id:'message',title:'真实 SQLite 新任务',date:'2026-12-20',time:'16:30',remindAt:'2026-12-20T15:00'});
  assert.deepEqual(result.task.reminders,[{id:'im',kind:'at',at:'2026-12-20T15:00'}]);
  assert.equal((await api('im/task-source?id=message')).draft.time,'16:30');
  assert.equal(refreshCount,1);
  assert.equal((await api('im/inbox?group=tasks')).items[0].taskId,result.task.id);
  assert.equal((await api('im/task-source?id=message')).text,'测试任务来源原文');
  await assert.rejects(api('im/confirm',{id:'message',title:'不要重复创建'}),{status:409});
  await assert.rejects(api('im/weixin/send',{text:'不得外发'}),{status:404});
  assert.equal((await api('hearing/records/delete',{id:'meeting',revision:revised.revision})).deleted,true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL').get().n,2);
});


test('SQLite task editor persists reminder edits, checklist alerts and weekly repeat through authenticated HTTP', {skip:Number(process.versions.node.split('.')[0])<24}, async t=>{
  const [{openDatabase},{createPreviewServer}]=await Promise.all([import('../database/sqlite.mjs'),import('../database/preview-server.mjs')]);
  const db=openDatabase(':memory:');
  const workbenchDirectory=new URL('../dist/',import.meta.url).pathname;
  const server=createPreviewServer({db,key:'synthetic-test',workbenchDirectory,clock:()=>Date.parse('2026-12-19T10:00:00+08:00')});
  t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let cookie;
  async function call(path,body,status=200) {
    const res=await fetch(origin+'/api/'+path,{headers:{origin,...(cookie?{cookie}:{}),...(body?{'content-type':'application/json'}:{})},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    const result=await res.json();assert.equal(res.status,status,JSON.stringify(result));
    if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
    return result;
  }
  await call('session',{key:'synthetic-test'});
  const {task}=await call('tasks/create',{title:'例会',dueDate:'2026-12-19',repeat:'weekly',reminders:[{id:'a',kind:'due'}],
    steps:[{id:'sub',title:'准备',done:false,alert:'2026-12-19T08:30'}]},201);
  const {task:updated}=await call('tasks/update',{id:task.id,expectedRevision:task.revision,
    patch:{reminders:[{id:'b',kind:'at',at:'2026-12-19T08:00'}]}});
  assert.equal(updated.repeat,'weekly');
  const ops=await call('operations');
  assert.equal(ops.reminders[0].at,Date.parse('2026-12-19T08:00:00+08:00'));
  const ack=await call('task-reminders/read',{id:ops.reminders[0].id});
  assert.deepEqual(await call('task-reminders/read',{id:ops.reminders[0].id}),ack);
  assert.equal((await call('workspace')).taskReminders[0].readAt,ack.readAt);
  assert.equal((await call('operations')).reminders.length,2);
  await call('tasks/transition',{id:task.id,expectedRevision:updated.revision,action:'complete'});
  const {tasks:items}=await call('workspace');
  const next=items.find(row=>row.number!==task.number);
  assert.equal(next.dueDate,'2026-12-26');
  assert.equal(next.reminders[0].at,'2026-12-26T08:00');
  assert.equal(next.steps[0].alert,'2026-12-26T08:30');
  await call('tasks/transition',{id:task.id,expectedRevision:updated.revision,action:'complete'},409);
  assert.equal((await call('workspace')).tasks.length,2);
  assert.equal((await call('workspace')).taskReminders.length,2);
  const forthcoming=(await call('operations')).reminders.find(row=>row.taskId===next.id);
  await call('task-reminders/read',{id:forthcoming.id},409);
});

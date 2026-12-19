import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
let openDatabase, migrateLegacy, createTaskService, createPreviewServer;
try {
  ({openDatabase}=await import('../database/sqlite.mjs'));
  ({migrateLegacy}=await import('../database/legacy-import.mjs'));
  ({createTaskService}=await import('../database/task-service.mjs'));
  ({createPreviewServer}=await import('../database/preview-server.mjs'));
} catch (error) {
  if (!['ERR_UNKNOWN_BUILTIN_MODULE','ERR_MODULE_NOT_FOUND'].includes(error.code) ||
      !error.message.includes('node:sqlite') || Number(process.versions.node.split('.')[0])>=24) throw error;
}
const isolated={skip:!openDatabase};

test('迁移旧任务子项并在主任务上勾选，原始字段、编号和状态不变', isolated, t=>{
  const directory=mkdtempSync(join(tmpdir(),'niuma-checklist-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const output=join(directory,'migrated');
  const steps=[
    {id:'saved',title:'已核对',done:true,reminder:'day-before'},
    {id:'saved',title:'同 ID 仍保留',done:false},
    {id:'step:2',title:'避免合成 ID 冲突',done:false},
    null,{title:' '},'继续复核',
  ];
  migrateLegacy({output,browser:{lists:[],tasks:[{id:'legacy-task',title:'旧任务',notes:'原始描述',created:123,done:false,steps,repeat:'weekly'}]},
    server:{taskNumberRegistry:{entries:{'legacy-task':9},last:9}}});
  const db=openDatabase(join(output,'workspace.sqlite'));
  t.after(()=>db.close());
  const tasks=createTaskService(db,{clock:()=>1000});
  const initial=tasks.getByNumber(9);
  assert.deepEqual(initial.steps.map(step=>step.done),[true,false,false,false]);
  assert.equal(new Set(initial.steps.map(step=>step.id)).size,4);
  assert.equal(initial.steps[2].id,'step:2');
  assert.equal(initial.steps[0].id,'saved');
  assert.equal(initial.steps[3].title,'继续复核');
  assert.equal(initial.checklistSource,undefined);
  const second=initial.steps[1].id;
  let result=tasks.setStep(initial.id,second,true,{expectedRevision:1});
  assert.deepEqual(result.steps.map(step=>step.done),[true,true,false,false]);
  assert.equal(result.revision,2);
  assert.equal(result.number,9);
  assert.equal(result.status,'todo');
  assert.equal(result.notes,'原始描述');
  assert.throws(()=>tasks.setStep(initial.id,'saved',false,{expectedRevision:1}),{status:409});
  assert.throws(()=>tasks.setStep(initial.id,'unknown',false,{expectedRevision:2}),{status:404});
  assert.throws(()=>tasks.setStep(initial.id,'saved','false',{expectedRevision:2}),{status:400});
  assert.equal(tasks.setStep(initial.id,second,true,{expectedRevision:2}).revision,2);
  result=tasks.update(initial.id,{notes:'新描述'},{expectedRevision:2});
  assert.deepEqual(result.steps.map(step=>step.done),[true,true,false,false]);
  result=tasks.setStep(initial.id,'saved',false,{expectedRevision:3});
  assert.deepEqual(result.steps.map(step=>step.done),[false,true,false,false]);
  const raw=JSON.parse(db.prepare('SELECT legacy_json FROM tasks').get().legacy_json);
  assert.deepEqual(raw.steps,steps);
  assert.equal(raw.repeat,'weekly');
  assert.equal(db.prepare('SELECT high_water FROM task_number_sequence').get().high_water,9);
  assert.equal(tasks.activities(initial.id).filter(event=>event.kind==='checklist').length,2);
  const completed=tasks.transition(initial.id,'complete',{expectedRevision:4});
  assert.throws(()=>tasks.setStep(initial.id,second,false,{expectedRevision:completed.revision}),{status:409});
});

test('隔离 HTTP：套用模板、逐项勾选、旧回执重放均只保留同一任务', isolated, async t=>{
  const db=openDatabase(':memory:');
  const key='isolated-checklist-test';
  const server=createPreviewServer({db,key});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  let cookie;
  async function send(path,body,status=200) {
    const res=await fetch(origin+'/api/'+path,{
      headers:{...cookie&&{cookie}, ...body&&{origin,'content-type':'application/json'}},
      ...(body&&{method:'POST',body:JSON.stringify(body)}),
    });
    const data=await res.json();
    assert.equal(res.status,status,JSON.stringify(data));
    if(path==='session') cookie=res.headers.get('set-cookie').split(';')[0];
    return data;
  }
  await send('session',{key});
  const template=await send('organizer/templates/save',{name:'联调示例',steps:['步骤 A','步骤 B']});
  const draft={id:template.id,expectedRevision:template.revision,requestKey:'one-action'};
  const {task}=await send('organizer/templates/task',draft,201);
  assert.deepEqual(task.steps.map(step=>step.done),[false,false]);
  const patch={id:task.id,stepId:task.steps[1].id,done:true,expectedRevision:task.revision};
  const toggle=await send('tasks/checklist',patch);
  assert.deepEqual(toggle.task.steps.map(step=>step.done),[false,true]);
  await send('tasks/checklist',{...patch,done:false},409);
  const {tasks}=await send('workspace?kind=daily&day=2026-12-19');
  assert.deepEqual(tasks[0].steps,toggle.task.steps);
  const replay=await send('organizer/templates/task',draft,201);
  assert.deepEqual(replay.task,toggle.task);
  assert.equal(tasks.length,1);
  assert.equal(tasks[0].number,task.number);
});

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {taskCommands,classicTaskInput,classicTaskSave,classicTaskRef} from '../frontend/src/api/task-commands.ts'
import {requestWorkspaceJson} from '../frontend/src/api/transport.ts'
import {openDatabase} from '../database/sqlite.mjs'
import {createPreviewServer} from '../database/preview-server.mjs'
import {createCatalogService} from '../database/catalog-service.mjs'

const sample={id:'synthetic-t',title:'合成甲云平台部署',notes:'核对阶段方案',projectId:'',list:'',priority:'high',stage:'waiting',
  startDate:'2026-12-21',startTime:'',date:'2026-12-22',time:'',tags:'测试',steps:[{id:'stable',title:'现有子任务',done:true,alert:''},{title:'新子任务',done:false}],
  repeat:'weekly',reminders:[{id:'r1',kind:'due',at:''}],milestone:true}
test('shared task input preserves explicit null versus automatic omission, identity, schedule and editor metadata',()=>{
  const before=structuredClone(sample)
  const explicit=classicTaskInput(sample,{makeId:()=> 'generated-step'})
  assert.equal(explicit.projectId,null);assert.equal(explicit.listId,null)
  assert.equal(explicit.startTime,null);assert.equal(explicit.dueTime,null)
  assert.deepEqual(explicit.steps.map(x=>x.id),['stable','generated-step'])
  const automatic=classicTaskInput(sample,{makeId:()=> 'generated-step',automaticProject:true,automaticList:true})
  assert(!Object.hasOwn(automatic,'projectId'));assert(!Object.hasOwn(automatic,'listId'))
  assert.equal(automatic.status,'waiting');assert.equal(automatic.repeat,'weekly');assert.deepEqual(automatic.reminders,sample.reminders)
  assert.deepEqual(sample,before)
})
test('task command builders retain revisions, source IDs and atomic attachment edit',()=>{
  const input=classicTaskInput(sample,{makeId:()=> 'generated-step'})
  const edit={keep:['existing-file'],add:['staging-token']}
  assert.deepEqual(classicTaskSave(sample,input,false,edit),{path:'/api/tasks/create',body:{...input,id:sample.id,attachments:edit}})
  assert.deepEqual(classicTaskSave({...sample,sqliteRevision:3},input,true,edit),{path:'/api/tasks/update',body:{id:sample.id,expectedRevision:3,patch:input,attachments:edit}})
  assert.throws(()=>classicTaskSave(sample,input,true),/任务版本缺失/)
  assert.deepEqual(classicTaskSave({...sample,hearingRecordId:'meeting-a'},input,false,edit),
    {path:'/api/meetings/task',body:{id:'meeting-a',draft:input,attachments:edit}})
  assert.deepEqual(classicTaskSave({...sample,organizerSource:{kind:'ideas',id:'idea-a',expectedRevision:2}},input,false),
    {path:'/api/organizer/ideas/task',body:{id:'idea-a',expectedRevision:2,requestKey:sample.id,draft:input}})
  const ref=classicTaskRef({...sample,sqliteRevision:3})
  assert.deepEqual(taskCommands.transition(ref,'delete'),{path:'/api/tasks/transition',body:{id:sample.id,expectedRevision:3,action:'delete'}})
  assert.deepEqual(taskCommands.boardMove(ref,'done'),{path:'/api/board/stage',body:{id:sample.id,expectedRevision:3,status:'done'}})
  assert.equal(taskCommands.checklist(ref,'stable',false).body.expectedRevision,3)
  assert.equal(taskCommands.progress(ref,'已核对').body.text,'已核对')
})

test('shared commands round-trip through authenticated SQLite service; auto project, scope, terminal state and stable numbering',async t=>{
  const db=openDatabase(':memory:'),key='isolated-task-commands-key'
  const project=createCatalogService(db).createProject({name:'合成甲云平台',aliases:['合成甲']})
  const server=createPreviewServer({db,key,workbenchDirectory:fileURLToPath(new URL('../dist',import.meta.url)),clock:()=>Date.parse('2026-12-21T12:00:00+08:00')})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close()})
  const origin='http://127.0.0.1:'+server.address().port
  const login=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})})
  const cookie=login.headers.get('set-cookie').split(';')[0]
  const request=(command)=>requestWorkspaceJson(command.path,command.body,{origin,fetchImpl:(url,opts)=>fetch(url,{...opts,headers:{...opts?.headers,cookie,origin}})})
  const draft=classicTaskInput(sample,{makeId:()=> 'generated-step',automaticProject:true,automaticList:true})
  const {task}=await request(classicTaskSave(sample,draft,false))
  assert.equal(task.id,sample.id);assert.equal(task.projectId,project.id);assert.equal(task.status,'waiting')
  assert.equal(task.startTime,null);assert.equal(task.dueTime,null);assert.equal(task.repeat,'weekly');assert.equal(task.steps.length,2)
  const updated=(await request(taskCommands.update(task,{...draft,projectId:project.id,listId:task.listId,notes:'更新说明'}))).task
  await assert.rejects(request(taskCommands.transition(task,'delete')),{status:409})
  const closed=(await request(taskCommands.transition(updated,'close','合成结论'))).task
  assert.equal(closed.status,'closed');assert.equal(closed.number,task.number)
  await assert.rejects(request(taskCommands.update(closed,draft)),{status:409})
  const reopened=(await request(taskCommands.transition(closed,'reopen'))).task
  assert.equal(reopened.status,'todo');assert.equal(reopened.number,task.number)
  const done=(await request(taskCommands.boardMove(reopened,'done'))).task
  assert.equal(done.completedDate,'2026-12-21');assert.equal(done.number,task.number)
  const manual=(await request(taskCommands.create({...draft,title:'合成甲云平台人工留空',projectId:null,listId:null,repeat:'none'}))).task
  assert.equal(manual.projectId,null);assert.equal(manual.listId,null);assert.notEqual(manual.number,task.number)
})

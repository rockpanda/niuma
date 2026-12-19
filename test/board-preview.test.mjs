import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { openDatabase } from '../database/sqlite.mjs';
import { createPreviewServer } from '../database/preview-server.mjs';
import { createCatalogService } from '../database/catalog-service.mjs';
import { createTaskService } from '../database/task-service.mjs';

const key='isolated-preview-board-check';
const clock=()=>Date.parse('2026-12-21T00:20:00+08:00');
async function fixture(t){
 const db=openDatabase(':memory:'),server=createPreviewServer({db,key,clock});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
 let cookie;
 const post=async(path,body)=>fetch(origin+'/api/'+path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 const login=await post('session',{key});assert.equal(login.status,200);
 cookie=login.headers.get('set-cookie').split(';')[0];
 return {db,post};
}

test('看板四列快速新建、完成日和直接回到进行中/等待，均保留编号',async t=>{
 const {db,post}=await fixture(t);
 const states=['todo','doing','waiting','done'];
 for(const [ix,status] of states.entries()){
   const response=await post('board/tasks',{title:'看板测试'+ix,status});
   assert.equal(response.status,201); const {task}=await response.json();
   assert.equal(task.status,status);
   assert.equal(task.completedDate,status==='done'?'2026-12-21':null);
   if(status==='done'){
     const edit=await post('board/stage',{id:task.id,expectedRevision:task.revision,status:'waiting'});
     assert.equal(edit.status,200);const {task:after}=await edit.json();
     assert.equal(after.status,'waiting');assert.equal(after.number,task.number);assert.equal(after.completedDate,null);
     assert.equal((await post('board/stage',{id:task.id,expectedRevision:task.revision,status:'doing'})).status,409);
     const events=createTaskService(db,{clock}).activities(task.id);
     assert.deepEqual(events.map(event=>event.kind),['created','reopen']);
   }
 }
 assert.equal((await post('board/tasks',{status:'closed',title:'禁止'})).status,400);
});

test('看板归类不碰显式取消归属、私人、归档或歧义，撤销不覆盖随后修改',async t=>{
 const {db,post}=await fixture(t);
 const c=createCatalogService(db),s=createTaskService(db,{clock});
 const customer=c.createProject({name:'示例甲云平台',aliases:['示例甲']});
 c.createProject({name:'示例乙云平台',aliases:['示例乙']});
 const personal=c.createList({name:'个人事务'}),history=c.createList({name:'归档清单'});
 const uniquely=s.create({title:'示例甲云平台沟通'});
 const untouched=s.create({title:'示例甲云平台复核'});
 const manual=s.create({title:'示例甲云平台交付',projectId:customer.id});
 s.update(manual.id,{projectId:null},{expectedRevision:manual.revision,actor:'web'});
 const privateTask=s.create({title:'示例甲云平台备忘',listId:personal.id});
 const ambiguous=s.create({title:'示例甲和示例乙云平台沟通'});
 const archived=s.create({title:'示例甲云平台部署',listId:history.id});
 c.archiveList(history.id);
 const run=await post('board/assign-unassigned',{});
 assert.equal(run.status,200);
 const result=await run.json();
 assert.equal(result.assigned,2);assert(result.batchId);
 assert.equal(s.get(uniquely.id).projectId,customer.id);
 for(const row of [manual,privateTask,ambiguous,archived])assert.equal(s.get(row.id).projectId,null);
 const newer=s.get(uniquely.id);
 s.update(newer.id,{notes:'后续人工修订'},{expectedRevision:newer.revision,actor:'web'});
 const undo=await post('board/undo-assignment',{batchId:result.batchId});
 assert.equal(undo.status,200);assert.deepEqual(await undo.json(),{undone:1,skipped:1});
 assert.equal(s.get(untouched.id).projectId,null);
 assert.equal(s.get(uniquely.id).projectId,customer.id);
});

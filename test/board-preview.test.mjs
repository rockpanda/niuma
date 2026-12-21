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

test('未分配归类可用明确听记上下文，同时保留跨项目会议和人工选择',async t=>{
 const {db,post}=await fixture(t);
 const catalog=createCatalogService(db,{clock}),tasks=createTaskService(db,{clock});
 const one=catalog.createProject({name:'示例航空',aliases:'示航'});
 catalog.createProject({name:'示例银行',aliases:'示银'});
 db.prepare('INSERT INTO meetings(id,source_key,title,summary) VALUES(?,?,?,?)').run('a','a-key','示航部署会议','确认迁移窗口；整理上线清单');
 db.prepare('INSERT INTO meetings(id,source_key,title,summary) VALUES(?,?,?,?)').run('b','b-key','示航与示银交流','确认验收清单；两个客户均需核对');
 const make=(title,source,manualProjectChoice=false)=>tasks.create({title,manualProjectChoice,
   source:{kind:'hearing',scope:'fixture',id:source,itemKey:title}});
 const related=make('整理上线清单','a');
 const ambiguous=make('确认验收清单','b');
 const unsupported=make('核对磁盘','a');
 const manual=make('确认迁移窗口','a',true);
 const response=await post('board/assign-unassigned',{});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.assigned,1);
 assert.equal(tasks.get(related.id).projectId,one.id);
 for(const task of [ambiguous,unsupported,manual])assert.equal(tasks.get(task.id).projectId,null);
 assert.equal((await post('board/undo-assignment',{batchId:result.batchId})).status,200);
 assert.equal(tasks.get(related.id).projectId,null);
});

test('AI 项目建议必须有唯一共享证据，保留人工修改且可撤回',async t=>{
 const {createBoardService}=await import('../database/board-service.mjs');
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const catalog=createCatalogService(db,{clock}),tasks=createTaskService(db,{clock});
 const a=catalog.createProject({name:'演示航空',summary:'交付旧环境计费账单归档组件'});
 const b=catalog.createProject({name:'演示银行',summary:'新环境审计日志分析组件'});
 const good=tasks.create({title:'验证计费账单归档组件'});
 const unsupported=tasks.create({title:'写入项目推进计划'});
 const race=tasks.create({title:'检查审计日志分析组件'});
 const board=createBoardService(db,{catalog,tasks,clock});
 const result=await board.assignUnassignedWithModel(async frame=>{
   assert.equal(frame.tasks.length,3);
   tasks.update(race.id,{projectId:a.id},{expectedRevision:race.revision,actor:'web'});
   return {assignments:[{taskId:good.id,projectId:a.id,confidence:'high',evidence:'计费账单归档组件'},
     {taskId:unsupported.id,projectId:b.id,confidence:'high',evidence:'项目推进计划'},
     {taskId:race.id,projectId:b.id,confidence:'high',evidence:'审计日志分析组件'}]};
 });
 assert.equal(result.assigned,1);assert.equal(tasks.get(good.id).projectId,a.id);
 assert.equal(tasks.get(unsupported.id).projectId,null);assert.equal(tasks.get(race.id).projectId,a.id);
 board.undoAssignment(result.batchId);assert.equal(tasks.get(good.id).projectId,null);assert.equal(tasks.get(race.id).projectId,a.id);
});

test('后建项目归类既有听记任务，同一任务即时进入日报、周报项目素材且编号不变',async t=>{
 const {createReportService}=await import('../database/report-service.mjs');
 const {db,post}=await fixture(t);
 const catalog=createCatalogService(db,{clock}),tasks=createTaskService(db,{clock});
 const reports=createReportService(db,{clock});
 db.prepare('INSERT INTO meetings(id,source_key,title,summary) VALUES(?,?,?,?)').run('late','late-key','示航部署会议','确认迁移窗口；整理上线清单');
 const meetingTask=tasks.create({title:'整理上线清单',source:{kind:'hearing',scope:'fixture',id:'late',itemKey:'checklist'}});
 const direct=tasks.create({title:'示航迁移方案确认'});
 assert.equal(tasks.get(meetingTask.id).projectId,null);
 assert.equal((await post('board/assign-unassigned',{})).status,200);
 assert.equal(tasks.get(direct.id).projectId,null);
 const project=catalog.createProject({name:'示例航空',aliases:['示航']});
 const response=await post('board/assign-unassigned',{});
 assert.equal(response.status,200);
 assert.equal((await response.json()).assigned,2);
 for(const original of [meetingTask,direct]){
   const current=tasks.get(original.id);
   assert.equal(current.projectId,project.id);assert.equal(current.number,original.number);
   for(const kind of ['daily','weekly']){
     const items=reports.getMaterials(kind,'2026-12-21').items.filter(item=>item.taskId===original.id);
     assert.equal(items.length,1);assert.equal(items[0].projectName,'示例航空');assert.equal(items[0].number,original.number);
   }
 }
});

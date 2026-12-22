import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
let openDatabase,createPreviewServer;
try {
 ({openDatabase}=await import('../database/sqlite.mjs'));
 ({createPreviewServer}=await import('../database/preview-server.mjs'));
} catch(error) {
 if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||Number(process.versions.node.split('.')[0])>=24) throw error;
}
test('预览模板、灵感和分类可管理，套用保留事实，不重复创建任务',{skip:!openDatabase},async t=>{
 const db=openDatabase(':memory:');
 const key='isolated-organizer-demo';
 const server=createPreviewServer({db,key,clock:()=>Date.parse('2026-12-19T18:30:00Z')});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
 const origin='http://127.0.0.1:'+server.address().port;
 const endpoint='/api/organizer';
 assert.equal((await fetch(origin+endpoint)).status,401);
 const guest=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
 assert.equal(guest.status,200);
 const cookie=guest.headers.get('set-cookie').split(';')[0];
 const send=async (path,body,status=200)=>{
  const response=await fetch(origin+endpoint+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const data=await response.json();
  assert.equal(response.status,status,JSON.stringify(data));return data;
 };
 assert.equal((await send('')).templates.length,4);
 let template=await send('/templates/save',{name:'输出材料',tags:'复用',dueAfter:0,steps:['核对参数'],priority:'high'});
 assert.equal((await send('')).templates[0].id,template.id);
 await send('/templates/save',{id:template.id,expectedRevision:9,name:'过期编辑',steps:[]},409);
 const application={id:template.id,expectedRevision:template.revision,title:'任务样本',requestKey:'attempt-1'};
 const {task}=await send('/templates/task',application,201);
 assert.equal(task.dueDate,'2026-12-20');
 assert.equal(task.priority,'high');
 assert.equal(task.tags,'复用');
 assert.deepEqual(task.steps,[{id:'step:1',title:'核对参数',done:false}]);
 assert.doesNotMatch(task.notes,/核对参数/);
 assert.equal((await send('/templates/task',application,201)).task.id,task.id);
 template=await send('/templates/save',{id:template.id,expectedRevision:1,name:'更新名称',steps:[]});
 assert.equal(template.revision,2);
 assert.equal((await send('/templates/task',application,201)).task.id,task.id);
 await send('/templates/task',{...application,requestKey:'new-request'},409);
 const category=await send('/categories/save',{name:'交流材料'});
 await send('/categories/save',{name:'交流材料'},409);
 await send('/ideas/save',{title:'异常链接',url:'javascript:alert(0)'},400);
 const idea=await send('/ideas/save',{title:'新场景',body:'只读示例',url:'https://example.test/demo',categoryId:category.id});
 const {task:ideaTask}=await send('/ideas/task',{id:idea.id,expectedRevision:1,title:'验证新场景',requestKey:'request-idea'},201);
 assert.match(ideaTask.notes,/example.test\/demo/);
 assert.equal((await send('')).ideas[0].taskId,ideaTask.id);
 await send('/ideas/task',{id:idea.id,expectedRevision:1,title:'重复关联',requestKey:'another-editor'},409);
 assert.equal((await send('/ideas/task',{id:idea.id,expectedRevision:1,title:'重复请求',requestKey:'request-idea'},201)).task.id,ideaTask.id);
 await send('/categories/delete',{id:category.id,expectedRevision:1});
 const loaded=await send('');
 assert.equal(loaded.ideas[0].categoryId,null);
 assert.equal(loaded.ideas[0].revision,2);
 await send('/ideas/delete',{id:idea.id,expectedRevision:1},409);
 await send('/ideas/delete',{id:idea.id,expectedRevision:2});
 await send('/templates/delete',{id:template.id,expectedRevision:2});
 assert.equal((await send('')).ideas.length,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM tasks').get().n,2);
});


test('原界面套用模板、转灵感保留编辑字段和来源，旧关联以及删除回执不会被覆盖',{skip:!openDatabase},async t=>{
 const {createTaskService}=await import('../database/task-service.mjs');
 const {createCatalogService}=await import('../database/catalog-service.mjs');
 const {createOrganizer}=await import('../database/organizer-service.mjs');
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const tasks=createTaskService(db),catalog=createCatalogService(db),organizer=createOrganizer(db,{tasks,catalog});
 const template=organizer.saveTemplate({name:'原模板',steps:['原步骤'],tags:'标签',priority:'high',dueAfter:3});
 const request={id:template.id,expectedRevision:1,requestKey:'editor-id',draft:{title:'调整后的模板任务',notes:'人工补充',
  priority:'low',tags:'改标签',listId:null,projectId:null,dueDate:'2026-12-24',dueTime:'16:00',startDate:'2026-12-23',
  startTime:'09:00',status:'doing',milestone:true,repeat:'weekly',reminders:[{id:'due-alert',kind:'due',at:''}],steps:[{id:'mine',title:'实际检查项',done:true}]}};
 const task=organizer.fromOrganizer('templates',request);
 assert.equal(task.title,request.draft.title);assert.equal(task.notes,'人工补充');assert.equal(task.tags,'改标签');
 assert.deepEqual(task.steps,request.draft.steps);assert.equal(task.status,'doing');assert.equal(task.milestone,true);
 assert.equal(task.dueTime,'16:00');assert.equal(task.startDate,'2026-12-23');
 assert.equal(task.repeat,'weekly');assert.deepEqual(task.reminders,request.draft.reminders);
 assert.throws(()=>organizer.fromOrganizer('templates',{...request,requestKey:'invalid-reminder',draft:{...request.draft,reminders:[{id:'invalid',kind:'unknown'}]}}),/无效的任务提醒/);
 assert.equal(organizer.fromOrganizer('templates',request).number,task.number);
 assert.throws(()=>organizer.fromOrganizer('templates',{...request,requestKey:'bad',draft:{...request.draft,source:{kind:'web'}}}),/任务表单无效/);
 const updated=organizer.saveTemplate({...template,name:'新模板',expectedRevision:1});
 assert.throws(()=>organizer.fromOrganizer('templates',{...request,requestKey:'stale'}),/记录已被其他操作更新/);
 const later=organizer.fromOrganizer('templates',{...request,expectedRevision:updated.revision,requestKey:'another-template-use'});
 assert.notEqual(later.number,task.number);
 const idea=organizer.saveIdea({title:'历史灵感',categoryId:'idea'});
 const legacy=tasks.create({title:'历史关联'});
 db.prepare('INSERT INTO audit_logs VALUES(?,?,?,?,?,?)').run('migration:browser-extras','import','workspace','legacy-browser',0,JSON.stringify({notes:[{id:idea.id,taskId:legacy.id}]}));
 assert.equal(organizer.list().ideas[0].taskId,legacy.id);
 const conversion={id:idea.id,expectedRevision:1,requestKey:'new-idea-editor',draft:{title:'转化任务',priority:'none',notes:'人工补充',tags:'标签',repeat:'none',reminders:[]}};
 assert.throws(()=>organizer.fromOrganizer('ideas',conversion),/已关联任务/);
 tasks.transition(legacy.id,'delete',{expectedRevision:legacy.revision});
 assert.equal(organizer.list().ideas[0].taskId,null);
 const linked=organizer.fromOrganizer('ideas',conversion);
 assert.equal(organizer.list().ideas[0].taskId,linked.id);
 tasks.transition(linked.id,'delete',{expectedRevision:linked.revision});
 assert.throws(()=>organizer.fromOrganizer('ideas',conversion),/该任务已删除/);
 assert.equal(organizer.list().ideas[0].taskId,null);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM task_sources WHERE source_scope='organizer:ideas' AND source_id=?").get(idea.id).n,1);
});

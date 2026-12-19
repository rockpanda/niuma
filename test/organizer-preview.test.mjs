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

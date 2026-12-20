import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {migrateLegacy} from '../database/legacy-import.mjs';
import {openPreviewWorkspace} from '../database/preview-mcp.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {snapshotPreviewWorkspace,restorePreviewWorkspace,verifyPreviewRecovery} from '../database/preview-recovery.mjs';
import {ATTACHMENT_LIMIT} from '../database/attachment-service.mjs';

const folder=fileURLToPath(new URL('../dist/',import.meta.url));
const key='synthetic-attachment-preview-key';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function setup(t){
 const root=mkdtempSync(join(tmpdir(),'niuma-attachments-test-')),workspace=join(root,'workspace');
 migrateLegacy({browser:{tasks:[{id:'old',title:'原任务',done:false,created:1,attachments:[{id:'old-file',name:'旧附件.txt',type:'text/plain',size:5}]}],lists:[],attachmentFiles:[{id:'old-file',body:'aGVsbG8='}]},output:workspace});
 const db=openPreviewWorkspace(workspace,{writable:true}),tasks=createTaskService(db);
 let now=Date.now();
 const server=createPreviewServer({db,key,workbenchDirectory:folder,workspaceDirectory:workspace,clock:()=>now});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();rmSync(root,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+server.address().port;
 const login=async()=>{const response=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];};
 const cookie=await login();
 const req=async(path,body,status=200,session=cookie)=>{
  const response=await fetch(origin+path,{headers:{cookie:session,...(body?{origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const result=await response.json();assert.equal(response.status,status,JSON.stringify(result));return result;
 };
 const stage=async(name,bytes,session=cookie,status=201)=>{
  const response=await fetch(origin+'/api/attachments/stage?'+new URLSearchParams({name,mime:'text/plain'}),{method:'POST',headers:{cookie:session,origin,'content-type':'application/octet-stream'},body:bytes});
  const body=await response.json();assert.equal(response.status,status,JSON.stringify(body));return body.token;
 };
 const download=(id,session=cookie)=>fetch(origin+'/api/attachments/download?'+new URLSearchParams({id}),{headers:{cookie:session}});
 return {root,workspace,db,tasks,origin,cookie,login,req,stage,download,advance:ms=>{now+=ms;}};
}

test('原工作台附件：已有文件、上传、任务保存、下载、修订冲突、移除、快照恢复',async t=>{
 const {root,workspace,db,tasks,req,stage,download,origin}=await setup(t);
 assert.equal((await fetch(origin+'/api/attachments/download?id=old-file')).status,401);
 assert.equal(await (await download('old-file')).text(),'hello');
 assert.equal((await req('/api/workspace')).attachmentFiles,true);
 const bytes=Buffer.from('synthetic attachment');
 const token=await stage('计划材料.txt',bytes);
 assert.equal((await download(token)).status,404);
 const task=(await req('/api/tasks/create',{title:'附件和任务原子新建',attachments:{keep:[],add:[token]}},201)).task;
 assert.equal(task.revision,2);
 const file=(await req('/api/workspace')).taskAttachments.find(row=>row.taskId===task.id);
 assert.equal(file.id,token);assert.equal(file.name,'计划材料.txt');
 const response=await download(file.id);assert.equal(response.status,200);
 assert.equal(response.headers.get('content-type'),'application/octet-stream');assert.match(response.headers.get('content-disposition'),/attachment;.*filename\*=UTF-8''/);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 assert.ok(tasks.activities(task.id).some(row=>row.kind==='attachments'&&row.detail.includes('新增 1')));
 const more=await stage('同一内容副本.txt',bytes);
 await req('/api/tasks/update',{id:task.id,expectedRevision:1,patch:{title:'不应该保存'},attachments:{keep:[file.id],add:[more]}},409);
 assert.equal(tasks.get(task.id).title,'附件和任务原子新建');
 assert.equal(db.prepare('SELECT count(*) AS n FROM attachments WHERE task_id=?').get(task.id).n,1);
 const updated=(await req('/api/tasks/update',{id:task.id,expectedRevision:task.revision,patch:{title:'实际修改'},attachments:{keep:[file.id],add:[more]}})).task;
 assert.equal(updated.revision,4);
 assert.equal(readdirSync(join(workspace,'blobs')).filter(name=>name===hash(bytes)).length,1);
 await req('/api/tasks/update',{id:task.id,expectedRevision:updated.revision,patch:{},attachments:{keep:[more],add:[]}});
 assert.equal((await download(file.id)).status,404);assert.deepEqual(Buffer.from(await (await download(more)).arrayBuffer()),bytes);
 const snap=join(root,'snapshot'),restore=join(root,'restore');
 const manifest=await snapshotPreviewWorkspace(workspace,snap);assert.equal(manifest.attachmentBlobs,2);
 await restorePreviewWorkspace(snap,restore);assert.deepEqual(verifyPreviewRecovery(restore),manifest);
 assert.deepEqual(readFileSync(join(restore,'blobs',hash(bytes))),bytes);
});

test('附件无权限／过期／错误关联和写入失败不产生半个任务，校验失败禁止下载',async t=>{
 const {workspace,db,tasks,req,stage,download,login,advance}=await setup(t);
 const other=await login();
 await stage('../无效路径.txt','bad',other,400);
 const first=await stage('文件.txt','first');
 await req('/api/tasks/create',{title:'另一个会话不可消费附件',attachments:{keep:[],add:[first]}},409,other);
 assert.equal(tasks.list().length,1);
 await req('/api/tasks/update',{id:'old',expectedRevision:1,patch:{title:'不应保存'},attachments:{keep:['other-file'],add:[first]}},409);
 assert.equal(tasks.get('old').title,'原任务');
 // A corrupt pre-existing blob must never be overwritten, or produce a partial task.
 const collision=join(workspace,'blobs',hash('first'));writeFileSync(collision,'corrupt');
 const high=db.prepare('SELECT high_water FROM task_number_sequence').get().high_water;
 await req('/api/tasks/create',{title:'异常文件不得入库',attachments:{keep:[],add:[first]}},409);
 assert.equal(tasks.list().length,1);assert.equal(db.prepare('SELECT high_water FROM task_number_sequence').get().high_water,high);
 assert.equal(readFileSync(collision,'utf8'),'corrupt');rmSync(collision);
 advance(20*60*1000+1);
 await req('/api/tasks/create',{title:'过期附件',attachments:{keep:[],add:[first]}},409);
 const token=await stage('新文件.txt','first');
 const task=(await req('/api/tasks/create',{title:'恢复正常',attachments:{keep:[],add:[token]}},201)).task;
 assert.equal(task.number,high+1);
 const content=join(workspace,'blobs',hash('first'));rmSync(content);symlinkSync(join(workspace,'blobs',hash('hello')),content);
 assert.equal((await download(token)).status,409);
 const removed=(await req('/api/tasks/transition',{id:task.id,expectedRevision:task.revision,action:'delete'})).task;
 assert.notEqual(removed.deletedAt,null);assert.equal((await download(token)).status,404);
 assert.equal(ATTACHMENT_LIMIT,50*1024*1024);
});

test('模板和灵感来源创建带附件，重复请求不能替换此前关联附件',async t=>{
 const {req,stage,tasks,db}=await setup(t);
 const note=await req('/api/organizer/ideas/save',{title:'附件灵感',categoryId:'idea'});
 const token=await stage('灵感材料.txt','source');
 const body={id:note.id,expectedRevision:note.revision,requestKey:'one',draft:{title:'来源任务'},attachments:{keep:[],add:[token]}};
 const {task}=await req('/api/organizer/ideas/task',body,201);
 assert.equal(db.prepare('SELECT task_id FROM attachments WHERE id=?').get(token).task_id,task.id);
 const replay=await stage('不要替换.txt','replay');
 await req('/api/organizer/ideas/task',{...body,attachments:{keep:[],add:[replay]}},409);
 assert.equal(tasks.list().length,2);
 assert.equal(db.prepare('SELECT count(*) AS n FROM attachments WHERE task_id=?').get(task.id).n,1);
});

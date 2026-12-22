import {createWorkspaceRefreshQueue,subscribeWorkspaceEvents} from '../frontend/src/api/workspace-live.ts';
import {projectClassicWorkspace,classicLegacyPreferences} from '../frontend/src/workbench/workspace-projection.ts';
import {requestWorkspaceJson} from '../frontend/src/api/transport.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,chmodSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,applyMigrations,migrations} from '../database/sqlite.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {createFilterService} from '../database/filter-service.mjs';
import {migrateLegacy} from '../database/legacy-import.mjs';
import {openPreviewWorkspace} from '../database/preview-mcp.mjs';
import {snapshotPreviewWorkspace,restorePreviewWorkspace,verifyPreviewRecovery} from '../database/preview-recovery.mjs';

const sampleRule={id:'saved-legacy',name:'项目待办',list:'all',query:'项目',tag:'',state:'open',priority:'high',dateMode:'range',from:'2026-12-01',to:'2026-12-31',milestone:false,attachment:true};
const temp=t=>{const dir=mkdtempSync(join(tmpdir(),'niuma-organizer-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;};

test('v3 旧筛选器升级，历史快照仍能校验恢复，原始审计保留',async t=>{
 const root=temp(t),source=join(root,'old'),snap=join(root,'snapshot'),restored=join(root,'restored');
 mkdirSync(source,{mode:0o700});mkdirSync(join(source,'blobs'),{mode:0o700});
 const db=new DatabaseSync(join(source,'workspace.sqlite'));chmodSync(join(source,'workspace.sqlite'),0o600);
 db.exec('PRAGMA foreign_keys=ON');applyMigrations(db,migrations.slice(0,3));
 const original=JSON.stringify({customFilters:[sampleRule,'invalid scalar',null,{id:'bad',name:'损坏筛选器',priority:'wrong'}]});
 db.prepare('INSERT INTO audit_logs VALUES(?,?,?,?,?,?)').run('migration:browser-extras','import','workspace','legacy-browser',0,original);
 db.close();writeFileSync(join(source,'READY.json'),JSON.stringify({counts:{tasks:0},highWater:0}),{mode:0o600});
 const backup=await snapshotPreviewWorkspace(source,snap);assert.equal(backup.schemaVersion,3);
 assert.deepEqual(verifyPreviewRecovery(snap),backup);
 await restorePreviewWorkspace(snap,restored);
 assert.throws(()=>openPreviewWorkspace(restored),/incompatible/);
 const upgraded=openPreviewWorkspace(restored,{writable:true});
 try{
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version,8);
  const filters=createFilterService(upgraded);assert.deepEqual(filters.list(),[{...sampleRule,revision:1}]);
  assert.equal(upgraded.prepare("SELECT detail_json FROM audit_logs WHERE id='migration:browser-extras'").get().detail_json,original);
  filters.remove({id:sampleRule.id,expectedRevision:1});
  assert.deepEqual(applyMigrations(upgraded),{version:8,applied:[]});assert.deepEqual(filters.list(),[]);
 }finally{upgraded.close();}
 assert.deepEqual(verifyPreviewRecovery(snap),backup);
 const old=openPreviewWorkspace(source,{allowOlder:true});assert.equal(old.prepare('PRAGMA user_version').get().user_version,3);old.close();
});

test('新迁移将有效过滤器独立入库，保留旧定义和异常计数',t=>{
 const output=join(temp(t),'new');
 const original=[sampleRule,{...sampleRule,id:'date-invalid',from:'2026-02-31'},'bad'];
 const row=migrateLegacy({browser:{tasks:[],lists:[],customFilters:original},output});
 assert.equal(row.counts.saved_filters,1);assert.ok(row.warnings.some(w=>w.code==='LEGACY_FILTERS_REQUIRE_REVIEW'&&w.count===2));
 const db=openPreviewWorkspace(output);try{
  assert.deepEqual(createFilterService(db).list(),[{...sampleRule,revision:1}]);
  assert.deepEqual(JSON.parse(db.prepare("SELECT detail_json FROM audit_logs WHERE id='migration:browser-extras'").get().detail_json).customFilters,original);
 }finally{db.close();}
});

test('原界面同一 SQLite 快照读取模板、灵感、筛选器、任务活动和附件，写入不回退浏览器',{timeout:10000},async t=>{
 const db=openDatabase(':memory:'),key='synthetic-workbench-key';
 const server=createPreviewServer({db,key,workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url))});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
 const origin='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(origin+'/api/filters')).status,401);
 const session=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
 const cookie=session.headers.get('set-cookie').split(';')[0];
 async function request(path,body){
  const response=await fetch(origin+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const result=await response.json();if(!response.ok)throw Object.assign(Error(result.error),{status:response.status});return result;
 }
 const {id:ignored,...fields}=sampleRule;
 const {filter}=await request('/api/filters/save',fields);
 await assert.rejects(request('/api/filters/save',{...fields,id:filter.id,expectedRevision:0}),{status:409});
 await assert.rejects(request('/api/filters/save',{...fields,from:'2026-02-31'}),{status:400});
 const idea=await request('/api/organizer/ideas/save',{title:'模拟灵感',categoryId:'idea',tags:'素材',body:'示例正文'});
 const {task}=await request('/api/organizer/ideas/task',{id:idea.id,expectedRevision:idea.revision,requestKey:'editor-test',draft:{title:'示例关联任务',tags:'素材'}});
 const template=await request('/api/organizer/templates/save',{name:'模拟模板',steps:['测试'],tags:'素材'});
 await request('/api/tasks/progress',{id:task.id,expectedRevision:task.revision,text:'已核对业务边界'});
 db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('file1',task.id,'合成文件.txt','text/plain',3,'synthetic-digest','blobs/synthetic-digest');
 let legacyWrites=0;
 const ctx={data:{},document:{body:{dataset:{workbenchSqlite:'true'}},addEventListener(){}},location:{origin},URL,
   localStorage:{getItem(){return null},setItem(){legacyWrites++}},defaults:{},colors:['#111'],priorities:{none:['无'],high:['高'],low:['低']},
   fetch:(url,opts)=>fetch(url,{...opts,headers:{...opts?.headers,cookie,...(opts?.method==='POST'?{origin}:{})}}),
   render(){},toast(){},view:'today',dialog:{open:false}};
 ctx.NiumaBoardUI={createWorkspaceRefreshQueue,subscribeWorkspaceEvents,projectClassicWorkspace,classicLegacyPreferences,requestWorkspaceJson:(path,body)=>requestWorkspaceJson(path,body,{origin:ctx.location.origin,fetchImpl:ctx.fetch})};
 runInNewContext(readFileSync(new URL('../dist/workbench-sqlite.js',import.meta.url),'utf8')+'\nglobalThis.refresh=refreshWorkbenchSqlite;globalThis.mutate=runWorkbenchSqliteMutation;',ctx);
 assert.equal(await ctx.refresh(),true);
 assert.equal(ctx.data.taskTemplates[0].id,template.id);
 assert.equal(ctx.data.notes[0].taskId,task.id);
 assert.equal(ctx.data.customFilters[0].id,filter.id);
 assert.equal(ctx.data.tasks[0].attachments[0].name,'合成文件.txt');
 assert.match(ctx.data.tasks[0].activity[0].message,/已核对业务边界/);
 const stale=await ctx.mutate('/api/filters/delete',{id:filter.id,expectedRevision:0},'删除');assert.equal(stale,false);
 assert.equal(ctx.data.customFilters.length,1);
 await ctx.mutate('/api/filters/delete',{id:filter.id,expectedRevision:1},'删除');
 assert.equal(ctx.data.customFilters.length,0);assert.equal(legacyWrites,0);
});

test('独立 Router 工作区的筛选器和附件元数据同样由授权 SQLite 快照读取', {timeout:10000}, async t=>{
 const db=openDatabase(':memory:'),key='synthetic-router-key';
 const server=createPreviewServer({db,key});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
 const origin='http://127.0.0.1:'+server.address().port;
 const session=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
 assert.equal(session.status,200);
 const cookie=session.headers.get('set-cookie').split(';')[0];
 async function request(path,body){
   const response=await fetch(origin+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
   const json=await response.json();if(!response.ok)throw Object.assign(Error(json.error),{status:response.status});return json;
 }
 const {id:ignored,...fields}=sampleRule;
 const {filter}=await request('/api/filters/save',fields);
 const {task}=await request('/api/tasks/create',{title:'合成项目任务',dueDate:'2026-12-21'});
 db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)').run('router-file',task.id,'示例.txt','text/plain',3,'synthetic-digest','blobs/synthetic-digest');
 let snapshot=await request('/api/workspace?kind=daily&day=2026-12-21');
 assert.deepEqual(snapshot.savedFilters,[filter]);
 assert.equal(snapshot.taskAttachments[0].taskId,task.id);
 assert.equal(snapshot.taskAttachments[0].name,'示例.txt');
 const {filter:updated}=await request('/api/filters/save',{...fields,name:'新名称',id:filter.id,expectedRevision:filter.revision});
 await assert.rejects(request('/api/filters/delete',{id:filter.id,expectedRevision:filter.revision}),{status:409});
 await request('/api/filters/delete',{id:filter.id,expectedRevision:updated.revision});
 snapshot=await request('/api/workspace?kind=daily&day=2026-12-21');
 assert.deepEqual(snapshot.savedFilters,[]);
 assert.equal(snapshot.tasks.length,1);
 assert.equal(snapshot.taskAttachments.length,1);
});

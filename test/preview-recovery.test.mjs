import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
let recovery,openPreviewWorkspace,createPreviewServer,migrateLegacy;
try{
 recovery=await import('../database/preview-recovery.mjs');
 ({openPreviewWorkspace}=await import('../database/preview-mcp.mjs'));
 ({createPreviewServer}=await import('../database/preview-server.mjs'));
 ({migrateLegacy}=await import('../database/legacy-import.mjs'));
}catch(error){
 if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||Number(process.versions.node.split('.')[0])>=24) throw error;
}
const fixture=()=>({browser:{
 tasks:[{id:'old-task',title:'模拟的旧任务',created:1,done:false,list:'inbox',attachments:[{id:'file-1',name:'示例.txt',type:'text/plain',size:5}]}],
 lists:[{id:'inbox',name:'样例清单'}], attachmentFiles:[{id:'file-1',body:'aGVsbG8='}],
 reportDrafts:{'day-2026-12-20':{text:'原手写日报'}},
},server:{taskNumberRegistry:{last:18,entries:{'old-task':9,'tombstone':18}}}});
function temp(t){const dir=mkdtempSync(join(tmpdir(),'niuma-preview-recovery-test-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));return dir;}
async function preview(t,db){
 const key='isolated-preview-recovery-key',server=createPreviewServer({db,key});
 server.listen(0,'127.0.0.1'); await once(server,'listening');
 t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const origin='http://127.0.0.1:'+server.address().port;
 const login=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
 assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 return async (path,body,status=200)=>{
   const response=await fetch(origin+'/api/'+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
   const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
 };
}
test('运行中预览在线快照含已提交 WAL，恢复保留手写日报、任务编号及附件，新快照还原随后写入',{skip:!recovery},async t=>{
 const dir=temp(t), workspace=join(dir,'workspace'), checkpoint=join(dir,'first'), later=join(dir,'second'), target=join(dir,'restored');
 migrateLegacy({...fixture(),output:workspace});
 const source=openPreviewWorkspace(workspace,{writable:true});
 t.after(()=>source.close());
 source.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
 const send=await preview(t,source);
 const initial=await send('workspace?kind=daily&day=2026-12-20');
 await send('reports/save',{kind:'daily',day:'2026-12-20',body:'本机编辑并保存，不是报告快照',expectedRevision:initial.report.draft.revision});
 assert.ok(existsSync(join(workspace,'workspace.sqlite-wal')));
 await recovery.snapshotPreviewWorkspace(workspace,checkpoint);
 const task=(await send('tasks/create',{title:'快照后新增的记录'},201)).task;
 assert.equal(task.number,19);
 await recovery.snapshotPreviewWorkspace(workspace,later);
 await recovery.restorePreviewWorkspace(later,target);
 const restored=openPreviewWorkspace(target);
 t.after(()=>restored.close());
 const read=await preview(t,restored);
 const latest=await read('workspace?kind=daily&day=2026-12-20');
 assert.equal(latest.report.draft.body,'本机编辑并保存，不是报告快照');
 assert.equal(latest.tasks.find(x=>x.id==='old-task').number,9);
 assert.equal(latest.tasks.find(x=>x.id===task.id).number,19);
 assert.equal(restored.prepare("SELECT number FROM task_numbers WHERE task_id='tombstone'").get().number,18);
 const attach=restored.prepare('SELECT storage_key FROM attachments').get();
 assert.equal(readFileSync(join(target,attach.storage_key),'utf8'),'hello');
 const prior=openPreviewWorkspace(checkpoint);
 try {assert.equal(prior.prepare('SELECT id FROM tasks WHERE id=?').get(task.id),undefined);}finally{prior.close();}
 assert.deepEqual(recovery.verifyPreviewRecovery(target),recovery.verifyPreviewRecovery(later));
});
test('CLI 只写新目录，发现被替换附件或库内容时拒绝恢复，不留下 READY',{skip:!recovery},async t=>{
 const dir=temp(t), source=join(dir,'workspace'), snap=join(dir,'snap'), target=join(dir,'restore');
 migrateLegacy({...fixture(),output:source});
 const cli=(...args)=>spawnSync(process.execPath,['database/preview-recovery.mjs',...args],{encoding:'utf8'});
 let r=cli('snapshot','--source',source,'--destination',snap);
 assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).attachmentBlobs,1);
 assert.notEqual(cli('restore','--source',snap,'--destination',source).status,0);
 assert.equal(cli('verify','--source',snap).status,0);
 const db=openPreviewWorkspace(snap,{writable:true});
 const row=db.prepare('SELECT storage_key FROM attachments').get();
 db.prepare("UPDATE reports SET body='未记录修改'").run();db.close();
 assert.notEqual(cli('verify','--source',snap).status,0);
 await assert.rejects(recovery.restorePreviewWorkspace(snap,target),/manifest/);
 assert.equal(existsSync(target),false);
 const sourceBlob=join(source,row.storage_key), interloper=join(dir,'interloper');
 rmSync(sourceBlob);
 writeFileSync(interloper,'hello');
 symlinkSync(interloper,sourceBlob);
 await assert.rejects(recovery.snapshotPreviewWorkspace(source,target));
 assert.equal(existsSync(target),false);
 assert.equal(readFileSync(interloper,'utf8'),'hello');
});

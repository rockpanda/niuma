import assert from 'node:assert/strict';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir,readFile,rm,access,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {migrateLegacy} from '../../database/legacy-import.mjs';
import {openPreviewWorkspace} from '../../database/preview-mcp.mjs';
import {snapshotPreviewWorkspace,restorePreviewWorkspace,comparePreviewRecovery} from '../../database/preview-recovery.mjs';
import {createWorkspaceAdapters} from '../../database/workspace-adapters.mjs';
import {createTaskService} from '../../database/task-service.mjs';
import {createJobService} from '../../database/job-service.mjs';

const root=await mkdtemp(join(tmpdir(),'niuma-rollback-rehearsal-'));
const repo=fileURLToPath(new URL('../../',import.meta.url));
const apiOnly=process.argv.includes('--api-only');
const fallback='615ba3a0df8085e460882663b81225a7c7cd707c', legacy='1.2.3';
const key='synthetic-rollback-key-only-for-test';
const isolated={PATH:process.env.PATH||'/usr/bin:/bin',HOME:root,TMPDIR:root};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const programs=[];
const day=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const backup={lists:[],tasks:[
  {id:'old-keep',title:'合成旧备份任务',done:false,date:day(),created:Date.now(),attachments:[{id:'old-file',name:'旧附件.txt',type:'text/plain',size:5}]},
  {id:'old-close',title:'待关闭合成任务',done:false,created:Date.now()},
  {id:'old-delete',title:'待删除合成任务',done:false,created:Date.now()}
],attachmentFiles:[{id:'old-file',body:'aGVsbG8='}]};
const paths=Object.fromEntries(['workspace','baseline','latest','restored','afterBoot','fallbackApp','legacyApp','legacyData','oldWorkspace','oldSnapshot','oldRestored'].map(name=>[name,join(root,name)]));

async function archived(ref,directory){
  await mkdir(directory);
  const archive=execFileSync('git',['archive','--format=tar',ref],{cwd:repo,maxBuffer:32*1024*1024});
  execFileSync('tar',['-xf','-','-C',directory],{input:archive});
}
async function reservePort(){
  const server=createServer();
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;await new Promise(resolve=>server.close(resolve));
  if([4177,64034,64035,64142,64144].includes(port))return reservePort();
  return port;
}
function run(path,argv,{cwd=repo,env=isolated}={}){
  const child=spawn(path,argv,{cwd,env,stdio:['ignore','ignore','pipe']});
  const program={child,exited:false,stderr:''};
  programs.push(program);
  child.stderr.on('data',data=>{if(program.stderr.length<1800)program.stderr+=data.toString().slice(0,1800);});
  child.once('exit',()=>{program.exited=true;});
  child.once('error',error=>{program.exited=true;program.stderr=error.message;});
  return program;
}
async function stop(program){
  if(program.exited)return;
  const exit=once(program.child,'exit');
  program.child.kill();
  const force=setTimeout(()=>program.child.kill('SIGKILL'),1800);
  try{await exit;}finally{clearTimeout(force);}
}
async function poll(check,program,label){
  let reason;
  for(let i=0;i<100;i++){
    if(program?.exited)throw Error(label+': '+program.stderr);
    try{const result=await check();if(result)return result;}catch(error){reason=error;}
    await wait(100);
  }
  throw Error(label,{cause:reason});
}
async function boot(app,workspace){
  const port=await reservePort();
  const origin='http://127.0.0.1:'+port;
  const program=workspace?run(process.execPath,['database/preview-server.mjs','--workspace',workspace,'--port',String(port),'--ui','workbench'],
    {cwd:app,env:{...isolated,NIUMA_PREVIEW_KEY:key}}):run(process.execPath,['server.mjs'],{cwd:app,
      env:{...isolated,NIUMA_OWNER_KEY:key,NIUMA_PORT:String(port),NIUMA_ORIGIN:origin,NIUMA_BIND:'127.0.0.1',NIUMA_DATA_DIR:paths.legacyData}});
  await poll(async()=> (await fetch(origin,{signal:AbortSignal.timeout(300)})).ok,program,'应用未启动');
  return {origin,program};
}
async function connect(origin){
  const headers={origin,'content-type':'application/json'};
  const login=await fetch(origin+'/api/session',{method:'POST',headers,body:JSON.stringify({key})});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const json=async(path,body,status=200)=>{
    const res=await fetch(origin+path,{headers:{cookie,...(body?headers:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    const value=await res.json();assert.equal(res.status,status,JSON.stringify(value));return value;
  };
  return {json,cookie};
}
async function browser(){
  const profile=join(root,'chrome');
  const chrome=process.env.CHROME_BIN??(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome');
  const program=run(chrome,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
    '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{env:process.env});
  const endpoint=(await poll(()=>readFile(join(profile,'DevToolsActivePort'),'utf8'),program,'Chrome 未启动')).split('\n')[0];
  const [target]=await (await fetch('http://127.0.0.1:'+endpoint+'/json/list')).json();
  const ws=new WebSocket(target.webSocketDebuggerUrl);await once(ws,'open');
  let id=0;
  const command=(method,params)=>new Promise((resolve,reject)=>{
    const target=++id;
    const timer=setTimeout(()=>{ws.removeEventListener('message',read);reject(Error('Chrome '+method+' 超时'));},4000);
    function read(event){
      const data=JSON.parse(event.data);if(data.id!==target)return;
      ws.removeEventListener('message',read);clearTimeout(timer);
      if(data.error)reject(Error(JSON.stringify(data.error)));else resolve(data.result);
    }
    ws.addEventListener('message',read);ws.send(JSON.stringify({id:target,method,params}));
  });
  return {program,close:()=>ws.close(),navigate:url=>command('Page.navigate',{url}),evaluate:async(expression)=>{
    const out=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description??out.exceptionDetails.text);
    return out.result.value;
  }};
}

let tab;
try {
  const packaged=await access(join(repo,'MANIFEST.sha256')).then(()=>true,()=>false);
  if(packaged){
    paths.fallbackApp=join(repo,'rehearsal','fallback');
    paths.legacyApp=join(repo,'rehearsal','legacy');
  }else{
    await archived(fallback,paths.fallbackApp);
    await archived(legacy,paths.legacyApp);
  }
  // Preserve a genuine pre-upgrade Schema 007 snapshot with the older binary.
  const legacyInput=join(root,'synthetic-old.json');await writeFile(legacyInput,JSON.stringify(backup));
  execFileSync(process.execPath,['database/niuma-migrate.mjs','--browser',legacyInput,'--apply-to',paths.oldWorkspace],{cwd:paths.fallbackApp,env:isolated});
  const previous=await snapshotPreviewWorkspace(paths.oldWorkspace,paths.oldSnapshot);
  assert.equal(previous.schemaVersion,7);
  await restorePreviewWorkspace(paths.oldSnapshot,paths.oldRestored);
  const previousApp=await boot(paths.fallbackApp,paths.oldRestored);
  assert.ok((await (await connect(previousApp.origin)).json('/api/workspace')).tasks.some(task=>task.id==='old-keep'));
  await stop(previousApp.program);
  // Upgrade a restorable copy, not the retained pre-upgrade snapshot.
  await restorePreviewWorkspace(paths.oldSnapshot,paths.workspace);
  openPreviewWorkspace(paths.workspace,{writable:true}).close();
  await snapshotPreviewWorkspace(paths.workspace,paths.baseline);
  const newApp=await boot(repo,paths.workspace), client=await connect(newApp.origin);
  const write=client.json;
  const original=(await write('/api/workspace')).tasks.find(row=>row.id==='old-keep');
  const bytes='world';
  const stage=await fetch(newApp.origin+'/api/attachments/stage?name=updated.txt&mime=text%2Fplain',{method:'POST',
    headers:{cookie:client.cookie,origin:newApp.origin,'content-type':'application/octet-stream'},body:bytes});
  assert.equal(stage.status,201);const attachment=(await stage.json()).token;
  const updated=(await write('/api/tasks/update',{id:'old-keep',expectedRevision:original.revision,patch:{title:'合成迁移后更新'},
    attachments:{keep:[],add:[attachment]}})).task;
  const third=(await write('/api/tasks/create',{title:'合成迁移后新增'},201)).task;
  const oldTasks=(await write('/api/workspace')).tasks;
  for(const [id,action] of [['old-close','close'],['old-delete','delete']]){
    const prior=oldTasks.find(task=>task.id===id);
    await write('/api/tasks/transition',{id,action,result:'合成处置',expectedRevision:prior.revision});
  }
  const args={kind:'daily',day:day()};
  const draft=(await write('/api/reports/save',{...args,body:'迁移后保存手写内容',expectedRevision:0})).report;
  const report=(await write('/api/reports/body-update',{...args,action:'refresh',expectedRevision:draft.revision})).report;
  const db=openPreviewWorkspace(paths.workspace,{writable:true});
  try{
    createWorkspaceAdapters(db).acceptMeetingRecord({id:'new-hearing',key:'new-hearing',title:'迁移后新增的合成纪要',
      summary:'唯一测试摘要',recordedAt:new Date().toISOString()});
    const jobs=createJobService(db);
    for(const state of ['sent','unknown']){
      const notice=jobs.queueNotification({channel:'weixin',bindingRef:'isolated-only',scheduleKey:'rollback:'+state});
      const lease=jobs.reserveNotification(notice.id);
      if(state==='sent')jobs.settleNotification({id:notice.id,attempt:lease.attempt,outcome:state,receipt:'synthetic'});
    }
  }finally{db.close();}
  const linked=(await write('/api/meetings/task',{id:'new-hearing',draft:{title:'合成纪要关联任务'}},201)).task;
  await stop(newApp.program);
  await snapshotPreviewWorkspace(paths.workspace,paths.latest);
  const difference=comparePreviewRecovery(paths.baseline,paths.latest);
  assert.equal(difference.status,'changes-require-reconciliation');
  for(const table of ['tasks','attachments','meetings','reports','report_body_history','notifications'])assert.ok(difference.tables[table],table);
  assert.deepEqual(difference.attachmentBlobs,{baseline:1,latest:1});
  await restorePreviewWorkspace(paths.latest,paths.restored);
  // A Schema 007 executable must refuse Schema 008. Latest writes can only
  // be recovered with a compatible build; never downgrade the latest database.
  const refusal=spawnSync(process.execPath,['--input-type=module','-e',
    "import {openPreviewWorkspace} from './database/preview-mcp.mjs';openPreviewWorkspace(process.argv[1],{writable:true}).close();",paths.restored],
    {cwd:paths.fallbackApp,env:isolated,encoding:'utf8',timeout:10000});
  assert.notEqual(refusal.status,0);assert.match(refusal.stderr,/Invalid or incompatible migrated workspace|Invalid database schema|schema is newer/i);
  const oldApp=await boot(repo,paths.restored);
  const recovered=await connect(oldApp.origin);
  const workspace=await recovered.json('/api/workspace?'+new URLSearchParams(args));
  assert.equal(workspace.tasks.find(task=>task.id===updated.id).number,original.number);
  assert.equal(workspace.tasks.find(task=>task.id===updated.id).title,updated.title);
  assert.equal(workspace.tasks.find(task=>task.id===third.id).number,third.number);
  assert.equal(workspace.tasks.find(task=>task.id==='old-close').status,'closed');
  assert.ok(!workspace.tasks.some(task=>task.id==='old-delete'));
  assert.ok(workspace.taskOrigins.some(row=>row.taskId===linked.id&&row.hearingRecordId==='new-hearing'));
  const meeting=await recovered.json('/api/meetings/detail?id=new-hearing');
  assert.ok(meeting.tasks.some(task=>task.id===linked.id));
  assert.equal(workspace.report.draft.body,report.body);
  assert.equal(workspace.report.draft.revision,report.revision);
  assert.equal(workspace.report.canUndo,true);
  const file=await fetch(oldApp.origin+'/api/attachments/download?id='+attachment,{headers:{cookie:recovered.cookie}});
  assert.equal(file.status,200);assert.equal(await file.text(),bytes);
  const operations=await recovered.json('/api/operations');
  assert.equal(operations.schedulerMode,'off');
  assert.deepEqual(operations.items.map(row=>[row.state,row.attempt]).sort(),[['sent',1],['unknown',1]]);

  if(!apiOnly){
  tab=await browser();
  await tab.navigate(oldApp.origin);
  await poll(()=>tab.evaluate("Boolean(document.querySelector('#workbench-sqlite-unlock'))"),tab.program,'回退工作台授权页未出现');
  await tab.evaluate(`(()=>{const f=document.querySelector('#workbench-sqlite-unlock');f.elements.key.value=${JSON.stringify(key)};f.requestSubmit();})()`);
  await poll(()=>tab.evaluate("workbenchSqliteState.authenticated&&!document.querySelector('#dialog').open"),tab.program,'回退工作台登录失败');
  await tab.evaluate("navigate('all')");
  await poll(()=>tab.evaluate(`document.querySelector('[data-task="${third.id}"]')?.textContent.includes('合成迁移后新增')`),tab.program,'回退页面未显示新任务');
  }
  await stop(oldApp.program);
  await snapshotPreviewWorkspace(paths.restored,paths.afterBoot);
  assert.equal(comparePreviewRecovery(paths.latest,paths.afterBoot).status,'no-row-changes');
  const reopened=openPreviewWorkspace(paths.restored);
  try{const task=createTaskService(reopened).get('old-delete');assert.ok(task.deletedAt!==null&&task.number===oldTasks.find(t=>t.id===task.id).number);}
  finally{reopened.close();}

  // Separate legacy boot and its actual browser backup importer. Never point
  // v1.2.3 at a SQLite workspace or assert reverse conversion.
  if(!apiOnly){
  const stable=await boot(paths.legacyApp);
  await tab.navigate(stable.origin);
  await poll(()=>tab.evaluate("document.querySelector('#sidebar-version')?.textContent==='v1.2.3'&&typeof navigate==='function'"),tab.program,'稳定版未启动');
  const legacyJson=JSON.stringify({...backup,tasks:backup.tasks.map(task=>({list:'',priority:'none',milestone:false,date:'',time:'',tags:'',notes:'',completedDate:'',...task}))});
  await tab.evaluate(`(()=>{const input=document.querySelector('#import-file'),dt=new DataTransfer();
    dt.items.add(new File([${JSON.stringify(legacyJson)}],'legacy-synthetic-backup.json',{type:'application/json'}));
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await poll(()=>tab.evaluate("Boolean(document.querySelector('#confirm-import'))"),tab.program,'稳定版未识别旧备份');
  await tab.evaluate("document.querySelector('#confirm-import').click()");
  await poll(()=>tab.evaluate("data.tasks.some(task=>task.title==='合成旧备份任务')"),tab.program,'稳定版未恢复旧任务');
  assert.equal(await tab.evaluate("data.tasks.some(task=>task.title==='合成迁移后新增')"),false);
  assert.equal(await tab.evaluate("data.tasks.find(task=>task.id==='old-keep').attachments[0].id"),'old-file');
  assert.equal(await tab.evaluate("planner.syncReadFile('old-file').then(blob=>blob.text())"),'hello');
  }
  console.log('PASS: Schema 007 fallback opens only the pre-upgrade snapshot and refuses 008; current build restores latest state and receipts.'+(apiOnly?' API only; browser and v1.2.3 UI import not tested.':' Browser and v1.2.3 legacy backup import verified.'));
} finally {
  tab?.close();
  for(const program of programs.reverse())await stop(program);
  await rm(root,{recursive:true,force:true});
}

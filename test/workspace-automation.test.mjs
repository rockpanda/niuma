import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkspaceServices} from '../database/workspace-services.mjs';
import {createWorkspaceRunner} from '../database/workspace-runner.mjs';
import {createWorkspaceAi} from '../database/workspace-ai.mjs';
import {createWorkbenchReportAutomation} from '../database/workbench-report-automation.mjs';
import {createWorkbenchModelSettings} from '../database/workbench-model-settings.mjs';
import {createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';
import {createReportDeliverySettings} from '../database/report-delivery-settings.mjs';
import {exportWorkspaceBackup,restoreWorkspaceBackup} from '../database/workbench-json-backup.mjs';
import {recordModelRun,recentModelRuns} from '../database/model-runs.mjs';

function setup(t){
  const workspace=mkdtempSync(join(tmpdir(),'niuma-e2e-'));
  mkdirSync(join(workspace,'blobs'),{mode:0o700});
  const db=openDatabase(join(workspace,'test.sqlite'));
  const date='2026-12-20';
  let now=Date.parse(date+'T21:50:00+08:00');
  const clock=()=>now;
  const calls=[];
  const {tasks,board,catalog,reports}=createWorkspaceServices({db,clock});
  const models=createWorkbenchModelSettings(workspace,{clock,record:e=>recordModelRun(db,e),
    fetcher:async(url,options)=>{
      const body=JSON.parse(options.body),system=body.messages[0].content;
      const input=JSON.parse(body.messages.at(-1).content);
      calls.push(input);
      const output=system.includes('共同原文')?{assignments:[{taskId:input.tasks[0].id,projectId:input.projects[0].id,
        confidence:'high',evidence:'专用迁移交付材料'}]}:
        system.includes('待办提取器')?{intent:'task',confidence:'high',action:input.text}:
        {sections:[{name:'产品方案建设',items:[{project:'示例航空',summary:'准备架构设计资料。'}]}]};
      return Response.json({usage:{prompt_tokens:39,completion_tokens:18},choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
    }});
  const config={providers:[{id:'mock',name:'模拟',format:'openai',baseUrl:'https://synthetic.invalid/v1',
    apiKey:'only-for-tests',noKey:false,models:['private-deployment']}],defaultRoute:{providerId:'mock',model:'private-deployment'},routes:{}};
  models.save(config);
  const make=()=>createWorkspaceAi(db,{workspace,clock,board,models});
  const ai=make();
  const authorize=kind=>ai.change({...ai.view().find(r=>r.kind===kind),confirmed:true,enabled:true});
  t.after(async()=>{await ai.stop();if(db.isOpen)db.close();rmSync(workspace,{recursive:true,force:true});});
  return {workspace,db,date,clock,tasks,board,catalog,reports,models,ai,config,make,authorize,calls,
    advance(){now=Date.parse(date+'T22:00:00+08:00');}};
}

test('独立本机服务无浏览器：受信消息、项目任务、日报生成、模拟本人推送、重启防重和恢复',async t=>{
  const f=setup(t);
  const {db,clock,workspace,ai,reports,models,date}=f;
  const project=f.catalog.createProject({name:'示例航空',aliases:['示航']});
  const receive=createTrustedChannelIntake({binding:{channel:'weixin',account:'owner',bot:'bot'},enabledFrom:clock()-1,clock,receive:ai.receive});
  const event={message_id:'one',from_user_id:'owner',to_user_id:'bot',message_type:1,create_time_ms:clock(),
    item_list:[{type:1,text_item:{text:'示航：准备架构设计资料'}}]};
  await Promise.all([receive(event),receive(event)]);
  assert.equal(f.tasks.list().length,1);
  assert.equal(f.tasks.list()[0].projectId,project.id);
  const settings=createReportDeliverySettings(db,{clock});
  const {revision,...values}=settings.read();
  settings.save({...values,expectedRevision:revision,daily:true});
  const sends=[];
  function runtime(){
    const app=createWorkbenchReportAutomation(db,{workspace,clock,reports,settings,models,
      wechat:{deliveryBinding:()=>({ref:'d'.repeat(64),ready:true})},
      async send(event){sends.push(event);return {outcome:'sent',receipt:'mock'};}});
    const runner=createWorkspaceRunner({reports:app},{clock});
    runner.start();
    return {app,runner};
  }
  const first=runtime();
  first.app.authorize({signature:first.app.describe().signature,confirmed:true});
  f.advance();
  const busy=models.busy;
  models.busy=()=>true;
  await first.runner.tick();
  assert.equal(f.calls.length,0);
  models.busy=busy;
  await Promise.all([first.runner.tick(),first.runner.tick()]);
  await first.runner.stop();
  const second=runtime();await second.runner.tick();await second.runner.stop();
  assert.equal(sends.length,1);
  assert.match(sends[0].text,/示例航空/);
  assert.equal(f.calls.length,1);
  assert.match(JSON.stringify(f.calls),/示例航空/);
  const log=recentModelRuns(db,clock());
  assert.equal(log[0].inputTokens,39);
  assert.equal(log[0].outputTokens,18);
  assert.doesNotMatch(JSON.stringify(log),/only-for-tests|private-deployment|示例航空/);
  const backup=exportWorkspaceBackup(db,workspace);
  assert.doesNotMatch(JSON.stringify(backup),/only-for-tests|private-deployment/);
  const restore=join(workspace,'restored');
  mkdirSync(restore,{mode:0o700});
  mkdirSync(join(restore,'blobs'),{mode:0o700});
  const copy=openDatabase(':memory:');
  try{
    restoreWorkspaceBackup(copy,restore,backup);
    assert.equal(copy.prepare('SELECT count(*) n FROM tasks').get().n,1);
    assert.equal(copy.prepare('SELECT state FROM notifications').get().state,'sent');
  }finally{copy.close();}
});

test('补判授权仅处理新消息，重复输入不重发，授权撤销后停止',async t=>{
  const f=setup(t);
  const event={kind:'weixin',scope:'verified-provider:test',body:'示航迁移材料需要过一遍',id:'one'};
  await f.ai.receive(event);
  assert.equal(f.calls.length,0);
  f.authorize('im');
  await f.ai.receive(event);
  assert.equal(f.calls.length,0);
  const second={...event,id:'two'};
  await Promise.all([f.ai.receive(second),f.ai.receive(second)]);
  assert.equal(f.calls.length,1);
  assert.equal(f.tasks.list().length,1);
  f.ai.change({kind:'im',enabled:false,confirmed:true});
  await f.ai.receive({...event,id:'three'});
  assert.equal(f.calls.length,1);
});

test('归类授权仅对授权后新建的任务生效，重启接续、保留人工留空、支持撤销',async t=>{
  const f=setup(t);
  const project=f.catalog.createProject({name:'示例航空',summary:'专用迁移交付材料'});
  const title='整理专用迁移交付材料';
  const old=f.tasks.create({title});
  f.authorize('project');
  const manual=f.tasks.create({title,manualProjectChoice:true});
  const fresh=f.tasks.create({title});
  await f.ai.stop();
  const next=f.make();
  await next.tick();await next.tick();
  assert.equal(f.tasks.get(old.id).projectId,null);
  assert.equal(f.tasks.get(manual.id).projectId,null);
  assert.equal(f.tasks.get(fresh.id).projectId,project.id);
  assert.equal(f.calls.length,1);
  const [entry]=f.board.recentAssignments();
  assert.equal(f.board.undoAssignment(entry.batchId).undone,1);
  assert.equal(f.tasks.get(fresh.id).projectId,null);
  await next.stop();
});

test('运行器隔离慢作业，停止等待完成，重复启动与并发检查均不重入',async()=>{
  let release,count=0,quick=0;
  const runner=createWorkspaceRunner({slow:{tick(){count++;return new Promise(r=>{release=r;});}},
    fast:{tick(){quick++;}},broken:{tick(){throw Error('private');}}});
  runner.start();runner.start();
  const first=runner.tick();
  await new Promise(r=>setImmediate(r));
  const second=runner.tick();
  await new Promise(r=>setImmediate(r));
  assert.deepEqual([count,quick],[1,2]);
  assert.deepEqual(runner.health().map(r=>r.name),['broken']);
  const idle=runner.stop();release();
  await Promise.all([first,second,idle]);
  await runner.tick();assert.equal(quick,2);
});

test('模型明细上限、按日归档和清理均不保留业务内容',t=>{
  const {db,clock}=setup(t);
  function add(day){
    recordModelRun(db,{feature:'im',model:'secret',state:'ok',startedAt:clock()+day*86400000,elapsedMs:10,text:'private'});
  }
  for(let i=0;i<502;i++)add(0);
  const daily=()=>db.prepare("SELECT detail_json FROM audit_logs WHERE operation='ai_daily'").all();
  assert.equal(db.prepare('SELECT count(*) n FROM ai_runs').get().n,500);
  assert.deepEqual(JSON.parse(daily()[0].detail_json),{total:2,successes:2});
  add(31);
  assert.deepEqual(JSON.parse(daily()[0].detail_json),{total:502,successes:502});
  assert.doesNotMatch(JSON.stringify(recentModelRuns(db,clock())),/secret|private/);
  add(122);
  assert.equal(daily().length,0);
});

test('撤销消息授权会中止所有正在等待的请求',async t=>{
  const f=setup(t);
  const signals=[];
  f.models.assistMessage=(_target,_port,_input,signal)=>new Promise(resolve=>{
    signals.push(signal);
    signal.addEventListener('abort',()=>resolve(null),{once:true});
  });
  f.authorize('im');
  const work=['one','two'].map(id=>f.ai.receive({kind:'weixin',scope:'verified-provider:test',id,body:'示航迁移材料需要过一遍'}));
  await new Promise(r=>setImmediate(r));
  f.ai.change({kind:'im',enabled:false,confirmed:true});
  assert.equal(signals.length,2);
  assert.ok(signals.every(s=>s.aborted));
  await Promise.all(work);
  assert.equal(f.tasks.list().length,0);
});

test('模型占用时不发送，重开 SQLite 和模型配置后仅补判一次',async t=>{
  const f=setup(t);
  f.authorize('im');
  f.models.busy=()=>true;
  const body='示航迁移材料需要过一遍';
  await f.ai.receive({id:'paused',scope:'verified-provider:test',kind:'weixin',body});
  assert.equal(f.calls.length,0);
  assert.equal(f.db.prepare("SELECT state FROM automation_jobs WHERE kind='im-assist'").get().state,'queued');
  await f.ai.stop();
  f.db.close();
  f.advance();
  const {workspace,clock}=f;
  const db=openDatabase(join(workspace,'test.sqlite'));
  const {board,tasks}=createWorkspaceServices({db,clock});
  let calls=0;
  const models=createWorkbenchModelSettings(workspace,{clock,fetcher:async()=>{
    calls++;
    const content=JSON.stringify({intent:'task',confidence:'high',action:body});
    return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
  }});
  const ai=createWorkspaceAi(db,{workspace,clock,board,models});
  try{
    await ai.tick();await ai.tick();
    assert.equal(calls,1);
    assert.equal(tasks.list().length,1);
  }finally{await ai.stop();db.close();}
});

test('消息排队后立即撤权再授权，不向新授权发送旧消息',async t=>{
  const f=setup(t);
  f.authorize('im');
  const event={kind:'weixin',scope:'verified-provider:test',body:'示航迁移材料需要过一遍',id:'revoked'};
  const pending=f.ai.receive(event);
  f.ai.change({kind:'im',enabled:false,confirmed:true});
  f.authorize('im');
  await pending;
  await f.ai.receive(event);
  assert.equal(f.calls.length,0);
  assert.equal(f.tasks.list().length,0);
  await f.ai.receive({...event,id:'after'});
  assert.equal(f.calls.length,1);
});

test('新任务归类区分模型失败、依据不足和人工更新，避免记录虚假成功',async t=>{
  const f=setup(t);
  f.catalog.createProject({name:'示例航空',summary:'专用迁移交付材料'});
  f.authorize('project');
  for(const [code,assist] of [
    ['MODEL_UNAVAILABLE',async()=>{throw Error('private');}],
    ['MODEL_UNAVAILABLE',async()=>({})],
    ['EVIDENCE_INSUFFICIENT',async()=>({assignments:[]})],
    ['SOURCE_CHANGED',async task=>{
      f.tasks.update(task.id,{title:'已手动修改'},{expectedRevision:task.revision});
      return {assignments:[]};
    }]
  ]){
    const task=f.tasks.create({title:'整理专用迁移交付材料'});
    f.models.assistProject=()=>assist(task);
    await f.ai.tick();
    const job=f.db.prepare("SELECT state,last_error_code code FROM automation_jobs WHERE kind='project-assist' ORDER BY rowid DESC LIMIT 1").get();
    assert.equal(job.code,code);
    assert.equal(job.state,code==='MODEL_UNAVAILABLE'?'failed':'cancelled');
    assert.equal(f.tasks.get(task.id).projectId,null);
  }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDesktopRelease} from '../database/desktop-local-release.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';
import {spawnSync} from 'node:child_process';
import {request as httpRequest} from 'node:http';
import {mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('桌面测试组件通过符号链接路径实际执行自检并恢复任务',t=>{
  const temp=mkdtempSync(join(tmpdir(),'niuma-native-entry-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const alias=join(temp,'project');
  symlinkSync(fileURLToPath(new URL('../',import.meta.url)),alias,'dir');
  const run=spawnSync(process.execPath,[join(alias,'database','rc-desktop-entry.mjs'),'--self-test'],{encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/牛马罗盘桌面测试版自检通过/);
});

test('本地正式版的启动器实际执行隔离数据回读和正式版本标签自检',()=>{
  const entry=fileURLToPath(new URL('../database/rc-desktop-entry.mjs',import.meta.url));
  const run=spawnSync(process.execPath,[entry,'--self-test'],{
    env:{...process.env,NIUMA_DESKTOP_LOCAL_RELEASE:'1'},encoding:'utf8',timeout:15000
  });
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/牛马罗盘本地版自检通过/);
});

test('本地正式版保持用户指定的固定本机端口',()=>{
  assert.equal(localDesktopRelease.port,65432);
});

test('本地版仅接受短时一次性启动凭证；测试版仍使用手输口令',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-desktop-launch-'));
  let now=Date.now();
  const key='desktop-launch-test-key';
  const local=await startDesktopCandidate({workspace:join(root,'local'),key,port:0,localRelease:true,clock:()=>now});
  const preview=await startDesktopCandidate({workspace:join(root,'preview'),key,port:0});
  t.after(async()=>{await Promise.all([local.close(),preview.close()]);rmSync(root,{recursive:true,force:true});});
  const post=(app,path,body,headers={})=>fetch(app.origin+path,{method:'POST',
    headers:{origin:app.origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const open=(ticket,headers)=>post(local,'/api/desktop-session',{ticket},headers);
  const workspace=(app,cookie)=>fetch(app.origin+'/api/workspace',{headers:cookie?{cookie}:{}});
  assert.equal((await workspace(local)).status,401);
  assert.equal((await post(local,'/api/session',{key})).status,404);
  const ticket=local.issueDesktopLaunch();
  assert.equal((await open(ticket,{origin:'https://example.test'})).status,403);
  const attempts=await Promise.all([open(ticket),open(ticket)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,401]);
  const header=attempts.find(r=>r.ok).headers.get('set-cookie');
  assert.match(header,/^niuma_desktop_local=.*; Path=\/api\/; HttpOnly; SameSite=Strict/);
  const cookie=header.split(';')[0];
  assert.equal((await workspace(local,cookie)).status,200);
  assert.equal((await workspace(preview,cookie)).status,401);
  const expired=local.issueDesktopLaunch();
  now+=60_000;
  assert.equal((await open(expired)).status,401);
  const html=await (await fetch(local.origin)).text();
  assert.match(html,/data-niuma-local-launch="true"/);
  assert.match(html,/<img class="brand-mark brand-mark-local" src="\/compass-mark\.svg"/);
  assert.match(html,/<link rel="icon" href="\/compass-mark\.svg"/);
  assert.doesNotMatch(html,/brand-mark" data-icon="panels"/);
  const icon=await fetch(local.origin+'/compass-mark.svg');
  assert.equal(icon.status,200);
  assert.match(icon.headers.get('content-type'),/^image\/svg\+xml/);
  const logo=await icon.text();
  assert.match(logo,/#434856/);
  assert.match(logo,/#C2B0FF/);
  assert.equal(preview.issueDesktopLaunch,undefined);
  const previewHTML=await (await fetch(preview.origin)).text();
  assert.doesNotMatch(previewHTML,/data-niuma-local-launch|compass-mark\.svg/);
  assert.match(previewHTML,/brand-mark" data-icon="panels"/);
  const legacy=await post(preview,'/api/session',{key});
  assert.equal(legacy.status,200);
  assert.match(legacy.headers.get('set-cookie'),/^niuma_preview=/);
  const operations=async(app,cookie)=>(await fetch(app.origin+'/api/operations',{headers:{cookie}})).json();
  const formal=await operations(local,cookie);
  assert.equal(formal.kind,'notifications');
  assert.equal(Object.hasOwn(formal,'legacyWechat'),false);
  assert.deepEqual((await operations(preview,legacy.headers.get('set-cookie').split(';')[0])).legacyWechat,{commands:{},outbound:{}});
});

test('正式版旧备份可预览并导入，写入后拒绝覆盖且附件完整',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-old-backup-local-'));
  const workspace=join(root,'workspace');
  const key='local-backup-test-owner';
  let app=await startDesktopCandidate({workspace,key,port:0,localRelease:true});
  t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true});});
  const post=(path,body,cookie)=>fetch(app.origin+path,{method:'POST',headers:{origin:app.origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const signIn=async()=> (await post('/api/desktop-session',{ticket:app.issueDesktopLaunch()})).headers.get('set-cookie').split(';')[0];
  const cookie=await signIn();
  const backup={lists:[{id:'list1',name:'导入清单'}],tasks:[
    {id:'task1',title:'导入对照任务',done:false,created:1,list:'list1',attachments:[{id:'a1',name:'示例.txt',type:'text/plain',size:3}]}
  ],attachmentFiles:[{id:'a1',body:'YWJj'}],settings:{apiKey:'never-import-me'}};
  const check='/api/legacy-import/check',apply='/api/legacy-import/apply';
  const snapshot=async cookie=>(await (await fetch(app.origin+'/api/workspace',{headers:{cookie}})).json()).tasks;
  assert.equal((await post(check,{backup})).status,401);
  assert.equal((await post(check,{backup:{...backup,attachmentFiles:[]} },cookie)).status,422);
  assert.deepEqual(await snapshot(cookie),[]);
  const checked=await post(check,{backup},cookie);
  assert.equal(checked.status,200);
  const {previewId,counts}=await checked.json();
  assert.equal(counts.tasks,1);
  assert.equal(counts.attachments,1);
  assert.deepEqual(await snapshot(cookie),[]);
  const swapped=structuredClone(backup);swapped.tasks[0].title='不能对换';
  assert.equal((await post(apply,{backup:swapped,previewId},cookie)).status,409);
  assert.equal((await post(apply,{backup,previewId},cookie)).status,201);
  assert.equal((await post(apply,{backup,previewId},cookie)).status,409);
  assert.deepEqual((await snapshot(cookie)).map(r=>r.title),['导入对照任务']);
  await app.close();app=await startDesktopCandidate({workspace,key,port:0,localRelease:true});
  const reopened=await signIn();
  assert.equal((await post(check,{backup},reopened)).status,409);
  assert.equal(await (await fetch(app.origin+'/api/attachments/download?id=a1',{headers:{cookie:reopened}})).text(),'abc');
});

test('新版工作区 JSON 可原样恢复编号、来源和附件，但不恢复旧绑定',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-modern-backup-local-'));
  const key='workbench-json-test-owner';
  const open=name=>startDesktopCandidate({workspace:join(root,name),key,port:0,localRelease:true});
  const from=await open('source'),to=await open('target');
  t.after(async()=>{await Promise.all([from.close(),to.close()]);rmSync(root,{recursive:true,force:true});});
  async function client(app){
    const origin=app.origin;
    const start=await fetch(origin+'/api/desktop-session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({ticket:app.issueDesktopLaunch()})});
    const cookie=start.headers.get('set-cookie').split(';')[0];
    return (path,body)=>fetch(origin+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  }
  const a=await client(from),b=await client(to);
  const legacy={lists:[],tasks:[{id:'preserve-task',title:'保留编号的任务',done:false,created:1,
    attachments:[{id:'file1',name:'记录.txt',type:'text/plain',size:3}]}],attachmentFiles:[{id:'file1',body:'YWJj'}]};
  const c=await (await a('/api/legacy-import/check',{backup:legacy})).json();
  assert.equal((await a('/api/legacy-import/apply',{backup:legacy,previewId:c.previewId})).status,201);
  assert.equal((await a('/api/reports/save',{kind:'daily',day:'2026-12-20',expectedRevision:0,body:'人工保存的日报'})).status,200);
  const backup=await (await a('/api/workspace-backup')).json();
  assert.equal(backup.format,'niuma-workspace-json-v1');
  assert.ok(backup.rows.reports.some(r=>r.body==='人工保存的日报'));
  const bad=structuredClone(backup);bad.blobs[Object.keys(bad.blobs)[0]]='YWRj';
  assert.equal((await b('/api/legacy-import/check',{backup:bad})).status,422);
  const preview=await (await b('/api/legacy-import/check',{backup})).json();
  assert.equal(preview.kind,'workspace');assert.equal(preview.counts.tasks,1);
  assert.equal((await b('/api/legacy-import/apply',{backup,previewId:preview.previewId})).status,201);
  const saved=await (await b('/api/workspace-backup')).json();
  assert.deepEqual(saved.rows.task_numbers,backup.rows.task_numbers);
  assert.deepEqual(saved.rows.reports,backup.rows.reports);
  assert.deepEqual(saved.blobs,backup.blobs);
  assert.equal((await (await b('/api/channels/weixin/status')).json()).state,'unbound');
  assert.equal((await b('/api/legacy-import/check',{backup})).status,409);
});

test('正式听记接收独立授权、会话隔离、幂等回读并支持撤销',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-hearing-local-'));
  const key='local-hearing-separate-owner';
  const app=await startDesktopCandidate({workspace:join(root,'workspace'),key,port:0,localRelease:true});
  t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true});});
  const {origin}=app;
  const send=(path,body,headers)=>fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const login=await send('/api/desktop-session',{ticket:app.issueDesktopLaunch()},{origin});
  const owner={origin,cookie:login.headers.get('set-cookie').split(';')[0]};
  const settings='/api/settings/hearing-receiver',rootApi='/api/collab/hearing/';
  // A trusted machine client does not emit browser Sec-Fetch headers.
  const inbound=(path,headers={},body)=>new Promise((resolve,reject)=>{
    const req=httpRequest(origin+path,{method:body?'POST':'GET',headers:{...headers,...(body?{'Content-Type':'application/json'}:{})}},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve({status:res.statusCode,json:async()=>JSON.parse(Buffer.concat(chunks))}));
    });
    req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
  assert.equal((await inbound(rootApi+'receiver')).status,401);
  assert.equal((await send(settings,{action:'issue',confirmed:true},{origin})).status,401);
  const issue=async()=>await (await send(settings,{action:'issue',confirmed:true},owner)).json();
  let grant=await issue();
  assert.match(grant.token,/^hearing_/);
  assert.deepEqual(grant.receipts,{meetings:0,tasks:0,lastReceiptAt:null});
  const header={authorization:'Bearer '+grant.token};
  assert.equal((await inbound(rootApi+'receiver',header)).status,200);
  assert.equal((await inbound(rootApi+'receiver',{...header,...owner})).status,403);
  const record={idempotencyKey:'record:fixture-meeting',title:'隔离听记示例',summary:'核对样例交付范围',recordedAt:'2026-12-20T22:00:00+08:00'};
  const first=await inbound(rootApi+'records',header,record);assert.equal(first.status,201);
  const id=(await first.json()).id;
  assert.deepEqual(await (await inbound(rootApi+'records',header,record)).json(),{id});
  const project=(await (await send('/api/projects/create',{name:'样例交付'},owner)).json()).project;
  const draft={recordId:id,idempotencyKey:'task:fixture-meeting-1',title:'核对样例交付范围',projectName:project.name,confirmed:true};
  const task=await inbound(rootApi+'tasks',header,draft);
  assert.equal(task.status,201);
  const taskId=(await task.json()).id;
  assert.equal((await (await inbound(rootApi+'tasks?id='+taskId,header)).json()).status,'imported');
  const authorize=async(agent,write)=>(await (await send('/api/settings/agents',{action:'grant',agent,write,reports:false,confirmed:true},owner)).json()).token;
  const reader=await authorize('meeting-reader',false),editor=await authorize('meeting-editor',true);
  const call=async(token,name,args)=>{
    const reply=await send('/api/agent/v1/tools',{method:'tools/call',name,arguments:args},{origin,authorization:'Bearer '+token});
    assert.equal(reply.status,200);
    return JSON.parse((await reply.json()).content[0].text);
  };
  const [item]=(await call(reader,'list_tasks',{q:draft.title})).items;
  assert.equal(item.id,taskId);
  assert.equal(item.projectId,project.id);
  const update={number:item.number,expectedRevision:item.revision,progress:'已核对',confirmed:true,idempotencyKey:'meeting-progress'};
  assert.equal((await call(reader,'record_progress',update)).error,'NOT_ALLOWED');
  const result=await call(editor,'record_progress',update);
  assert.equal(result.revision,item.revision+1);
  assert.equal((await inbound(rootApi+'tasks',header,draft)).status,200);
  assert.equal((await send('/api/tasks/transition',{id:taskId,expectedRevision:result.revision,action:'delete'},owner)).status,200);
  assert.equal((await inbound(rootApi+'tasks?id='+taskId,header)).status,410);
  assert.equal((await inbound(rootApi+'tasks',header,draft)).status,410);
  grant=await issue();
  assert.equal((await inbound(rootApi+'receiver',header)).status,401);
  assert.equal(grant.source,'external-agent');
  assert.equal(grant.automaticSync,false);
  assert.equal(grant.receipts.meetings,1);
  assert.equal(grant.receipts.tasks,1);
  assert.ok(grant.receipts.lastReceiptAt>0);
  assert.doesNotMatch(JSON.stringify(grant.receipts),/隔离听记|核对样例|fixture|hearing_/);
  const next={authorization:'Bearer '+grant.token};
  assert.equal((await inbound(rootApi+'receiver',next)).status,200);
  assert.equal((await send(settings,{action:'revoke',confirmed:true},owner)).status,200);
  assert.equal((await inbound(rootApi+'receiver',next)).status,401);
});

test('固定启动文件沿用正式版会话，并支持重开、停止和恢复数据',()=>{
  const entry=fileURLToPath(new URL('../database/local-command-entry.mjs',import.meta.url));
  const run=spawnSync(process.execPath,[entry,'--self-test'],{
    env:{...process.env,NIUMA_LOCAL_GENERATION:'1.3.9-abcdef123456'},encoding:'utf8',timeout:15000
  });
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/启动文件自检通过/);
});

test('源码试用只接受新工作区、随机端口和独立 Vue 入口',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-tryout-guard-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const options={workspace:join(root,'workspace'),key:'synthetic-tryout-only',localRelease:true,routed:true,tryout:true,port:0};
  for(const override of [{port:localDesktopRelease.port},{routed:false},{localRelease:false},{acceptance:true}]){
    await assert.rejects(startDesktopCandidate({...options,...override}),/源码试用仅支持/);
  }
  await assert.rejects(startDesktopCandidate({...options,workspace:root}),/必须新建工作区/);
});

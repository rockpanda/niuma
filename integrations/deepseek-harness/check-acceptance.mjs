// macOS only. Exercise the actual release archives, never the installed launcher.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {acceptanceRelease as rc} from '../../database/acceptance-release.mjs';

import {localDesktopRelease as stable} from '../../database/desktop-local-release.mjs';

const local=process.argv.includes('--local');
const target=local?stable:rc;
const releases=fileURLToPath(new URL('../../releases/',import.meta.url));
const root=await mkdtemp(join(tmpdir(),'niuma-acceptance-'));
const candidate=join(root,'target',local?'牛马罗盘本地版.app/Contents':'牛马罗盘验收版-v'+rc.version);
const old=join(root,'prior/牛马罗盘本地版.app/Contents/Resources/workbench');
const next=join(candidate,local?'Resources/workbench':'workbench');
const day='2026-12-20';
const settings='/api/settings/notifications';
const snapshot='/api/workspace?kind=daily&day='+day;
const exportPath='/api/workspace-backup';

async function run(build,folder,verify){
  const {startDesktopCandidate}=await import(pathToFileURL(join(build,'database/rc-desktop-entry.mjs')));
  const app=await startDesktopCandidate({workspace:join(root,folder),key:randomBytes(24).toString('hex'),
    port:0,localRelease:true,routed:true,acceptance:!local&&build===next});
  try{
    const {origin}=app;
    const headers={origin,'content-type':'application/json'};
    const login=await fetch(origin+'/api/desktop-session',{method:'POST',headers,body:JSON.stringify({ticket:app.issueDesktopLaunch()})});
    assert.equal(login.status,200);
    headers.cookie=login.headers.get('set-cookie').split(';')[0];
    const api=async(path,body)=>{
      const r=await fetch(origin+path,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
      assert.ok(r.ok,path+' '+r.status);
      return r.json();
    };
    const html=await (await fetch(origin,{headers})).text();
    assert.ok(html.includes('data-niuma-version="v'+(build===next?target.version:'1.4.0')+'"'));
    await verify(api,new URL(origin).port);
  }finally{await app.close();}
}

async function restore(api,backup){
  const {previewId}=await api('/api/legacy-import/check',{backup});
  await api('/api/legacy-import/apply',{backup,previewId});
}

async function agentCheck(api,port,harness,replay){
  const agent=harness?'rc-writer':'rc-reader';
  const manage=body=>api('/api/settings/agents',{agent,confirmed:true,...body});
  const {token}=await manage({action:'grant',write:harness,reports:false});
  const client=new Client({name:'acceptance-check',version:'1'},{capabilities:{}});
  const args=harness?[join(next,'integrations/deepseek-harness/server.mjs'),'--workspace-v1']:[join(next,'database/agent-mcp.mjs')];
  try{
    await client.connect(new StdioClientTransport({command:join(candidate,local?'Helpers/node':'runtime/bin/node'),args,
      env:{NIUMA_AGENT_PORT:port,NIUMA_AGENT_TOKEN:token}}));
    const {tools}=await client.listTools();
    assert.equal(tools.some(t=>t.name==='create_task'),harness);
    const list=await client.callTool({name:'list_tasks',arguments:{limit:5}});
    assert.match(list.content[0].text,/合成历史任务/);
    if(harness){
      const result=await client.callTool({name:'submit_task_command',arguments:{
        action:'create',confirmed:true,idempotencyKey:'rc-create-once',title:'合成直连任务'}});
      assert.equal(result.structuredContent?.state,'applied');
      assert.equal(result.structuredContent.replayed,replay);
    }
    await manage({action:'revoke'});
    const denied=await client.callTool({name:'list_tasks',arguments:{}});
    assert.equal(denied.isError,true);
    assert.match(denied.content[0].text,/AUTH_EXPIRED/);
  }finally{await client.close();}
}

try{
  for(const [folder,version] of [['prior','Local-1.4.0'],['target',local?'Local-'+stable.version:rc.version]]){
    execFileSync('/usr/bin/ditto',['-x','-k',join(releases,'Niuma-Compass-'+version+'-macOS-AppleSilicon.zip'),join(root,folder)]);
  }
  let original,updated;
  const {migrateLegacy}=await import(pathToFileURL(join(old,'database/legacy-import.mjs')));
  migrateLegacy({
    output:join(root,'upgrade'),
    browser:{lists:[],tasks:[{id:'im-historical',title:'合成历史任务',created:1,done:false,
      attachments:[{id:'old-file',name:'记录.txt',type:'text/plain',size:3}]}],attachmentFiles:[{id:'old-file',body:'YWJj'}]},
    server:{taskNumberRegistry:{entries:{'im-historical':42},last:42},
      imIntake:[{id:'historical',key:'weixin:synthetic',source:'weixin',created:day+'T01:00:00Z',status:'imported',text:'合成历史任务'}]}
  });
  await run(old,'upgrade',async api=>{
    const [task]=(await api(snapshot)).tasks;
    await api('/api/tasks/progress',{id:task.id,expectedRevision:task.revision,text:'合成进展'});
    await api('/api/reports/save',{kind:'daily',day,expectedRevision:0,body:'手工保留日报'});
    await api('/api/reviews/save',{kind:'daily',occurredOn:day,body:{summary:'合成复盘'}});
    const {revision,...base}=(await api(settings)).settings;
    await api(settings,{...base,clock:'21:45',expectedRevision:revision});
    original=await api(exportPath);
    assert.ok(original.rows.reports.length&&Object.keys(original.blobs).length);
  });
  async function compare(api,count){
    const data=await api(snapshot),backup=await api(exportPath);
    assert.equal(data.tasks.length,count);
    assert.equal(data.tasks.find(t=>t.id==='im-historical')?.number,42);
    assert.equal(backup.rows.task_sources.length,count);
    assert.equal(data.reviews.length,1);
    assert.equal(data.report.draft.body,'手工保留日报');
    assert.ok(data.taskActivities.some(row=>JSON.stringify(row).includes('合成进展')));
    assert.deepEqual(backup.blobs,original.blobs);
    for(const table of ['task_numbers','task_sources','messages','reports','reviews']){
      for(const row of original.rows[table])assert.ok(backup.rows[table].some(item=>JSON.stringify(item)===JSON.stringify(row)),table);
    }
    assert.equal((await api(settings)).settings.clock,'21:45');
  }
  await run(next,'restore',async api=>{await restore(api,original);await compare(api,1);});
  console.log('1.4 JSON →',target.version,'恢复通过');
  await run(next,'upgrade',async(api,port)=>{
    await compare(api,1);
    await agentCheck(api,port,false,false);
    await agentCheck(api,port,true,false);
    await compare(api,2);
    updated=await api(exportPath);
  });
  console.log('1.4 SQLite → 新版、双客户端授权、读写和撤权通过');
  await run(old,'fallback',async api=>{await restore(api,updated);await compare(api,2);});
  console.log('新版 JSON → 1.4 恢复通过');
  await run(old,'upgrade',api=>compare(api,2));
  await run(next,'upgrade',async(api,port)=>{
    await agentCheck(api,port,true,true);
    await compare(api,2);
  });
  console.log('新版 → 1.4 → 新版 复开及重复请求去重通过');
}finally{await rm(root,{recursive:true,force:true});}

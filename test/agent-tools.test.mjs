import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

const date='2026-12-21';
async function setup(t){
  let now=Date.parse(date+'T11:00:00+08:00'),app,cookie;
  const root=mkdtempSync(join(tmpdir(),'niuma-agent-'));
  const settings='/api/settings/agents',tools='/api/agent/v1/tools';
  async function post(path,body,extra={}){
    const res=await fetch(app.origin+path,{method:'POST',headers:{origin:app.origin,'content-type':'application/json',...extra},body:JSON.stringify(body)});
    return {status:res.status,body:await res.json(),headers:res.headers};
  }
  async function restart(){
    await app?.close();
    app=await startDesktopCandidate({workspace:join(root,'workspace'),key:'synthetic-key-only',clock:()=>now,localRelease:true,routed:true,port:0});
    const login=await post('/api/desktop-session',{ticket:app.issueDesktopLaunch()});
    cookie=login.headers.get('set-cookie').split(';')[0];
  }
  t.after(async()=>{await app?.close();rmSync(root,{recursive:true,force:true});});
  await restart();
  const manage=body=>post(settings,{confirmed:true,...body},{cookie});
  async function grant(agent,write=false,reports=false){
    const res=await manage({action:'grant',agent,write,reports});
    assert.equal(res.status,200);
    return res.body.token;
  }
  const request=(token,body)=>post(tools,body,{authorization:'Bearer '+token});
  const list=token=>request(token,{method:'tools/list'});
  async function call(token,name,args){
    const result=await request(token,{method:'tools/call',name,arguments:args});
    assert.equal(result.status,200);
    const value=JSON.parse(result.body.content[0].text);
    if(!result.body.isError)assert.deepEqual(value,result.body.structuredContent);
    return value;
  }
  const status=()=>fetch(app.origin+settings,{headers:{cookie}}).then(r=>r.json());
  const restore=async()=>{
    const backup={tasks:[{id:'restored',done:false,created:1,title:'导入任务'}],lists:[]};
    const check=await post('/api/legacy-import/check',{backup},{cookie});
    assert.equal(check.status,200);
    const applied=await post('/api/legacy-import/apply',{backup,previewId:check.body.previewId},{cookie});
    assert.equal(applied.status,201);
  };
  return {grant,call,restart,list,manage,status,restore,expire(){now+=3600000;},port:new URL(app.origin).port};
}
const draft={confirmed:true,idempotencyKey:'agent-test-one',title:'验证任务'};
test('两个独立 Agent 写入同一修订只成功一次，重启后仍能识别原回执',async t=>{
  const f=await setup(t);
  const a=await f.grant('agent-a',true),b=await f.grant('agent-b',true,true);
  const create=args=>f.call(a,'create_task',args);
  assert.equal((await create({...draft,confirmed:false})).error,'INVALID_INPUT');
  assert.equal((await create({...draft,agent:'agent-b'})).error,'INVALID_INPUT');
  const first=await create(draft);
  assert.equal(first.revision,1,JSON.stringify(first));
  assert.equal((await create({...draft,title:'不同内容'})).error,'KEY_CONFLICT');
  const params={number:first.number,expectedRevision:1,confirmed:true,idempotencyKey:'progress-key',progress:'完成初步校对'};
  const results=await Promise.all([a,b].map(token=>f.call(token,'record_progress',params)));
  assert.equal(results.filter(r=>r.revision===2).length,1);
  assert.equal(results.filter(r=>r.error==='REVISION_CONFLICT').length,1);
  const winner=results[0].revision?a:b;
  assert.equal((await f.call(winner,'record_progress',params)).replayed,true);
  const close={number:first.number,expectedRevision:2,confirmed:true,idempotencyKey:'close-key',result:'不再推进'};
  assert.equal((await f.call(b,'close_task',close)).status,'closed');
  assert.equal((await f.call(b,'close_task',close)).replayed,true);
  assert.equal((await f.call(b,'get_report_materials',{kind:'day',date})).items[0].closedInPeriod,true);
  const other=await f.call(b,'create_task',draft);
  assert.notEqual(other.number,first.number);
  assert.equal((await f.call(b,'complete_task',{...close,number:other.number,expectedRevision:1,idempotencyKey:'complete-key'})).status,'done');
  await f.restart();
  assert.equal((await f.list(a)).status,401);
  const next=await f.grant('agent-a',true);
  const same=await f.call(next,'create_task',draft);
  assert.equal(same.number,first.number);assert.equal(same.replayed,true);
  const audit=await f.status();
  assert.equal(audit.writes.length,5);
  assert.equal(audit.writes[0].action,'complete_task');
  assert.ok(!JSON.stringify(audit).includes(next));
  const page=await f.call(next,'list_tasks',{limit:1});
  assert.equal(page.total,2);assert.equal(page.nextOffset,1);
  assert.deepEqual(page.items[0].sources,['mcp']);
  assert.equal(page.items[0].status,'closed');
  assert.equal((await f.call(next,'list_tasks',{offset:page.nextOffset})).items[0].status,'done');
});
test('权限独立、默认只读、即时撤销与自动到期',async t=>{
  const f=await setup(t);
  const token=await f.grant('readonly');
  assert.deepEqual((await f.list(token)).body.tools.map(r=>r.name),['list_tasks','list_catalog']);
  assert.equal((await f.call(token,'create_task',draft)).error,'NOT_ALLOWED');
  assert.equal((await f.call(token,'get_report',{kind:'day',date})).error,'NOT_ALLOWED');
  const second=await f.grant('second',true,true);
  assert.equal((await f.call(second,'send_report',{})).error,'NOT_ALLOWED');
  const res=await f.manage({action:'revoke',agent:'readonly'});
  assert.ok(!JSON.stringify(res.body).includes(second));
  assert.equal((await f.list(token)).status,401);
  assert.equal((await f.list(second)).status,200);
  f.expire();
  assert.equal((await f.list(second)).status,401);
});
test('独立 stdio MCP 通过工作台读写，不需要数据库路径',async t=>{
  const f=await setup(t);
  const token=await f.grant('stdio',true);
  const child=spawn(process.execPath,[fileURLToPath(new URL('../database/agent-mcp.mjs',import.meta.url))],
    {env:{NIUMA_AGENT_PORT:f.port,NIUMA_AGENT_TOKEN:token},stdio:['pipe','pipe','pipe']});
  let out='',err='';
  child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);
  const exit=once(child,'close');
  child.stdin.end([['initialize',{protocolVersion:'2025-06-18'}],['tools/list'],['tools/call',{name:'create_task',arguments:draft}]]
    .map(([method,params],id)=>JSON.stringify({id,jsonrpc:'2.0',method,params})).join('\n')+'\n');
  assert.equal((await exit)[0],0,err);
  assert.ok(!(out+err).includes(token));
  const [init,list,created]=out.trim().split('\n').map(line=>JSON.parse(line).result);
  assert.equal(init.serverInfo.name,'niuma-workbench');
  assert.ok(list.tools.some(r=>r.name==='record_progress'));
  assert.ok(list.tools.every(tool=>tool.outputSchema.properties.version.const===1));
  assert.equal(JSON.parse(created.content[0].text).number,1);
  assert.equal((await f.call(token,'list_tasks',{})).total,1);
});

test('导入新数据后，空工作区签发的临时授权不再有效',async t=>{
  const f=await setup(t);
  const token=await f.grant('initial');
  await f.restore();
  assert.equal((await f.list(token)).status,401);
  assert.equal((await f.status()).grants.length,0);
});

test('截止时间需要配套日期，按日期筛选使用闭区间并排除无期限任务',async t=>{
  const f=await setup(t),token=await f.grant('calendar',true);
  const create=args=>f.call(token,'create_task',{...draft,...args});
  assert.equal((await create({dueTime:'12:00'})).error,'INVALID_INPUT');
  assert.equal((await create({dueDate:date,dueTime:'25:00'})).error,'INVALID_INPUT');
  await create({dueDate:date,dueTime:'12:00'});
  await create({idempotencyKey:'no-deadline'});
  const list=args=>f.call(token,'list_tasks',args);
  assert.equal((await list({})).total,2);
  assert.equal((await list({from:date,until:date})).total,1);
  assert.equal((await list({from:'2026-12-22'})).total,0);
  assert.equal((await list({until:'2026-12-20'})).total,0);
  assert.equal((await list({from:date,until:'2026-12-20'})).error,'INVALID_INPUT');
  assert.equal((await list({from:'2026-02-30'})).error,'INVALID_INPUT');
});

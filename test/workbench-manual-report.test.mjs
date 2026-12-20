import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

test('正式报告按模板更新，模型调用需两次明确操作，且保护人工稿',async t=>{
  const calls=[];
  const fake=createServer(async(req,res)=>{
    const chunks=[];
    for await(const c of req)chunks.push(c);
    calls.push(JSON.parse(Buffer.concat(chunks)));
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({sections:[
      {name:'产品方案建设',items:[{project:'合成项目全称',summary:'完善架构设计并核对方案结构。'}]}
    ]})}}]}));
  });
  fake.listen(0,'127.0.0.1');await once(fake,'listening');
  const folder=await mkdtemp(join(tmpdir(),'niuma-manual-report-'));
  const day='2026-12-20',clock=()=>Date.parse(day+'T16:00:00+08:00');
  const app=await startDesktopCandidate({workspace:join(folder,'workspace'),key:'formal-report-test-key',localRelease:true,port:0,clock});
  t.after(async()=>{await app.close();fake.closeAllConnections();await new Promise(r=>fake.close(r));await rm(folder,{force:true,recursive:true});});
  const login=await fetch(app.origin+'/api/desktop-session',{method:'POST',headers:{origin:app.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket:app.issueDesktopLaunch()})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const req=(path,body)=>fetch(app.origin+path,{headers:{cookie,...(body?{'Content-Type':'application/json',origin:app.origin}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const api=async(path,body,code=200)=>{const r=await req(path,body);if(r.status!==code)assert.fail(path+' '+r.status+' '+await r.text());return r.json();};
  const {project}=await api('/api/projects/create',{name:'合成项目全称'},201);
  await api('/api/tasks/create',{title:'完成架构设计',projectId:project.id,notes:'不要带上这条非必要备注'},201);
  await api('/api/tasks/create',{title:'测试任务'},201);
  const prior=(await api('/api/reports/save',{kind:'week',day,body:'人工周报前言',expectedRevision:0})).report;
  await api('/api/reports/save',{kind:'day',day,body:'完成调研材料整理',expectedRevision:0});
  const settings=await api('/api/settings/notifications');
  await api('/api/reports/template',{kind:'week',template:'一、产品方案建设\n二、风险与阻塞\n三、下周计划',expectedRevision:settings.reports.revision});
  const local=await api('/api/reports/body-update',{kind:'week',day,action:'refresh',expectedRevision:prior.revision});
  assert.match(local.report.body,/人工周报前言/);
  assert.match(local.report.body,/产品方案建设/);
  assert.match(local.report.body,/合成项目全称/);
  assert.match(local.report.body,/完成调研材料整理/);
  assert.doesNotMatch(local.report.body,/测试任务|未分配项目|风险与阻塞|下周计划/);
  const target={providerId:'fixture-1',model:'mock-manual'};
  await api('/api/settings/ai-models',{providers:[{id:'fixture-1',name:'本机合成模型',format:'openai',
    baseUrl:'http://127.0.0.1:'+fake.address().port+'/v1',models:[target.model],apiKey:'',noKey:true}],defaultRoute:target,routes:{}});
  const path='/api/reports/manual-ai';
  const planned=await api(path,{kind:'week',day,expectedRevision:local.report.revision,action:'prepare'});
  assert.equal(planned.ai,true);assert.equal(calls.length,0);
  assert.doesNotMatch(planned.material,/非必要备注|测试任务|人工周报前言/);
  await api(path,{action:'apply',token:planned.token},422);
  const result=await api(path,{action:'generate',token:planned.token});
  assert.match(result.text,/完善架构设计/);
  assert.equal(calls.length,1);
  assert.equal((await api('/api/workspace?kind=week&day='+day)).report.draft.body,local.report.body);
  await api(path,{action:'generate',token:planned.token},422);
  const applied=await api(path,{action:'apply',token:planned.token});
  assert.match(applied.report.body,/人工周报前言[\s\S]*完善架构设计/);
  assert.doesNotMatch(applied.report.body,/测试任务/);
  assert.equal(calls.length,1);
  const undone=await api('/api/reports/body-update',{kind:'week',day,action:'undo',expectedRevision:applied.report.revision});
  assert.equal(undone.report.body,local.report.body);
});

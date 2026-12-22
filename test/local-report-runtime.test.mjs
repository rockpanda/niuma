import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

// Exercise the real local-release HTTP composition and actual background timer.
// Only external HTTP is replaced; there is no account or network side effect.
test('正式本地版独立报告授权、定时发送、运行回执、配置变更与简报互斥',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niuma-local-report-'));
  const workspace=join(root,'workspace'),day='2026-12-20';
  let now=Date.parse(day+'T21:50:00+08:00'),received=false,modelCalls=0,app;
  const messages=[],nativeFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(url,opts={})=>{
    const target=new URL(url);
    if(target.hostname==='127.0.0.1')return nativeFetch(url,opts);
    if(target.hostname==='report-fixture.invalid'){
      modelCalls++;
      assert.equal(opts.redirect,'error');
      assert.equal(JSON.parse(opts.body).model,'fixture-report');
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({sections:[{name:'产品方案建设',items:[{project:'测试项目',summary:'完成合成架构设计。'}]}]})}}]});
    }
    const name=target.pathname.split('/').at(-1);
    if(name==='get_bot_qrcode')return Response.json({qrcode:'fixture-code',qrcode_img_content:'https://example.invalid/fixture'});
    if(name==='get_qrcode_status')return Response.json({status:'confirmed',bot_token:'fixture-token',ilink_user_id:'fixture-owner',ilink_bot_id:'fixture-bot-'+process.pid});
    if(name==='getupdates'&&!received){received=true;return Response.json({get_updates_buf:'fixture-1',msgs:[{message_id:'fixture-msg-1',message_type:1,from_user_id:'fixture-owner',to_user_id:'fixture-bot-'+process.pid,context_token:'fixture-context',create_time_ms:now,item_list:[{type:1,text_item:{text:'收到'}}]}]});}
    if(name==='getupdates')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
    if(name==='sendmessage'){messages.push(JSON.parse(opts.body).msg);return Response.json({ret:0});}
    assert.fail('unexpected external request: '+target.hostname+target.pathname);
  });
  t.after(async()=>{await app?.close();await rm(root,{recursive:true,force:true});});
  app=await startDesktopCandidate({workspace,key:'isolated-report-runtime-key',port:0,localRelease:true,clock:()=>now});
  const login=await nativeFetch(app.origin+'/api/desktop-session',{method:'POST',headers:{origin:app.origin,'Content-Type':'application/json'},body:JSON.stringify({ticket:app.issueDesktopLaunch()})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const api=async(path,body,expected=200)=>{
    const result=await nativeFetch(app.origin+path,{headers:{cookie,...(body?{origin:app.origin,'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    const data=await result.json();assert.equal(result.status,expected,path+' '+JSON.stringify(data));return data;
  };
  const {project}=await api('/api/projects/create',{name:'测试项目'},201);
  await api('/api/tasks/create',{title:'完成合成架构设计',projectId:project.id},201);
  const before=await api('/api/settings/notifications');assert.equal(before.reportAuthorization.enabled,false);
  const config={daily:true,dailyClock:'22:00',weekly:true,weeklyDay:0,weeklyClock:'22:00',expectedRevision:before.reports.revision};
  const saved=await api('/api/reports/delivery-plan',config);assert.equal(saved.reportAuthorization.enabled,false);
  await api('/api/reports/delivery-authorization',{action:'authorize',confirmed:true,signature:'a'.repeat(64)},409);
  const qr=await api('/api/channels/weixin/begin',{handoffConfirmed:true});
  assert.equal((await api('/api/channels/weixin/poll',{id:qr.id})).status,'confirmed');
  for(let i=0;i<100&&(await api('/api/channels/weixin/status')).outbound!=='ready';i++)await new Promise(r=>setTimeout(r,10));
  const target={providerId:'fixture-model',model:'fixture-report'};
  await api('/api/settings/ai-models',{providers:[{id:target.providerId,name:'合成模型',format:'openai',baseUrl:'https://report-fixture.invalid/v1',apiKey:'fixture-only',noKey:false,models:[target.model]}],defaultRoute:target,routes:{}});
  await api('/api/settings/wechat-live-push',{enabled:true,confirmed:true});
  const grant=await api('/api/reports/delivery-authorization');assert.equal(grant.ready,true);assert.equal(grant.enabled,false);
  assert.equal(messages.length,0);assert.equal(modelCalls,0);
  await api('/api/reports/delivery-authorization',{action:'authorize',confirmed:true,signature:grant.signature});
  const plan=await api('/api/operations');assert.equal(plan.reportPlan.enabled,true);assert.equal(plan.briefSuppressed,true);
  assert.equal(plan.reportPlan.plans[1].nextAt,Date.parse(day+'T22:00:00+08:00'));
  now=Date.parse(day+'T22:00:05+08:00');
  for(let i=0;i<140&&messages.length<2;i++)await new Promise(r=>setTimeout(r,50));
  assert.equal(messages.length,2);assert.equal(modelCalls,2);
  for(const msg of messages){assert.equal(msg.to_user_id,'fixture-owner');assert.match(msg.item_list[0].text_item.text,/测试项目/);}
  const ran=await api('/api/operations');assert.ok(ran.items.some(row=>row.kind==='weekly-report'&&row.state==='sent'));assert.ok(ran.items.some(row=>row.kind==='daily-report'&&row.state==='sent'));assert.ok(!ran.items.some(row=>row.kind==='daily-brief'));
  assert.deepEqual(ran.reportPlan.plans.map(row=>row.last.state),['sent','sent']);
  // Weekly generation must not ingest its own daily AI-generated summary as new evidence.
  const daily=(await api('/api/workspace?kind=day&day='+day)).report.draft;
  const weekly=(await api('/api/workspace?kind=week&day='+day)).report.draft;
  assert.match(daily.body,/测试项目/);
  await api('/api/reports/save',{kind:'day',day,body:daily.body+'\n另补：完成内部评审材料整理',expectedRevision:daily.revision});
  const draftPlan=await api('/api/reports/manual-ai',{kind:'week',day,action:'prepare',expectedRevision:weekly.revision});
  assert.match(draftPlan.material,/完成内部评审材料整理/);
  assert.doesNotMatch(draftPlan.material,/完成合成架构设计。/);
  const current=await api('/api/settings/notifications');
  const revised=await api('/api/reports/delivery-plan',{...config,weeklyClock:'21:50',expectedRevision:current.reports.revision});assert.equal(revised.reportAuthorization.enabled,false);
  const restored=await api('/api/reports/delivery-plan',{...config,expectedRevision:revised.reports.revision});assert.equal(restored.reportAuthorization.enabled,false,'restoring an old schedule does not restore consent');
  assert.equal((await api('/api/operations')).briefSuppressed,false);
  assert.equal((await api('/api/settings/notifications')).reports.weekly,true);
  const beforeTemplate=await api('/api/settings/notifications');
  const edits={...config,expectedRevision:beforeTemplate.reports.revision,
    dailyTemplate:'一、今日工作进展\n二、明日计划',weeklyTemplate:'一、项目进展\n二、风险与阻塞'};
  await api('/api/reports/delivery-plan',{...edits,weeklyTemplate:'没有栏目'},400);
  assert.deepEqual((await api('/api/settings/notifications')).reports,beforeTemplate.reports);
  const changedTemplate=await api('/api/reports/delivery-plan',edits);
  assert.equal(changedTemplate.reports.dailyTemplate,edits.dailyTemplate);
  assert.equal(changedTemplate.reports.weeklyTemplate,edits.weeklyTemplate);
  assert.equal(changedTemplate.reportAuthorization.enabled,false);
  assert.deepEqual((await api('/api/settings/notifications')).settings,beforeTemplate.settings);

});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createReportService} from '../database/report-service.mjs';
import {createReportDeliverySettings} from '../database/report-delivery-settings.mjs';
import {createWorkbenchReportAutomation} from '../database/workbench-report-automation.mjs';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'niuma-report-consent-'));
  const db=openDatabase(':memory:');
  const day='2026-12-20';
  let now=Date.parse(day+'T21:50:00+08:00'),model='a'.repeat(64),weixin='b'.repeat(64),ready=true;
  const clock=()=>now,settings=createReportDeliverySettings(db,{clock}),reports=createReportService(db,{clock});
  const {revision,...initial}=settings.read();
  settings.save({...initial,expectedRevision:revision,weekly:true});
  createTaskService(db,{clock}).create({title:'合成项目方案设计'});
  const sends=[],calls=[];
  let run=async()=>({text:'一、产品方案建设\n• 核对测试方案。'});
  const make=()=>createWorkbenchReportAutomation(db,{workspace:root,clock,reports,settings,
    models:{automaticReportTarget:()=>({target:model,label:'模拟报告模型',host:'local-fixture'}),
      async writeAutomaticReport(kind,ref,signal,input){calls.push({kind,ref,input});return run(signal);}},
    wechat:{deliveryBinding:()=>({ref:weixin,ready})},
    async send(event,ref){sends.push({event,ref});return {outcome:'sent',receipt:'fake-receipt'};}
  });
  t.after(async()=>{db.close();await rm(root,{recursive:true,force:true});});
  return {sends,calls,make,day,reports,settings,revokeModel(){model='c'.repeat(64);},
    restoreModel(){model='a'.repeat(64);},setReady(v){ready=v;},
    setTime(value){now=Date.parse(day+'T'+value+'+08:00');},setRun(fn){run=fn;}};
}

test('定时报告没有独立授权不生成；换模型不继承；明确授权后只发本人一次',async t=>{
  const f=await fixture(t),app=f.make();
  app.start();
  f.setTime('22:00:00');
  await app.tick();
  assert.deepEqual([f.calls.length,f.sends.length],[0,0]);
  f.setTime('21:51:00');
  const preview=app.describe();
  assert.equal(preview.channel,'weixin');
  assert.equal(preview.reports[0].host,'local-fixture');
  f.revokeModel();
  assert.throws(()=>app.authorize({signature:preview.signature,confirmed:true}),{status:409});
  f.restoreModel();
  assert.throws(()=>app.authorize({signature:preview.signature}),{status:409});
  assert.equal(app.authorize({signature:preview.signature,confirmed:true}).enabled,true);
  f.setTime('22:00:00');
  f.setReady(false);await app.tick();assert.equal(f.calls.length,0);
  f.setReady(true);await app.tick();
  assert.equal(f.calls.length,1);assert.equal(f.sends.length,1);
  assert.match(f.sends[0].event.text,/周报.+2026-12-14 至 2026-12-20/);
  assert.match(f.reports.getReport('weekly',f.day).body,/核对测试方案/);
  app.stop();
  const restarted=f.make();
  restarted.start();await restarted.tick();
  assert.equal(f.calls.length,1);assert.equal(f.sends.length,1);
  restarted.stop();
});

test('授权在模型处理中撤回，不采用或发送生成中的报告',async t=>{
  const f=await fixture(t),app=f.make();
  let arrived,finish;
  const arrival=new Promise(r=>{arrived=r;});
  f.setRun(()=>new Promise(resolve=>{finish=resolve;arrived();}));
  app.start();
  const {signature}=app.describe();
  app.authorize({signature,confirmed:true});
  f.setTime('22:00:00');
  const pending=app.tick();
  await arrival;
  app.revoke();
  finish({text:'曾经生成的模拟正文'});
  await pending;
  assert.equal(f.sends.length,0);
  assert.equal(f.reports.getReport('weekly',f.day),null);
  app.stop();
});

test('真实配置适配器串接合成模型响应、已校验的微信上下文和发送回执',async t=>{
  const [{createWorkbenchModelSettings},{createWorkbenchWeixin}]=await Promise.all([
    import('../database/workbench-model-settings.mjs'),import('../database/workbench-weixin.mjs')
  ]);
  const root=await mkdtemp(join(tmpdir(),'niuma-backed-report-'));
  const db=openDatabase(':memory:');
  let wechat,runner;
  t.after(async()=>{runner?.stop();wechat?.stop();db.close();await rm(root,{recursive:true,force:true});});
  const date='2026-12-20';
  let now=Date.parse(date+'T21:55:00+08:00'),received=false,modelsCalled=0;
  const clock=()=>now,settings=createReportDeliverySettings(db,{clock}),reports=createReportService(db,{clock});
  const {revision,...initial}=settings.read();
  settings.save({...initial,expectedRevision:revision,daily:true});
  createTaskService(db,{clock}).create({title:'梳理架构设计资料'});
  const messages=[];
  wechat=createWorkbenchWeixin(db,{workspace:root,clock,fetcher:async(url,opts)=>{
    const name=new URL(url).pathname.split('/').at(-1);
    if(name==='get_bot_qrcode')return Response.json({qrcode:'fixture-code',qrcode_img_content:'https://example.invalid/fixture'});
    if(name==='get_qrcode_status')return Response.json({status:'confirmed',bot_token:'test-token',ilink_user_id:'fixture-owner',ilink_bot_id:'fixture-bot-'+process.pid});
    if(name==='getupdates'&&!received){
      received=true;
      return Response.json({get_updates_buf:'fixture-1',msgs:[{message_id:'fixture-msg-1',message_type:1,from_user_id:'fixture-owner',to_user_id:'fixture-bot-'+process.pid,
        context_token:'fixture-reply-context',create_time_ms:now,item_list:[{type:1,text_item:{text:'收到'}}]}]});
    }
    if(name==='getupdates')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
    if(name==='sendmessage'){
      messages.push(JSON.parse(opts.body).msg);
      return Response.json({ret:0});
    }
    assert.fail('unexpected transport request');
  }});
  const qr=await wechat.begin({handoffConfirmed:true});
  assert.equal((await wechat.poll({id:qr.id})).status,'confirmed');
  for(let i=0;i<100&&!wechat.deliveryBinding()?.ready;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(wechat.deliveryBinding()?.ready,true);
  const modelConfig=createWorkbenchModelSettings(root,{fetcher:async(url,opts)=>{
    assert.equal(String(url),'https://report-fixture.invalid/v1/chat/completions');
    assert.equal(opts.redirect,'error');
    assert.equal(JSON.parse(opts.body).model,'fixture-report-model');
    modelsCalled++;
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({sections:[
      {name:'产品方案建设',items:[{project:'',summary:'梳理架构设计资料。'}]}
    ]})}}]});
  }});
  const provider={id:'fixture-model',name:'本机模拟路由',format:'openai',baseUrl:'https://report-fixture.invalid/v1',
    apiKey:'fixture-only-credential',noKey:false,models:['fixture-report-model']};
  const config={providers:[provider],defaultRoute:{providerId:provider.id,model:provider.models[0]},routes:{}};
  modelConfig.save(config);
  const old=modelConfig.automaticReportTarget('daily').target;
  modelConfig.save({...config,providers:[{...provider,apiKey:'another-fixture-credential'}]});
  assert.notEqual(modelConfig.automaticReportTarget('daily').target,old);
  runner=createWorkbenchReportAutomation(db,{workspace:root,clock,reports,settings,wechat,models:modelConfig,
    async send(event,ref,signal){const response=await wechat.sendScheduled({id:event.id,text:event.text},ref,signal);
      return response.status==='accepted'?{outcome:'sent',receipt:event.id}:{outcome:'unknown'};}});
  const {signature}=runner.describe();
  assert.equal(runner.authorize({signature,confirmed:true}).enabled,true);
  runner.start();
  now=Date.parse(date+'T22:00:00+08:00');
  await runner.tick();await runner.tick();
  assert.equal(modelsCalled,1);
  assert.equal(messages.length,1);
  assert.equal(messages[0].to_user_id,'fixture-owner');
  assert.equal(messages[0].context_token,'fixture-reply-context');
  assert.match(messages[0].item_list[0].text_item.text,/日报.*梳理架构设计资料/s);
  assert.equal(db.prepare("SELECT state FROM notifications WHERE schedule_key=?").get('daily:'+date)?.state,'sent');
});

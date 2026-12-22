import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createReportService} from '../database/report-service.mjs';
import {createReportCandidateWorker} from '../database/report-candidate-worker.mjs';
import {createReportDeliveryScheduler} from '../database/report-delivery-scheduler.mjs';
import {reconcileLegacyWechatOutbound} from '../database/legacy-wechat-outbound.mjs';
const day='2026-12-20';
const body='周报｜示例项目\n- 完成启动检查';
function setup(t,{polish=async()=>({state:'ok',body}),channel='simulation'}={}){
  let now=Date.parse(day+'T21:59:00+08:00');
  const clock=()=>now,db=openDatabase(':memory:');t.after(()=>db.close());
  const tasks=createTaskService(db,{clock}),reports=createReportService(db,{clock});
  const task=tasks.create({title:'启动检查'});
  let policy={enabled:true,weeklyTime:'22:00'},calls=0;
  const worker=createReportCandidateWorker(db,{clock,polish});
  const scheduler=(send=async()=>({outcome:'sent'}),w=worker)=>createReportDeliveryScheduler(db,{
    clock,worker:w,binding:{channel,ref:'fixture'},readPolicy:()=>policy,send:async(...args)=>{calls++;return send(...args);}});
  return {db,tasks,reports,task,worker,scheduler,clock,setPolicy:v=>{policy={...policy,...v};},move:ms=>{now+=ms;},calls:()=>calls,
    notification:()=>db.prepare('SELECT * FROM notifications').get(),
    job:()=>db.prepare("SELECT * FROM automation_jobs WHERE kind='report-delivery'").get()};
}
test('周日北京时间自动润色、采用空稿、保存回执，重启不重复发送',async t=>{
  const f=setup(t); const scheduler=f.scheduler(async({text,type})=>{assert.equal(text,body);assert.equal(type,'weekly');return {outcome:'sent',receipt:'demo-accepted'};});
  await scheduler.tick();assert.equal(f.calls(),0);
  f.move(60000);await scheduler.tick();
  assert.equal(f.calls(),1);assert.equal(f.reports.getReport('weekly',day).body,body);
  assert.equal(f.notification().state,'sent');assert.equal(f.job().state,'succeeded');
  await f.scheduler().tick();assert.equal(f.calls(),1);
});
test('明确失败重试，结果不明不重发，已采纳正文保持一致',async t=>{
  const f=setup(t);f.move(60000);
  await f.scheduler(async()=>({outcome:'failed',retryable:true,code:'RATE_LIMIT'})).tick();
  assert.equal(f.notification().state,'failed');assert.equal(f.job().state,'queued');
  await f.scheduler().tick();assert.equal(f.calls(),1);
  f.move(30001);await f.scheduler(async()=>({outcome:'unknown'})).tick();
  assert.equal(f.notification().state,'unknown');assert.equal(f.notification().attempt,2);
  f.move(30001);await f.scheduler().tick();assert.equal(f.calls(),2);
});
test('人工稿、无模型候选、丢弃候选均不可进入发送',async t=>{
  for(const scenario of ['manual','fallback','discarded']){
    const f=setup(t);
    if(scenario==='manual')f.reports.saveReport({kind:'weekly',day,body:'人工稿',expectedRevision:0});
    const w=scenario==='fallback'?createReportCandidateWorker(f.db,{clock:f.clock}):f.worker;
    const {candidate}=await w.generate({kind:'weekly',day});
    if(scenario==='discarded')w.decide({id:candidate.id,action:'discard'});
    f.move(60000);await f.scheduler(undefined,w).tick();
    assert.equal(f.calls(),0,scenario);assert.equal(f.notification(),undefined);
    assert.equal(f.job().state,'cancelled');
    if(scenario==='manual')assert.equal(f.reports.getReport('weekly',day).body,'人工稿');
  }
});
test('策略关闭、历史回执阻挡发送，不再次提交模型',async t=>{
  const f=setup(t,{channel:'weixin'});
  f.move(60000);
  f.setPolicy({enabled:false});await f.scheduler().tick();assert.equal(f.calls(),0);
  f.setPolicy({enabled:true});
  reconcileLegacyWechatOutbound(f.db,{wechatWeeklyLast:{end:day,status:'accepted',at:f.clock()}});
  await f.scheduler().tick();assert.equal(f.calls(),0);
  assert.equal(f.worker.inspect({kind:'weekly',day}).state,'idle');
});
test('超出窗口不补发；模型明确限流后仍在窗口内才可发送',async t=>{
  let attempts=0;
  const f=setup(t,{polish:async()=>++attempts===1?{state:'retryable'}:{state:'ok',body}});
  f.move(60000);await f.scheduler().tick();assert.equal(f.calls(),0);
  f.move(30001);await f.scheduler().tick();assert.equal(f.calls(),1);
  const g=setup(t);g.move(11*60000);await g.scheduler().tick();assert.equal(g.calls(),0);
});
test('模型调用期间关闭调度，不保存、不发送',async t=>{
  let f;
  f=setup(t,{polish:async()=>{f.setPolicy({enabled:false});return {state:'ok',body};}});
  f.move(60000);await f.scheduler().tick();assert.equal(f.calls(),0);assert.equal(f.reports.getReport('weekly',day),null);
});

test('旧候选素材变化时，定时发送前最多额外生成一次当前素材，不覆盖人工稿',async t=>{
  let count=0;
  const f=setup(t,{polish:async frame=>({state:'ok',body:'验证素材 '+(++count)+'：'+frame.items.map(x=>x.title).join('、')})});
  const first=await f.worker.generate({kind:'weekly',day});
  f.tasks.create({title:'新增素材'});
  f.move(60000);await f.scheduler().tick();
  assert.equal(count,2);assert.equal(f.calls(),1);
  assert.match(f.reports.getReport('weekly',day).body,/新增素材/);
  assert.notEqual(f.worker.read({kind:'weekly',day}).id,first.candidate.id);
  await f.scheduler().tick();assert.equal(count,2);assert.equal(f.calls(),1);
});

test('周日深夜生成跨到周一，按原周期发送一次且不突破授权和时限',async t=>{
  for(const mode of ['normal','disabled','expired','new-grant']){
    const f=setup(t,{polish:async()=>{
      f.move(mode==='expired'?10000:20000);
      if(mode==='disabled')f.setPolicy({enabled:false});
      if(mode==='new-grant')f.setPolicy({enabledSince:f.clock()});
      return {state:'ok',body};
    }});
    f.setPolicy({weeklyTime:'23:59'});
    f.move(120*60000+(mode==='expired'?590000:50000));
    await f.scheduler().tick();
    await f.scheduler().tick();
    assert.equal(f.calls(),mode==='normal'?1:0,mode);
    if(mode==='normal')assert.equal(f.notification().schedule_key,'weekly:'+day);
  }
});

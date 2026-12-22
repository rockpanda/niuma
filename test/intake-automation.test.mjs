import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../database/sqlite.mjs';
import {createIntakeAutomation} from '../database/intake-automation.mjs';
import {createIntakeService} from '../database/intake-service.mjs';
import {createCatalogService} from '../database/catalog-service.mjs';
import {createTaskService} from '../database/task-service.mjs';
const day='2026-12-20',clock=()=>Date.parse(day+'T10:00:00+08:00');
function setup(t,assist){
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const catalog=createCatalogService(db,{clock}),project=catalog.createProject({name:'示例航空',aliases:['示航']});
  const tasks=createTaskService(db,{clock}),intake=createIntakeService(db,{clock});
  const auto=createIntakeAutomation(db,{clock,assist});
  const receive=(id,body,extra={})=>auto.receive({id,body,kind:'weixin',scope:'fixture',...extra});
  return {db,project,tasks,intake,receive};
}
test('清晰任务直接建单归属；复合工作日志按实际日期入任务，重放不重复',async t=>{
  let calls=0;const f=setup(t,async()=>{calls++;});
  const result=await f.receive('a','示航：准备部署材料');
  assert.equal(result.state,'created');assert.equal(result.tasks[0].projectId,f.project.id);
  const compound=await f.receive('b','昨天示航迁移方案沟通，今天准备示航迁移汇报材料');
  assert.equal(compound.state,'created');assert.equal(compound.tasks.length,2);
  assert.equal(compound.tasks[0].completedDate,'2026-12-19');
  assert.equal(compound.tasks[1].dueDate,day);
  await f.receive('b','昨天示航迁移方案沟通，今天准备示航迁移汇报材料');
  assert.equal(f.tasks.list({includeClosed:true}).length,3);assert.equal(calls,0);
});
test('补判只能引用原文中明确动作，低置信和虚构动作保留待确认',async t=>{
  const f=setup(t,async({text})=>({intent:'task',confidence:'high',action:text.includes('示航迁移材料需要')?'示航迁移材料需要过一遍':'虚构任务'}));
  const res=await f.receive('ai','示航迁移材料需要过一遍');
  assert.equal(res.state,'created');assert.equal(res.tasks[0].projectId,f.project.id);
  const bad=await f.receive('bad','明天我需要和供应商聊一下');
  assert.equal(bad.state,'review');
  for(const [id,text] of [['q','示航迁移材料怎么样？'],['v','示航'],['x','已经完成交付']])assert.equal((await f.receive(id,text)).state,'review');
  assert.equal(f.intake.listMessages({group:'pending'}).total,4);
});
test('AI 返回前归档原消息则不创建；同一消息只进入一个模型作业',async t=>{
  let finish;let calls=0;
  const f=setup(t,()=>{calls++;return new Promise(resolve=>{finish=resolve;});});
  const input='示航迁移方案需要过一遍';
  const pending=f.receive('race',input);
  await Promise.resolve();await Promise.resolve();
  await f.receive('race',input);
  const item=f.intake.listMessages({group:'pending'}).items[0],row=f.intake.getMessage(item.id);
  f.intake.archiveMessage({id:row.id,expectedRevision:row.revision});
  finish({intent:'task',confidence:'high',action:'示航迁移方案需要过一遍'});
  assert.equal((await pending).state,'review');assert.equal(calls,1);assert.equal(f.tasks.list({}).length,0);
});

test('合成接收 API 需要本机所有者会话，普通预览关闭，配置的 im 模型可辅助建单',async t=>{
  const {createPreviewServer}=await import('../database/preview-server.mjs');
  const {createFixtureImAssistant}=await import('../database/report-model-fixture.mjs');
  const {fileURLToPath}=await import('node:url');
  const {once}=await import('node:events');
  const f=setup(t);let calls=0;
  const config={fixture:true,version:2,providers:[{id:'fixture',name:'合成',format:'openai',baseUrl:'http://127.0.0.1:65324/v1',apiKey:'',noKey:true,models:['im-route','default-route']}],defaultRoute:{providerId:'fixture',model:'default-route'},routes:{im:{providerId:'fixture',model:'im-route'}}};
  const assist=createFixtureImAssistant(config,{fetcher:async(url,opts)=>{
    calls++;assert.equal(JSON.parse(opts.body).model,'im-route');
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'task',confidence:'high',action:'示航迁移材料需要过一遍'})}}]}),{headers:{'Content-Type':'application/json'}});
  }});
  const key='isolated-im-test-key';
  for(const enabled of [false,true]){
    const server=createPreviewServer({db:f.db,key,clock,workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url)),notificationSimulation:enabled,imFixture:enabled,imFixtureAssist:enabled?assist:undefined});
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port,route='/api/fixture/im/receive';
    const post=(path,body,cookie)=>fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
    try {
      const event={id:'http-im-1',kind:'weixin',body:'示航迁移材料需要过一遍'};
      assert.equal((await post(route,event)).status,401);
      const login=await post('/api/session',{key}),cookie=login.headers.get('set-cookie').split(';')[0];
      const response=await post(route,event,cookie);assert.equal(response.status,enabled?200:404);
      if(enabled){const result=await response.json();assert.equal(result.state,'created');assert.equal(result.tasks.length,1);}
    }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
  }
  assert.equal(calls,1);assert.equal(f.tasks.list({}).length,1);
});

test('明确限流的补判作业在后台重试，重启不依赖消息重放或浏览器',async t=>{
  let now=clock(),calls=0;
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const options={clock:()=>now,assist:async()=>++calls===1?{state:'retryable'}:{intent:'task',confidence:'high',action:'示航迁移材料需要过一遍'}};
  const first=createIntakeAutomation(db,options);
  assert.equal((await first.receive({kind:'weixin',scope:'fixture',id:'scheduled-retry',body:'示航迁移材料需要过一遍'})).state,'review');
  const afterRestart=createIntakeAutomation(db,options);
  await afterRestart.tick();assert.equal(calls,1);
  now+=30001;await afterRestart.tick();assert.equal(calls,2);
  assert.equal(createTaskService(db).list({}).length,1);
  await afterRestart.tick();assert.equal(calls,2);
});

test('明确日期地点的拍摄安排直接入库；模糊时间段不猜时刻，也不设截止',async t=>{
  let modelCalls=0;
  const f=setup(t,async()=>{modelCalls++;return {state:'unknown'};});
  const text='明天早上去文创园拍新年祝贺视频';
  const {state,tasks}=await f.receive('filming',text);
  assert.equal(state,'created');
  assert.equal(tasks[0].title,'去文创园拍新年祝贺视频');
  assert.equal(tasks[0].startDate,'2026-12-21');
  assert.equal(tasks[0].startTime,null);
  assert.equal(tasks[0].dueDate,null);
  assert.equal(tasks[0].notes,text);
  assert.equal(modelCalls,0);
  await f.receive('filming',text);
  assert.equal(f.tasks.list({}).length,1);
  for(const [i,value] of ['明天早上去文创园拍视频吗？','明天考虑去文创园拍视频','明天早上去文创园拍'].entries())
    assert.equal((await f.receive('no-'+i,value)).state,'review');
  const explicit=await f.receive('exact','明天下午3点去文创园录制宣传视频');
  assert.equal(explicit.tasks[0].startTime,'15:00');
  assert.equal(explicit.tasks[0].dueTime,null);
});

test('昨日进展按原任务记录，今日计划单独创建，同名歧义保留待确认且不部分写入',async t=>{
  const f=setup(t);
  const original=f.tasks.create({title:'示航迁移',projectId:f.project.id});
  const text='昨日进展：示航迁移：已通过评审，今日计划：准备示航迁移汇报材料';
  await f.receive('progress',text);await f.receive('progress',text);
  assert.equal(f.tasks.list().length,2);
  const rows=f.tasks.activities(original.id).filter(row=>row.kind==='progress');
  assert.equal(rows.length,1);
  assert.equal(rows[0].detail,'已通过评审');
  assert.equal(rows[0].occurredAt,Date.parse('2026-12-19T00:00:00+08:00'));
  f.tasks.create({title:'示航迁移',projectId:f.project.id});
  assert.equal((await f.receive('ambiguous',text)).state,'review');
  assert.equal(f.tasks.list().length,3);
});

test('过期授权的积压消息不会占满重试批次或切到新模型',async t=>{
  const db=openDatabase(':memory:');t.after(()=>db.close());
  let now=clock(),grant='first',calls=0;
  const auto=createIntakeAutomation(db,{clock:()=>now,authorization:()=>grant,
    assist:async({text})=>{
      calls++;
      return grant==='first'?{state:'retryable'}:{intent:'task',confidence:'high',action:text};
    }});
  for(let i=0;i<9;i++){
    await auto.receive({kind:'weixin',scope:'fixture',id:'pending-'+i,body:'示航迁移材料需要过一遍'});
  }
  grant='second';now+=31000;
  await auto.tick();await auto.tick();
  assert.equal(calls,9);
  assert.equal(db.prepare("SELECT count(*) n FROM automation_jobs WHERE state='cancelled' AND last_error_code='AUTHORIZATION_CHANGED'").get().n,9);
});

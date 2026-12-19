import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWechatReminders} from '../wechat-reminders.mjs';
import intakeRules from '../dist/intake-rules.js';
import {captureBackgroundTasks,saveIntakeContext,ensureTaskNumbers} from '../background-intake.mjs';
import {createImIntake} from '../im-intake.mjs';
const device='browser-device-01';
const stamp=x=>Date.parse(x+'+08:00');
const row=(id,title,date,time,other={})=>({id,title,date,time,start:'',completed:'',done:false,work:true,touched:false,...other});
function setup() {
 let state={weixin:{bot:'bot',user:'owner',token:'test'}}, now=stamp('2026-12-12T12:00'), outbound='ready';
 const messages=[],store={read:()=>state,write(fn){const copy=structuredClone(state);const result=fn(copy);state=copy;return result;}};
 const weixin={status:()=>({outbound}),async sendToSelf(data){messages.push(data);return {status:'accepted'};}};
 const build=(options={})=>createWechatReminders({store,weixin,clock:()=>now,...options});
 return {store,messages,build,weixin,set(s){now=stamp(s);},connect(s){outbound=s;},config:(rows,other={})=>({
  device,enabled:true,deadline:true,brief:true,first:24,second:2,clock:'22:00',rows,...other})};
}
test('北京时间截止前 24/2 小时与 22 点工作简报，进程重启不重复',async()=>{
 const s=setup(),service=s.build(),rows=[
  row('one','明天交付','2026-12-13','18:00'),row('two','今天已完成','','',{done:true,completed:'2026-12-12'}),
  row('three','今日正在处理','2026-12-12','',{touched:true}),row('four','私人安排','2026-12-13','15:00',{work:false}),
  row('five','已完成不用提醒','2026-12-13','18:00',{done:true})
 ];
 assert.equal(service.configure(s.config(rows)).source,true);
 s.set('2026-12-12T17:59');await service.run();assert.equal(s.messages.length,0);
 s.set('2026-12-12T18:00');await service.run();await s.build().run();
 assert.equal(s.messages.length,1);assert.match(s.messages[0].text,/截止前 24/);assert.doesNotMatch(s.messages[0].text,/已完成不用提醒/);
 s.set('2026-12-12T22:00');await service.run();await s.build().run();
 assert.equal(s.messages.length,2);
 const ref=id=>intakeRules.taskReference(s.store.read().taskNumberRegistry.entries[id]);
 assert.ok(s.messages[1].text.includes('今日完成 1 项\n• '+ref('two')+' 今天已完成'));
 assert.ok(s.messages[1].text.includes('今日未完成 1 项\n• '+ref('three')+' 今日正在处理'));
 assert.ok(s.messages[1].text.includes('明日安排 1 项\n• '+ref('one')+' 明天交付（18:00 截止）'));
 assert.match(ref('one'),/^#[1-9]\d*$/);
 assert.deepEqual(['one','two','three'].map(ref),['#1','#2','#3']);
 assert.doesNotMatch(s.messages[1].text,/私人安排/);
 s.set('2026-12-13T16:00');await service.run();
 assert.equal(s.messages.length,3);assert.match(s.messages[2].text,/截止前 2/);
});
test('同一任务跨两栏，始终显示相同编号',async()=>{
 const s=setup(),service=s.build(),id='im-demo-record';
 service.configure(s.config([row(id,'跨日跟进','2026-12-13','',{start:'2026-12-12'})]));
 s.set('2026-12-12T22:00');await service.run();
 const entry='• '+intakeRules.taskReference(s.store.read().taskNumberRegistry.entries[id])+' 跨日跟进';
 assert.equal(s.messages[0].text.split(entry).length-1,2);
});
test('时间自定义，变更同步后不推已完成、无具体时刻、或已经错过的提醒',async()=>{
 const s=setup(),service=s.build(),rows=[row('one','工作项','2026-12-12','21:30'),
   row('two','只有日期','2026-12-12',''),row('three','另一工作项','2026-12-12','19:30')];
 service.configure(s.config(rows,{clock:'20:30',first:6,second:1}));
 assert.throws(()=>service.configure(s.config(rows,{first:1,second:2})),{status:400});
 assert.equal(service.sync({device:'other-browser-01',rows:[]}).source,false);
 service.sync({device,rows:rows.map(r=>r.id==='one'?{...r,done:true,completed:'2026-12-12'}:r)});
 s.set('2026-12-12T19:45');await service.run();assert.equal(s.messages.length,0);
 s.set('2026-12-12T20:30');await service.run();await service.run();
 assert.equal(s.messages.length,1);assert.match(s.messages[0].text,/工作简报/);
 service.disconnect();assert.equal(service.status(device).enabled,false);
 s.set('2026-12-13T20:30');await service.run();assert.equal(s.messages.length,1);
});
test('同一微信通知失败结果不明不重发，离线错过时段不刷屏',async()=>{
 const s=setup();s.weixin.sendToSelf=async data=>{s.messages.push(data);return {status:'unknown'};};
 const service=s.build();
 service.configure(s.config([row('task','定时任务','2026-12-13','18:00')],{brief:false}));
 s.set('2026-12-12T18:05');await service.run();await s.build().run();assert.equal(s.messages.length,1);
 assert.equal(service.status(device).last.status,'unknown');
 s.connect('connecting');s.set('2026-12-13T16:00');await service.run();
 s.connect('ready');s.set('2026-12-13T16:35');await service.run();assert.equal(s.messages.length,1);
});

const week={end:'2026-12-13',text:'本周推进交付；下周复测',source:'确认本周只做交付预审',tooLong:false};
test('周日北京时间22点按模板和本周数据润色后发送一次，重启不重发',async()=>{
 const s=setup(),calls=[];
 const options={weeklyReady:()=>true,polishWeekly:async input=>{
  calls.push(input);
  return {text:'本周进展\n• 完成交付预审\n\n下周计划\n• 开展复测'};
 }};
 const cfg=s.config([],{weekly:true,brief:false,deadline:false,weeklyTemplate:'本周进展\n下周计划',week});
 const service=s.build(options);
 assert.equal(service.configure(cfg).weekly,true);
 s.set('2026-12-12T22:00');await service.run();
 s.set('2026-12-13T21:59');await service.run();
 assert.equal(calls.length,0);
 s.set('2026-12-13T22:00');await service.run();await s.build(options).run();
 assert.deepEqual(calls,[{start:'2026-12-07',end:week.end,text:week.text,source:week.source,template:cfg.weeklyTemplate}]);
 assert.equal(s.messages.length,1);
 assert.match(s.messages[0].text,/周报｜2026-12-07 至 2026-12-13\n\n本周进展/);
 assert.equal(service.status(device).weeklyLast.status,'accepted');
 assert.match(s.build(options).weeklyDraft(week.end).body,/完成交付预审/);
});

test('周报只使用本周快照，模型失败不发送原稿，补齐数据和模型后发送',async()=>{
 const s=setup();
 let configured=false, attempts=0;
 const service=s.build({weeklyReady:()=>configured,polishWeekly:async()=>{
  if(++attempts===1) throw Error('temporary failure');
  return {text:'本周有进展'};
 }});
 service.configure(s.config([],{weekly:true,brief:false,deadline:false,week:{...week,end:'2026-12-06'}}));
 s.set('2026-12-13T22:00');await service.run();
 assert.equal(service.status(device).weeklyLast.status,'awaiting-sync');
 service.sync({device,rows:[],week});
 await service.run();
 assert.equal(service.status(device).weeklyLast.status,'model-unconfigured');
 configured=true;
 await service.run();
 assert.equal(service.status(device).weeklyLast.status,'model-failed');
 assert.equal(s.messages.length,0);
 await service.run();
 assert.equal(attempts,1);
 s.set('2026-12-13T22:01');await service.run();
 assert.equal(s.messages.length,1);
});

test('周报可改星期和北京时间，改期后同一自然周只发送一次',async()=>{
  const s=setup();
  const service=s.build({weeklyReady:()=>true,polishWeekly:async()=>({text:'演示周报'})});
  s.set('2026-12-11T18:00');
  const config=s.config([],{weekly:true,brief:false,deadline:false,weeklyDay:5,weeklyClock:'19:30',week});
  assert.throws(()=>service.configure({...config,weeklyDay:7}),{status:400});
  assert.throws(()=>service.configure({...config,weeklyClock:'24:00'}),{status:400});
  const status=service.configure(config);
  assert.equal(status.weeklyDay,5);
  assert.equal(status.weeklyClock,'19:30');
  s.set('2026-12-11T19:29');await service.run();
  assert.equal(s.messages.length,0);
  s.set('2026-12-11T19:30');await service.run();
  assert.equal(s.messages.length,1);
  assert.match(s.messages[0].text,/2026-12-07 至 2026-12-13/);
  service.configure({...config,weeklyDay:0,weeklyClock:'20:00'});
  s.set('2026-12-13T20:00');await service.run();
  assert.equal(s.messages.length,1);
  s.set('2026-12-20T20:00');
  service.sync({device,rows:[],week:{...week,end:'2026-12-20'}});
  await service.run();
  assert.equal(s.messages.length,2);
});

test('秒级调度跨过午夜后仍使用周日预定时段对应的周报',async()=>{
  const s=setup();
  const service=s.build({weeklyReady:()=>true,polishWeekly:async({end})=>({text:'演示周报 '+end})});
  service.configure(s.config([],{weekly:true,brief:false,deadline:false,weeklyDay:0,weeklyClock:'23:55',week}));
  s.set('2026-12-14T00:05');
  service.sync({device,rows:[],week:{...week,end:'2026-12-20'}});
  await service.run();
  assert.equal(s.messages.length,1);
  assert.equal(service.status(device).weeklyLast.end,'2026-12-13');
});

test('日报等待本期新待办入库，按日报模板发送一次并暂停每日简报',async()=>{
  const s=setup(), calls=[];
  const options={
    dailyReady:()=>true,
    polishDaily:async input=>{
      calls.push(input);
      return {text:'一、售前项目支撑\n• 演示项目：已核对验收范围。'};
    }
  };
  const service=s.build(options);
  const end='2026-12-12', template='一、售前项目支撑';
  const dailyReport={end,text:'一、售前项目支撑\n演示项目 核对验收范围',source:'',projectNames:['演示项目'],tooLong:false,taskRefs:[{id:'sample-task',title:'核对验收范围'}]};
  const status=service.configure(s.config([],{daily:true,dailyClock:'21:30',dailyTemplate:template,deadline:false,dailyReport}));
  assert.equal(status.dailyNextAt,stamp(end+'T21:30'));
  s.store.write(next=>{
    next.imIntake=[{status:'ready',created:end+'T11:00:00+08:00'}];
    next.hearing=[{status:'pending',created:end+'T11:00:00+08:00',recordId:'deleted'}];
    next.hearingRecords=[{id:'deleted',deletedAt:end+'T12:00:00+08:00'}];
  });
  s.set(end+'T21:30');
  await service.run();
  assert.equal(service.status(device).dailyLast.status,'awaiting-sync');
  assert.equal(calls.length,0);
  s.store.write(next=>{next.imIntake[0].status='imported';});
  service.sync({device,rows:[],dailyReport});
  await service.run();
  s.set(end+'T22:00');
  await s.build(options).run();
  assert.deepEqual(calls,[{start:end,end,text:dailyReport.text,source:'',projectNames:['演示项目'],template}]);
  assert.equal(s.messages.length,1);
  assert.match(s.messages[0].text,/日报｜2026-12-12[\s\S]*演示项目：已核对验收范围/);
  assert.ok(s.messages[0].text.includes('本期关联任务（编号）\n• '+intakeRules.taskReference(s.store.read().taskNumberRegistry.entries['sample-task'])+' 核对验收范围'));
  assert.doesNotMatch(s.build(options).reportDraft('day',end).body,/本期关联任务（编号）/);
  assert.equal(service.status(device).dailyLast.status,'accepted');
  assert.match(s.build(options).reportDraft('day',end).body,/已核对验收范围/);
});

test('网页关闭时识别并归类微信待办，简报和周报读取后台素材且不重复',async()=>{
  const s=setup(), calls=[];
  const options={backgroundIntake:true,weeklyReady:()=>true,polishWeekly:async input=>{
    calls.push(input);
    return {text:'一、售前项目支撑\n• 四川航空：待核对试点方案。'};
  }};
  const service=s.build(options);
  saveIntakeContext(s.store,{device,lists:[{id:'project',name:'客户项目'}],
    projects:[{id:'air',name:'四川航空',aliases:'川航',status:'active'}]});
  const existing='hearing-00000000-0000-4000-8000-000000000001';
  service.configure(s.config([],{deadline:false,weekly:true,taskIds:[existing],
    week:{end:'2026-12-13',text:'更新方案范围（四川航空）',source:'',projectNames:['四川航空'],taskIds:[existing],tooLong:false}}));
  const intake=createImIntake({store:s.store,env:{}});
  s.store.write(next=>{
    const messages=[
      {message_id:'work',text:'本周内提交川航试点方案'},
      {message_id:'home',text:'明天提醒我接孩子'},
      {message_id:'unknown',text:'收到，谢谢'}
    ].map(({message_id,text})=>({message_id,message_type:1,from_user_id:'owner',to_user_id:'bot',
      create_time_ms:stamp('2026-12-13T15:00'),item_list:[{type:1,text_item:{text}}]}));
    assert.equal(intake.receiveWeixin(next,messages),3);
    assert.equal(intake.receiveWeixin(next,messages),0);
    next.hearing=[
      {id:existing.slice(8),title:'更新方案范围',status:'pending',projectName:'四川航空',created:'2026-12-12T10:00:00+08:00'},
      {id:'00000000-0000-4000-8000-000000000002',title:'已删除纪要的验收任务',recordId:'gone',
        status:'pending',projectName:'四川航空',created:'2026-12-13T15:00:00+08:00'}
    ];
    next.hearingRecords=[{id:'gone',deletedAt:'2026-12-13T17:00:00+08:00'}];
    captureBackgroundTasks(next);
    assert.equal(next.imIntake.find(task=>task.text.includes('川航')).intakeTask.projectId,'air');
    assert.equal(next.imIntake.find(task=>task.text.includes('收到')).intakeTask,undefined);
    assert.equal(next.hearing[1].intakeTask,undefined);
  });
  s.set('2026-12-13T22:00');
  await service.run();
  await s.build(options).run();
  await s.build(options).run();
  assert.equal(s.messages.length,2);
  assert.match(s.messages[0].text,/工作简报[\s\S]*提交川航试点方案/);
  assert.match(s.messages[1].text,/周报[\s\S]*四川航空/);
  assert.equal(calls.length,1);
  assert.equal(calls[0].text,'更新方案范围（四川航空）');
  assert.match(calls[0].source,/提交川航试点方案.*四川航空/);
  assert.doesNotMatch(calls[0].source,/更新方案范围|接孩子|收到|已删除纪要/);
});


test('没有当天浏览器快照时，用后台真实待办生成 AI 日报并发送',async()=>{
  const s=setup(), calls=[];
  const service=s.build({backgroundIntake:true,dailyReady:()=>true,polishDaily:async input=>{
    calls.push(input);
    return {text:'售前项目支撑\n• 四川航空：待核对试点交付范围。'};
  }});
  saveIntakeContext(s.store,{device,lists:[],projects:[
    {id:'air',name:'四川航空',aliases:'川航',status:'active'}
  ]});
  const old={end:'2026-12-12',text:'昨天日报素材',source:'',tooLong:false};
  service.configure(s.config([],{deadline:false,daily:true,dailyReport:old}));
  s.store.write(next=>{
    next.hearing=[{id:'00000000-0000-4000-8000-000000000003',title:'核对川航试点交付范围',
      notes:'内部会议原文',status:'pending',created:'2026-12-13T11:00:00+08:00'}];
    captureBackgroundTasks(next);
  });
  s.set('2026-12-13T22:00');
  await service.run();
  assert.equal(s.messages.length,1);
  assert.match(s.messages[0].text,/日报｜2026-12-13[\s\S]*四川航空/);
  assert.equal(calls.length,1);
  assert.match(calls[0].text,/核对川航试点交付范围/);
  assert.doesNotMatch(calls[0].text,/昨天日报素材|内部会议原文/);
  assert.ok(s.messages[0].text.includes(intakeRules.taskReference(s.store.read().taskNumberRegistry.entries['hearing-00000000-0000-4000-8000-000000000003'])+' 核对川航试点交付范围'));
});

test('重新同步、删除和恢复不会重排或复用任务编号',()=>{
 const {store}=setup();
 assert.deepEqual(ensureTaskNumbers(store,['first','second']),{first:1,second:2});
 assert.deepEqual(ensureTaskNumbers(store,['second','third']),{second:2,third:3});
 assert.deepEqual(ensureTaskNumbers(store,['third','first','second']),{third:3,first:1,second:2});
});

test('明确拒绝的通知间隔重试，新发送编号可跨重启恢复，未知送达停止',async()=>{
  const s=setup(),service=s.build();
  s.weixin.sendToSelf=async data=>{
    s.messages.push(data);
    return s.messages.length===1?{status:'rejected',providerCode:-123}:{status:'unknown'};
  };
  service.configure(s.config([],{deadline:false}));
  s.set('2026-12-12T22:00');await service.run();
  assert.equal(service.status(device).last.providerCode,-123);
  s.set('2026-12-12T22:00:30');await s.build().run();
  assert.equal(s.messages.length,1);
  s.set('2026-12-12T22:01');await s.build().run();
  assert.equal(s.messages.length,2);
  assert.notEqual(s.messages[0].id,s.messages[1].id);
  assert.equal(service.status(device).last.sendAttempts,2);
  s.set('2026-12-12T22:05');await s.build().run();
  assert.equal(s.messages.length,2);
});

test('周报明确发送失败后最多尝试三次',async()=>{
  const s=setup();
  s.weixin.sendToSelf=async data=>{s.messages.push(data);return {status:'rejected',providerCode:-123};};
  const options={weeklyReady:()=>true,polishWeekly:async()=>({text:'本周进展'})};
  const service=s.build(options);
  service.configure(s.config([],{weekly:true,brief:false,deadline:false,week}));
  for(const time of ['22:00','22:01','22:02','22:05']) {
    s.set('2026-12-13T'+time);await s.build(options).run();
  }
  assert.equal(s.messages.length,3);
  assert.equal(new Set(s.messages.map(item=>item.id)).size,3);
  assert.equal(service.status(device).weeklyLast.sendAttempts,3);
});

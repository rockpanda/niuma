import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWechatReminders} from '../wechat-reminders.mjs';
const device='browser-device-01';
const stamp=x=>Date.parse(x+'+08:00');
const row=(id,title,date,time,other={})=>({id,title,date,time,start:'',completed:'',done:false,work:true,touched:false,...other});
function setup() {
 let state={weixin:{bot:'bot',user:'owner',token:'test'}}, now=stamp('2026-12-12T12:00'), outbound='ready';
 const messages=[],store={read:()=>state,write(fn){const copy=structuredClone(state);const result=fn(copy);state=copy;return result;}};
 const weixin={status:()=>({outbound}),async sendToSelf(data){messages.push(data);return {status:'accepted'};}};
 const build=()=>createWechatReminders({store,weixin,clock:()=>now});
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
 assert.match(s.messages[1].text,/今日完成 1 项\n• 今天已完成/);
 assert.match(s.messages[1].text,/今日未完成 1 项\n• 今日正在处理/);
 assert.match(s.messages[1].text,/明日安排 1 项\n• 明天交付（18:00 截止）/);
 assert.doesNotMatch(s.messages[1].text,/私人安排/);
 s.set('2026-12-13T16:00');await service.run();
 assert.equal(s.messages.length,3);assert.match(s.messages[2].text,/截止前 2/);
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

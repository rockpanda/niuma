import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';

const skip=Number(process.versions.node.split('.')[0])<24;
const deps=skip?{}:{...await import('../database/sqlite.mjs'),...await import('../database/task-service.mjs'),
  ...await import('../database/notification-scheduler.mjs'),...await import('../database/legacy-wechat-outbound.mjs'),
  ...await import('../database/task-reminder-service.mjs'),...await import('../database/notification-settings.mjs')};
const at=s=>Date.parse(s+':00+08:00');
const binding={channel:'simulation',ref:'fixture'};
const accepted={outcome:'sent',receipt:'mock-accepted'};
function fixture(t,when,config={}) {
  const dir=mkdtempSync(join(tmpdir(),'niuma-scheduler-tests-')), path=join(dir,'jobs.sqlite');
  let db=deps.openDatabase(path),now=at(when);
  const clock=()=>now;
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  function tasks(){return deps.createTaskService(db,{clock});}
  const calls=[];
  const start=opts=>deps.createNotificationScheduler(db,{binding,clock,policy:{dailyBriefTime:null},send:async x=>{calls.push(x);return accepted;},...config,...opts});
  return {start,calls,tasks,clock,set:s=>{now=at(s);},advance:ms=>{now+=ms;},database:()=>db,reopen(){db.close();db=deps.openDatabase(path);}};
}

test('默认提前一天、两小时，合并相同提醒；重启和重复 tick 不再发', {skip},async t=>{
  const f=fixture(t,'2026-12-20T10:00');
  const a=f.tasks().create({title:'提交版本方案',dueDate:'2026-12-21',dueTime:'10:00',
    reminders:[{id:'merge',kind:'1440'}]});
  f.tasks().create({title:'只有日期不做默认外发',dueDate:'2026-12-21'});
  let worker=f.start();
  assert.equal((await worker.tick()).sentAttempts,1);
  assert.match(f.calls[0].text,new RegExp('#'+a.number+' 提交版本方案'));
  assert.equal((await worker.tick()).sentAttempts,0);
  f.reopen();worker=f.start();
  assert.equal((await worker.tick()).sentAttempts,0);
  f.set('2026-12-21T08:00');
  assert.equal((await worker.tick()).sentAttempts,1);
  assert.equal(f.calls[1].type,'deadline');
  assert.notEqual(f.calls[0].id,f.calls[1].id);
  assert.equal(f.database().prepare("SELECT count(*) AS n FROM notifications WHERE state='sent'").get().n,2);
});

test('自定义提醒 / 子任务提醒，忽略已读、归档、过期窗口和已完成项', {skip},async t=>{
  const f=fixture(t,'2026-12-20T08:00');
  const tasks=f.tasks();
  tasks.create({title:'发排班',reminders:[{id:'x',kind:'at',at:'2026-12-20T08:00'}],
    steps:[{id:'s',title:'确认人数',done:false,alert:'2026-12-20T08:00'},{id:'d',title:'已完成步骤',done:true,alert:'2026-12-20T08:00'}]});
  tasks.create({title:'超过补发窗口',reminders:[{id:'x',kind:'at',at:'2026-12-20T07:10'}]});
  tasks.create({title:'已读',reminders:[{id:'x',kind:'at',at:'2026-12-20T08:00'}]});
  const r=deps.createTaskReminderService(f.database(),tasks,{clock:f.clock});
  r.mark({id:r.list().find(x=>x.title==='已读').id});
  const b=tasks.create({title:'已经处理完',reminders:[{id:'x',kind:'at',at:'2026-12-20T08:00'}]});
  tasks.transition(b.id,'complete',{expectedRevision:b.revision});
  f.database().exec("INSERT INTO lists(id,name) VALUES('vip','例子');");
  tasks.create({title:'已归档清单',listId:'vip',reminders:[{id:'x',kind:'at',at:'2026-12-20T08:00'}]});
  f.database().exec("UPDATE lists SET archived_at=1 WHERE id='vip'");
  assert.equal((await f.start().tick()).sentAttempts,2);
  assert.match(f.calls.map(x=>x.text).join(' '),/确认人数/);
  assert.doesNotMatch(f.calls.map(x=>x.text).join(' '),/已完成步骤|超过补发窗口|已归档清单|已经处理完|已读/);
});

test('仅明确失败才重试，最多三次，改期后取消原待重试作业', {skip},async t=>{
  const f=fixture(t,'2026-12-20T08:00');
  f.tasks().create({title:'持续拒绝',reminders:[{id:'r',kind:'at',at:'2026-12-20T08:00'}]});
  const changing=f.tasks().create({title:'改期',reminders:[{id:'r',kind:'at',at:'2026-12-20T08:00'}]});
  const worker=f.start({send:async x=>{f.calls.push(x);return {outcome:'failed',code:'RATE_LIMIT',retryable:true};}});
  assert.equal((await worker.tick()).sentAttempts,2);
  assert.equal((await worker.tick()).sentAttempts,0);
  f.tasks().update(changing.id,{reminders:[{id:'r',kind:'at',at:'2026-12-20T09:00'}]},{expectedRevision:changing.revision});
  f.advance(30000);assert.equal((await worker.tick()).sentAttempts,1);
  f.advance(30000);assert.equal((await worker.tick()).sentAttempts,1);
  f.advance(30000);assert.equal((await worker.tick()).sentAttempts,0);
  const history=f.database().prepare('SELECT attempt,state FROM automation_jobs ORDER BY attempt').all().map(x=>[x.attempt,x.state]);
  assert.deepEqual(history,[[1,'cancelled'],[3,'failed']]);
  assert.equal(new Set(f.calls.filter(x=>x.text.includes('持续拒绝')).map(x=>x.id)).size,1);
});

test('超时及发送前后崩溃不会重发；另一个工作器不重复抢单', {skip},async t=>{
  const f=fixture(t,'2026-12-20T08:00');
  f.tasks().create({title:'回执不明',reminders:[{id:'r',kind:'at',at:'2026-12-20T08:00'}]});
  const worker=f.start({deliveryTimeoutMs:50,send:async (x,signal)=>{f.calls.push(x);await once(signal,'abort');return {outcome:'unknown'};}});
  const first=worker.tick();
  assert.equal((await worker.tick()).busy,true);
  assert.equal((await f.start().tick()).sentAttempts,0);
  await first;
  assert.equal(f.database().prepare('SELECT state FROM notifications').get().state,'unknown');
  // Reproduce a process death after persisting the unknown reservation but before settling.
  f.database().prepare("UPDATE automation_jobs SET state='running',lease_until=?").run(f.clock()+1);
  f.advance(90000);f.reopen();
  assert.equal((await f.start().tick()).sentAttempts,0);
  assert.equal(f.calls.length,1);
  assert.equal(f.database().prepare('SELECT last_error_code FROM automation_jobs').get().last_error_code,'DELIVERY_UNKNOWN');
});

test('周日晚按北京时间生成简报和模拟周汇总，排除个人清单，不重发不改草稿', {skip},async t=>{
  const f=fixture(t,'2026-12-20T22:00'); // Sunday
  const s=f.tasks();
  const done=s.create({title:'发版检查',dueDate:'2026-12-20'});
  s.transition(done.id,'complete',{expectedRevision:done.revision});
  s.create({title:'准备明天汇报',dueDate:'2026-12-21'});
  f.database().exec("INSERT INTO lists(id,name) VALUES('me','个人事务');");
  s.create({title:'私事不进简报',listId:'me',dueDate:'2026-12-21'});
  const worker=f.start({policy:{leadHours:[],dailyBriefTime:'22:00',weekly:{weekday:0,time:'22:00'}}});
  assert.equal((await worker.tick()).sentAttempts,2);
  const daily=f.calls.find(x=>x.type==='brief').text;
  assert.match(daily,/今日完成 1 项\n#1 发版检查/);
  assert.match(daily,/明日安排 1 项\n#2 准备明天汇报/);
  assert.ok(f.calls.every(x=>!x.text.includes('私事不进简报')));
  assert.match(f.calls.find(x=>x.type==='weekly').text,/2026-12-14 至 2026-12-20/);
  assert.equal(f.database().prepare('SELECT count(*) AS n FROM reports').get().n,0);
  assert.equal((await worker.tick()).sentAttempts,0);
});

test('生产适配合同复用旧微信提醒和日简报回执，不补发历史', {skip},async t=>{
  const f=fixture(t,'2026-12-20T22:00');
  const x=f.tasks().create({title:'有旧回执',dueDate:'2026-12-21',dueTime:'22:00'});
  const key=deps.legacyWechatScheduleKey({kind:'due',taskId:x.id,deadline:at('2026-12-21T22:00'),offset:24});
  const brief=deps.legacyWechatScheduleKey({kind:'brief',date:'2026-12-20'});
  deps.reconcileLegacyWechatOutbound(f.database(),{wechatReminderReceipts:{[key]:{status:'unknown'},[brief]:{status:'accepted'}}});
  const worker=f.start({binding:{channel:'weixin',ref:'verified-fixture'},policy:{dailyBriefTime:'22:00',weekly:{weekday:0,time:'22:00'}}});
  assert.equal((await worker.tick()).sentAttempts,0);
  assert.equal(f.database().prepare('SELECT count(*) AS n FROM notifications').get().n,0);
  assert.equal(f.database().prepare("SELECT count(*) AS n FROM automation_jobs WHERE state='cancelled' AND last_error_code='HISTORICAL_RECEIPT'").get().n,2);
});

test('CLI 保证默认不调度、真实工作区不能启动模拟；合成实例在无浏览器时写入回执', {skip},async t=>{
  const listener=createServer();
  listener.listen(0,'127.0.0.1');await once(listener,'listening');
  const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
  const cwd=new URL('../',import.meta.url);
  const env={...process.env,NIUMA_PREVIEW_KEY:'scheduler-cli-fixture',NIUMA_PREVIEW_HEARING_TOKEN:''};
  const run=args=>spawn(process.execPath,['database/preview-server.mjs',...args],{cwd,env,stdio:'pipe'});
  async function manage(args,verify) {
    const child=run(args);const exited=once(child,'exit');
    try{await verify(child,exited);}
    finally{if(child.exitCode===null){child.kill('SIGTERM');await exited;}}
  }
  await manage(['--workspace','/not-opened','--ui','workbench','--simulate-notifications'],async(_,exit)=>{
    assert.equal((await exit)[0],1);
  });
  const root='http://127.0.0.1:'+port;
  async function ops(child) {
    for(let i=0;i<80&&child.exitCode===null;i++) {
      try{
        const session=await fetch(root+'/api/session',{method:'POST',headers:{origin:root,'content-type':'application/json'},body:JSON.stringify({key:env.NIUMA_PREVIEW_KEY})});
        if(session.ok) {
          const cookie=session.headers.get('set-cookie').split(';')[0];
          return (await fetch(root+'/api/operations',{headers:{cookie}})).json();
        }
      }catch{}
      await new Promise(r=>setTimeout(r,30));
    }
    throw Error('Fixture CLI did not become ready');
  }
  await manage(['--demo','--ui','workbench','--port',String(port)],async child=>{
    const result=await ops(child);assert.equal(result.schedulerMode,'off');assert.equal(result.total,0);
  });
  await manage(['--demo','--ui','workbench','--port',String(port),'--simulate-notifications'],async child=>{
    const result=await ops(child);assert.equal(result.schedulerMode,'simulation');assert.ok([2,3].includes(result.total));
    assert.ok(result.items.every(row=>row.channel==='simulation'&&row.state==='sent'&&row.attempt===1));
  });
});


test('永久拒绝不重试，跨午夜只在配置的短窗口补当晚简报并且与正式日报正文无关', {skip},async t=>{
  const f=fixture(t,'2026-12-21T00:04');
  const worker=f.start({policy:{leadHours:[],dailyBriefTime:'23:55',graceMinutes:15},send:async x=>{
    f.calls.push(x);return {outcome:'failed',code:'BINDING_EXPIRED',retryable:false};
  }});
  f.database().prepare('INSERT INTO reports (id,kind,period_start,edited_at,revision,body) VALUES (?,?,?,?,?,?)')
    .run('manual','daily','2026-12-20',f.clock(),1,'只保留在手写正文');
  assert.equal((await worker.tick()).sentAttempts,1);
  assert.match(f.calls[0].text,/2026-12-20 每日简报/);
  assert.doesNotMatch(f.calls[0].text,/只保留在手写正文/);
  f.advance(30000);
  assert.equal((await worker.tick()).sentAttempts,0);
  assert.equal(f.database().prepare('SELECT body FROM reports').get().body,'只保留在手写正文');
  assert.equal(f.database().prepare('SELECT attempt FROM notifications').get().attempt,1);
});

test('工作台修改通知后后台不重启即生效、不补发已过时刻、一日简报不重复', {skip},async t=>{
  const f=fixture(t,'2026-12-20T21:54');
  const settings=()=>deps.createNotificationSettings(f.database(),{clock:f.clock});
  function save(patch) {
    const {revision,...current}=settings().read();
    return settings().save({...current,...patch,expectedRevision:revision});
  }
  let worker=f.start({readPolicy:settings().schedulerPolicy});
  f.tasks().create({title:'提前三小时提示',dueDate:'2026-12-21',dueTime:'01:08'});
  assert.equal(save({first:3,second:1,clock:'21:50'}).revision,1);
  assert.equal((await worker.tick()).sentAttempts,0);
  f.set('2026-12-20T22:00');
  assert.equal((await worker.tick()).sentAttempts,0);
  save({clock:'22:05'});
  f.set('2026-12-20T22:05');
  assert.equal((await worker.tick()).sentAttempts,1);
  assert.equal(f.calls.at(-1).type,'brief');
  f.set('2026-12-20T22:08');
  assert.equal((await worker.tick()).sentAttempts,1);
  assert.equal(f.calls.at(-1).type,'deadline');
  save({clock:'22:15'});
  f.reopen();
  worker=f.start({readPolicy:settings().schedulerPolicy});
  f.set('2026-12-20T22:15');
  assert.equal((await worker.tick()).sentAttempts,0);
  assert.equal(settings().read().clock,'22:15');
  f.set('2026-12-21T00:07');save({enabled:false});
  f.set('2026-12-21T00:08');assert.equal((await worker.tick()).sentAttempts,0);
  f.set('2026-12-21T00:09');save({enabled:true});assert.equal((await worker.tick()).sentAttempts,0);
});

test('更改截止提醒规则不重复发送同一时刻的显式任务提醒', {skip},async t=>{
  const f=fixture(t,'2026-12-20T08:00');
  const settings=deps.createNotificationSettings(f.database(),{clock:f.clock});
  f.tasks().create({title:'同一任务同一时刻',dueDate:'2026-12-20',dueTime:'10:00',reminders:[{id:'explicit',kind:'at',at:'2026-12-20T08:00'}]});
  const worker=f.start({readPolicy:settings.schedulerPolicy});
  assert.equal((await worker.tick()).sentAttempts,1);
  const {revision,...current}=settings.read();
  f.advance(1000);settings.save({...current,deadline:false,expectedRevision:revision});
  assert.equal((await worker.tick()).sentAttempts,0);
  assert.equal(f.database().prepare('SELECT COUNT(*) AS total FROM notifications').get().total,1);
});

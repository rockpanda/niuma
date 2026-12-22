import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkbenchLiveNotifications} from '../database/workbench-live-notifications.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {openDatabase} from '../database/sqlite.mjs';

test('正式微信调度仅向已经确认的本人连接发送，不补发、换人或重复发送',async t=>{
  const workspace=await mkdtemp(join(tmpdir(),'niuma-live-notification-'));
  const db=openDatabase(':memory:');
  let now=Date.parse('2026-12-20T10:00:00+08:00'),ref='a'.repeat(64),ready=true,enabled=true,sent=[],runtime;
  const clock=()=>now;
  const tasks=createTaskService(db,{clock});
  const wechat={deliveryBinding:()=>({ref,ready}),async sendScheduled(body,target){assert.equal(target,'a'.repeat(64));sent.push(body);return {status:'accepted'};}};
  const make=()=>createWorkbenchLiveNotifications(db,{workspace,wechat,clock,readPolicy:()=>({
    enabled,enabledSince:0,leadHours:[2],dailyBriefTime:null,
  })});
  t.after(async()=>{runtime?.stop();db.close();await rm(workspace,{recursive:true,force:true});});
  tasks.create({title:'早些时候的任务',dueDate:'2026-12-20',dueTime:'11:55'});
  tasks.create({title:'即将发送的任务',dueDate:'2026-12-20',dueTime:'12:05'});
  runtime=make();runtime.start();
  await runtime.tick();
  assert.equal(runtime.view().state,'off');assert.equal(sent.length,0);
  assert.throws(()=>runtime.save({enabled:true}),{status:400});
  runtime.save({enabled:true,confirmed:true});
  await runtime.tick();assert.equal(sent.length,0); // no retrospective sends
  now+=5*60000;await runtime.tick();assert.equal(sent.length,1);
  assert.match(sent[0].text,/即将发送的任务/);
  assert.doesNotMatch(sent[0].text,/早些时候的任务/);
  runtime.stop();runtime=make();runtime.start();
  await runtime.tick();assert.equal(sent.length,1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM notifications WHERE channel='weixin' AND state='sent'").get().n,1);
  ref='b'.repeat(64);
  tasks.create({title:'换绑未授权',dueDate:'2026-12-20',dueTime:'12:10'});
  now+=5*60000;await runtime.tick();
  assert.equal(runtime.view().state,'unavailable');assert.equal(sent.length,1);
  ref='a'.repeat(64);ready=false;assert.equal(runtime.view().state,'waiting');await runtime.tick();assert.equal(sent.length,1);
  enabled=false;assert.equal(runtime.view().state,'off');
  runtime.save({enabled:false,confirmed:true});
  assert.equal(runtime.view().enabled,false);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createReportCandidateWorker} from '../database/report-candidate-worker.mjs';
import {createReportCandidateScheduler} from '../database/report-candidate-scheduler.mjs';

test('北京时间周日触发日报、周报；重启仍去重，不保存正式稿或发送',async t=>{
  const db=openDatabase(':memory:');t.after(()=>db.close());
  let now=Date.parse('2026-12-20T21:59:59+08:00');
  const clock=()=>now;
  createTaskService(db,{clock}).create({title:'合成验收测试'});
  let calls=0;
  const start=()=>createReportCandidateScheduler({clock,worker:createReportCandidateWorker(db,{clock,polish:async()=>{
    calls++;return {state:'ok',body:'合成验收测试'};
  }})});
  const timer=start();
  assert.deepEqual(await timer.tick(),[]);
  now+=1000;
  const result=await timer.tick();
  assert.deepEqual(result.map(row=>[row.kind,row.day,row.state]),[['daily','2026-12-20','ready'],['weekly','2026-12-20','ready']]);
  assert.equal(calls,2);
  assert.deepEqual(await timer.tick(),[]);
  assert.equal((await start().tick()).length,2);
  assert.equal(calls,2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reports').get().n,0);
  now+=600_000;
  assert.deepEqual(await start().tick(),[]);
});

test('工作日只生成日报；tick 不并发，未确认或未到重试点继续由 worker 处理',async()=>{
  let calls=0,finish;
  const clock=()=>Date.parse('2026-12-21T14:00:00Z');
  const timer=createReportCandidateScheduler({clock,worker:{generate:args=>{
    assert.deepEqual(args,{kind:'daily',day:'2026-12-21'});
    calls++;
    return new Promise(resolve=>{finish=resolve;});
  }}});
  const pending=timer.tick();
  assert.deepEqual(await timer.tick(),[]);
  finish({state:'queued'});await pending;
  const retry=timer.tick();
  finish({state:'failed'});await retry;
  assert.deepEqual(await timer.tick(),[]);
  assert.equal(calls,2);
  assert.throws(()=>createReportCandidateScheduler({worker:{generate(){}},weeklyTime:'25:00'}),TypeError);
});

test('跨午夜分别生成当日日报和上周周报，窗口结束后不追补',async()=>{
  let now=Date.parse('2026-12-21T00:01:00+08:00');
  const create=()=>createReportCandidateScheduler({clock:()=>now,dailyTime:'00:01',weeklyTime:'23:59',
    worker:{generate:async()=>({state:'ready'})}});
  const timer=create();
  assert.deepEqual((await timer.tick()).map(x=>[x.kind,x.day]),[['daily','2026-12-21'],['weekly','2026-12-20']]);
  assert.deepEqual(await timer.tick(),[]);
  now+=8*60000;
  assert.deepEqual((await create().tick()).map(x=>x.kind),['daily']);
});

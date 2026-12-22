import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
const skip=Number(process.versions.node.split('.')[0])<24;
const now=Date.parse('2026-12-20T12:00:00Z');
const setup={isolated:true,channel:'weixin',trial:'trial-acceptance-1',account:'sample-account',bot:'sample-bot',
  approvedAt:now-1000,expiresAt:now+50000,clock:()=>now};
const event={channel:setup.channel,account:setup.account,bot:setup.bot,id:'provider-event-synthetic',direct:true,at:now};

test('隔离单聊只能是指定本人、机器人和窗口；显式发送前无外发', {skip}, async t=>{
  const [{openDatabase},{createChannelRehearsal}]=await Promise.all([import('../database/sqlite.mjs'),import('../database/channel-rehearsal.mjs')]);
  const dir=await mkdtemp(join(tmpdir(),'niuma-channel-'));
  let db=openDatabase(join(dir,'trial.sqlite'));
  t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true});});
  const sent=[];
  const send=async payload=>{sent.push(payload);return {status:'accepted'};};
  assert.throws(()=>createChannelRehearsal(db,{...setup,isolated:false,send}),{status:400});
  let runner=createChannelRehearsal(db,{...setup,send});
  await assert.rejects(runner.sendOnce({confirmed:true}),{status:409});
  for(const change of [{channel:'dingtalk'},{account:'someone-else'},{bot:'wrong-bot'},{direct:false},
    {at:now-60000},{at:now+1},{text:'unauthorized body'}]) {
    assert.deepEqual(await runner.receiveVerified({...event,text:runner.incoming,...change}),{state:'ignored'});
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get().n,0);
  const result=await runner.receiveVerified({...event,text:runner.incoming});
  assert.equal(result.state,'created');
  assert.deepEqual(result.taskNumbers,[1]);
  assert.deepEqual(await runner.receiveVerified({...event,text:runner.incoming,id:'second-message'}),{state:'ignored'});
  assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get().n,1);
  assert.equal(sent.length,0);
  await assert.rejects(runner.sendOnce(),{status:403});
  const receipt=await runner.sendOnce({confirmed:true});
  assert.equal(receipt.status,'accepted');
  assert.equal(receipt.attempt,1);
  assert.equal(sent.length,1);
  assert.deepEqual([sent[0].recipient,sent[0].bot,sent[0].id],[setup.account,setup.bot,receipt.id]);
  assert.doesNotMatch(JSON.stringify(receipt),/sample-account|sample-bot|验收/);
  assert.doesNotMatch(db.prepare("SELECT detail_json FROM audit_logs WHERE operation='channel_rehearsal'").get().detail_json,/sample-account|sample-bot/);
  db.close();db=openDatabase(join(dir,'trial.sqlite'));
  runner=createChannelRehearsal(db,{...setup,send});
  assert.deepEqual(await runner.sendOnce({confirmed:true}),receipt);
  const replay=await runner.receiveVerified({...event,text:runner.incoming});
  assert.deepEqual(replay.taskNumbers,[1]);
  assert.equal(sent.length,1);
  const other=createChannelRehearsal(db,{...setup,account:'another-account',send});
  await assert.rejects(other.receiveVerified({...event,account:'another-account',text:other.incoming}),{status:409});
  const stale=createChannelRehearsal(db,{...setup,clock:()=>setup.expiresAt,send});
  await assert.rejects(stale.sendOnce({confirmed:true}),{status:409});
});

test('模拟投递未知和明确失败均不补发；钉钉仅收件不回发', {skip}, async t=>{
  const [{openDatabase},{createChannelRehearsal}]=await Promise.all([import('../database/sqlite.mjs'),import('../database/channel-rehearsal.mjs')]);
  const db=openDatabase(':memory:');t.after(()=>db.close());
  for(const [status,expected] of [['never','unknown'],['rejected','rejected']]) {
    let calls=0;
    const runner=createChannelRehearsal(db,{...setup,trial:'trial-acceptance-'+status,deadlineMs:10,
      send:async(_payload)=>{calls++;return status==='never'?new Promise(()=>{}):{status};}});
    await runner.receiveVerified({...event,text:runner.incoming});
    const result=await Promise.all([runner.sendOnce({confirmed:true}),runner.sendOnce({confirmed:true})]);
    assert.equal(result[0].status,expected);
    assert.equal(result[1].status,'unknown');
    assert.equal((await runner.sendOnce({confirmed:true})).status,expected);
    assert.equal(calls,1);
  }
  const dk={...setup,trial:'trial-acceptance-ding',channel:'dingtalk'};
  assert.throws(()=>createChannelRehearsal(db,{...dk,send:async()=>{}}),{status:400});
  const runner=createChannelRehearsal(db,dk);
  assert.equal((await runner.receiveVerified({...event,channel:'dingtalk',text:runner.incoming})).state,'created');
  await assert.rejects(runner.sendOnce({confirmed:true}),{status:403});
});

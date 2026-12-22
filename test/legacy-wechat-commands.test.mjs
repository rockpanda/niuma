import test from 'node:test';
import assert from 'node:assert/strict';
import {planLegacyWechatCommands,legacyWechatReceiptKey} from '../database/legacy-wechat-commands.mjs';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createWorkspaceAdapters} from '../database/workspace-adapters.mjs';

const messageId=letter=>'weixin:'+letter.repeat(64);
const stamp='2026-12-12T12:00:00Z';
const row=(letter,details={})=>({id:messageId(letter),taskId:'task-1',created:stamp,account:'sensitive mocked binding',progress:'private progress',...details});

test('微信历史更新分别核对队列、浏览器回执、目标任务及终态，含冲突隔离',()=>{
  const {rows,counts}=planLegacyWechatCommands({
    queue:[row('a'),row('b',{result:'closed',action:'close'}),row('c',{action:'finish',result:'finished',taskId:'task-2'}),
      row('d'),row('e',{result:'applied',taskId:'missing'}),row('f',{action:'unsupported'}),
      row('0',{action:'query-all',result:'listed',taskId:null}),row('1',{result:'missing'}),row('2',{result:'applied'}),
      {id:'__proto__'},row('3'),row('3')],
    receipts:[{id:messageId('a'),result:'applied',title:'private title'},
      {id:messageId('4'),result:'applied'}, {id:messageId('2'),result:'invalid'}],
    tasks:[{id:'task-1',status:'closed'},{id:'task-2',status:'todo'}],
  });
  assert.deepEqual(counts,{applied:3,rejected:1,pending:1,orphan:2,superseded:0,conflict:3,unsupported:2});
  assert.equal(new Set(rows.map(row=>row[0])).size,rows.length);
  assert.doesNotMatch(JSON.stringify(rows),/private|binding|task-1|weixin:aaaa/);
  assert.deepEqual(planLegacyWechatCommands({queue:{oops:1},receipts:7}).counts,
    {applied:0,rejected:0,pending:0,orphan:0,superseded:0,conflict:0,unsupported:2});
});

test('已收到、未确认和孤立的历史消息都跨绑定隔离；新消息仍正常执行',async t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  const tasks=createTaskService(db), task=tasks.create({title:'合成任务'});
  const {rows}=planLegacyWechatCommands({tasks:[task],queue:[
    row('a',{taskId:task.id,result:'applied'}),row('b',{taskId:task.id})
  ],receipts:[{id:messageId('c'),result:'applied'}]});
  const insert=db.prepare('INSERT INTO audit_logs VALUES(?,?,?,?,?,?)');
  for(const r of rows) insert.run(...r);
  const controller=createWorkspaceAdapters(db);
  const update='更新 #'+task.number+'：合成进展';
  let sent=0;
  for(const id of [messageId('a'),messageId('b').slice(7),messageId('c')]) {
    const ret=await controller.deliverWechatReceipt({scope:'new-bound-scope',id,body:update},{send:async()=>{sent++;return {status:'accepted'};}});
    assert.equal(ret.delivery,'suppressed');
    assert.equal(controller.acceptDraft({kind:'weixin',scope:'new-bound-scope',id,body:update,draft:{title:'不得新建'}}).state,'quarantined');
  }
  assert.equal(sent,0);
  assert.equal(db.prepare('SELECT count(*) n FROM notifications').get().n,0);
  assert.equal(tasks.get(task.id).revision,task.revision);
  assert.equal(legacyWechatReceiptKey(messageId('a')),legacyWechatReceiptKey(messageId('a').slice(7)));
  const fresh=controller.applyWechatCommand({scope:'new-bound-scope',id:messageId('f'),body:update});
  assert.equal(fresh.state,'updated');
  assert.ok(tasks.get(task.id).revision>task.revision);
});

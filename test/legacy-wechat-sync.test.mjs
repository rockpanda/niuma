import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {migrateLegacy} from '../database/legacy-import.mjs';
import {getLegacyWechatHistory} from '../database/legacy-wechat-sync.mjs';
import {openPreviewWorkspace} from '../database/preview-mcp.mjs';
import {createWorkspaceAdapters} from '../database/workspace-adapters.mjs';
import {createJobService} from '../database/job-service.mjs';
const setup=t=>{
  const d=mkdtempSync(join(tmpdir(),'niuma-legacy-wechat-sync-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const command='weixin:'+'a'.repeat(64), historical='b'.repeat(64);
  const browser={lists:[],tasks:[{id:'task-a',title:'合成事项',created:2,done:false,stage:'doing'}],wechatTaskUpdateReceipts:[{id:command,result:'applied',title:'TEST_RECEIPT_TITLE'}]};
  const server={taskNumberRegistry:{entries:{'task-a':19},last:20},weixinTaskUpdates:[{id:command,result:'applied',taskId:'task-a',created:'2026-12-19T12:00:00Z',account:'TEST_BINDING_SECRET',progress:'TEST_COMMAND_BODY'}],wechatReminderReceipts:{[historical]:{at:8,status:'unknown',note:'TEST_OUTBOUND_CONTENT'}}};
  return {d,command,historical,browser,server};
};
test('首次迁移保留旧指令和回执防重；服务不会重复写任务或发送',async t=>{
  const {d,command,historical,browser,server}=setup(t);
  const target=join(d,'fresh');
  const migrated=migrateLegacy({browser,server,output:target});
  assert.deepEqual(migrated.legacyWechat,{commands:{applied:1},outbound:{unknown:1},unindexedCommands:0,skippedOutbound:0});
  const db=openPreviewWorkspace(target,{writable:true});t.after(()=>db.close());
  let sends=0;
  const result=await createWorkspaceAdapters(db).deliverWechatReceipt({id:command,scope:'new-binding',body:'更新#19 测试旧指令未重放'},{send:async()=>{sends++;return {status:'accepted'}}});
  assert.equal(result.delivery,'suppressed');
  assert.equal(sends,0);
  assert.equal(db.prepare('SELECT revision FROM tasks').get().revision,1);
  assert.equal(createJobService(db).queueNotification({channel:'weixin',bindingRef:'new-binding',scheduleKey:historical}).blocked,true);
  assert.equal(db.prepare('SELECT count(*) AS n FROM notifications').get().n,0);
  assert(!JSON.stringify(db.prepare('SELECT detail_json FROM audit_logs').all()).includes('TEST_'));
});
test('已经迁移的隔离工作区可重复补齐历史，编号不同拒绝更新',t=>{
  const {d,browser,server}=setup(t);
  const target=join(d,'existing'), input=join(d,'browser.json'), backend=join(d,'server.json');
  migrateLegacy({browser:{...browser,wechatTaskUpdateReceipts:[]},server:{taskNumberRegistry:server.taskNumberRegistry},output:target});
  writeFileSync(input,JSON.stringify(browser));
  const cli=()=>spawnSync(process.execPath,['database/niuma-migrate.mjs','--browser',input,'--server',backend,'--sync-wechat-to',target],{encoding:'utf8'});
  writeFileSync(backend,JSON.stringify({...server,taskNumberRegistry:{entries:{'task-a':2},last:20}}));
  assert.notEqual(cli().status,0);
  const db=openPreviewWorkspace(target);t.after(()=>db.close());
  assert.deepEqual(getLegacyWechatHistory(db),{commands:{},outbound:{}});
  writeFileSync(backend,JSON.stringify(server));
  const first=cli(),second=cli();
  assert.equal(first.status,0,first.stderr);
  assert.equal(second.status,0,second.stderr);
  assert.deepEqual(JSON.parse(first.stdout),JSON.parse(second.stdout));
  assert.deepEqual(getLegacyWechatHistory(db),{commands:{applied:1},outbound:{unknown:1}});
});

test('旧关闭回执有后续明确完成证据时，保留最新完成状态',t=>{
  const {d,command,browser,server}=setup(t);
  const target=join(d,'changed');
  Object.assign(browser.tasks[0],{done:true,completedDate:'2026-12-19',activity:[{when:Date.parse('2026-12-19T12:02:00Z'),message:'状态：进行中 → 已完成'}]});
  Object.assign(server.weixinTaskUpdates[0],{action:'close',result:'closed'});
  browser.wechatTaskUpdateReceipts=[{id:command,result:'closed'}];
  const result=migrateLegacy({browser,server,output:target});
  assert.deepEqual(result.legacyWechat.commands,{superseded:1});
  const db=openPreviewWorkspace(target);t.after(()=>db.close());
  assert.equal(db.prepare('SELECT status FROM tasks').get().status,'done');
});

test('微信记下未来计划不提前改状态，真正跟进才自动进入进行中',t=>{
  const {d,browser,server}=setup(t);
  const target=join(d,'new-commands');browser.tasks[0].stage='todo';
  migrateLegacy({browser,server,output:target});
  const db=openPreviewWorkspace(target,{writable:true});t.after(()=>db.close());
  const worker=createWorkspaceAdapters(db);
  assert.equal(worker.applyWechatCommand({scope:'fixture',id:'new-plan',body:'更新#19：明天计划跟进需求'}).state,'updated');
  assert.equal(db.prepare('SELECT status FROM tasks').get().status,'todo');
  assert.equal(worker.applyWechatCommand({scope:'fixture',id:'new-actual',body:'更新#19：已跟进需求'}).state,'updated');
  assert.equal(db.prepare('SELECT status FROM tasks').get().status,'doing');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM task_activities WHERE kind='progress'").get().n,2);
});

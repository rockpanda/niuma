import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTrustedChannelIntake} from '../database/trusted-channel-intake.mjs';

test('受信媒体入口只接受核对过的单聊与切换后的新消息，不读取或转发凭据',async()=>{
  const now=1800000000000;
  const seen=[];
  const bind=(channel,account='owner')=>createTrustedChannelIntake({binding:{channel,account,bot:'bot',corp:'corp'},enabledFrom:now-20,clock:()=>now,receive:e=>{seen.push(e);return {state:'saved'};}});
  const wx=bind('weixin');
  const event={message_type:1,from_user_id:'owner',to_user_id:'bot',message_id:'same-id',create_time_ms:now,context_token:'never-export',item_list:[{type:1,text_item:{text:'准备验收材料'}}]};
  for(const change of [{group_id:'group'},{from_user_id:'stranger'},{to_user_id:'elsewhere'},{to_user_id:undefined},
    {create_time_ms:now-21},{create_time_ms:null},{item_list:[{type:3}]},{delete_time_ms:now}]){
    assert.equal((await wx({...event,...change})).state,'ignored');
  }
  assert.equal((await wx(event)).state,'saved');
  assert.equal((await wx(event)).state,'saved');
  assert.deepEqual(seen[0],seen[1]);
  assert.doesNotMatch(JSON.stringify(seen),/never-export|owner|bot/);
  const dk=bind('dingtalk');
  const message={conversationType:'1',senderStaffId:'owner',chatbotCorpId:'corp',chatbotUserId:'bot',msgtype:'text',
    msgId:'same-id',createAt:String(now),text:{content:'检查测试结果'},sessionWebhook:'never-export'};
  for(const change of [{conversationType:'2'},{chatbotCorpId:'other-corp'},{chatbotUserId:'other-bot'},
    {senderStaffId:'another'},{createAt:String(now+31000)}]){
    assert.equal((await dk({...message,...change})).state,'ignored');
  }
  await dk(message);
  assert.notEqual(seen[2].scope,seen[0].scope);
  assert.notEqual(seen[2].id,seen[0].id);
  assert.doesNotMatch(JSON.stringify(seen),/never-export/);
});

test('受信新消息接入实际 SQLite 收件，原号码重放仍只有一个任务', {
  skip:Number(process.versions.node.split('.')[0])<24
},async t=>{
  const [{openDatabase},{createIntakeAutomation},{createIntakeService}]=await Promise.all([
    import('../database/sqlite.mjs'),import('../database/intake-automation.mjs'),import('../database/intake-service.mjs')]);
  const now=1800000000000,clock=()=>now,db=openDatabase(':memory:');
  t.after(()=>db.close());
  const receiver=createTrustedChannelIntake({binding:{channel:'weixin',account:'test-owner',bot:'test-bot'},
    enabledFrom:now,clock,receive:createIntakeAutomation(db,{clock}).receive});
  const incoming={message_type:1,from_user_id:'test-owner',to_user_id:'test-bot',message_id:'one-delivery',
    create_time_ms:now,item_list:[{type:1,text_item:{text:'请整理验收资料'}}]};
  assert.equal((await receiver({...incoming,create_time_ms:now-1})).state,'ignored');
  const first=await receiver(incoming);
  const replay=await receiver(incoming);
  assert.equal(first.state,'created');
  assert.equal(replay.task.number,first.tasks[0].number);
  const inbox=createIntakeService(db,{clock}).listMessages({group:'task',channel:'weixin'});
  assert.equal(inbox.total,1);
  assert.equal(inbox.items[0].tasks[0].number,first.tasks[0].number);
});

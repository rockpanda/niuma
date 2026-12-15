import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCollabServer} from '../server.mjs';
import {createWeixin} from "../weixin.mjs";
import {createImIntake,parseImMessage,parseWechatTaskUpdate,parseWechatTaskCommand} from '../im-intake.mjs';

test('IM 文字录入区分截止与提醒，转发和模糊时间等候核对',()=>{
  const reference=new Date('2026-12-10T18:00:00Z');
  assert.deepEqual(parseImMessage('周五前交清单',{reference}),{
    title:'交清单',date:'2026-12-11',time:'',remindAt:'',review:false
  });
  assert.deepEqual(parseImMessage('明天下午 3 点 20 分提醒我核对方案',{reference}),{
    title:'核对方案',date:'',time:'',remindAt:'2026-12-12T15:20',review:false
  });
  assert.equal(parseImMessage('12 月 15 日下午 3 点提醒我确认方案',{reference}).remindAt,'2026-12-15T15:00');
  assert.equal(parseImMessage('周五提醒我交清单',{reference}).remindAt,'');
  assert.equal(parseImMessage('周五提醒我交清单',{reference}).date,'2026-12-11');
  assert.equal(parseImMessage('2月30日提醒我核对',{reference}).review,true);
  assert.equal(parseImMessage('明天提醒我周五交清单',{reference}).review,true);
  assert.deepEqual(parseImMessage('转发：周五提醒我交清单',{reference}),{
    title:'交清单',date:'2026-12-11',time:'',remindAt:'',review:true
  });
  assert.equal(parseImMessage('周五提醒我交清单',{reference,forwarded:true}).review,true);
  assert.equal(parseImMessage('收到！',{reference}).review,true);
});

test('钉钉 Stream 在网页未打开时保存消息，只接收指定用户并抵御重复投递',async t=>{
  const sent=[];
  let active;
  class FakeSocket extends EventTarget {
    readyState=0;
    constructor(url) {super();active=this;assert.match(url,/ticket=test-ticket$/);}
    open(){this.readyState=1;this.dispatchEvent(new Event('open'));}
    close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
    send(text){sent.push(JSON.parse(text));}
    receive(type,topic,data){
      const packet={type,headers:{topic,messageId:'test-stream-event'},data:JSON.stringify(data)};
      this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(packet)}));
    }
  }
  const dir=mkdtempSync(join(tmpdir(),'niuma-im-'));
  const ownerKey='test-only-im-owner-key-0123456789';
  const origin='https://niuma-test.example';
  const out=[];
  const server=createCollabServer({dir,origin,ownerKey,imSocket:FakeSocket,
    env:{NIUMA_DING_CLIENT_ID:'test-app',NIUMA_DING_CLIENT_SECRET:'test-secret',NIUMA_DING_CORP_ID:'demo-corp',
      NIUMA_DING_OWNER_USER_ID:'owner-id'},
    fetcher:async(url,request)=>{
      const body=JSON.parse(request.body);
      if(String(url).endsWith('/gateway/connections/open')) {
        assert.deepEqual(body.subscriptions,[{topic:'/v1.0/im/bot/messages/get',type:'CALLBACK'}]);
        return Response.json({endpoint:'wss://wss-open-connection.dingtalk.com/connect',ticket:'test-ticket'});
      }
      out.push({url:String(url),body});
      return Response.json({errcode:0});
    }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
  await new Promise(setImmediate);
  active.open();
  active.receive('SYSTEM','ping',{opaque:'ping-test'});
  const topic='/v1.0/im/bot/messages/get';
  const message={conversationType:'1',chatbotCorpId:'demo-corp',senderStaffId:'owner-id',msgId:'original-id',
    msgtype:'text',text:{content:'明天提醒我核对川航方案'},createAt:Date.parse('2026-12-11T04:00Z'),
    sessionWebhook:'https://oapi.dingtalk.com/robot/sendBySession?session=test'};
  active.receive('CALLBACK',topic,{...message,senderStaffId:'somebody-else',msgId:'rejected-user'});
  active.receive('CALLBACK',topic,{...message,conversationType:'2',msgId:'rejected-group'});
  active.receive('CALLBACK',topic,message);
  active.receive('CALLBACK',topic,message);
  active.receive('CALLBACK',topic,{...message,msgId:'bad-webhook',text:{content:'核对交付台账'},sessionWebhook:'https://outside.example/robot/sendBySession'});
  await new Promise(setImmediate);
  assert.deepEqual(JSON.parse(sent[0].data),{opaque:'ping-test'});
  assert.ok(sent.every(packet=>packet.code===200));
  assert.equal(out.length,1);
  assert.match(out[0].body.text.content,/将自动同步到罗盘任务清单/);
  const base='http://127.0.0.1:'+server.address().port+'/api/collab/';
  assert.equal((await fetch(base+'im/inbox')).status,401);
  const login=await fetch(base+'owner/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({key:ownerKey})});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const response=await fetch(base+'im/inbox',{headers:{cookie}});
  const result=await response.json();
  assert.equal(result.dingtalk,'connected');
  assert.equal(result.items.length,2);
  assert.ok(result.items.every(row=>row.status==='ready'&&row.automatic));
  const update=await fetch(base+'im/auto-create',{method:'POST',
    headers:{cookie,origin,'Content-Type':'application/json'},body:JSON.stringify({enabled:false})});
  assert.equal(update.status,200);
  active.receive('CALLBACK',topic,{...message,msgId:'when-disabled',text:{content:'核对产品方案'}});
  await new Promise(setImmediate);
  const disabled=await (await fetch(base+'im/inbox?group=inbox&q='+encodeURIComponent('产品方案'),{headers:{cookie}})).json();
  assert.equal(disabled.autoCreate,false);
  assert.equal(disabled.items[0].status,'review');
  assert.equal(disabled.items[0].automatic,undefined);
  assert.equal(result.items.find(row=>row.text===message.text.content).draft.remindAt,'');
  assert.equal(result.items.find(row=>row.text===message.text.content).draft.date,'2026-12-12');
  assert.doesNotMatch(JSON.stringify(result),/sessionWebhook|test-secret/);
  const settings=await (await fetch(base+'im/settings',{headers:{cookie}})).json();
  assert.equal(settings.hasSecret,true);
  assert.equal(settings.clientSecret,undefined);
});

test('微信重启续收不重复，过期后取消绑定不会恢复旧连接',async t=>{
  let state={weixin:{bot:'demo',user:'me',origin:'https://ilinkai.weixin.qq.com',token:'test',cursor:'before'}};
  const store={read:()=>state,write(fn){const next=structuredClone(state);fn(next);state=next;}};
  const cursors=[];
  const receive=createImIntake({store,env:{}}).receiveWeixin;
  const boot=fetcher=>{
    const bridge=createWeixin({store,receive,fetcher});
    t.after(()=>bridge.stop());
    bridge.start();
    return bridge;
  };
  const replay=async(url,options)=>{
    cursors.push(JSON.parse(options.body).get_updates_buf);
    return Response.json({get_updates_buf:'after',msgs:[{message_id:'m1',message_type:1,from_user_id:'me',
      item_list:[{type:1,text_item:{text:'复核演示材料'}}]}]});
  };
  for(let i=0;i<2;i++){
    const client=boot(replay);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(client.status().state,'connected');
    client.stop();
  }
  assert.deepEqual(cursors,['before','after']);
  assert.equal(state.imIntake.length,1);
  let respond;
  const client=boot(async url=>{
    if(url.endsWith('/getupdates')) return Response.json({ret:-14});
    if(url.includes('get_bot_qrcode')) return Response.json({qrcode:'test',qrcode_img_content:'test'});
    return new Promise(resolve=>{respond=resolve;});
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(client.status().state,'expired');
  const {id}=await client.begin();
  const poll=client.poll({id});
  client.cancel(id);
  respond(Response.json({status:'confirmed',bot_token:'other',ilink_bot_id:'other',ilink_user_id:'other'}));
  assert.equal((await poll).status,'expired');
  assert.equal(state.weixin.token,'test');
  const next=await client.begin();
  const retry=client.poll({id:next.id});
  respond(Response.json({status:'scaned_but_redirect',redirect_host:'example.org'}));
  await assert.rejects(retry,{status:502});
  client.disconnect();
  assert.equal(state.weixin,undefined);
  assert.equal(state.imIntake.length,1);
});

test('微信相对周按发送时的北京时间计算，不猜截止钟点，不重复导入',()=>{
  let state={weixin:{bot:'fixture',user:'owner'}};
  const store={read:()=>state,write(fn){const next=structuredClone(state);const result=fn(next);state=next;return result;}};
  const intake=createImIntake({store,env:{}});
  const en=(n,text,time='2026-12-12T04:35Z')=>({message_type:1,from_user_id:'owner',to_user_id:'fixture',message_id:n,
    create_time_ms:Date.parse(time),item_list:[{type:1,text_item:{text}}]});
  const named=en(1,'周天之前完成客户的大模型算力硬件软件配置方案、相关 AI 基础知识介绍');
  const cases=[named,en(2,'本周内提交客户方案'),en(3,'下周提交方案'),en(4,'下周一下午3点之前提交方案'),
    en(5,'本周内完成交付','2026-12-13T16:05Z'),en(6,'周天之前不要提交方案'),
    en(7,'周天之前能完成方案吗？'),en(8,'周日和下周二之前完成两项材料')];
  assert.equal(intake.receiveWeixin(state,cases),8);
  assert.equal(intake.receiveWeixin(state,[named]),0);
  const rows=state.imIntake;
  assert.deepEqual(rows.slice(0,5).map(r=>[r.status,r.draft.date,r.draft.time,r.draft.remindAt]),[
    ['ready','2026-12-13','',''],['ready','2026-12-13','',''],['ready','2026-12-20','',''],
    ['ready','2026-12-14','15:00',''],['ready','2026-12-20','','']
  ]);
  assert.match(rows[0].draft.title,/^完成客户/);
  assert.ok(rows.slice(5).every(r=>r.status==='review'));
});

test('AI 日期短语可核对，失败写明原因，不重试且不自动改任务',async()=>{
  const state={weixin:{bot:'bot',user:'owner'}},calls=[];
  const store={read:()=>state,write:fn=>fn(state)};
  const intake=createImIntake({store,env:{},autoAiByDefault:true,aiService:()=>({
    ai:true,async imTaskAssist({text}){
      calls.push(text);
      if(text.includes('产品甲')) throw Error('fixture provider error');
      if(text.includes('产品乙')) return {intent:'review',confidence:'low'};
      if(text.includes('产品丙')) return {intent:'task',confidence:'high',action:'过一遍产品丙方案',dayEvidence:'明天'};
      return {intent:'task',confidence:'high',action:'过一遍产品丁方案',dayEvidence:'周天之前',timeEvidence:'09:00'};
    }
  })});
  const fixtures=['甲','乙','丙','丁'].map((ch,i)=>({message_type:1,from_user_id:'owner',to_user_id:'bot',message_id:i+1,
    create_time_ms:Date.parse('2026-12-12T04:35Z'),item_list:[{type:1,text_item:{text:'周天之前我们得找空过一遍产品'+ch+'方案'}}]}));
  intake.receiveWeixin(state,fixtures);
  await new Promise(setImmediate);
  assert.deepEqual(state.imIntake.map(row=>row.aiOutcome),['failed','unclear','evidence','accepted']);
  assert.deepEqual(state.imIntake.map(row=>row.status),['review','review','review','ready']);
  assert.equal(state.imIntake[3].draft.date,'2026-12-13');
  assert.equal(state.imIntake[3].draft.time,'');
  intake.receiveWeixin(state,fixtures);
  await new Promise(setImmediate);
  assert.equal(calls.length,4);
});

test('川航在日期前后都能识别，明确钟点不依赖 AI，数量不当钟点',()=>{
  const state={weixin:{bot:'bot',user:'owner'}};
  const intake=createImIntake({store:{read:()=>state,write:fn=>fn(state)},env:{}});
  const messages=['川航 下周一下午2点交流云平台','下周一下午川航交流云平台国产数据库','明天下午2台服务器要调试']
    .map((text,i)=>({message_type:1,from_user_id:'owner',to_user_id:'bot',message_id:i+1,
      create_time_ms:Date.parse('2026-12-12T04:35Z'),item_list:[{type:1,text_item:{text}}]}));
  intake.receiveWeixin(state,messages);
  assert.deepEqual(state.imIntake.map(r=>[r.status,r.draft.date,r.draft.time]),[
    ['ready','2026-12-14','14:00'],['ready','2026-12-14',''],['review','','']
  ]);
});

test('数字星期按北京时间识别，历史消息只更新待确认建议',()=>{
  const reference='2026-12-13T14:38:25.664Z';
  const old={id:'old',source:'weixin',created:reference,status:'review',text:'下周3吃烧烤',
    aiOutcome:'evidence',draft:{title:'下周3吃烧烤',date:''}};
  const state={weixin:{bot:'bot',user:'owner'},imIntake:[old]};
  const intake=createImIntake({store:{read:()=>state,write:fn=>fn(state)},env:{}});
  const refreshed=intake.inbox('inbox',1).items[0];
  assert.equal(refreshed.status,'review');
  assert.equal(refreshed.draft.date,'2026-12-16');
  assert.equal(old.draft.date,'');
  const messages=['下周3吃烧烤','下周 ３ 吃烧烤','下星期三吃烧烤','下周30吃烧烤','下周吃烧烤','吃烧烤','下周3吃烧烤吗']
    .map((text,i)=>({message_type:1,from_user_id:'owner',to_user_id:'bot',message_id:i+1,
      create_time_ms:Date.parse(reference),item_list:[{type:1,text_item:{text}}]}));
  intake.receiveWeixin(state,messages);
  for(const row of state.imIntake.slice(1,4)) {
    assert.deepEqual([row.status,row.draft.date,row.draft.time,row.draft.title],['ready','2026-12-16','','吃烧烤']);
  }
  assert.ok(state.imIntake.slice(4).every(row=>row.status==='review'));
});

test('仅绑定本人微信的编号命令进入独立更新队列，不建新任务且去重',()=>{
 const state={weixin:{bot:'bot',user:'owner',token:'test'},taskNumberRegistry:{last:12,entries:{'existing-task':12}}};
 const svc=createImIntake({store:{read:()=>state},env:{}});
 const message=(id,text,other={})=>({message_id:id,message_type:1,from_user_id:'owner',to_user_id:'bot',
   item_list:[{type:1,text_item:{text}}],...other});
 const progress=message('progress','更新 #12：客户已确认范围');
 const rows=[progress,progress,message('status','更新 ＃12：状态改为等反馈。已发清单'),
   message('notes','更新 #12：把任务描述改为「按新版清单执行」'),
   message('missing','更新 #90：客户已确认范围'),
   message('invalid','更新 #12：状态改为其他'),
   message('spoofed','更新 #12：不要写入',{from_user_id:'other'}),
   message('group','更新 #12：不要写入',{group_id:'some-group'})];
 assert.equal(svc.receiveWeixin(state,rows),5);
 assert.equal(state.imIntake,undefined);
 assert.deepEqual(state.weixinTaskUpdates.map(({taskId,number,progress,stage,notes,error})=>[taskId,number,progress,stage,notes,Boolean(error)]),[
   ['existing-task',12,'客户已确认范围',undefined,undefined,false],
   ['existing-task',12,'已发清单','waiting',undefined,false],
   ['existing-task',12,undefined,undefined,'按新版清单执行',false],
   [null,90,'客户已确认范围',undefined,undefined,false],
   ['existing-task',12,undefined,undefined,undefined,true]
 ]);
});


test('微信无条件查询、按编号查询与直接关闭走独立命令队列，旧删除不执行',()=>{
 const now=Date.now();
 const state={weixin:{bot:'bot',user:'owner',token:'test'},taskNumberRegistry:{last:12,entries:{'task-12':12}}};
 const svc=createImIntake({store:{read:()=>state},env:{}});
 const send=(id,text,other={})=>svc.receiveWeixin(state,[{message_id:id,message_type:1,from_user_id:'owner',to_user_id:'bot',create_time_ms:now,
   item_list:[{type:1,text_item:{text}}],...other}]);
 send('all','查询');send('page','查询 第2页');send('query','查询 #12');
 send('close','关闭 #12');send('close','关闭 #12');send('without-hash','关闭 12');
 send('old-delete','删除 #12');send('old-confirm','确认删除 #12');
 send('spoof','关闭 #12',{from_user_id:'other'});
 assert.equal(state.imIntake,undefined);
 const rows=state.weixinTaskUpdates;
 assert.deepEqual(rows.slice(0,5).map(r=>[r.action,r.page,r.taskId]),[
   ['query-all',1,null],['query-all',2,null],['query',undefined,'task-12'],
   ['close',undefined,'task-12'],['close',undefined,'task-12']]);
 assert.equal(rows.length,7);
 assert.match(rows[5].error,/不再提供删除/);
 assert.match(rows[6].error,/不再提供删除/);
});

test('微信更新接受自然输入，不强制空格和编号后的冒号，不改进展里的冒号',()=>{
 const progress='可观测方案:前端看到要到明年1月份了这是我的内容';
 for(const text of ['更新#6 '+progress,'更新#6'+progress,'更新#6:'+progress,'更新 ＃６ ： '+progress]) {
   assert.deepEqual(parseWechatTaskUpdate(text),{number:6,progress});
 }
 assert.deepEqual(parseWechatTaskUpdate('更新#6 状态改为等反馈。客户收到了'),{number:6,stage:'waiting',progress:'客户收到了'});
 assert.deepEqual(parseWechatTaskUpdate('更新#6描述：按新版方案走'),{number:6,notes:'按新版方案走'});
 assert.ok(parseWechatTaskUpdate('更新#6').error);
 assert.ok(parseWechatTaskUpdate('更新#6.1 不能误写到 #6').error);
 assert.ok(parseWechatTaskUpdate('更新#1234567890123456内容').error);
 assert.equal(parseWechatTaskUpdate('更新可观测性方案'),null);
});

test('微信关闭支持不加空格、号任务、全角编号和复制查询行，不接受多项或问题句',()=>{
 for(const text of ['关闭#12','关闭12','关闭 #１２。','关闭 #12号任务','关闭＃12\u200b：']) {
    assert.deepEqual(parseWechatTaskCommand(text),{action:'close',number:12});
 }
 assert.deepEqual(parseWechatTaskCommand('关闭#12｜年终总结｜进行中'),{action:'close',number:12,copiedTitle:'年终总结'});
 for(const text of ['关闭#12 #20','关闭 #12 吗？','关闭 #12.1','关闭#12｜名称 #20'])
   assert.ok(parseWechatTaskCommand(text).error);
 assert.equal(parseWechatTaskCommand('不要关闭#12'),null);
});

test('微信完成区分于关闭并保存完成结果',()=>{
 assert.deepEqual(parseWechatTaskCommand('完成#15 已经完成部署'),{action:'finish',number:15,finishNote:'已经完成部署'});
 assert.deepEqual(parseWechatTaskCommand('完成 #15'),{action:'finish',number:15});
});
test('微信关闭可同时提交自由文本结果，禁止把多个目标当结果',()=>{
 for(const input of ['关闭#15 已经完成部署','关闭 #15：已经完成部署','关闭＃１５ 已经完成部署']) {
   assert.deepEqual(parseWechatTaskCommand(input),{action:'close',number:15,closeNote:'已经完成部署'});
 }
 assert.deepEqual(parseWechatTaskCommand('关闭#15已部署：待补压测'),{action:'close',number:15,closeNote:'已部署：待补压测'});
 assert.ok(parseWechatTaskCommand('关闭#15 和 #21').error);
 assert.ok(parseWechatTaskCommand('关闭#15-21').error);
});

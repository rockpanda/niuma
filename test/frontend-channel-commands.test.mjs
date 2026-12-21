import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChannelApi,createWechatBindingFlow,dingtalkDraft,dingtalkWrite,wechatSendWrite,qrImage} from '../frontend/src/api/channel-commands.ts';
const image='data:image/svg+xml;base64,PHN2Zy8+';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,1));}assert.fail('condition not reached');};
test('接入命令明确确认、密钥只写入、发送仅使用一次性编号及限定载荷',async()=>{
  const saved={clientId:'app',corpId:'corp',userId:'user',hasSecret:true,dingtalk:'paused'};
  const draft=dingtalkDraft(saved);
  assert.equal(draft.clientSecret,'');
  assert.throws(()=>dingtalkWrite(draft,false,saved),/确认/);
  assert.deepEqual(dingtalkWrite(draft,true,saved),{...draft,handoffConfirmed:true});
  assert.throws(()=>dingtalkWrite({...draft,userId:'changed'},true,saved),/密钥/);
  assert.throws(()=>wechatSendWrite('synthetic-send-123',undefined,false),/确认/);
  assert.deepEqual(wechatSendWrite('synthetic-send-123',undefined,true),{id:'synthetic-send-123',test:true});
  assert.deepEqual(wechatSendWrite('synthetic-send-123',' 合成内容 ',true),{id:'synthetic-send-123',text:'合成内容'});
  const requests=[];
  const api=createChannelApi({origin:'http://127.0.0.1:9999',fetchImpl:async(url,opts)=>{
    requests.push([url.pathname,opts.body?JSON.parse(opts.body):null,opts.redirect]);return Response.json({ok:true});
  }});
  await assert.rejects(api.begin(false),/确认/);
  await assert.rejects(api.hearing('issue',false),/确认/);
  assert.equal(requests.length,0);
  await api.read();await api.begin(true);await api.poll('pair','123');await api.cancel('pair');await api.hearing('revoke',true);
  assert.deepEqual(requests,[
    ['/api/settings/connections',null,'error'],['/api/channels/weixin/begin',{handoffConfirmed:true},'error'],
    ['/api/channels/weixin/poll',{id:'pair',pin:'123'},'error'],['/api/channels/weixin/cancel',{id:'pair'},'error'],
    ['/api/settings/hearing-receiver',{action:'revoke',confirmed:true},'error']
  ]);
  assert.equal(qrImage('https://example.com/track'),'');
  assert.equal(qrImage(image),image);
});
test('扫码轮询只在活动流程内进行，一次验证码验证成功后不取消已确认绑定',async()=>{
  const calls=[],views=[];
  const flow=createWechatBindingFlow({
    begin:async()=>({id:'pair-1',image}),poll:async(id,pin)=>{calls.push([id,pin]);return {status:pin?'confirmed':'pin'};},
    cancel:async id=>{calls.push(['cancel',id]);return {ok:true};}
  },view=>views.push(view),1);
  await flow.begin(true);
  await until(()=>views.at(-1)?.phase==='pin');
  flow.verify('not-numeric');assert.equal(calls.length,1);
  flow.verify('123');
  await until(()=>views.at(-1)?.phase==='confirmed');
  flow.dispose();
  assert.deepEqual(calls,[['pair-1',undefined],['pair-1','123']]);
  assert.equal(views.at(-1).image,'');
});
test('扫码申请晚到、旧轮询响应及已销毁窗口不会影响新绑定',async()=>{
  const first=deferred(),oldPoll=deferred(),calls=[],views=[];
  let begins=0;
  const flow=createWechatBindingFlow({
    begin:()=>++begins===1?first.promise:Promise.resolve({id:'pair-'+begins,image}),
    poll:async id=>{calls.push(['poll',id]);return id==='pair-2'?oldPoll.promise:{status:'pin'};},
    cancel:async id=>{calls.push(['cancel',id]);return {ok:true};}
  },view=>views.push(view),1);
  const pending=flow.begin(true);flow.cancel();await flow.begin(true);
  first.resolve({id:'pair-1',image});await pending;
  assert.ok(calls.some(c=>c[0]==='cancel'&&c[1]==='pair-1'));
  flow.cancel();await flow.begin(true);await until(()=>views.at(-1)?.phase==='pin');
  oldPoll.resolve({status:'confirmed'});await new Promise(r=>setTimeout(r,5));
  assert.equal(views.at(-1).phase,'pin');
  flow.dispose();assert.ok(calls.some(c=>c[0]==='cancel'&&c[1]==='pair-3'));
});

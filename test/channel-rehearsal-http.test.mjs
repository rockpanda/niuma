import assert from 'node:assert/strict';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

test('独立渠道演练需要授权，仅接受固定合成场景并通过原收件箱和回执接口读回', {
  skip:Number(process.versions.node.split('.')[0])<24
},async t=>{
  const [{openDatabase},{createPreviewServer}]=await Promise.all([import('../database/sqlite.mjs'),import('../database/preview-server.mjs')]);
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const key='fixture-channel-owner-key';
  const base={db,key,workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url))};
  assert.throws(()=>createPreviewServer({...base,channelRehearsalFixture:true}),/独立模拟/);
  const start=async enabled=>{
    const server=createPreviewServer({...base,notificationSimulation:enabled,channelRehearsalFixture:enabled});
    server.listen(0,'127.0.0.1');await once(server,'listening');
    t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
    const origin='http://127.0.0.1:'+server.address().port;
    let cookie;
    const request=(path,body,headers={})=>fetch(origin+path,{headers:{...(cookie?{cookie}:{}),
      ...(body?{origin,'content-type':'application/json'}:{}),...headers},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    const login=async()=>{
      const session=await request('/api/session',{key});
      assert.equal(session.status,200);
      cookie=session.headers.get('set-cookie').split(';')[0];
    };
    return {request,login};
  };
  const disabled=await start(false);await disabled.login();
  const route='/api/fixture/channel-rehearsal';
  const receive={scenario:'weixin-accepted',action:'receive'};
  assert.equal((await disabled.request(route,receive)).status,404);
  const active=await start(true);const {request}=active;
  assert.equal((await request(route,receive)).status,401);await active.login();
  assert.equal((await request(route,receive,{origin:'https://outside.invalid'})).status,403);
  assert.equal((await request(route,{...receive,account:'someone-else'})).status,400);
  assert.equal((await request(route,{scenario:'weixin-accepted',action:'send',confirmed:true})).status,409);
  const accepted=await (await request(route,receive)).json();
  assert.deepEqual(accepted,{mode:'simulation',state:'created',taskNumbers:[1]});
  assert.deepEqual((await (await request(route,receive)).json()).taskNumbers,[1]);
  const send={scenario:'weixin-accepted',action:'send',confirmed:true};
  assert.equal((await request(route,{...send,confirmed:false})).status,400);
  const result=await (await request(route,send)).json();
  assert.equal(result.status,'accepted');
  assert.deepEqual(await (await request(route,send)).json(),result);
  await request(route,{...receive,scenario:'weixin-unknown'});
  const uncertain={...send,scenario:'weixin-unknown'};
  const unknown=await (await request(route,uncertain)).json();
  assert.equal(unknown.status,'unknown');
  assert.deepEqual(await (await request(route,uncertain)).json(),unknown);
  assert.deepEqual((await (await request(route,{...receive,scenario:'dingtalk-inbound'})).json()).taskNumbers,[3]);
  assert.equal((await request(route,{...send,scenario:'dingtalk-inbound'})).status,403);
  const messageList=await (await request('/api/messages?group=task')).json();
  assert.equal(messageList.total,3);
  assert.deepEqual(messageList.items.flatMap(m=>m.tasks.map(task=>task.number)).sort(),[1,2,3]);
  const operations=await (await request('/api/operations')).json();
  assert.deepEqual(operations.items.map(r=>[r.state,r.attempt]).sort(),[['sent',1],['unknown',1]]);
  assert.doesNotMatch(JSON.stringify(operations),/mock-weixin-owner|mock-weixin-bot/);
});

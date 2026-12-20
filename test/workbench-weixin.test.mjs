import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('实际微信适配只受手动接管门控制，验证模拟扫码、入库、单发、暂停与重启', {skip:Number(process.versions.node.split('.')[0])<24},async t=>{
  const [{createWorkbenchWeixin},{openDatabase},{createIntakeService}]=await Promise.all([
    import('../database/workbench-weixin.mjs'),import('../database/sqlite.mjs'),import('../database/intake-service.mjs')]);
  const workspace=await mkdtemp(join(tmpdir(),'niuma-weixin-test-'));
  const db=openDatabase(':memory:');
  let runtime;
  t.after(async()=>{runtime?.stop();db.close();await rm(workspace,{force:true,recursive:true});});
  const now=Date.now(),clock=()=>now;
  const requests=[];
  const first={message_id:'new-id',message_type:1,from_user_id:'fixture-owner',to_user_id:'fixture-bot',create_time_ms:now,
    context_token:'fixture-auth-only',item_list:[{type:1,text_item:{text:'请整理测试验收材料'}}]};
  const fake=async (url,opts)=>{
    const key=new URL(url).pathname.split('/').at(-1);
    requests.push({key,body:opts.body&&JSON.parse(opts.body)});
    if(key==='get_bot_qrcode')return Response.json({qrcode:'synthetic-qr',qrcode_img_content:'https://example.invalid/qr'});
    if(key==='get_qrcode_status')return Response.json({status:'confirmed',bot_token:'fixture-key',ilink_bot_id:'fixture-bot',ilink_user_id:'fixture-owner'});
    if(key==='getupdates'&&requests.filter(r=>r.key==='getupdates').length===1)return Response.json({get_updates_buf:'cursor-new',msgs:[
      {...first,message_id:'historical',create_time_ms:now-1}, {...first,message_id:'wrong',from_user_id:'unrelated'},first,first]});
    if(key==='getupdates')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('paused')),{once:true}));
    if(key==='sendmessage')throw Error('fixture ambiguous send');
    assert.fail('unexpected transport request');
  };
  runtime=createWorkbenchWeixin(db,{workspace,clock,fetcher:fake});
  assert.deepEqual(requests,[]);
  await assert.rejects(runtime.begin({handoffConfirmed:false}),{status:409});
  assert.deepEqual(requests,[]);
  const qr=await runtime.begin({handoffConfirmed:true});
  assert.match(qr.image,/^data:image\/svg\+xml;base64,/);
  assert.equal((await runtime.poll({id:qr.id})).status,'confirmed');
  for(let i=0;i<20&&runtime.status().outbound!=='ready';i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(runtime.status().outbound,'ready');
  const intake=createIntakeService(db);
  assert.equal(intake.listMessages({group:'task'}).total,1);
  const message={id:'single-fixture-send-1',test:true};
  assert.equal((await runtime.send(message)).status,'unknown');
  assert.equal((await runtime.send(message)).status,'unknown');
  assert.deepEqual(requests.filter(r=>r.key==='sendmessage').map(r=>r.body.msg.to_user_id),['fixture-owner']);
  runtime.stop(); // Clearing the in-memory reader on exit must not persist a pause.
  const exitRequests=requests.length;
  runtime=createWorkbenchWeixin(db,{workspace,clock,fetcher:fake});
  assert.equal(requests.length,exitRequests);
  runtime.boot();
  assert.equal(requests.length,exitRequests+1);
  assert.equal(requests.at(-1).body.get_updates_buf,'cursor-new');
  assert.equal(runtime.status().state,'connecting');
  runtime.pause();
  assert.equal(runtime.status().state,'paused');
  const count=requests.length;
  runtime=createWorkbenchWeixin(db,{workspace,clock,fetcher:fake});
  assert.equal(requests.length,count);
  assert.equal(runtime.boot().state,'paused');
  assert.equal(requests.length,count);
  await assert.rejects(runtime.resume({handoffConfirmed:false}),{status:409});
  await runtime.resume({handoffConfirmed:true});
  assert.equal(requests.at(-1).body.get_updates_buf,'cursor-new');
  assert.equal((await runtime.send(message)).status,'unknown');
  assert.equal(requests.filter(r=>r.key==='sendmessage').length,1);
});

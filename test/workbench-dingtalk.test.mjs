import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('钉钉独立账号手动接管、假 Stream 单聊接入、暂停与重启，且绝不自动回复', {skip:Number(process.versions.node.split('.')[0])<24},async t=>{
  const [{openDatabase},{createWorkbenchDingtalk},{createIntakeService}]=await Promise.all([
    import('../database/sqlite.mjs'),import('../database/workbench-dingtalk.mjs'),import('../database/intake-service.mjs')]);
  const workspace=await mkdtemp(join(tmpdir(),'niuma-ding-test-'));
  const db=openDatabase(':memory:');
  let runner;const sockets=[],network=[];
  t.after(async()=>{runner?.pause();db.close();await rm(workspace,{recursive:true,force:true});});
  const now=Date.now(),clock=()=>now;
  class MockSocket extends EventTarget {
    constructor(){super();this.readyState=1;this.sent=[];sockets.push(this);queueMicrotask(()=>this.dispatchEvent(new Event('open')));}
    close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
    send(data){this.sent.push(JSON.parse(data));}
    inject(message,n){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type:'CALLBACK',
      headers:{topic:'/v1.0/im/bot/messages/get',messageId:n},data:JSON.stringify(message)})}));}
  }
  const fake=async url=>{network.push(String(url));return Response.json({endpoint:'wss://fixture.dingtalk.com/socket',ticket:'fake-ticket'});};
  const input={clientId:'test-robot-'+process.pid,clientSecret:'fixture-secret',corpId:'fixture-corp',userId:'fixture-me'};
  const make=()=>createWorkbenchDingtalk(db,{workspace,clock,fetcher:fake,Socket:MockSocket});
  runner=make();assert.equal(runner.status().dingtalk,'unconfigured');
  assert.deepEqual(network,[]);
  assert.throws(()=>runner.saveAndStart(input),{status:409});
  runner.saveAndStart({...input,handoffConfirmed:true});
  for(let i=0;i<20&&!sockets.length;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(runner.status().dingtalk,'connected');
  const msg={conversationType:'1',chatbotCorpId:input.corpId,senderStaffId:input.userId,msgId:'fixture-event',
    createAt:now,msgtype:'text',text:{content:'请整理测试验收材料'},sessionWebhook:'https://oapi.dingtalk.com/robot/sendBySession'};
  sockets[0].inject({...msg,senderStaffId:'third-party'},'1');
  sockets[0].inject(msg,'2');sockets[0].inject(msg,'3');
  for(let i=0;i<20&&sockets[0].sent.length<3;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(sockets[0].sent.length,3);
  assert.equal(createIntakeService(db).listMessages({group:'task'}).total,1);
  assert.equal(network.length,1);
  assert.doesNotMatch(JSON.stringify(runner.status()),/fixture-secret/);
  // Graceful shutdown must preserve the explicitly enabled preference.
  runner.stop();runner=make();
  assert.equal(network.length,1);
  runner.boot();
  for(let i=0;i<20&&sockets.length<2;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(network.length,2);
  assert.equal(runner.status().dingtalk,'connected');
  runner.pause();runner=make();
  assert.equal(runner.boot().dingtalk,'paused');
  assert.equal(network.length,2);
  // A pre-migration config does not reveal whether the old instance was paused.
  const file=join(workspace,'bound-channel','dingtalk.json');
  const legacy=JSON.parse(await readFile(file,'utf8'));delete legacy.receiveEnabled;
  await writeFile(file,JSON.stringify(legacy),{mode:0o600});
  runner=make();
  assert.equal(runner.boot().dingtalk,'paused');
  assert.equal(network.length,2);
});

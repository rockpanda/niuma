import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createChannelOwner} from '../database/channel-owner.mjs';
import {openDatabase} from '../database/sqlite.mjs';
import {createWorkbenchWeixin} from '../database/workbench-weixin.mjs';
import {createWorkbenchDingtalk} from '../database/workbench-dingtalk.mjs';

const binding=()=>({channel:'weixin',account:randomUUID(),bot:randomUUID()});
const occupied={channelIssue:'occupied',status:409};
const confirmed={handoffConfirmed:true};
function setup(t){
  const workspace=mkdtempSync(join(tmpdir(),'niuma-channel-fixture-'));
  mkdirSync(join(workspace,'bound-channel'),{mode:0o700});
  const db=openDatabase(':memory:');
  const services=[];
  t.after(()=>{for(const s of services)s.stop();db.close();rmSync(workspace,{force:true,recursive:true});});
  return {
    file:name=>join(workspace,'bound-channel',name+'.json'),
    service(create,options){
      const service=create(db,{workspace,...options});
      services.push(service);
      return service;
    }
  };
}
test('不同进程不能接管同一绑定，进程未释放锁即退出时可以重新接收',{timeout:10000},async t=>{
  const source=binding(),owner=createChannelOwner();
  const module=new URL('../database/channel-owner.mjs',import.meta.url).href;
  const child=spawn(process.execPath,['--input-type=module','-e',`
    import {createChannelOwner} from '${module}';
    const owner=createChannelOwner();
    owner.claim(${JSON.stringify(source)});
    process.on('message',()=>process.exit(owner.issue()?1:0));
    process.send('ready');
  `],{stdio:['ignore','ignore','inherit','ipc']});
  const exited=once(child,'exit');
  t.after(()=>{if(child.connected)child.disconnect();owner.release();});
  await Promise.race([once(child,'message'),exited.then(()=>{throw Error('接收进程提前结束');})]);
  assert.throws(()=>owner.claim(source),occupied);
  child.send('quit');
  await exited;
  owner.claim(source);
  assert.equal(owner.issue(),null);
});

test('切换保存失败保留原接收端，等待已接收的写入完成再交接',async t=>{
  const a=createChannelOwner(),b=createChannelOwner(),first=binding(),next=binding();
  t.after(()=>{a.release();b.release();});
  a.claim(first);
  assert.throws(()=>a.claim(next,()=>{throw Error('保存失败');}),/保存失败/);
  b.claim(next);
  assert.throws(()=>b.claim(first),occupied);
  let finish;
  const pending=a.receive(()=>new Promise(resolve=>{finish=resolve;}));
  a.release();
  assert.equal((await a.receive(()=>assert.fail())).state,'ignored');
  assert.throws(()=>b.claim(first),occupied);
  finish();await pending;
  b.claim(first);
});

test('两份微信配置启动时只有一端轮询，扫码争用不保存绑定，暂停后允许手动接管',async t=>{
  const {account:user,bot}=binding();
  const saved={weixin:{user,bot,origin:'https://ilinkai.weixin.qq.com',token:'synthetic',cursor:''},receiveEnabled:true,enabledFrom:Date.now()};
  const one=setup(t),two=setup(t),empty=setup(t);
  for(const w of [one,two])writeFileSync(w.file('weixin'),JSON.stringify(saved),{mode:0o600});
  let polls=0;
  const fetcher=async(url,{signal})=>{
    if(url.includes('get_bot_qrcode'))return Response.json({qrcode:'fixture',qrcode_img_content:'https://example.invalid/qr'});
    if(url.includes('get_qrcode_status'))return Response.json({status:'confirmed',bot_token:'fixture',ilink_bot_id:bot,ilink_user_id:user});
    polls++;
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('paused')),{once:true}));
  };
  const [a,b,c]=[one,two,empty].map(w=>w.service(createWorkbenchWeixin,{fetcher}));
  a.boot();a.boot();
  assert.equal(b.boot().issue,'occupied');
  assert.equal(b.deliveryBinding().ready,false);
  await assert.rejects(b.resume(confirmed),occupied);
  const qr=await c.begin(confirmed);
  await assert.rejects(c.poll({id:qr.id}),occupied);
  assert.equal(existsSync(empty.file('weixin')),false);
  assert.equal(polls,1);
  a.pause();
  await b.resume(confirmed);
  assert.equal(polls,2);
  assert.equal(b.status().issue,undefined);
});

test('钉钉同一 Stream 不因更换本人筛选条件而双开，冲突不覆盖已保存账号',t=>{
  const one=setup(t),two=setup(t);
  let calls=0;
  const options={fetcher:async()=>{calls++;return new Promise(()=>{});}};
  const [a,b]=[one,two].map(w=>w.service(createWorkbenchDingtalk,options));
  const input={...confirmed,clientId:randomUUID(),userId:'self',corpId:'company',clientSecret:'fake'};
  a.saveAndStart(input);
  assert.throws(()=>b.saveAndStart({...input,userId:'other'}),occupied);
  assert.equal(calls,1);
  assert.equal(existsSync(two.file('dingtalk')),false);
  const other={...input,clientId:randomUUID()};
  b.saveAndStart(other);
  assert.throws(()=>b.saveAndStart(input),occupied);
  assert.equal(b.status().clientId,other.clientId);
  assert.equal(JSON.parse(readFileSync(two.file('dingtalk'))).clientId,other.clientId);
  a.pause();
  b.saveAndStart(input);
  assert.equal(calls,3);
});

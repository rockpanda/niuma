import test from 'node:test';
import assert from 'node:assert/strict';
import {rmSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {createCollabServer} from '../server.mjs';

const read='fixture-harness-read-token-123456789012';
const write='fixture-harness-write-token-12345678901';
const hearing='fixture-hearing-token-12345678901234';
const owner='fixture-owner-token-1234567890123456';
const dev='fixture-device-123456';
const task={id:'synthetic-id',number:18,title:'合成任务',status:'pending',listId:'a',projectId:'',dueDate:'2026-12-17',dueTime:''};
const snapshot={device:dev,tasks:[{...task,notes:'never export'}],lists:[{id:'a',name:'测试清单'}],projects:[],
  reports:[{kind:'week',date:'2026-12-20',body:'合成周报',title:'周报'}]};
async function fixture(t,extra={}){
  const sock=createServer();
  sock.listen(0,'127.0.0.1');
  await once(sock,'listening');
  const port=sock.address().port;
  await new Promise(resolve=>sock.close(resolve));
  const dir=mkdtempSync(join(tmpdir(),'niuma-harness-gateway-'));
  const origin='http://127.0.0.1:'+port;
  const app=createCollabServer({dir,ownerKey:owner,origin,env:{NIUMA_DESKTOP_PERSONAL:'1',NIUMA_HEARING_TOKEN:hearing,
    NIUMA_HARNESS_READ_TOKEN:read,NIUMA_HARNESS_WRITE_TOKEN:write,...extra}});
  app.listen(port,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.closeAllConnections();app.close();rmSync(dir,{recursive:true,force:true});});
  return async(path,{token,web=false,body,headers={}}={})=>{
    const r=await fetch(origin+'/api/collab/harness/'+path,{method:body===undefined?'GET':'POST',
      headers:{...headers,...(web?{origin}:{}),...(token?{authorization:'Bearer '+token}:{}),
        ...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,body:await r.json()};
  };
}
test('Harness 授权隔离，浏览器同步拒绝无来源和新设备，查询只暴露任务投影',async t=>{
  const api=await fixture(t);
  assert.equal((await api('tasks',{token:read})).status,503);
  assert.equal((await api('tasks',{token:hearing})).status,401);
  assert.equal((await api('tasks',{token:write})).status,401);
  assert.equal((await api('tasks',{token:read,headers:{'x-forwarded-for':'127.0.0.1'}})).status,403);
  assert.equal((await api('sync',{body:snapshot})).status,403);
  assert.equal((await api('sync',{web:true,body:snapshot})).status,200);
  assert.equal((await api('sync',{web:true,body:{...snapshot,device:'next-device-123456'}})).status,403);
  const q=await api('tasks?number=18',{token:read});
  assert.deepEqual(q.body.items,[task]);
  assert.equal((await api('report?kind=week&date=2026-12-17',{token:read})).body.report.body,'合成周报');
});
test('Harness 命令确认、幂等、绑定目标和断开之后不再投递',async t=>{
  const api=await fixture(t);
  await api('sync',{web:true,body:snapshot});
  const body={confirmed:true,idempotencyKey:'synthetic-progress',action:'update',number:18,progress:'已检查'};
  assert.equal((await api('commands',{token:read,body})).status,401);
  assert.equal((await api('commands',{token:write,body:{...body,confirmed:false}})).status,400);
  const once=await api('commands',{token:write,body});
  assert.equal(once.body.status,'pending');
  assert.deepEqual((await api('commands',{token:write,body})).body,once.body);
  assert.equal((await api('commands',{token:write,body:{...body,progress:'其他'}})).status,409);
  const poll=()=>api('poll',{web:true,body:{device:dev}});
  const ack=(id,result,value)=>api('ack',{web:true,body:{device:dev,id,result,...(value?{task:value}:{})}});
  assert.equal((await poll()).body.items[0].targetId,task.id);
  assert.equal((await ack(once.body.id,'applied')).status,400);
  assert.equal((await ack(once.body.id,'applied',{...task,number:19})).status,400);
  assert.equal((await ack(once.body.id,'applied',{...task,id:'different-task'})).status,400);
  assert.equal((await ack(once.body.id,'applied',{...task,status:'doing'})).status,200);
  assert.equal((await ack(once.body.id,'applied')).status,200);
  assert.equal((await poll()).body.items.length,0);
  assert.equal((await api('command?id='+once.body.id,{token:read})).body.status,'applied');
  const pending=await api('commands',{token:write,body:{...body,idempotencyKey:'synthetic-pending'}});
  assert.equal((await api('disconnect',{web:true,body:{device:dev}})).status,200);
  assert.equal((await api('tasks',{token:read})).status,503);
  assert.equal((await api('command?id='+pending.body.id,{token:read})).body.status,'invalid');
  assert.equal((await poll()).body.items.length,0);
});
test('重复使用既有令牌时不启用 Harness',async t=>{
  const api=await fixture(t,{NIUMA_HARNESS_READ_TOKEN:hearing});
  assert.equal((await api('tasks',{token:hearing})).status,404);
  assert.equal((await api('sync',{web:true,body:snapshot})).status,404);
});
test('日历日期闭区间，以及清单、项目和报告草稿仅排入已确认的命令',async t=>{
  const api=await fixture(t);
  await api('sync',{web:true,body:snapshot});
  assert.deepEqual((await api('tasks?from=2026-12-17&until=2026-12-17',{token:read})).body.items,[task]);
  assert.equal((await api('tasks?from=2026-12-18',{token:read})).body.total,0);
  assert.equal((await api('tasks?until=2026-02-29',{token:read})).status,400);
  const send=(action,fields)=>api('commands',{token:write,body:{confirmed:true,idempotencyKey:'synthetic:'+action,action,...fields}});
  assert.equal((await send('create',{title:'时间任务',dueDate:'2026-12-18',dueTime:'25:00'})).status,400);
  assert.equal((await send('create',{title:'时间任务',dueDate:'2026-12-18',dueTime:'15:00'})).body.status,'pending');
  assert.equal((await send('rename_list',{title:'不存在',listId:'missing'})).status,400);
  const rename=(await send('rename_list',{title:'新清单名',listId:'a'})).body;
  const ack=resource=>api('ack',{web:true,body:{device:dev,id:rename.id,result:'applied',resource}});
  assert.equal((await ack({kind:'list',id:'not-a',title:'新清单名'})).status,400);
  assert.equal((await ack({kind:'list',id:'a',title:'新清单名'})).status,200);
  assert.equal((await send('create_project',{title:'合成项目'})).body.status,'pending');
  assert.equal((await send('save_report_draft',{kind:'day',date:'2026-12-17',body:'草稿',overwrite:false})).status,400);
  assert.equal((await send('save_report_draft',{kind:'day',date:'2026-12-17',body:'草稿'})).body.status,'pending');
});

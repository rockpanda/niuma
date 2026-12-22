import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {openDatabase} from '../database/sqlite.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {createTaskService} from '../database/task-service.mjs';

const owner='preview-owner-test-no-production';
const token='preview_'+'p'.repeat(35);
const records='/api/collab/hearing/records',tasks='/api/collab/hearing/tasks';
const workbenchDirectory=fileURLToPath(new URL('../dist/',import.meta.url));
async function start(t,enabled=true,workbench=false) {
  const db=openDatabase(':memory:');
  const server=createPreviewServer({db,key:owner,...(enabled?{hearingImportToken:token}:{}),
    ...(workbench?{workbenchDirectory,hearingFixture:enabled}:{})});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
  const send=(path,body,headers={})=>new Promise((resolve,reject)=>{
    const req=request(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...headers}},res=>{
      const body=[];res.on('data',chunk=>body.push(chunk));res.on('error',reject);
      res.on('end',()=>resolve({status:res.statusCode,
        headers:new Headers(Object.fromEntries(Object.entries(res.headers).map(([k,v])=>[k,Array.isArray(v)?v[0]:v]))),
        json:async()=>JSON.parse(Buffer.concat(body).toString())}));
    });
    req.on('error',reject);req.end(JSON.stringify(body));
  });
  return {origin,post:send,get:(path,headers)=>send(path,undefined,headers),db};
}
const record={idempotencyKey:'record:synthetic-1',title:'合成会议',recordedAt:'2026-12-19T08:00:00+08:00',summary:'测试纪要',sourceUrl:'https://example.invalid/sample-hearing'};
const auth={Authorization:'Bearer '+token};

test('独立预览听记：旧版导入请求、映射到 SQLite、重复请求及终态保护',async t=>{
  const {origin,post,db}=await start(t);
  const published=await Promise.all([post(records,record,auth),post(records,record,auth)]);
  assert.deepEqual(published.map(r=>r.status).sort(),[200,201]);
  const [{id:recordId},{id:replayId}]=await Promise.all(published.map(r=>r.json()));
  assert.equal(recordId,replayId);
  assert.equal((await post(records,{...record,summary:'改了纪要'},auth)).status,409);
  const task={confirmed:true,idempotencyKey:'task:synthetic-1:a',recordId,title:'复核计划',notes:'条目详情',assignee:'样例负责人',sourceRef:'05:20',dueDate:'2026-12-28'};
  const result=await post(tasks,task,auth);
  assert.equal(result.status,201);
  const {id,status}=await result.json();
  assert.equal(status,'imported');
  assert.equal((await post(tasks,{...task,notes:'改了说明'},auth)).status,409);
  assert.equal((await (await post(tasks,{...task,idempotencyKey:'task:synthetic-1:alias'},auth)).json()).id,id);
  assert.equal(db.prepare('SELECT count(*) n FROM task_sources WHERE source_id=?').get(recordId).n,1);
  const login=await post('/api/session',{key:owner},{Origin:origin});
  const Cookie=login.headers.get('set-cookie').split(';')[0];
  const detail=await fetch(origin+'/api/meetings/detail?id='+recordId,{headers:{Cookie}});
  assert.equal(detail.status,200);
  assert.equal((await detail.json()).tasks[0].id,id);
  const done=await post('/api/tasks/transition',{id,expectedRevision:1,action:'complete',result:'合成验收'},{Cookie,Origin:origin});
  assert.equal(done.status,200);
  assert.equal((await (await post(tasks,task,auth)).json()).status,'completed');
  assert.equal(db.prepare('SELECT count(*) n FROM notifications').get().n,0);
  db.prepare('UPDATE meetings SET deleted_at=40 WHERE id=?').run(recordId);
  assert.equal((await post(records,record,auth)).status,410);
  assert.equal((await post(tasks,task,auth)).status,410);
});

test('听记预览默认禁用；独立凭据不能解锁登录、浏览器或其他接口',async t=>{
  const disabled=await start(t,false), {origin,post}=await start(t);
  assert.equal((await disabled.post(records,record,auth)).status,404);
  assert.equal((await post(records,record,{Authorization:'Bearer '+owner})).status,401);
  assert.equal((await post(records,record,{...auth,Origin:origin})).status,403);
  assert.equal((await post(records,record,{...auth,'Sec-Fetch-Site':'none'})).status,403);
  assert.equal((await post(records,record,{...auth,'X-Forwarded-For':'127.0.0.1'})).status,403);
  assert.equal((await post(records,record,{...auth,Cookie:'niuma_preview=test'})).status,403);
  assert.equal((await post('/api/session',{key:token},{Origin:origin})).status,401);
  assert.equal((await post('/api/tasks/create',{title:'越界测试'},{...auth,Origin:origin})).status,401);
  assert.equal((await post(records,{...record,sourceUrl:'file:///tmp/test'},auth)).status,400);
});

test('原工作台模拟凭据只可写入自己的听记和已确认待办，也只能读取自己的回执',async t=>{
  const {origin,post,get,db}=await start(t,true,true),disabled=await start(t,false,true);
  assert.equal((await disabled.post(records,record,auth)).status,404);
  const ordinary=createTaskService(db).create({title:'未授权任务'});
  db.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary,source_url) VALUES(?,?,?,?,?,?)').run(
    'unmanaged-meeting','demo-key','其他会议',record.recordedAt,'非导入来源','https://example.invalid/other');
  const check=(id,headers=auth,extra='')=>get(tasks+'?id='+id+extra,headers);
  assert.equal((await check(ordinary.id)).status,404);
  assert.equal((await get(records,auth)).status,405);
  assert.equal((await post(records,{...record,sourceUrl:'https://example.invalid/other'},auth)).status,409);
  const task={confirmed:true,idempotencyKey:'task:scoped-fixture',title:'明确待办，不推断下周为截止日'};
  assert.equal((await post(tasks,task,auth)).status,400);
  assert.equal((await post(tasks,{...task,recordId:'unmanaged-meeting'},auth)).status,400);
  const {id:recordId}=await (await post(records,record,auth)).json();
  assert.equal((await post(tasks,{...task,recordId,confirmed:false},auth)).status,400);
  assert.equal((await post(tasks,{...task,recordId,dueDate:'2026-02-30'},auth)).status,400);
  const result=await post(tasks,{...task,recordId},auth);
  assert.equal(result.status,201);
  const receipt=await result.json();
  assert.deepEqual(await (await check(receipt.id)).json(),receipt);
  assert.equal((await check(receipt.id,{})).status,401);
  assert.equal((await check(receipt.id,{...auth,Origin:origin})).status,403);
  assert.equal((await check(receipt.id,auth,'&id='+ordinary.id)).status,400);
  assert.equal(createTaskService(db).get(receipt.id).dueDate,null);
  assert.equal((await fetch(origin+'/api/workspace',{headers:auth})).status,401);
  assert.equal((await post('/api/session',{key:token},{Origin:origin})).status,401);
  assert.equal((await post(records,record,{Authorization:'Bearer '+owner})).status,401);
});

test('原工作台听记 CLI 不从历史配置启用，也不能对迁移工作区启用',()=>{
  const cli=fileURLToPath(new URL('../database/preview-server.mjs',import.meta.url));
  const env={...process.env,NIUMA_PREVIEW_HEARING_TOKEN:token};
  delete env.NIUMA_WORKBENCH_FIXTURE_HEARING_TOKEN;
  const run=(...args)=>spawnSync(process.execPath,[cli,...args,'--fixture-hearing-import','--ui','workbench'],{env,encoding:'utf8',timeout:5000});
  const againstCopy=run('--workspace','/nonexistent-niuma-fixture-path');
  assert.equal(againstCopy.status,1);
  assert.match(againstCopy.stderr,/仅允许在合成数据/);
  const missingToken=run('--demo');
  assert.equal(missingToken.status,1);
  assert.match(missingToken.stderr,/独立凭据/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {openDatabase} from '../database/sqlite.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';

const owner='preview-owner-test-no-production';
const token='preview_'+'p'.repeat(35);
const records='/api/collab/hearing/records',tasks='/api/collab/hearing/tasks';
async function start(t,enabled=true) {
  const db=openDatabase(':memory:');
  const server=createPreviewServer({db,key:owner,...(enabled?{hearingImportToken:token}:{})});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
  const post=(path,body,headers={})=>new Promise((resolve,reject)=>{
    const req=request(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...headers}},res=>{
      const body=[];res.on('data',chunk=>body.push(chunk));res.on('error',reject);
      res.on('end',()=>resolve({status:res.statusCode,
        headers:new Headers(Object.fromEntries(Object.entries(res.headers).map(([k,v])=>[k,Array.isArray(v)?v[0]:v]))),
        json:async()=>JSON.parse(Buffer.concat(body).toString())}));
    });
    req.on('error',reject);req.end(JSON.stringify(body));
  });
  return {origin,post,db};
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

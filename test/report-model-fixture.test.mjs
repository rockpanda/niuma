import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {openDatabase} from '../database/sqlite.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createReportService} from '../database/report-service.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {createFixtureReportPolisher} from '../database/report-model-fixture.mjs';

const day='2026-12-20', key='synthetic-model-preview-key';
async function listen(t,server) {
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();return new Promise(done=>server.close(done));});
  return 'http://127.0.0.1:'+server.address().port;
}
async function json(request) {const chunks=[];for await(const c of request)chunks.push(c);return JSON.parse(Buffer.concat(chunks));}
const openai=text=>({choices:[{finish_reason:'stop',message:{content:text}}]});
const anthropic=text=>({stop_reason:'end_turn',content:[{type:'text',text}]});
const response=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};

for(const format of ['openai','anthropic'])test('隔离工作台经本机 '+format+' 模拟接口生成候选并保护人工稿',async t=>{
  let calls=0,received;
  const model=await listen(t,createServer(async(req,res)=>{
    calls++;received={url:req.url,headers:req.headers,body:await json(req)};
    response(res,200,(format==='anthropic'?anthropic:openai)('只根据测试证据生成候选。'));
  }));
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const clock=()=>Date.parse(day+'T22:00:00+08:00');
  const task=createTaskService(db,{clock});
  const reports=createReportService(db,{clock});
  task.create({title:'核对合成验收',notes:'PRIVATE_NOTES_NOT_SENT'});
  reports.saveReport({kind:'daily',day,expectedRevision:0,body:'人工正文不变'});
  const app=createPreviewServer({db,key,clock,workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url)),
    notificationSimulation:true,reportFixturePolish:createFixtureReportPolisher(model+'/v1',{format})});
  const origin=await listen(t,app);
  const post=(path,body,cookie)=>fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const args={action:'generate',kind:'daily',day},route='/api/reports/candidate';
  assert.equal((await post(route,args)).status,401);
  assert.equal(calls,0);
  const login=await post('/api/session',{key});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const result=await (await post(route,args,cookie)).json();
  assert.equal(result.candidate.body,'只根据测试证据生成候选。');
  assert.equal((await (await post(route,args,cookie)).json()).candidate.id,result.candidate.id);
  assert.equal(calls,1);
  assert.equal(received.url,format==='anthropic'?'/v1/messages':'/v1/chat/completions');
  assert.equal(received.headers.authorization,undefined);
  assert.equal(received.headers['x-api-key'],undefined);
  assert.match(JSON.stringify(received.body),/核对合成验收/);
  assert.doesNotMatch(JSON.stringify(received.body),/PRIVATE_NOTES_NOT_SENT|人工正文不变/);
  assert.equal((await post(route,{action:'adopt',id:result.candidate.id,expectedRevision:1},cookie)).status,409);
  assert.equal(reports.getReport('daily',day).body,'人工正文不变');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,0);
});

test('本机模拟拒绝公网、正式端口及未隔离模式；不跟重定向、不接收截断和超限输出',async t=>{
  for(const url of ['https://example.com/v1','http://localhost:5333/v1','http://127.0.0.1:64034/v1','http://127.0.0.1:5333/v1?x=1','http://127.0.0.1:70000/v1'])
    assert.throws(()=>createFixtureReportPolisher(url),/本机模拟地址/);
  const cli=fileURLToPath(new URL('../database/preview-server.mjs',import.meta.url));
  const deny=spawnSync(process.execPath,[cli,'--demo','--ui','workbench','--fixture-report-model','http://127.0.0.1:5333/v1'],{encoding:'utf8',timeout:2000});
  assert.equal(deny.status,1);assert.match(deny.stderr,/启用合成数据调度/);
  let code=302,body=null,calls=0;
  const model=await listen(t,createServer((req,res)=>{
    calls++;
    if(code===302){res.writeHead(302,{location:'/should-not-follow'});res.end();return;}
    response(res,code,body);
  }));
  const call=()=>createFixtureReportPolisher(model+'/v1')({kind:'daily',start:day,end:day,items:[]});
  assert.deepEqual(await call(),{state:'unknown'});
  assert.equal(calls,1);
  code=429;assert.deepEqual(await call(),{state:'retryable'});
  code=503;assert.deepEqual(await call(),{state:'unknown'});
  code=401;assert.deepEqual(await call(),{state:'rejected'});
  code=200;body={choices:[{finish_reason:'length',message:{content:'不完整'}}]};
  assert.deepEqual(await call(),{state:'rejected'});
  body=openai('x'.repeat(70_000));
  assert.deepEqual(await call(),{state:'rejected'});
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../database/sqlite.mjs';
import {createCatalogService} from '../database/catalog-service.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createReportService} from '../database/report-service.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {createFixtureReportPolisher,createFixtureReportRouter} from '../database/report-model-fixture.mjs';

const day='2026-12-20', key='synthetic-model-preview-key';
async function listen(t,server) {
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();return new Promise(done=>server.close(done));});
  return 'http://127.0.0.1:'+server.address().port;
}
async function json(request) {const chunks=[];for await(const c of request)chunks.push(c);return JSON.parse(Buffer.concat(chunks));}
const openai=text=>({choices:[{finish_reason:'stop',message:{content:text}}]});
const templateReply=(summary,project='',name='售前项目支撑')=>JSON.stringify({sections:[{name,items:[{project,summary}]}]});
const anthropic=text=>({stop_reason:'end_turn',content:[{type:'text',text}]});
const response=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};

for(const format of ['openai','anthropic'])test('隔离工作台经本机 '+format+' 模拟接口生成候选并保护人工稿',async t=>{
  let calls=0,received;
  const model=await listen(t,createServer(async(req,res)=>{
    calls++;received={url:req.url,headers:req.headers,body:await json(req)};
    response(res,200,(format==='anthropic'?anthropic:openai)(templateReply('只根据测试证据生成候选。')));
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
  assert.match(result.candidate.body,/日报｜2026-12-20\n\n一、售前项目支撑\n• 只根据测试证据生成候选。/);
  assert.equal((await (await post(route,args,cookie)).json()).candidate.id,result.candidate.id);
  assert.equal(calls,1);
  assert.equal(received.url,format==='anthropic'?'/v1/messages':'/v1/chat/completions');
  assert.equal(received.headers.authorization,undefined);
  assert.equal(received.headers['x-api-key'],undefined);
  const input=JSON.parse(received.body.messages.at(-1).content);
  assert.equal(input.headings.length,8);
  assert.equal(input.headings.at(-1),'下一步安排');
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


test('日报和周报共用旧模板契约，独立路由、默认回退、自定义栏目和项目去重',async t=>{
  const received=[];
  let weeklyCode=200;
  const makeModel=(format)=>createServer(async(req,res)=>{
    const body=await json(req),input=JSON.parse(body.messages.at(-1).content);
    received.push({format,body,input});
    if(format==='anthropic'&&weeklyCode!==200)return response(res,weeklyCode,{error:'synthetic rejection'});
    const name=format==='anthropic'?'项目推进':'售前项目支撑';
    const items=[{project:'示例航空',summary:'示例航空：核对测试验收范围。'},
      {project:'示例航空',summary:'核对测试验收范围。'},{project:'示例航空',summary:'仍待客户确认。'}];
    const raw=JSON.stringify({sections:[{name,items}]});
    response(res,200,(format==='anthropic'?anthropic:openai)(raw));
  });
  const daily=await listen(t,makeModel('openai'));
  const weekly=await listen(t,makeModel('anthropic'));
  const provider=(id,baseUrl,format,model)=>({id,name:id,baseUrl:baseUrl+'/v1',format,model,models:[model],apiKey:'',noKey:true});
  const config={fixture:true,version:2,
    providers:[provider('daily',daily,'openai','daily-model'),provider('weekly',weekly,'anthropic','weekly-model')],
    defaultRoute:{providerId:'daily',model:'daily-model'},
    routes:{weekly:{providerId:'weekly',model:'weekly-model'}},
    templates:{weekly:'一、项目推进\n二、下周计划'}};
  const polish=createFixtureReportRouter(config);
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const clock=()=>Date.parse(day+'T22:00:00+08:00');
  const project=createCatalogService(db,{clock}).createProject({name:'示例航空'});
  createTaskService(db,{clock}).create({title:'核对测试验收范围',projectId:project.id,notes:'禁止外发的详细备注'});
  const {createReportCandidateWorker}=await import('../database/report-candidate-worker.mjs');
  const worker=createReportCandidateWorker(db,{clock,polish});
  const {createReportCandidateScheduler}=await import('../database/report-candidate-scheduler.mjs');
  const scheduler=createReportCandidateScheduler({worker,clock});
  assert.equal((await scheduler.tick()).length,2);
  assert.deepEqual(await scheduler.tick(),[]);
  assert.equal(received.length,2);
  const dailyReq=received.find(r=>r.format==='openai'),weeklyReq=received.find(r=>r.format==='anthropic');
  assert.equal(dailyReq.body.model,'daily-model');
  assert.equal(weeklyReq.body.model,'weekly-model');
  assert.deepEqual(dailyReq.input.projectNames,['示例航空']);
  assert.deepEqual(weeklyReq.input.headings,['项目推进','下周计划']);
  assert.doesNotMatch(JSON.stringify(received),/禁止外发的详细备注/);
  const draft=worker.read({kind:'weekly',day});
  assert.match(draft.body,/一、项目推进\n• 示例航空：核对测试验收范围。 仍待客户确认。/);
  assert.equal((draft.body.match(/核对测试验收范围/g)||[]).length,1);
  assert.doesNotMatch(draft.body,/二、下周计划/);
  const frame={kind:'weekly',start:'2026-12-14',end:day,items:[{project:'示例航空',title:'核对测试验收范围'}]};
  weeklyCode=429;
  assert.deepEqual(await polish(frame),{state:'retryable'});
  assert.equal(received.filter(r=>r.format==='openai').length,1,'专用模型失败不跨接口调用默认模型');
  for(const invalid of [
    {...config,fixture:false},
    {...config,providers:[{...config.providers[0],apiKey:'do-not-use'},config.providers[1]]},
    {...config,providers:[{...config.providers[0],baseUrl:'https://example.com/v1'},config.providers[1]]},
    {...config,routes:{weekly:{providerId:'weekly',model:'missing'}}},
    {...config,templates:{weekly:'x'.repeat(4001)}}
  ])assert.throws(()=>createFixtureReportRouter(invalid));
});

test('模板候选拒绝漏项目、无依据项目、错误栏目和超长正文',async t=>{
  let reply;
  const model=await listen(t,createServer((req,res)=>response(res,200,openai(reply))));
  const frame={kind:'weekly',start:'2026-12-14',end:day,items:[{project:'示例航空',title:'核对验收'}]};
  const run=createFixtureReportPolisher(model+'/v1');
  for(const raw of [
    templateReply('待确认','','售前项目支撑'),
    templateReply('待确认','无依据客户','售前项目支撑'),
    templateReply('待确认','示例航空','虚构栏目'),
    JSON.stringify({sections:[{name:'售前项目支撑',items:[1,2,3,4].map(n=>({project:'示例航空',summary:String(n)+'x'.repeat(550)}))}]}),
    '自由格式报告'
  ]) {
    reply=raw;
    assert.deepEqual(await run(frame),{state:'rejected'});
  }
  reply=templateReply('等待确认。','示例航空');
  assert.deepEqual(await run(frame),{state:'ok',body:'周报｜2026-12-14 至 2026-12-20\n\n一、售前项目支撑\n• 示例航空：等待确认。'});
});


test('合成配置从实际 CLI 启动加载，并按对应模型生成模板候选',async t=>{
  const used=[];
  const model=await listen(t,createServer(async(req,res)=>{
    const body=await json(req),input=JSON.parse(body.messages.at(-1).content);
    used.push(body.model);
    const sections=[{name:'售前项目支撑',items:input.projectNames.map(project=>({project,summary:'核对测试范围，待确认。'}))}];
    response(res,200,openai(JSON.stringify({sections})));
  }));
  const dir=await mkdtemp(join(tmpdir(),'niuma-model-fixture-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const configPath=join(dir,'synthetic-models.json');
  const cfg={fixture:true,version:2,providers:[{id:'test',name:'合成接口',format:'openai',
    baseUrl:model+'/v1',apiKey:'',noKey:true,models:['test-default','test-weekly']}],
    defaultRoute:{providerId:'test',model:'test-default'},routes:{weekly:{providerId:'test',model:'test-weekly'}}};
  await writeFile(configPath,JSON.stringify(cfg),{mode:0o600});
  const cli=fileURLToPath(new URL('../database/preview-server.mjs',import.meta.url));
  const opts=['--demo','--ui','workbench','--simulate-notifications','--fixture-report-config',configPath];
  const denied=spawnSync(process.execPath,[cli,'--demo','--ui','workbench','--fixture-report-config',configPath],{encoding:'utf8',timeout:4000});
  assert.equal(denied.status,1);assert.match(denied.stderr,/启用合成数据调度/);
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const child=spawn(process.execPath,[cli,...opts,'--port',String(port)],{
    env:{PATH:process.env.PATH,NIUMA_PREVIEW_KEY:key},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}
  });
  await new Promise((resolve,reject)=>{
    let log='',timer=setTimeout(()=>reject(Error('合成工作台启动超时')),5000);
    child.stdout.on('data',data=>{log+=data.toString();if(log.includes('隔离预览')){clearTimeout(timer);resolve();}});
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',()=>{clearTimeout(timer);reject(Error('合成工作台提前退出'));});
  });
  const origin='http://127.0.0.1:'+port;
  const post=(path,body,cookie)=>fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const cookie=(await post('/api/session',{key})).headers.get('set-cookie').split(';')[0];
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  for(const kind of ['daily','weekly']) {
    const result=await post('/api/reports/candidate',{kind,day:today,action:'generate'},cookie);
    assert.equal(result.status,200);
    let {candidate}=await result.json();
    // At the scheduled instant a concurrent tick may already own the generation lease.
    for(let tries=0;!candidate&&tries<20;tries++){
      await new Promise(resolve=>setTimeout(resolve,50));
      ({candidate}=await (await fetch(origin+'/api/reports/candidate?kind='+kind+'&day='+today,{headers:{cookie}})).json());
    }
    assert.ok(candidate);
    assert.match(candidate.body,/一、售前项目支撑\n• 示例客户交付：核对测试范围，待确认。/);
  }
  assert.equal(used.filter(model=>model==='test-default').length,1);
  assert.equal(used.filter(model=>model==='test-weekly').length,1);
});

test('真实 CLI 在周日 22:01 用合成 HTTP 模型自动落稿并生成周报与日报模拟回执',async t=>{
  const calls=[];
  const model=await listen(t,createServer(async(req,res)=>{
    const wire=await json(req),input=JSON.parse(wire.messages.at(-1).content);
    calls.push(wire.model);
    const sections=[{name:'售前项目支撑',items:input.projectNames.map(project=>({project,summary:'核对合成环境部署范围。'}))}];
    response(res,200,openai(JSON.stringify({sections})));
  }));
  const dir=await mkdtemp(join(tmpdir(),'niuma-delivery-cli-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const loader=join(dir,'clock.mjs');
  await writeFile(loader,`const Original=Date;globalThis.Date=class extends Original{
    constructor(...args){super(...(args.length?args:['2026-12-20T22:01:00+08:00']));}
    static now(){return Original.parse('2026-12-20T22:01:00+08:00');}
  };`);
  const cli=fileURLToPath(new URL('../database/preview-server.mjs',import.meta.url));
  const denied=spawnSync(process.execPath,[cli,'--demo','--ui','workbench','--simulate-notifications','--simulate-report-delivery'],{encoding:'utf8',timeout:4000});
  assert.equal(denied.status,1);assert.match(denied.stderr,/模拟模型/);
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const child=spawn(process.execPath,['--import',loader,cli,'--demo','--ui','workbench','--simulate-notifications',
    '--simulate-report-delivery','--simulate-daily-report','--fixture-report-model',model+'/v1','--port',String(port)],
    {env:{PATH:process.env.PATH,NIUMA_PREVIEW_KEY:key},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}});
  await new Promise((resolve,reject)=>{
    let log='',timer=setTimeout(()=>reject(Error('启动超时')),5000);
    child.stdout.on('data',chunk=>{log+=chunk;if(log.includes('隔离预览')){clearTimeout(timer);resolve();}});
    child.once('exit',()=>{clearTimeout(timer);reject(Error('启动失败'));});
  });
  const origin='http://127.0.0.1:'+port;
  const login=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const get=async path=>(await fetch(origin+path,{headers:{cookie}})).json();
  let receipts;
  for(let tries=0;tries<50;tries++){
    receipts=(await get('/api/operations')).items;
    if(receipts.filter(r=>['weekly-report','daily-report'].includes(r.kind)&&r.state==='sent').length===2)break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(receipts.filter(r=>['weekly-report','daily-report'].includes(r.kind)&&r.state==='sent'&&r.channel==='simulation').length,2);
  assert.equal(receipts.filter(r=>r.kind==='daily-brief').length,0);
  for(const kind of ['weekly','daily']){
    const snapshot=await get('/api/workspace?kind='+kind+'&day='+day);
    assert.match(snapshot.report.draft.body,/核对合成环境部署范围/);
  }
  assert.equal(calls.length,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,writeFile,chmod,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCollabServer} from '../../server.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const owner='synthetic-test-owner-key-1234567890123456';
const key='synthetic-test-token-00000000000000000000';
const program=fileURLToPath(new URL('./server.mjs',import.meta.url));
const out=r=>JSON.parse(r.content[0].text);
async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'niuma-harness-test-'));
  const file=join(dir,'test-integration-token');
  await writeFile(file,key,{mode:0o600});
  const server=createCollabServer({dir,ownerKey:owner,origin:'http://127.0.0.1',env:{NIUMA_HEARING_TOKEN:key}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
  async function connect(write,tokenFile=file) {
    const client=new Client({name:'niuma-fixture',version:'0.1.0'});
    const transport=new StdioClientTransport({command:process.execPath,args:[program],env:{
      NIUMA_MCP_PORT:String(server.address().port),NIUMA_MCP_TOKEN_FILE:tokenFile,NIUMA_MCP_ALLOW_WRITE:write?'1':'0'
    },stderr:'pipe'});
    t.after(()=>client.close());
    await client.connect(transport);
    return client;
  }
  return {file,connect};
}
const record={confirmed:true,idempotencyKey:'synthetic:meeting-1',title:'合成纪要',summary:'用空白样本验证工作流。',recordedAt:'2026-12-15T09:00:00+08:00'};
const request=(client,name,args)=>client.callTool({name,arguments:args});
test('默认只注册查回执工具，直接请求写入也拒绝',async t=>{
  const {connect}=await fixture(t); const c=await connect(false);
  assert.deepEqual((await c.listTools()).tools.map(x=>x.name),['hearing_task_status']);
  assert.equal((await request(c,'save_hearing',record)).isError,true);
});
test('显式开启后完成纪要与待办写入、幂等、冲突、状态回查',async t=>{
  const {connect}=await fixture(t); const c=await connect(true);
  assert.equal((await c.listTools()).tools.length,3);
  assert.equal((await request(c,'save_hearing',{...record,confirmed:false})).isError,true);
  assert.equal((await request(c,'save_hearing',{...record,unlisted:'unexpected'})).isError,true);
  const {recordId}=out(await request(c,'save_hearing',record));
  assert.equal(out(await request(c,'save_hearing',record)).recordId,recordId);
  assert.equal((await request(c,'save_hearing',{...record,title:'内容变了'})).isError,true);
  const task={confirmed:true,idempotencyKey:'synthetic:task-1',recordId,title:'核对测试台账',dueDate:'2026-12-18'};
  const {receiptId,status}=out(await request(c,'stage_hearing_task',task));
  assert.equal(status,'pending');
  assert.equal(out(await request(c,'stage_hearing_task',task)).receiptId,receiptId);
  assert.equal(out(await request(c,'hearing_task_status',{id:receiptId})).status,'pending');
});
test('令牌文件权限过宽或使用符号链接时拒绝',async t=>{
  const {file,connect}=await fixture(t);
  const alias=file+'.link';
  await symlink(file,alias);
  const sym=await connect(true,alias);
  assert.match((await request(sym,'save_hearing',record)).content[0].text,/无法读取/);
  await chmod(file,0o644);
  const wide=await connect(true);
  assert.match((await request(wide,'save_hearing',record)).content[0].text,/无法读取/);
});

test('Harness MCP → 罗盘网关 → 浏览器任务落库与回执，全链路使用合成数据',async t=>{
  const {createServer}=await import('node:net');
  const {createContext,runInContext}=await import('node:vm');
  const {readFile}=await import('node:fs/promises');
  const reservation=createServer();
  reservation.listen(0,'127.0.0.1');
  await once(reservation,'listening');
  const {port}=reservation.address();
  await new Promise(resolve=>reservation.close(resolve));
  const dir=await mkdtemp(join(tmpdir(),'niuma-harness-full-'));
  const read='test-distinct-full-read-1234567890123456789';
  const write='test-distinct-full-write-123456789012345678';
  const readFilePath=join(dir,'harness-read-token'),writeFilePath=join(dir,'harness-write-token');
  await writeFile(readFilePath,read,{mode:0o600}); await writeFile(writeFilePath,write,{mode:0o600});
  const origin='http://127.0.0.1:'+port;
  const server=createCollabServer({dir,ownerKey:owner,origin,env:{NIUMA_DESKTOP_PERSONAL:'1',
    NIUMA_HARNESS_READ_TOKEN:read,NIUMA_HARNESS_WRITE_TOKEN:write,NIUMA_HEARING_TOKEN:key}});
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
  const client=new Client({name:'niuma-full-test',version:'0.1.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:[program],env:{
    NIUMA_MCP_PORT:String(port),NIUMA_MCP_ALLOW_WRITE:'1',NIUMA_MCP_READ_TOKEN_FILE:readFilePath,NIUMA_MCP_WRITE_TOKEN_FILE:writeFilePath
  },stderr:'pipe'});
  t.after(()=>client.close());
  await client.connect(transport);
  const device='isolated-browser-1234567890',stored=new Map([['work','original'],['niuma-harness-optin','1']]),numbers=new Map();
  let nextNumber=0;
  const context=createContext({
    lastWorkspaceValue:'original',key:'work',dialog:{open:false},view:'today',
    data:{projects:[],lists:[],tasks:[],reportDrafts:{}},
    localStorage:{getItem:k=>stored.get(k)??null},
    structuredClone,validDay:d=>/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d??''),
    reportDayValid:d=>/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d??''),
    wechatDay:{format:()=>'2026-12-15'},stage:t=>t.stage??'todo',listState:l=>l.archivedAt?'archived':'active',projectStatus:p=>p.status??'active',
    colors:['#000000'],imDevice:()=>device,autoListForNewTask:()=>'',planner:{record(t,message){(t.activity??=[]).push(message);}},
    refreshImWorkspace(){},render(){},wechatProgressShowsWork:s=>s?.startsWith('已'),
    completeTask:(t,status)=>{t.stage=status;t.done=status==='done';},
    isPersonalHearing:()=>true,addDays:(day,delta)=>new Date(Date.parse(day)+86400000*delta).toISOString().slice(0,10),
    reportPeriod:(kind,day)=>{const d=new Date(day);if(kind==='week')d.setUTCDate(d.getUTCDate()+(7-d.getUTCDay())%7);return {end:d.toISOString().slice(0,10)};},
    reportKey:(kind,day)=>kind+'-'+day,reportDraftFor:(kind,day,workspace)=>workspace.reportDrafts?.[kind+'-'+day]??{text:''},
    reviewReport:()=>({body:''}),
    workspaceTaskNumber:id=>numbers.get(id),
    syncWorkspaceTaskNumbers:async()=>{for(const row of context.data.tasks)if(!numbers.has(row.id))numbers.set(row.id,++nextNumber);},
    saveWorkspace:next=>{const value=JSON.stringify(next);stored.set('work',value);context.lastWorkspaceValue=value;},
    collabApi:async(path,body)=>{
      const resp=await fetch(origin+'/api/collab/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result=await resp.json(); if(!resp.ok)throw Object.assign(Error(result.error),{status:resp.status});
      return result;
    }
  });
  const browser=await readFile(new URL('../../dist/harness.js',import.meta.url),'utf8');
  // Run the browser script without its scheduler; exercise the same sync entry directly.
  runInContext(browser.replace('const harnessAvailable=()=>isPersonalHearing()&&globalThis.location?.hostname==="127.0.0.1";', 'const harnessAvailable=()=>true;').split('\nif(harnessAvailable()) {')[0],context);
  async function sync(){await runInContext('syncHarnessWorkspace()',context);}
  const call=(name,args={})=>request(client,name,args);
  const result=async(name,args)=>{const x=await call(name,args);assert.equal(x.isError,undefined,x.content[0].text);return out(x);};
  assert.ok((await client.listTools()).tools.some(x=>x.name==='submit_task_command'));
  await sync();
  async function command(args,expected='applied'){
    const row=await result('submit_task_command',{confirmed:true,...args});
    assert.equal(row.status,'pending');
    await sync();
    const receipt=await result('command_status',{id:row.id});
    assert.equal(receipt.status,expected);
    return receipt;
  }
  const list=await command({idempotencyKey:'fixture-list-1',action:'create_list',title:'合成清单'});
  const project=await command({idempotencyKey:'fixture-project-1',action:'create_project',title:'合成项目'});
  assert.match((await result('list_catalog')).projects[0].name,/合成/);
  const created=await command({idempotencyKey:'fixture-task-1',action:'create',title:'示例待办',listId:list.resource.id,
    projectId:project.resource.id,dueDate:'2026-12-18',dueTime:'15:30',notes:'安全边界检查：不返回此备注'});
  const number=created.task.number;
  const update={idempotencyKey:'fixture-update-1',action:'update',number,progress:'已核对'};
  await command(update);
  assert.equal((await result('submit_task_command',{confirmed:true,...update})).status,'applied');
  const tasks=await result('list_tasks',{from:'2026-12-18',until:'2026-12-18'});
  assert.equal(tasks.items[0].status,'doing');
  assert.equal(tasks.items[0].dueTime,'15:30');
  assert.equal(tasks.items[0].notes,undefined);
  assert.equal(context.data.tasks[0].activity.filter(x=>x.includes('已核对')).length,1);
  await command({idempotencyKey:'fixture-completed-1',action:'complete',number,result:'经测试完成'});
  assert.equal((await result('list_tasks',{number})).items[0].status,'done');
  await command({idempotencyKey:'fixture-draft-1',action:'save_report_draft',kind:'day',date:'2026-12-15',body:'合成报告草稿'});
  assert.equal((await result('get_report',{kind:'day',date:'2026-12-15'})).report.body,'合成报告草稿');
  await command({idempotencyKey:'fixture-draft-2',action:'save_report_draft',kind:'day',date:'2026-12-15',body:'不应覆盖'},'conflict');
  assert.equal((await result('get_report',{kind:'day',date:'2026-12-15'})).report.body,'合成报告草稿');
});

test('1.6 Harness 直连工作台，无浏览器时兼容命令和原生工具共享回执，撤权立即生效',
  {skip:Number(process.versions.node.split('.')[0])<24},async t=>{
  const {startDesktopCandidate}=await import('../../database/rc-desktop-entry.mjs');
  const root=await mkdtemp(join(tmpdir(),'niuma-harness-v1-'));
  const app=await startDesktopCandidate({workspace:join(root,'workspace'),key:owner,localRelease:true,port:0});
  const clients=[];
  t.after(async()=>{
    await Promise.all(clients.map(c=>c.close()));
    await app.close();
    await rm(root,{recursive:true,force:true});
  });
  const headers={origin:app.origin,'content-type':'application/json'};
  const post=(path,body)=>fetch(app.origin+path,{method:'POST',headers,body:JSON.stringify(body)});
  const session=await post('/api/desktop-session',{ticket:app.issueDesktopLaunch()});
  headers.cookie=session.headers.get('set-cookie').split(';')[0];
  async function connect(agent,write){
    const grant=await post('/api/settings/agents',{agent,confirmed:true,action:'grant',write,reports:write});
    assert.equal(grant.status,200);
    const {token}=await grant.json();
    const client=new Client({name:'harness-direct',version:'1.0.0'});
    clients.push(client);
    await client.connect(new StdioClientTransport({command:process.execPath,args:[program,'--workspace-v1'],
      env:{NIUMA_AGENT_PORT:new URL(app.origin).port,NIUMA_AGENT_TOKEN:token},stderr:'pipe'}));
    return client;
  }
  const reader=await connect('harness-read',false),writer=await connect('harness-write',true);
  assert.deepEqual((await reader.listTools()).tools.map(t=>t.name),['list_tasks','list_catalog']);
  const available=(await writer.listTools()).tools.map(t=>t.name);
  assert.ok(available.includes('submit_task_command')&&available.includes('create_task'));
  assert.ok(!available.includes('command_status')&&!available.includes('save_hearing'));
  const draft={confirmed:true,idempotencyKey:'harness-create',title:'核对验收清单',dueDate:'2026-12-21',dueTime:'15:00'};
  const submit=(client,action,args)=>request(client,'submit_task_command',{action,...args}).then(out);
  assert.equal((await submit(reader,'create',draft)).error,'NOT_ALLOWED');
  const first=await submit(writer,'create',draft);
  assert.equal(first.state,'applied');
  assert.equal(out(await request(writer,'create_task',draft)).replayed,true);
  const tasks=out(await request(reader,'list_tasks',{from:draft.dueDate,until:draft.dueDate,status:'pending'}));
  assert.equal(tasks.total,1);
  assert.equal(tasks.items[0].dueTime,draft.dueTime);
  const params={number:first.number,confirmed:true,idempotencyKey:'harness-update',progress:'已核实材料'};
  assert.equal((await submit(writer,'update',params)).error,'REVISION_REQUIRED');
  params.expectedRevision=first.revision;
  assert.equal((await submit(writer,'update',{...params,notes:'不可丢弃'})).error,'INVALID_INPUT');
  assert.equal((await submit(writer,'assign',params)).error,'UNSUPPORTED_ACTION');
  const progress=await submit(writer,'update',params);
  assert.equal(progress.revision,2);
  assert.equal((await submit(writer,'update',{...params,idempotencyKey:'another-key'})).error,'REVISION_CONFLICT');
  const done=await submit(writer,'complete',{number:first.number,expectedRevision:2,confirmed:true,idempotencyKey:'finish-key',result:'已完成核对'});
  assert.equal(done.status,'done');
  const second=await submit(writer,'create',{...draft,title:'取消的交付事项',idempotencyKey:'second-create'});
  const closed=await submit(writer,'close',{number:second.number,expectedRevision:1,confirmed:true,idempotencyKey:'close-key',result:'已取消'});
  assert.equal(closed.status,'closed');
  const today=new Date(Date.now()+28800000).toISOString().slice(0,10);
  const materials=out(await request(writer,'get_report_materials',{kind:'day',date:today})).items;
  assert.ok(materials.some(item=>item.number===first.number&&item.completedInPeriod));
  assert.ok(materials.some(item=>item.number===second.number&&item.closedInPeriod&&!item.completedInPeriod));
  assert.equal((await post('/api/settings/agents',{action:'revoke',agent:'harness-write',confirmed:true})).status,200);
  assert.equal((await submit(writer,'create',draft)).error,'AUTH_EXPIRED');
  assert.equal(out(await request(reader,'list_tasks',{})).total,2);
});

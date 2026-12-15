import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {webcrypto} from 'node:crypto';
import {createContext,runInContext} from 'node:vm';
import { createCollabServer } from '../server.mjs';

const origin='http://127.0.0.1';
const ownerKey='test-only-owner-key-01234567890123456789';
const token='isolated-fake-hearing-token-0123456789012345';

async function server(t,env) {
  const dir=mkdtempSync(join(tmpdir(),'niuma-hearing-test-'));
  const app=createCollabServer({dir,ownerKey,origin,env});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.closeAllConnections();app.close();rmSync(dir,{recursive:true,force:true});});
  const addr=origin+':'+app.address().port;
  let cookie='';
  const call=async(path,{data,bearer,owner,webOrigin,headers={}}={})=>{
    const r=await fetch(addr+path,{method:data===undefined?'GET':'POST',headers:{
      ...headers,...(bearer?{authorization:'Bearer '+bearer}:{}),...(owner&&cookie?{cookie}:{}),
      ...(webOrigin?{origin:webOrigin}:{}),...(data!==undefined?{'content-type':'application/json'}:{})
    },body:data===undefined?undefined:JSON.stringify(data)});
    if(r.headers.has('set-cookie')) cookie=r.headers.get('set-cookie').split(';')[0];
    return {status:r.status,body:await r.json()};
  };
  const web=async(path,init={})=>{
    const resp=await call(path,{owner:true,webOrigin:origin,data:init.body===undefined?undefined:JSON.parse(init.body)});
    return Response.json(resp.body,{status:resp.status});
  };
  return {call,web};
}
const blank={confirmed:true,idempotencyKey:'synthetic-meeting-1:task-a',title:'模拟：复核交付台账',assignee:'测试员',dueDate:'2026-12-18',sourceRef:'模拟听记 04:20',notes:'保留复测结果'};
const api='/api/collab/';

function browser(fetch,stored=new Map(),tab=new Map(),location={hash:"",pathname:"/hearing-workbench",search:""}) {
  const els=new Map();
  const btn=()=>({innerHTML:'',style:{},dataset:{},setAttribute(){},toggleAttribute(){},focus(){},showModal(){},close(){},querySelector:()=>btn(),classList:{toggle(){},contains(){return false}}});
  const document={getElementById(id){if(!els.has(id))els.set(id,btn());return els.get(id);},querySelector:btn,querySelectorAll:()=>[],addEventListener(){}};
  const localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)};
  const sessionStorage={getItem:k=>tab.get(k)??null,setItem:(k,v)=>tab.set(k,v)};
  const history={replaceState(){location.hash="";}};
  const ctx=createContext({document,localStorage,sessionStorage,location,history,crypto:webcrypto,fetch,TextEncoder,TextDecoder,Blob,URL,clearTimeout(){},setTimeout(){},setInterval(){}});
  const run=code=>runInContext(code,ctx);
  for(const name of ['intake-rules.js','app.js','advanced.js','planner.js','reports.js','collab.js','hearing.js','private.js']) {
    run(readFileSync(new URL('../dist/'+name,import.meta.url),'utf8'));
  }
  return run;
}

test('刷新恢复当前页面、日期和任务筛选，离开听记直达链接后仍恢复最后页面',()=>{
  const tab=new Map(), stored=new Map();
  const fetch=()=>Promise.resolve(Response.json({items:[]}));
  const location={hash:"",pathname:"/hearing-workbench",search:""};
  const run=()=>browser(fetch,stored,tab,location);
  run()('selectedDate="2026-12-18"; navigate("date"); filter="open"; saveTabView()');
  const restored=run();
  assert.deepEqual(JSON.parse(restored('JSON.stringify([view,selectedDate,filter])')),["date","2026-12-18","open"]);
  location.hash="#hearing";
  const linked=run();
  assert.equal(linked('view'),"hearing");
  linked('navigate("board")');
  assert.equal(location.hash,"");
  assert.equal(run()('view'),"board");
  location.hash="#im";
  const inbox=run();
  assert.equal(inbox('view'),"im");
  inbox('navigate("today")');
  assert.equal(location.hash,"");
  assert.equal(run()('view'),"today");
  assert.equal(browser(fetch,stored)('view'),"today");
});

test('侧栏记住各组折叠与滚动位置，导航仅自动展开目标所在组',()=>{
  const tab=new Map();
  const stored=new Map();
  const fetch=()=>Promise.resolve(Response.json({items:[]}));
  const load=()=>browser(fetch,stored,tab);
  const groupState='JSON.stringify(sidebarGroupIds.filter(id=>$(id).open))';
  const initial=load();
  assert.deepEqual(JSON.parse(initial(groupState)),['task-module']);
  initial(`
    const nav=$("sidebar-navigation");
    const clickGroup=id=>{
      const section=$(id);
      section.id=id;
      nav.onclick({target:{closest:()=>({parentElement:section})},preventDefault(){}});
    };
    clickGroup("task-module");
    clickGroup("project-module");
    clickGroup("list-module");
    nav.clientHeight=200;
    nav.scrollTop=44;
    nav.onscroll();
    saveTabView();
  `);
  const restored=load();
  assert.deepEqual(JSON.parse(restored(groupState)),['project-module','list-module']);
  assert.equal(restored('$("sidebar-navigation").scrollTop'),44);
  restored('navigate("notes")');
  assert.deepEqual(JSON.parse(restored(groupState)),['project-module','knowledge-module','list-module']);
  restored('navigate("list:project")');
  assert.deepEqual(JSON.parse(restored(groupState)),['task-module','project-module','knowledge-module','list-module']);
  assert.match(restored('$("list-nav").innerHTML'),/data-view="list:project" aria-current="page"/);
  assert.deepEqual(JSON.parse(load()(groupState)),['task-module','project-module','knowledge-module','list-module']);
});

test('刷新听记恢复最近查看的会议，即使它在后一页，删除后回退到最新会议',async()=>{
  const old={id:"older-meeting",title:"上次查看的会议",recordedAt:"2026-12-07T03:00:00.000Z",summary:"已有结论",tasks:[],taskIds:[]};
  const recent={...old,id:"recent-meeting",title:"最新会议",recordedAt:"2026-12-08T03:00:00.000Z"};
  const tab=new Map(), stored=new Map();
  let deleted=false;
  const fetch=url=>{
    if(url.endsWith('/inbox')) return Response.json({items:[]});
    if(url.includes('?id=')) {
      if(url.endsWith(recent.id)) return Response.json(recent);
      return deleted?Response.json({error:'听记已删除'},{status:410}):Response.json(old);
    }
    return Response.json({items:[recent],next:recent.id});
  };
  const run=()=>browser(fetch,stored,tab);
  const original=run();
  original('navigate("hearing")');
  await original('loadHearingRecords()');
  await original('showHearingRecord("older-meeting")');
  async function expectRestored(id) {
    const refreshed=run();
    assert.equal(refreshed('view'),'hearing');
    for(let attempt=0;attempt<5&&refreshed('hearingRecords.detail?.id')!==id;attempt++) {
      await new Promise(setImmediate);
    }
    assert.equal(refreshed('hearingRecords.detail?.id'),id);
    assert.equal(refreshed(`hearingRecords.items.some(row=>row.id===${JSON.stringify(id)})`),true);
  }
  await expectRestored(old.id);
  deleted=true;
  await expectRestored(recent.id);
});

test('旧服务也能按会议内容或月份跨页检索，并保留当前阅读位置',async()=>{
  const meetings=Array.from({length:72},(_,i)=>({id:'meeting-'+i,title:i===65?'历史沟通记录':'周例会 '+i,
    recordedAt:new Date(Date.UTC(2026,11,28-i,4)).toISOString(),summary:i===65?'对齐 ＰＯＣ 验收清单':'会议纪要',taskIds:[],tasks:[]}));
  const requested=[];
  const fetch=path=>{
    const url=new URL(path,'http://localhost');
    if(url.pathname.endsWith('/inbox')) return Response.json({items:[]});
    const id=url.searchParams.get('id');
    if(id) return Response.json(meetings.find(row=>row.id===id));
    const before=url.searchParams.get('before');
    const offset=before?meetings.findIndex(row=>row.id===before)+1:0;
    const items=meetings.slice(offset,offset+30);
    requested.push({offset,taskIds:url.searchParams.has('taskIds')});
    return Response.json({items,next:offset+items.length<meetings.length?items.at(-1).id:null});
  };
  const run=browser(fetch);
  run('navigate("hearing")');
  await run('loadHearingRecords()');
  assert.equal(run('hearingRecords.items.length'),30);
  assert.deepEqual(JSON.parse(run('JSON.stringify(hearingArchiveMonths())')),['2026-12','2026-11']);
  assert.match(run('hearingPanel()'),/2026年12月.*2026年11月/s);
  requested.length=0;
  await run('searchHearingArchive("poc 验收","")');
  assert.deepEqual(requested,[{offset:0,taskIds:false},{offset:30,taskIds:false},{offset:60,taskIds:false}]);
  assert.match(run('hearingMeetingResults()'),/已找到 1 条.*2026年10月.*历史沟通记录.*对齐 POC 验收清单/s);
  assert.equal(run('hearingRecords.selected'),meetings[0].id);
  await run('showHearingRecord("meeting-65")');
  assert.match(run('hearingMeetingResults()'),/data-hearing-record="meeting-65" aria-pressed="true"/);
  assert.deepEqual(JSON.parse(run('JSON.stringify(hearingArchiveMonths())')),['2026-12','2026-11','2026-10']);
  await run('searchHearingArchive("","2026-10")');
  assert.equal(run('hearingSearch.items.length'),14);
  await run('searchHearingArchive("周例会","")');
  assert.equal(run('hearingSearch.items.length'),30);
  assert.match(run('hearingMeetingResults()'),/查看更多结果/);
  await run('searchHearingArchive(hearingSearch.query,hearingSearch.month,true)');
  assert.equal(run('hearingSearch.items.length'),60);
  await run('searchHearingArchive("不存在的会议","")');
  assert.match(run('hearingMeetingResults()'),/没有匹配的会议/);
  await run('searchHearingArchive("","")');
  assert.match(run('hearingMeetingResults()'),/历史沟通记录.*加载更早的会议/s);
});

test('听记接口默认关闭',async t=>{
  const {call}=await server(t,{});
  assert.equal((await call(api+'hearing/tasks',{bearer:token,data:blank})).status,404);
});
test('已确认任务：独立鉴权、重复检测、导入收集箱、完成后回查',async t=>{
  const {call,web}=await server(t,{NIUMA_HEARING_TOKEN:token});
  const create=data=>call(api+'hearing/tasks',{bearer:token,data});
  assert.equal((await call(api+'hearing/tasks',{data:blank})).status,401);
  assert.equal((await call(api+'hearing/tasks',{bearer:token,webOrigin:origin,data:blank})).status,403);
  assert.equal((await create({...blank,confirmed:false})).status,400);
  assert.equal((await create({...blank,dueDate:'2026-02-31'})).status,400);
  const {status,body:added}=await create(blank);
  assert.equal(status,201);
  assert.equal(added.status,'pending');
  assert.equal((await create(blank)).body.id,added.id);
  assert.equal((await create({...blank,title:'冲突'})).status,409);
  assert.equal((await call(api+'overview',{bearer:token})).status,401);
  assert.equal((await call(api+'hearing/inbox',{bearer:token})).status,401);
  assert.equal((await call(api+'owner/login',{webOrigin:origin,data:{key:ownerKey}})).status,200);
  assert.equal((await call(api+'overview',{owner:true})).body.features.hearing,true);

  const run=browser(web);
  await run('refreshCollab()');
  assert.doesNotMatch(run('collabPanel()'),/同步听记待办|听记连接/);
  assert.equal(await run('importHearingInbox()'),1);
  assert.equal(await run('importHearingInbox()'),0);
  const id='hearing-'+added.id;
  assert.equal(run(`data.tasks.find(t=>t.id==="${id}").list`),'');
  assert.equal(run(`data.tasks.find(t=>t.id==="${id}").date`),blank.dueDate);
  assert.match(run(`data.tasks.find(t=>t.id==="${id}").notes`),/模拟听记 04:20/);
  const recorded=run(`JSON.parse(localStorage.getItem(key)).tasks.find(t=>t.id==="${id}").activity`);
  assert.deepEqual(Array.from(recorded,entry=>entry.message),['从听记导入任务']);
  assert.ok(Number.isFinite(recorded[0].when));
  const read=()=>call(api+'hearing/tasks?id='+added.id,{bearer:token});
  assert.equal((await read()).body.status,'imported');
  assert.equal((await read()).body.notes,undefined);
  run(`data.tasks.find(t=>t.id==="${id}").done=true;saveWorkspace()`);
  for(let i=0;i<20&&(await read()).body.status!=='completed';i++) await new Promise(r=>setTimeout(r,20));
  assert.equal((await read()).body.status,'completed');
  assert.equal((await call(api+'overview',{owner:true})).body.requests.length,0);
});

test('会议听记按时间分页，发布凭据只写入，所有者页面可查看持久化详情',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'niuma-hearing-records-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const server=env=>createCollabServer({dir,origin,ownerKey,env});
  let handler=server({NIUMA_HEARING_TOKEN:token}).listeners('request')[0];
  async function request(url,{headers={},data}={}) {
    const method=data===undefined?'GET':'POST';
    const req=Object.assign(Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]),{
      method,url,headers:{'content-type':'application/json',...headers},socket:{remoteAddress:'127.0.0.1'}
    });
    const responseHeaders=new Headers();
    let status,result;
    const res={
      setHeader:(name,value)=>responseHeaders.set(name,value),
      writeHead(code,values){status=code;this.headersSent=true;for(const [key,value] of Object.entries(values)) responseHeaders.set(key,value);},
      end:body=>{result=new Response(body,{status,headers:responseHeaders});}
    };
    await handler(req,res);
    return result;
  }
  const path=api+'hearing/records';
  const data={idempotencyKey:'test-meeting-1',title:'会议 <验收>',recordedAt:'2026-12-07T10:30:00+08:00',
    summary:'确认验收范围\n补充 <测试项>',sourceUrl:'https://meeting.example.test/notes/1'};
  const publisher={authorization:'Bearer '+token};
  const write=input=>request(path,{headers:publisher,data:input});
  assert.equal((await request(path,{data})).status,401);
  assert.equal((await request(path,{headers:{...publisher,origin},data})).status,403);
  assert.equal((await write({...data,recordedAt:'2026-02-31T10:30:00+08:00'})).status,400);
  assert.equal((await write({...data,sourceUrl:'javascript:alert(1)'})).status,400);
  const created=await write(data);
  assert.equal(created.status,201);
  const {id}=await created.json();
  assert.deepEqual(await (await write(data)).json(),{id});
  assert.equal((await write({...data,summary:'不同纪要'})).status,409);
  assert.equal((await request(path,{headers:publisher})).status,401);
  assert.equal((await request(path+'?id='+id,{headers:publisher})).status,401);
  const login=await request(api+'owner/login',{headers:{origin},data:{key:ownerKey}});
  assert.equal(login.status,200);
  const headers={cookie:login.headers.get('set-cookie').split(';')[0]};
  const owner=url=>request(url,{headers});
  for(let i=0;i<30;i++) {
    const written=await write({idempotencyKey:'test-meeting-new-'+i,title:'后续会议 '+i,
      recordedAt:new Date(Date.UTC(2026,11,8,0,i)).toISOString(),summary:'后续会议纪要'});
    assert.equal(written.status,201);
  }
  const page=await (await owner(path)).json();
  assert.equal(page.items.length,30);
  assert.equal(page.items[0].title,'后续会议 29');
  assert.equal(page.items[0].summary,undefined);
  const last=await (await owner(path+'?before='+page.next)).json();
  assert.deepEqual(last,{items:[{id,title:data.title,recordedAt:'2026-12-07T02:30:00.000Z'}],next:null});
  const task=await request(api+'hearing/tasks',{headers:publisher,data:{...blank,recordId:id,title:'复核上架材料',notes:'整理授权清单'}});
  assert.equal(task.status,201);
  const find=async q=>(await owner(path+'?q='+encodeURIComponent(q))).json();
  const found=await find('测试项');
  assert.equal(found.archiveSearch,true);
  assert.deepEqual(found.items.map(row=>row.id),[id]);
  assert.deepEqual(found.items[0].match,{label:'纪要',text:'确认验收范围 补充 <测试项>'});
  assert.equal(found.items[0].summary,undefined);
  assert.deepEqual((await find('上架材料')).items[0].match,{label:'待办',text:'复核上架材料'});
  assert.equal((await find('测试项 授权清单')).items[0].id,id);
  const months=await (await owner(path+'?months=1&tz=Asia%2FShanghai')).json();
  assert.deepEqual(months.months,['2026-12']);
  const november=await (await owner(path+'?q=&from=2026-11-01T00%3A00%3A00Z&until=2026-12-01T00%3A00%3A00Z')).json();
  assert.deepEqual(november.items,[]);

  handler=server({}).listeners('request')[0];
  assert.equal((await write(data)).status,404);
  assert.equal((await owner(path+'?id='+id)).status,200);
  assert.match(await (await request('/')).text(),/src="hearing\.js"/);
  assert.equal((await request('/hearing.js')).status,200);
  const run=browser((url,init)=>init.body?request(url,{headers:{...headers,origin},data:JSON.parse(init.body)}):owner(url));
  assert.match(run('$("task-nav").innerHTML'),/AI 听记<\/span><small>0<\/small>/);
  assert.doesNotMatch(run('$("knowledge-nav").innerHTML'),/data-view="hearing"/);
  run('navigate("hearing")');
  run(`const hearingBadge={}; $("task-nav").querySelector=selector=>selector==='[data-view="hearing"] small'?hearingBadge:null;`);
  await run('loadHearingRecords()');
  assert.equal(run('hearingBadge.textContent'),'30');
  await run('loadHearingRecords(true)');
  assert.equal(run('hearingBadge.textContent'),'31');
  assert.match(run('hearingPanel()'),/会议 &lt;验收&gt;/);
  await run('showHearingRecord('+JSON.stringify(id)+')');
  const detail=run('$("advanced-panel").innerHTML');
  assert.match(detail,/hearing-layout.*aria-pressed="true"/s);
  assert.match(detail,/<p>确认验收范围<\/p><p>补充 &lt;测试项&gt;<\/p>/);
  assert.match(detail,/https:\/\/meeting\.example\.test\/notes\/1/);
  assert.match(detail,/<a class="hearing-control"[^>]+rel="noopener noreferrer">.*?<\/svg>查看原文/);
  assert.match(detail,/class="hearing-control" id="hearing-edit">.*?<\/svg>校对纪要/);
  assert.match(detail,/class="hearing-control hearing-delete" id="hearing-delete">.*?<\/svg>删除纪要/);
  assert.doesNotMatch(detail,/补充原文链接/);
  const other=page.items[0].id;
  await run('showHearingRecord('+JSON.stringify(other)+')');
  assert.match(run('hearingDetail()'),/上游未提供原文链接.*补充原文链接/s);
  run(`$("hearing-source-form").elements={source:{value:"https://meeting.example.test/notes/2",focus(){}}};
    editHearingSource(hearingRecords.detail); $("hearing-source-form").onsubmit({preventDefault(){}});`);
  assert.equal(run('JSON.parse(localStorage.getItem(key)).hearingSourceLinks['+JSON.stringify(other)+']'),'https://meeting.example.test/notes/2');
  assert.match(run('hearingDetail()'),/href="https:\/\/meeting\.example\.test\/notes\/2".*查看原文.*修改原文链接/s);
  assert.equal(run('hearingSourceUrl("javascript:alert(1)")'),'');
  const update=path+'/update';
  const changed={id,revision:0,title:'校对后的标题',summary:'已校对的纪要'};
  const revise=data=>request(update,{headers:{...headers,origin},data});
  assert.equal((await request(update,{headers:{...publisher,origin},data:changed})).status,401);
  assert.equal((await request(update,{headers:{...headers,origin:'https://elsewhere.test'},data:changed})).status,403);
  await run('showHearingRecord('+JSON.stringify(id)+')');
  assert.match(run('hearingDetail()'),/校对纪要/);
  await run(`$("hearing-edit-form").elements={title:{value:"校对后的标题",focus(){}},summary:{value:"已校对的纪要"}};
    editHearingRecord(hearingRecords.detail); $("hearing-edit-form").onsubmit({preventDefault(){},submitter:{}});`);
  assert.match(run('hearingDetail()'),/校对后的标题.*已校对的纪要/s);
  assert.equal((await revise(changed)).status,200);
  assert.equal((await revise({...changed,summary:'过期客户端修改'})).status,409);
  handler=server({NIUMA_HEARING_TOKEN:token}).listeners('request')[0];
  const revised=await (await owner(path+'?id='+id)).json();
  assert.equal(revised.summary,changed.summary);
  assert.equal(revised.sourceUrl,data.sourceUrl);
  assert.equal(revised.revision,1);
  assert.deepEqual(await (await write(data)).json(),{id});
  assert.equal((await (await owner(path+'?id='+id)).json()).title,changed.title);
  for(const tab of ["today","upcoming","inbox","all","projects","board","week","list:bid","reports"]) {
    run('navigate('+JSON.stringify(tab)+')');
    assert.doesNotMatch(run('$("advanced-panel").innerHTML'),/hearing-layout|hearing-refresh|本机听记工作区/);
  }
  assert.match(run('$("task-nav").innerHTML'),/AI 听记<\/span><small>31<\/small>/);
  handler=server({NIUMA_HEARING_TOKEN:token,NIUMA_HEARING_CLEAR_PILOT:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}).listeners('request')[0];
  const localHtml=await (await request('/hearing-workbench',{headers:{host:'127.0.0.1'}})).text();
  assert.match(localHtml,/data-hearing-personal="true"/);
  assert.doesNotMatch(localHtml,/hearing-home|打开听记总览/);
  const remove={headers:{origin,host:'127.0.0.1'},data:{id}};
  assert.equal((await request(path+'/delete',remove)).status,200);
  handler=server({NIUMA_HEARING_TOKEN:token}).listeners('request')[0];
  assert.equal((await write(data)).status,410);
  assert.equal((await write({...data,idempotencyKey:'test-meeting-rekeyed'})).status,410);
  assert.equal((await owner(path+'?id='+id)).status,410);
  assert.deepEqual(await (await owner(path+'?before='+page.next)).json(),{items:[],next:null});
});

test('历史待办完成后，重投和延迟回执不会创建第二份任务',async t=>{
  const {call,web}=await server(t,{NIUMA_HEARING_TOKEN:token});
  const record={idempotencyKey:'history-meeting-1',title:'历史会议',recordedAt:'2026-12-07T10:30:00+08:00',summary:'已分配跟进工作'};
  const write=data=>call(api+'hearing/records',{bearer:token,data});
  const create=data=>call(api+'hearing/tasks',{bearer:token,data});
  const {body:{id:recordId}}=await write(record);
  const {body:{id:taskId}}=await create({...blank,recordId});
  await call(api+'owner/login',{webOrigin:origin,data:{key:ownerKey}});
  const status=(value,reopen)=>call(api+'hearing/status',{owner:true,webOrigin:origin,data:{id:taskId,status:value,reopen}});
  assert.equal((await status('completed')).body.status,'completed');
  assert.equal((await status('imported')).body.status,'completed');
  const newRecord=await write({...record,idempotencyKey:'history-meeting-2',title:'另一场会议'});
  const replay={...blank,recordId,idempotencyKey:'reprocessed-task-01',title:'模拟: 复核交付台账'};
  assert.equal((await create({...blank,recordId})).body.status,'completed');
  assert.equal((await create(replay)).body.id,taskId);
  const newTask=await create({...replay,recordId:newRecord.body.id,idempotencyKey:'new-meeting-task-01'});
  assert.equal(newTask.status,201);
  const run=browser(web);
  run('navigate("hearing")');
  await run('loadHearingRecords()');
  await run(`showHearingRecord(${JSON.stringify(recordId)})`);
  assert.match(run('hearingDetail()'),/已完成/);
  assert.equal(run(`data.tasks.some(task=>task.id==="hearing-"+${JSON.stringify(taskId)})`),false);
  assert.equal(run(`data.tasks.some(task=>task.id==="hearing-"+${JSON.stringify(newTask.body.id)})`),true);
  assert.equal((await status('imported',true)).body.status,'imported');
  assert.equal((await create(replay)).body.id,taskId);
  assert.equal((await create({...replay,notes:'换一项工作'})).status,409);
});

test('删除纪要会保留已创建任务，并阻止关联待办再进入工作台',async t=>{
  const {call,web}=await server(t,{NIUMA_HEARING_TOKEN:token});
  const {body:{id}}=await call(api+'hearing/records',{bearer:token,data:{idempotencyKey:'deleted-meeting-01',
    title:'待删除的会议',recordedAt:'2026-12-07T10:30:00+08:00',summary:'模拟待办记录'}});
  const create=data=>call(api+'hearing/tasks',{bearer:token,data:{...blank,recordId:id,...data}});
  const first=await create({});
  const remove=api+'hearing/records/delete';
  assert.equal((await call(remove,{bearer:token,webOrigin:origin,data:{id}})).status,401);
  await call(api+'owner/login',{webOrigin:origin,data:{key:ownerKey}});
  const run=browser(web);
  run('navigate("hearing")');
  await run('loadHearingRecords()');
  const second=await create({idempotencyKey:'deleted-meeting-future-task',title:'尚未同步的事项'});
  assert.equal(second.status,201);
  await run('confirmHearingDeletion(hearingRecords.detail); $("hearing-delete-confirm").onclick({currentTarget:{}})');
  assert.doesNotMatch(run('hearingPanel()'),/待删除的会议/);
  assert.equal(run(`data.hearingDeletedRecords[${JSON.stringify(id)}]`),true);
  const retained=run('data.tasks.filter(task=>task.id.startsWith("hearing-")).map(task=>task.id).join(",")');
  assert.equal(retained,'hearing-'+first.body.id);
  assert.equal((await call(remove,{owner:true,webOrigin:origin,data:{id}})).status,200);
  assert.equal((await create({})).status,410);
  assert.equal((await create({idempotencyKey:'deleted-meeting-new-task'})).status,410);
  assert.deepEqual((await call(api+'hearing/inbox',{owner:true})).body.items,[]);
});

test('听记只统计已加载纪要的任务，删除后计数立即从 8 更新为 6',async t=>{
  const {call,web}=await server(t,{NIUMA_HEARING_TOKEN:token});
  const countByMeeting=[['云平台会议','客户项目',4],['方案会议','投标与方案',2],['待删会议','个人事务',2]];
  const recordIds=[];
  for(const [i,[title,listName,count]] of countByMeeting.entries()) {
    const record=await call(api+'hearing/records',{bearer:token,data:{idempotencyKey:'count-meeting-'+i,title,
      recordedAt:'2026-12-0'+(6+i)+'T10:30:00+08:00',summary:'模拟纪要'}});
    assert.equal(record.status,201);
    recordIds.push(record.body.id);
    for(let j=0;j<count;j++) {
      const task=await call(api+'hearing/tasks',{bearer:token,data:{...blank,title:title+'待办 '+j,
        idempotencyKey:'count-task-'+i+'-'+j,recordId:record.body.id,listName}});
      assert.equal(task.status,201);
    }
  }
  await call(api+'owner/login',{webOrigin:origin,data:{key:ownerKey}});
  const stored=new Map();
  let legacy=true;
  const fetch=(path,init)=>{
    if(legacy&&path===api+'hearing/records/delete') return Response.json({error:'接口不存在'},{status:404});
    return web(legacy?path.replace(/([?&])taskIds=1&?/,"$1").replace(/\?$/,''):path,init);
  };
  const run=browser(fetch,stored);
  run('navigate("hearing")');
  await run('loadHearingRecords()');
  assert.match(run('hearingPanel()'),/3 条已加载听记.*8 条未完成待办/);
  const deleting=run('confirmHearingDeletion(hearingRecords.detail); $("hearing-delete-confirm").onclick({currentTarget:{}})');
  const check=client=>{
    const panel=client('hearingPanel()');
    assert.match(panel,/2 条已加载听记.*6 条未完成待办.*0 条已完成/);
    assert.doesNotMatch(panel,/待办所在清单|hearing-links|待删会议/);
    assert.equal(client('data.tasks.filter(task=>task.id.startsWith("hearing-")).length'),8);
  };
  check(run);
  await deleting;
  check(run);
  assert.equal(run(`data.hearingDeletedRecords[${JSON.stringify(recordIds[2])}]`),false);

  legacy=false;
  const reloaded=browser(fetch,stored);
  reloaded('navigate("hearing")');
  await reloaded('loadHearingRecords()');
  check(reloaded);
  const list=await call(api+'hearing/records?taskIds=1',{owner:true});
  assert.deepEqual(list.body.items.map(row=>row.taskIds.length),[2,4]);
});

test('听记删除标记在旧版服务上仍会拦截本地重新导入',async()=>{
  const record={id:'old-service-record',title:'离线删除的会议',recordedAt:'2026-12-07T10:30:00+08:00'};
  const pending={id:'old-service-task',recordId:record.id,status:'pending',title:'不应导入的待办'};
  const stored=new Map();
  let supported=false;
  const fetch=url=>{
    if(url.endsWith('/delete')) return supported?Response.json({deleted:true}):Response.json({error:'接口不存在'},{status:404});
    if(url.endsWith('/inbox')) return Response.json({items:[pending]});
    return Response.json({items:[record]});
  };
  let run=browser(fetch,stored);
  run(`saveHearingDeletion(${JSON.stringify(record.id)},false)`);
  run=browser(fetch,stored);
  run('navigate("hearing")');
  await run('loadHearingRecords()');
  assert.doesNotMatch(run('hearingPanel()'),/离线删除的会议/);
  assert.doesNotMatch(run('JSON.stringify(data.tasks)'),/不应导入的待办/);
  supported=true;
  await run('loadHearingRecords()');
  assert.equal(run(`data.hearingDeletedRecords[${JSON.stringify(record.id)}]`),true);
});

test('纪要大纲定位到章节，保留正文、回听时间和安全转义',()=>{
  const render=browser(()=>{throw new Error('排版无需联网');});
  const summary=[
    '简短概览',
    '会议结论',
    '先核对材料',
    '## 二、技术对接（15:52–16:06）',
    '• 试用范围：暂定 **档案提取**',
    '- <img src=x onerror=alert(1)>',
    '回听位置：见原听记 15:52–16:06',
    '## UI 走查与改造（00:00–05:40、16:00–22:57）',
    '先核对上线范围。',
    '## 责任分工（待确认）',
    '待客户确认。'
  ].join('\n');
  const html=render('hearingSummary(hearingSections('+JSON.stringify(summary)+'))');
  assert.match(html,/<nav class="hearing-outline".*aria-controls="hearing-chapter-1"/);
  assert.match(html,/<p>简短概览<\/p>/);
  assert.match(html,/<section class="hearing-chapter" id="hearing-chapter-1".*<h4>二、技术对接<\/h4>.*15:52–16:06/);
  assert.match(html,/<span class="hearing-outline-title">UI 走查与改造<\/span><small class="hearing-chapter-time">/);
  assert.match(html,/<h4>UI 走查与改造<\/h4>/);
  assert.match(html,/<span class="hearing-time-ranges"><span>00:00–05:40<\/span><span>16:00–22:57<\/span><\/span>/);
  assert.match(html,/<h4>责任分工（待确认）<\/h4>/);
  assert.match(html,/<ul><li><strong>试用范围：<\/strong>暂定 <strong>档案提取<\/strong><\/li>/);
  assert.match(html,/<li>&lt;img src=x onerror=alert\(1\)&gt;<\/li>/);
  assert.match(html,/<p class="hearing-listening-note">/);
  assert.doesNotMatch(html,/<img\b/);
});

test('听记结论完整展示一次且保留章节定位，普通段落不重复置顶',()=>{
  const run=browser(()=>{throw new Error('排版无需联网');});
  run(`
    hearingRecords.detail={id:"outline",title:"测试会议",recordedAt:"2026-12-10T08:00:00.000Z",tasks:[],
      summary:["## 会议结论","同意启动验证","• 补齐测试记录","## 讨论细节","正文内容","## 后续计划","安排评审"].join("\\n")};
  `);
  const html=run('hearingDetail()');
  assert.match(html,/<section class="hearing-lead" id="hearing-chapter-0".*同意启动验证.*补齐测试记录.*纪要正文/s);
  assert.equal(html.split('同意启动验证').length,2);
  assert.doesNotMatch(html,/aria-controls="hearing-chapter-0"|查看纪要依据/);
  assert.match(html,/aria-controls="hearing-chapter-1"/);
  assert.match(run('hearingAnswerMarkup(hearingRecords.detail,{mode:"summary"})'),/data-hearing-chapter="hearing-chapter-0"/);
  run('hearingRecords.detail.summary="普通段落"');
  assert.doesNotMatch(run('hearingDetail()'),/hearing-lead/);
  run('hearingRecords.detail.summary="会议结论\\n全部内容"');
  assert.doesNotMatch(run('hearingDetail()'),/纪要正文/);
});

test('听记提炼和问询只使用当前纪要及关联待办',()=>{
  const run=browser(()=>{throw new Error('本地问询不应发起网络请求');});
  const row={id:'meeting-a',revision:0,summary:[
    '会议结论','先验证试用环境',
    '## 授权与投入','• 智能体工具按坐席计费，具体价格尚未确认。',
    '## 后续事项','• 余总跟进试用环境，完成日期待确认。','目前没有新增个人任务。',
    '回听位置：见原听记 15:52–16:06'
  ].join('\n'),tasks:[
    {id:'waiting',title:'提交环境清单',dueDate:'2026-12-18',status:'pending'},
    {id:'finished',title:'归档已结束的试用',status:'completed'}
  ]};
  run('const sampleMeeting='+JSON.stringify(row));
  const extract=(mode,question='')=>run('hearingAnswerMarkup(sampleMeeting,'+JSON.stringify({mode,question})+')');
  assert.match(run('hearingAssistant(sampleMeeting)'),/提炼重点.*后续要做哪些事.*data-question=.*向当前听记提问/);
  assert.match(extract('summary'),/先验证试用环境/);
  assert.match(extract('followups'),/提交环境清单 · 2026-12-18.*余总跟进试用环境/);
  assert.match(extract('insights'),/结论与共识.*先验证试用环境.*风险与待确认.*具体价格尚未确认.*行动与跟进.*提交环境清单/);
  assert.doesNotMatch(extract('followups'),/归档已结束的试用|目前没有新增个人任务/);
  assert.match(extract('question','智能体平台怎么收费？'),/按坐席计费，具体价格尚未确认。.*data-hearing-chapter="hearing-chapter-1"/);
  assert.match(extract('question','川航案例有啥亮点？'),/当前纪要未找到相关依据/);
  assert.doesNotMatch(extract('question','<img>如何收费'),/<img>/);
  run('showHearingAnswer(sampleMeeting,"summary","",true)');
  assert.match(run('hearingAssistant(sampleMeeting)'),/data-hearing-assist="summary" aria-pressed="true"/);
  run('showHearingAnswer(sampleMeeting,"summary","",true)');
  assert.equal(run('$("hearing-answer").innerHTML'),'');
  assert.match(run('hearingAssistant(sampleMeeting)'),/data-hearing-assist="summary" aria-pressed="false"/);
  run('showHearingAnswer(sampleMeeting,"question","试用怎么做"); showHearingAnswer(sampleMeeting)');
  assert.equal(run('$("hearing-answer").innerHTML'),'');
  run('hearingAssistantFor(sampleMeeting).draft="未提交的提问"');
  assert.match(run('hearingAssistant(sampleMeeting)'),/value="未提交的提问"/);
  assert.doesNotMatch(run('hearingAssistant({...sampleMeeting,id:"meeting-b",summary:"同步检查情况"})'),/未提交的提问|data-question=/);
});

test('停用实时洞察和听见回声，保留已有回顾与随记',()=>{
  const key='niuma-hearing-echo-v1';
  const archive={automatic:true,desktopNotifications:true,reports:[{feelings:'已保存随记'}]};
  const stored=new Map([[key,JSON.stringify(archive)]]);
  const run=browser(()=>{throw new Error('停用过程无需联网');},stored);
  assert.deepEqual(JSON.parse(stored.get(key)),{...archive,automatic:false,desktopNotifications:false});
  assert.doesNotMatch(run('hearingPanel()'),/实时洞察|听见回声|hearing-modes/);
  assert.match(run('hearingPanel()'),/听记详情/);
});

test('短纪要导出优先显示待办状态对比和明细，单列呈现结论和待确认事项',()=>{
  const run=browser(()=>{throw new Error('生成纪要图片无需联网');});
  const result=run([
    'const imageExport={lines:[]};',
    'const context={measureText:text=>({width:text.length*16}),scale(){},fillRect(){},fillText:(text,x,y)=>imageExport.lines.push({text,x,y})};',
    'const canvas={getContext:()=>context,toBlob(callback,type){imageExport.type=type;imageExport.width=this.width;imageExport.height=this.height;callback({});}};',
    'document.createElement=()=>canvas;',
    'downloadBlob=(blob,name)=>{imageExport.name=name;};',
    'const preview=renderHearingMeetingImage({title:"内部复盘",recordedAt:"2026-12-08T06:15:00Z",summary:"会议结论\\n同意先开展验证\\n## 后续事项\\n• 【跟进引导】汇总验证材料。\\n• 核对现场支持安排\\n## 待确认事项\\n• 现场时间还未确认\\n## 验证范围\\n• 优先检查历史告警",tasks:[{id:"finished",title:"汇总验证材料",assignee:"余总",dueDate:"2026-12-22",status:"completed"},{id:"skipped",title:"旧版验证已经取消",status:"cancelled"},{id:"current",title:"确认验收人员",status:"pending"},{id:"latest",title:"复核测试环境",status:"pending"}]});',
    'downloadHearingImage(preview,"内部复盘");',
    'imageExport'
  ].join('\n'));
  assert.equal(result.type,'image/png');
  assert.equal(result.name,'内部复盘.png');
  assert.equal(result.width,1720);
  assert.ok(result.height>200);
  const lines=result.lines.map(line=>line.text);
  const heading=text=>result.lines.findLast(line=>line.text===text);
  const conclusion=heading('关键结论'), tasks=heading('会议待办'), topic=heading('验证范围');
  const followup=heading('后续事项'), risk=heading('待确认与风险');
  const openMetric=heading('未完成'), doneMetric=result.lines.find(line=>line.text==='已完成');
  assert.ok(tasks.y<openMetric.y&&openMetric.y===doneMetric.y&&openMetric.x<doneMetric.x);
  assert.ok(result.lines.some(line=>line.text==='2'&&line.x===openMetric.x&&line.y>openMetric.y));
  assert.ok(result.lines.some(line=>line.text==='1'&&line.x===doneMetric.x&&line.y>doneMetric.y));
  assert.ok(heading('确认验收人员').y<heading('汇总验证材料').y&&heading('旧版验证已经取消').y<conclusion.y);
  assert.ok(conclusion.y<risk.y&&risk.y<followup.y&&followup.y<topic.y);
  assert.ok(tasks.x===topic.x&&tasks.x===followup.x);
  assert.ok(lines.includes('同意先开展验证'));
  assert.equal(lines.filter(line=>line.includes('汇总验证材料')).length,1);
  assert.ok(lines.includes('已完成'));
  assert.ok(lines.includes('负责人 余总 · 截止 2026-12-22'));
  assert.ok(lines.includes('核对现场支持安排'));
});

test('纪要 PNG 将带标签的要点各自成卡，保留说明和限定条件',()=>{
  const run=browser(()=>{throw new Error('生成纪要图片无需联网');});
  const first='客户要求核心系统上线前落实，具体实现及验收标准待确认。';
  const second='会中明确将日志保留 180 天纳入上线前检查。'+'历史情况以核查结果为准。'.repeat(21)+'实际范围以原文为准。';
  const third='该日期是功能排期，不是整个平台的并网日期。';
  const summary=[
    '## 上线门槛与独立版本计划',
    '- 二次认证：'+first,
    '- **等保整改：**'+second,
    '- **可观测性**：'+third
  ].join('\n');
  const lines=run(`
    const painted=[];
    const context={measureText:text=>({width:text.length*16}),scale(){},fillRect(){},
      fillText(text,x,y){painted.push({text,x,y,font:this.font});}};
    document.createElement=()=>({getContext:()=>context});
    renderHearingMeetingImage({title:"平台上线准备",recordedAt:"2026-12-08T06:15:00Z",summary:${JSON.stringify(summary)},tasks:[]});
    painted
  `);
  const position=value=>lines.find(line=>line.text===value);
  const titles=['二次认证','等保整改','可观测性'].map(position);
  for(const [index,title] of titles.entries()) {
    const marker=position(String(index+1));
    assert.ok(title.x>marker.x&&Math.abs(title.y-marker.y)<10);
    assert.match(title.font,/^700 /);
    const detail=lines.find(line=>line.x===title.x&&line.y>title.y);
    assert.match(detail.font,/^400 /);
  }
  assert.ok(titles[0].y<titles[1].y&&titles[1].y<titles[2].y);
  const rendered=lines.map(line=>line.text).join('');
  for(const detail of [first,second,third]) assert.ok(rendered.includes(detail));
  assert.equal(run('hearingImagePoint("会议于 14:30 开始").title'),'');
});

test('纪要根据实际正文量选择排版，即使章节数量相同',()=>{
  const run=browser(()=>{throw new Error('生成纪要图片无需联网');});
  const {brief,dense}=run(`
    const painted=[];
    const context={measureText:text=>({width:text.length*20}),scale(){},fillRect(){},fillText:(text,x,y)=>painted.push({text,x,y})};
    document.createElement=()=>({getContext:()=>context});
    const titles=["技术验证","现场验收","上线准备","运维交接"];
    const renderExample=makeLines=>{
      painted.length=0;
      const summary="会议结论\\n确认本周推进范围\\n"+titles.map(title=>"## "+title+"\\n"+makeLines(title)).join("\\n");
      const canvas=renderHearingMeetingImage({title:"内部复盘",recordedAt:"2026-12-08T06:15:00Z",summary,tasks:[]});
      return {compact:canvas.className==="hearing-image-compact",title:painted.find(line=>line.text==="讨论要点"),
        first:painted.find(line=>line.text===titles[0]),second:painted.find(line=>line.text===titles[1])};
    };
    ({brief:renderExample(title=>"确认"+title+"安排。"),dense:renderExample(title=>["复核", "演练", "归档"].map(action=>"- "+title+action+"清单，"+"逐项核对当前进度和问题关闭条件。".repeat(4)).join("\\n"))});
  `);
  assert.equal(brief.compact,true);
  assert.ok(brief.title.y<brief.first.y&&brief.first.y<brief.second.y&&brief.first.x===brief.second.x);
  assert.equal(dense.compact,false);
  assert.ok(dense.first.y===dense.second.y&&dense.first.x<dense.second.x);
});

test('独立听记总览：关联待办、按项目和清单归类，含糊项进收集箱',async t=>{
  const {call,web}=await server(t,{NIUMA_HEARING_TOKEN:token,NIUMA_HEARING_CLEAR_PILOT:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'});
  const data={idempotencyKey:'record:synthetic-a',title:'客户沟通样例',recordedAt:'2026-12-07T10:00:00+08:00',summary:'已确认交付任务'};
  const record=await call(api+'hearing/records',{bearer:token,data});
  assert.equal(record.status,201);
  assert.equal((await call(api+'hearing/records')).status,401);
  const create=extra=>call(api+'hearing/tasks',{bearer:token,data:{...blank,recordId:record.body.id,...extra}});
  assert.equal((await create({recordId:'invalid'})).status,400);
  const a=await create({title:'川航：跟进界面',listName:'客户项目',projectName:'川航'});
  const b=await create({idempotencyKey:'synthetic-meeting-1:task-b',title:'云平台：梳理产品资料'});
  const c=await create({idempotencyKey:'synthetic-meeting-1:task-c',title:'与对方确认计划',listName:'不存在的清单'});
  assert.equal((await call(api+'owner/login',{webOrigin:origin,data:{key:ownerKey}})).status,200);
  const detail=await call(api+'hearing/records?id='+record.body.id,{owner:true});
  assert.equal(detail.body.tasks.length,3);
  assert.equal((await call(api+'overview',{owner:true})).body.features.hearingPersonal,true);
  const els=new Map(), clickHandlers=[];
  const btn=()=>({innerHTML:'',style:{},dataset:{},setAttribute(){},toggleAttribute(){},focus(){},showModal(){this.open=true;},close(){this.open=false;},querySelector:()=>btn(),classList:{toggle(){},contains(){return false}}});
  const document={body:{dataset:{hearingPersonal:"true"}},getElementById(id){if(!els.has(id))els.set(id,btn());return els.get(id);},querySelector:btn,querySelectorAll:()=>[],
    addEventListener(type,handler){if(type==='click') clickHandlers.push(handler);}};
  const stored=new Map(),localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)};
  const ctx=createContext({document,localStorage,crypto:webcrypto,fetch:web,TextEncoder,TextDecoder,Blob,clearTimeout(){},setTimeout(){},setInterval(){}});
  const run=code=>runInContext(code,ctx);
  for(const name of ['intake-rules.js','app.js','advanced.js','planner.js','reports.js','collab.js','hearing.js','private.js'])run(readFileSync(new URL('../dist/'+name,import.meta.url),'utf8'));
  run('data.projects=[{id:"scair",name:"川航"}]; navigate("hearing")');
  await run('loadHearingRecords()');
  assert.match(run('hearingPanel()'),/客户沟通样例/);
  assert.match(run('hearingPanel()'),/3 条未完成待办/);
  assert.ok(run('toolsNav.some(([id])=>id==="hearing")&&!toolsNav.some(([id])=>id==="collab")'));
  const task=id=>run('data.tasks.find(t=>t.id==="hearing-"+'+JSON.stringify(id)+')');
  assert.equal(task(a.body.id).projectId,'scair');
  assert.equal(task(a.body.id).list,'project');
  assert.equal(task(b.body.id).list,'bid');
  assert.equal(task(c.body.id).list,'');
  await run('showHearingRecord('+JSON.stringify(record.body.id)+')');
  assert.match(els.get('advanced-panel').innerHTML,/待完成.*客户项目 · 川航.*纪要正文.*已确认交付任务/s);
  assert.match(els.get('advanced-panel').innerHTML,/data-hearing-task="hearing-.*查看任务/s);
  assert.doesNotMatch(els.get('advanced-panel').innerHTML,/data-task="hearing-/);
  const located=[];
  const destinations=[a,c].map(row=>{
    const id='hearing-'+row.body.id;
    return {
      dataset:{task:id},
      closest:()=>({classList:{add:className=>located.push([id,className])}}),
      focus:()=>located.push([id,'focused']),
      scrollIntoView:()=>located.push([id,'scrolled'])
    };
  });
  els.get('tasks').querySelectorAll=()=>destinations;
  for(const [row,view] of [[a,'list:project'],[c,'inbox']]) {
    const id='hearing-'+row.body.id;
    run('navigate("hearing")');
    const button={dataset:{hearingTask:id}};
    for(const handler of clickHandlers) handler({target:{closest:selector=>selector==='button'?button:null}});
    assert.equal(run('view'),view);
    assert.ok(els.get('tasks').innerHTML.includes('data-task="'+id+'"'));
    assert.deepEqual(located.splice(0),[[id,'task-located'],[id,'focused'],[id,'scrolled']]);
    assert.ok(!els.get('dialog').open);
  }
  assert.equal(await run('importHearingInbox()'),0);
  const recovered=browser(web);
  recovered('navigate("hearing"); localStorage.setItem(hearingQueueKey,'+
    JSON.stringify(JSON.stringify({[c.body.id]:"cancelled"}))+')');
  await recovered('showHearingRecord('+JSON.stringify(record.body.id)+')');
  await recovered('showHearingRecord('+JSON.stringify(record.body.id)+')');
  const restored=JSON.parse(recovered('localStorage.getItem(key)')).tasks.filter(task=>task.id.startsWith('hearing-'));
  assert.deepEqual(restored.map(task=>task.id),[a,b].map(item=>'hearing-'+item.body.id));
  assert.equal(restored[0].list,'project');
  assert.doesNotMatch(recovered('hearingDetail()'),/已同步|待创建/);
});

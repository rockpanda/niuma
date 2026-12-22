import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createCipheriv, createHash, randomBytes, webcrypto} from 'node:crypto';
import {mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createContext,runInContext} from 'node:vm';
import {createCollabServer} from '../server.mjs';

const ownerKey='test-only-owner-key-01234567890123456789';
const hash=value=>createHash('sha256').update(value).digest('hex');
async function start(t,options={}) {
  const dir=options.dir??mkdtempSync(join(tmpdir(),'niuma-release-'));
  const server=createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();if(!options.dir) rmSync(dir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;
  const origin=options.origin??base;
  server.on('request',createCollabServer({dir,ownerKey,...options,origin}).listeners('request')[0]);
  const client=()=>{
    const jar=new Map();
    const transfers=[];
    const send=async(path,{method='GET',headers={},body,authenticated=true}={})=>{
      const response=await fetch(base+path,{method,headers:{...headers,...(authenticated?{cookie:[...jar.values()].join('; ')}:{})},
        body,redirect:'manual'});
      const cookie=response.headers.get('set-cookie')?.split(';')[0];
      if(cookie) jar.set(cookie.split('=')[0],cookie);
      if(method==='PUT') transfers.push(path);
      return response;
    };
    const api=async(path,body)=>{
      const response=await send('/api/collab/'+path,body===undefined?{}:{
        method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    };
    return {send,api,transfers,fetch:(path,init={})=>send(path,{...init,headers:{...init.headers,origin}})};
  };
  return {client,base,dir};
}

function browser(client) {
  const elements=new Map(), listeners=new Map();
  const button=()=>({innerHTML:'',style:{},dataset:{},setAttribute(){},toggleAttribute(){},focus(){},
    showModal(){this.open=true;},close(){this.open=false;},contains(){return false;},querySelector:()=>button(),
    classList:{toggle(){},contains(){return false}}});
  const document={getElementById(id){if(!elements.has(id)) elements.set(id,button());return elements.get(id)},
    querySelector:selector=>document.getElementById("selector:"+selector),querySelectorAll:()=>[],
    addEventListener(type,handle){listeners.set(type,[...(listeners.get(type)??[]),handle]);}};
  const dispatch=(type,event)=>(listeners.get(type)??[]).forEach(handle=>handle(event));
  const stored=new Map(), files=new Map();
  const localStorage={getItem:k=>stored.get(k)??null,setItem:(k,value)=>stored.set(k,value)};
  const context=createContext({document,localStorage,crypto:webcrypto,fetch:client.fetch,TextEncoder,TextDecoder,Blob,URLSearchParams,files,dispatch,
    clearTimeout(){},setTimeout(){},setInterval(){},assert});
  for(const name of ['intake-rules.js','app.js','advanced.js','planner.js','reports.js','collab.js','hearing.js','private.js']) {
    runInContext(readFileSync(new URL('../dist/'+name,import.meta.url),'utf8'),context);
  }
  const run=code=>runInContext(code,context);
  run(`
    planner.syncReadFile=async id=>{
      if(!files.has(id)) throw Error("missing file");
      return files.get(id);
    };
    planner.syncWriteFiles=async records=>{
      for(const {id,blob} of records) files.set(id,blob);
    };
    assert.ok(!navModules.some(([id])=>id==="efficiency"));
  `);
  return {run,files};
}

test('收件箱分类分页、归档恢复与转任务互斥，远程验证按需打开',async t=>{
  const {client}=await start(t);
  const owner=client();
  const app=browser(owner);
  await app.run('refreshImInbox()');
  assert.match(app.run('imInboxPanel()'),/连接工作台/);
  assert.doesNotMatch(app.run('imInboxPanel()'),/所有者口令/);
  await owner.api('owner/login',{key:ownerKey});
  for(let i=0;i<26;i++) {
    await owner.api('im/paste',{text:'核对方案'+i,clientId:'message-'+i});
  }
  const first=(await owner.api('im/inbox?group=inbox')).body;
  assert.deepEqual(first.counts,{inbox:26,tasks:0,archive:0});
  assert.equal(first.items.length,25);
  assert.equal((await owner.api('im/inbox?group=inbox&page=2')).body.items.length,1);
  const filtered=await owner.api('im/inbox?group=inbox&source=wechat&q='+encodeURIComponent('核对 25'));
  assert.equal(filtered.body.total,1);
  assert.equal(filtered.body.items[0].text,'核对方案25');
  assert.equal((await owner.api('im/inbox?group=inbox&source=weixin')).body.total,0);
  const {id}=first.items[0];
  assert.equal((await owner.api('im/archive',{id})).status,200);
  assert.equal((await owner.api('im/confirm',{id,title:'已归档'})).status,409);
  assert.equal((await owner.api('im/inbox?group=archive')).body.items[0].id,id);
  assert.equal((await owner.api('im/restore',{id})).status,200);
  assert.equal((await owner.api('im/confirm',{id,title:'核对产品方案'})).status,200);
  assert.equal((await owner.api('im/archive',{id})).status,409);
  assert.equal((await owner.api('im/confirm',{id,title:'更改任务'})).status,409);
  assert.deepEqual((await owner.api('im/inbox?group=tasks')).body.counts,{inbox:25,tasks:1,archive:0});
});

test('微信消息核对后只入账一次，按原文归项目并进入日报和周报',async t=>{
  const {client}=await start(t);
  const owner=client();
  assert.equal((await owner.api('owner/login',{key:ownerKey})).status,200);
  const app=browser(owner);
  const device=app.run('imDevice()');
  assert.equal((await owner.api('im/device',{device})).status,200);
  const original='审批验收用例\n补充川航的抽测范围';
  const payload={text:original,clientId:'test-wechat-message'};
  const capture=await owner.api('im/paste',payload);
  assert.equal(capture.status,201);
  assert.equal(capture.body.status,'review');
  assert.equal((await owner.api('im/paste',payload)).body.id,capture.body.id);
  assert.deepEqual((await owner.api('im/inbox?pending=1&device='+device)).body.items,[]);
  const day=app.run('currentDay()');
  const id=capture.body.id;
  assert.equal((await owner.api('im/confirm',{id,title:'审批验收用例',date:day,time:'',remindAt:day+'T16:40'})).status,200);
  assert.deepEqual((await owner.api('im/inbox?pending=1&device=another-valid-device')).body.items,[]);
  assert.equal((await owner.api('im/ack',{id,device:'another-valid-device'})).status,403);
  app.run('data.projects=[{id:"airline",name:"四川航空",status:"active"}];');
  assert.equal(await app.run('importImInbox()'),1);
  assert.equal(await app.run('importImInbox()'),0);
  const task=app.run('data.tasks.find(task=>task.imSource==="wechat")');
  assert.equal(task.projectId,'airline');
  assert.equal(task.date,day);
  assert.equal(task.time,'');
  assert.equal(task.reminders[0].at,day+'T16:40');
  assert.match(task.notes,/微信粘贴原文\n审批验收用例\n补充川航的抽测范围/);
  assert.equal((await owner.api('im/inbox?device='+device)).body.items[0].status,'imported');
  const recovery='im/task-source?id='+id+'&device=';
  assert.equal((await owner.api(recovery+device)).body.id,id);
  assert.equal((await owner.api(recovery+'another-valid-device')).status,403);
  for(const type of ['day','week']) {
    assert.match(app.run(`reviewReport({type:${JSON.stringify(type)},day:${JSON.stringify(day)},edits:{},extras:[]}).body`),/审批验收用例/);
  }
});

test('本机服务在网页关闭时持久化听记和消息任务，浏览器恢复后各入库一次',async t=>{
  const token='test-background-hearing-token-01234567890123456789';
  const {client,dir}=await start(t,{env:{NIUMA_DESKTOP_PERSONAL:'1',NIUMA_HEARING_TOKEN:token}});
  const local=client();
  const device='test-background-device';
  const context={device,projects:[{id:'airline',name:'四川航空',aliases:'川航',status:'active'}],
    lists:[{id:'project',name:'客户项目'}]};
  assert.equal((await local.api('workspace/intake-context',context)).body.active,true);
  assert.equal((await local.api('workspace/intake-context',{...context,device:'different-test-device'})).body.active,false);
  const push=async(path,body)=>local.send('/api/collab/hearing/'+path,{method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const recordResponse=await push('records',{idempotencyKey:'background-record',title:'客户验收会',
    summary:'内部纪要原文',recordedAt:new Date().toISOString()});
  assert.equal(recordResponse.status,201);
  const record=await recordResponse.json();
  const taskInput={idempotencyKey:'background-hearing-task',recordId:record.id,confirmed:true,title:'川航验收范围核对'};
  const hearingResponse=await push('tasks',taskInput);
  assert.equal(hearingResponse.status,201);
  const hearing=await hearingResponse.json();
  assert.equal(hearing.taskCreated,true);
  assert.equal((await (await push('tasks',taskInput)).json()).id,hearing.id);
  const message=await local.api('im/paste',{clientId:'background-message',text:'川航：补齐测试报告'});
  assert.equal(message.status,201);
  assert.equal((await local.api('im/confirm',{id:message.body.id,title:'补齐测试报告'})).status,200);
  const state=JSON.parse(readFileSync(join(dir,'collab.json'),'utf8'));
  assert.equal(state.hearing.length,1);
  assert.equal(state.hearing[0].intakeTask.projectId,'airline');
  assert.equal(state.imIntake[0].intakeTask.projectId,'airline');
  assert.equal(state.imIntake[0].status,'ready');
  const pending=await local.api('hearing/inbox');
  assert.equal(pending.body.items[0].taskCreated,true);
  const app=browser(local);
  app.run(`data.projects=[{id:"airline",name:"四川航空",aliases:"川航"}];localStorage.setItem(imDeviceKey,"${device}");`);
  assert.equal(await app.run('importHearingInbox()'),1);
  assert.equal(await app.run('importImInbox()'),1);
  assert.equal(await app.run('importHearingInbox()'),0);
  assert.equal(await app.run('importImInbox()'),0);
  assert.equal(app.run('data.tasks.filter(task=>task.projectId==="airline").length'),2);
  assert.equal((await local.api('hearing/status',{id:hearing.id,status:'completed'})).status,200);
  assert.equal((await (await push('tasks',taskInput)).json()).status,'completed');
  assert.equal(await app.run('importHearingInbox()'),0);
  assert.equal((await local.api('hearing/records/delete',{id:record.id})).status,200);
  assert.equal((await push('tasks',{...taskInput,idempotencyKey:'deleted-hearing-task'})).status,410);
});

test('模块标题区移除日期，首页和日期任务页保留各自日期入口',()=>{
  browser({}).run(`
    navigate("today");
    assert.match($("hero").innerHTML,/class="hero-date"/);
    for(const destination of [...navModules.flatMap(([,ids])=>ids).filter(id=>id!=="today"),"timeline","list:project"]) {
      navigate(destination);
      assert.doesNotMatch($("hero").innerHTML,/class="hero-date"/,destination);
    }
    navigate("collab");
    assert.match($("advanced-panel").innerHTML,/按需协作操作步骤/);
    assert.match(privatePanel(),/私有同步操作步骤/);
    selectedDate="2026-11-22";
    navigate("date");
    assert.doesNotMatch($("hero").innerHTML,/class="hero-date"/);
    assert.ok($("hero").innerHTML.includes("<h1>"+dateLabel(selectedDate)+"</h1>"));
    assert.match($("calendar").innerHTML,/data-date=/);
    navigate("reports");
    assert.match($("advanced-panel").innerHTML,/id="report-type-day" data-report-type="day" aria-pressed="true"/);
    assert.match($("advanced-panel").innerHTML,/id="report-day"[^>]*aria-label="报告日期"/);
    assert.doesNotMatch($("advanced-panel").innerHTML,/AI 模型设置/);
    settings();
    assert.match($("dialog-body").innerHTML,/个人设置/);
    assert.match($("dialog-body").innerHTML,/id="personal-model-settings"/);
    assert.match($("dialog-body").innerHTML,/AI 模型设置/);
    dialog.close();
    assert.doesNotMatch($("advanced-panel").innerHTML,/<select/);
    selectReportPeriod("week","2026-12-07","report-day");
    assert.doesNotMatch(reportsPanel(),/report-calendar-surface|data-inline-picker/);
    assert.match(reportsPanel(),/data-range-start="2026-12-07" data-range-end="2026-12-13"/);
    assert.ok(reportsPanel().includes("2026/12/13"));
    for(const page of ["month","timeline"]) {
      navigate(page);
      assert.match($("advanced-panel").innerHTML,/id="planner-date"[^>]*type="date"[^>]*data-picker-align="end"/);
      assert.doesNotMatch($("advanced-panel").innerHTML,/planner-date-surface|data-inline-picker/);
      assert.match($("advanced-panel").innerHTML,/id="planner-filter"/);
      assert.doesNotMatch($("advanced-panel").innerHTML,/管理筛选器/);
    }
    navigate("reports");
    assert.match($("advanced-panel").innerHTML,/工作素材/);
    navigate("today");
    assert.match($("hero").innerHTML,/class="hero-date"/);
  `);
});

test('AI 听记排在今日上方，收集箱包含没有所属清单的已完成任务',()=>{
  browser({}).run(`
    const base=defaultRow();
    data.projects=[{id:"sample",name:"演示项目"}];
    data.tasks=[
      {...base,id:"uncategorized",title:"未归清单的已完成交付",list:"",done:true},
      {...base,id:"project-only",title:"只有项目的任务",list:"",projectId:"sample"},
      {...base,id:"list-only",title:"只有清单的已完成任务",list:"bid",done:true}
    ];
    navigate("inbox");
    assert.match($("task-nav").innerHTML,/data-view="hearing".*AI 听记.*data-view="today"/);
    assert.ok($("task-nav").innerHTML.includes(">收集箱</span><small>2</small>"));
    assert.match($("tasks").innerHTML,/已完成.*未归清单的已完成交付/);
    assert.match($("tasks").innerHTML,/只有项目的任务/);
    assert.doesNotMatch($("tasks").innerHTML,/只有清单的已完成任务/);
    navigate("done");
    assert.match($("tasks").innerHTML,/只有清单的已完成任务/);
    $("search-input").value="演示项目";
    search();
    assert.match($("search-results").innerHTML,/只有项目的任务.*清单 收集箱 · 项目 演示项目/);
  `);
});

test('常用筛选直接匹配任务，可在日历复用，自定义规则仍可编辑',()=>{
  browser({}).run(`
    const past=addDays(currentDay(),-1), upcoming=addDays(currentDay(),1);
    data.tasks=[
      {...defaultRow(),title:"逾期高优先级",priority:"high",date:past},
      {...defaultRow(),title:"近期活动",date:upcoming},
      {...defaultRow(),title:"已提交材料",priority:"high",done:true,date:past},
      {...defaultRow(),title:"无日期备忘",date:""}
    ];
    assert.match(filterPanel(),/待完成.*高优先级待办.*已逾期.*未来 7 天.*已完成.*未安排日期/);
    filterId="preset:late";
    const late=filterPanel();
    assert.match(late,/1 项任务.*逾期高优先级/);
    assert.doesNotMatch(late,/近期活动|已提交材料|edit-custom-filter/);
    filterId="preset:undated";
    assert.match(filterPanel(),/1 项任务.*无日期备忘/);
    plannerFilter="preset:high";
    assert.equal(plannerTasks(past).map(task=>task.title).join(","),"逾期高优先级");
    assert.doesNotMatch(plannerControls(),/未安排日期/);
    data.customFilters=[{...emptyRule,id:"check",name:"备忘筛选",query:"备忘"}];
    filterId=savedFilterValue("check");
    assert.match(filterPanel(),/备忘筛选.*edit-custom-filter.*1 项任务.*无日期备忘/);
    assert.match(plannerControls(),/备忘筛选/);
  `);
});

test('任务时间选填，纯日期安排和单端时间都能保存并进入日历',()=>{
  browser({}).run(`
    const day=currentDay(), end=addDays(day,2);
    const task={...defaultRow(),title:"全天验证",date:end,time:""};
    const range=(startDate,startTime)=>({elements:{startDate:{value:startDate},startTime:{value:startTime}}});
    assert.equal(readRange(range(day,""),task),true);
    assert.equal(taskOnDay(task,addDays(day,1)),true);
    assert.match(taskSchedule(task),/日程 .* 至 /);
    assert.equal(intervalOnDay(task,day),null);
    const startOnly={...task,id:"start-only",date:""};
    assert.equal(readRange(range(day,"09:00"),startOnly),true);
    assert.match(taskSchedule(startOnly),/开始 .*09:00/);
    assert.equal(intervalOnDay(startOnly,day).start,540);
    assert.equal(taskOnDay(startOnly,addDays(day,1)),false);
    data.tasks=[task,startOnly];
    assert.equal(validPlannerData(data),true);
  `);
});

test('未分配任务按项目别名归类，项目看板和周报读取同一任务',()=>{
  browser({}).run(`
    document.createElement=()=>({}); $("toast").append=()=>{};
    const day=currentDay();
    data.projects=[
      {id:"scair",name:"四川航空",aliases:"SCA"},
      {id:"chengdu",name:"蓉城存储集群"},
      {id:"closed",name:"已归档试点",status:"completed"}
    ];
    data.tasks=[
      {...defaultRow(),id:"hearing-sample",list:"project",title:"【跟进引导】川航：核对界面"},
      {...defaultRow(),id:"owned",list:"project",title:"已分配的川航反馈",projectId:"chengdu"},
      {...defaultRow(),id:"conflicted",list:"project",title:"川航与蓉城存储集群统一演示"},
      {...defaultRow(),id:"personal",list:"personal",title:"川航个人备忘"},
      {...defaultRow(),id:"closed",list:"project",title:"已归档试点遗留"},
      {...defaultRow(),id:"alias",list:"project",title:"SCA 补充检查项"},
      {...defaultRow(),id:"substring",list:"project",title:"补充 SCALE 工作"},
      {...defaultRow(),id:"meeting",list:"project",title:"核对交付项",hearingRecordTitle:"与四川航空对齐计划"}
    ];
    saveWorkspace();
    boardProject="";
    navigate("board");
    assert.match($("advanced-panel").innerHTML,/归类未分配任务/);
    const matchButton={id:"project-match-unassigned",dataset:{},closest:()=>matchButton};
    dispatch("click",{target:matchButton});
    assert.deepEqual(data.tasks.map(task=>task.projectId),["scair","chengdu","","","","scair","",""]);
    assert.doesNotMatch($("advanced-panel").innerHTML,/核对界面/);
    boardProject="scair";
    renderPanel();
    assert.match($("advanced-panel").innerHTML,/核对界面/);
    assert.match(reviewReport({...reportDraftFor("week",day),type:"week",day}).body,/核对界面.*四川航空/);
    assert.equal(JSON.parse(localStorage.getItem(key)).tasks[0].projectId,"scair");
    assert.equal(hearingAssignment({title:"【跟进引导】川航：确认登录页"}).projectId,"scair");
    assert.match(data.tasks[0].activity[0].message,/自动归入项目：四川航空/);
  `);
});

test('任务列表在标题旁解释截止日期与日程范围',()=>{
  browser({}).run(`
    today="2026-12-08";
    const task={...defaultRow(),title:"现场检查",date:"2026-12-25",priority:"high"};
    const row=taskHtml(task);
    assert.match(row,/现场检查.*task-meta.*截止 <time datetime="2026-12-25">12月25日/);
    assert.match(row,/task-priority.*高优先级/);
    assert.doesNotMatch(row,/task-right/);
    const scheduled=taskSchedule({...task,startDate:"2026-12-24",startTime:"14:00",time:"16:30"});
    assert.match(scheduled,/日程 .*12月24日 14:00.*至 .*12月25日 16:30/);
    assert.match(taskSchedule({...task,date:today}),/截止 .*今天/);
    assert.match(taskSchedule({...task,date:"2026-12-07"}),/task-date late/);
    assert.match(taskSchedule({...task,date:"2027-01-02"}),/2027年1月2日/);
    assert.equal(taskSchedule({...task,date:""}),"");
  `);
});

test('旧任务用已有创建时间显示首条动态，后续变更按时间保留',()=>{
  browser({}).run(`
    const created=Date.parse("2026-12-08T06:30:00Z");
    const task={...defaultRow(),id:"hearing-legacy",title:"原任务",created};
    assert.match(planner.activityFields(task),/任务动态.*创建听记待办.*datetime="2026-12-08T06:30:00.000Z"/);
    assert.equal(task.activity,undefined);
    const changed={...task,title:"确认验收方案",notes:"整理评审结论"};
    planner.recordSave(task,changed);
    assert.equal(changed.activity[0].message,"名称：原任务 → 确认验收方案；更新备注");
    assert.equal(changed.activity[1].when,created);
    data.tasks=[changed];
    advanced.toggleTask(changed);
    const saved=JSON.parse(localStorage.getItem(key)).tasks[0];
    assert.equal(saved.activity.length,3);
    assert.match(planner.activityFields(saved),/状态：待处理 → 已完成.*查看更早的 2 条动态.*创建听记待办/);
    planner.recordSave(saved,saved);
    assert.equal(saved.activity.length,3);
  `);
});

test('任务模板页可创建并持久化模板，套用时生成可调整的任务草稿',()=>{
  browser({}).run(`
    navigate("templates");
    assert.match($("hero").innerHTML,/id="template-add"[^>]*>.*新建模板/);
    assert.match($("advanced-panel").innerHTML,/我的模板.*内置模板/);
    const form=$("template-form");
    form.elements={
      templateName:{value:"验收复核",focus(){}}, taskTitle:{value:"项目验收复核"}, list:{value:"project"},
      projectId:{value:""}, priority:{value:"high"}, dueAfter:{value:"0"},
      tags:{value:"验收"}, notes:{value:"交付核对表"}, steps:{value:"核对清单\\n提交问题"}
    };
    const originalTasks=data.tasks.length;
    dispatch("click",{target:{closest:selector=>selector==="button"?{id:"template-add",dataset:{}}:null}});
    assert.match($("dialog-body").innerHTML,/新建模板/);
    form.onsubmit({preventDefault(){}});
    assert.equal(data.tasks.length,originalTasks);
    assert.match($("advanced-panel").innerHTML,/验收复核.*当天截止.*核对清单/s);
    const restored=JSON.parse(localStorage.getItem(key));
    assert.ok(advanced.validData(restored));
    const saved=restored.taskTemplates[0];
    const preset=templateTaskPreset(saved);
    assert.equal(preset.title,"项目验收复核");
    assert.equal(preset.date,currentDay());
    assert.equal(preset.priority,"high");
    assert.deepEqual(preset.steps.map(step=>step.title),["核对清单","提交问题"]);
    preset.steps[0].done=true;
    assert.equal(templateTaskPreset(saved).steps[0].done,false);
    form.elements.taskTitle.value="";
    form.elements.dueAfter.value="";
    editTemplate(customTemplates()[0]);
    form.onsubmit({preventDefault(){}});
    assert.equal(templateTaskPreset(customTemplates()[0]).title,"验收复核");
    assert.equal(templateTaskPreset(customTemplates()[0]).date,"");
    navigate("today");
  `);
});

test('工作台各模块统一标题标记；顶部仅保留提醒入口，项目看板不重复创建入口',()=>{
  const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/id="add-task"/);
  assert.match(html,/class="top-actions"[^]*?id="reminder-open"/);
  assert.match(html,/id="quick-title"/);
  browser({}).run(`
    for(const target of ["all","done","hearing","im","filters","projects","board","week","month","matrix","templates","notes","review","reports","lists"]) {
      navigate(target);
      const heading=$("hero").hidden?$("advanced-panel").innerHTML:$("hero").innerHTML;
      assert.match(heading,/class="page-heading workbench-page-heading"/,target);
      assert.match(heading,/class="visual-mark visual-mark-module"[^>]*aria-hidden="true"/,target);
      if(target==="board") assert.doesNotMatch(heading,/id="project-task-add"/);
      if(target==="done") assert.match(heading,/data-visual-tone="success"/);
      if(target==="hearing") assert.match(heading,/data-visual-tone="hearing"/);
    }
  `);
});

test('周计划按选中日期展示任务，右侧日历仅在今日页显示，听记保留模块介绍',()=>{
  browser({}).run(`
    const first=weekStart(today), second=addDays(first,1);
    data.tasks=[
      {...defaultRow(),title:"周一测试",date:first},
      {...defaultRow(),title:"周二评审",date:second}
    ];
    weekDay=first;
    navigate("week");
    assert.equal($('hero').hidden,true);
    assert.equal(document.querySelector(".right").hidden,true);
    assert.equal(($('advanced-panel').innerHTML.match(/data-week-day=/g)??[]).length,7);
    assert.match($('advanced-panel').innerHTML,/周一测试/);
    assert.doesNotMatch($('advanced-panel').innerHTML,/周二评审/);
    assert.ok($('advanced-panel').innerHTML.includes('data-add-day="'+first+'"'));
    weekDay=second;
    render();
    assert.match($('advanced-panel').innerHTML,/周二评审/);
    assert.ok($('advanced-panel').innerHTML.includes('data-add-day="'+second+'"'));
    navigate("done");
    assert.equal(document.querySelector(".right").hidden,true);
    navigate("hearing");
    assert.equal($('hero').hidden,true);
    assert.match($('advanced-panel').innerHTML,/<h1>AI 听记<\\/h1>.*会议纪要/);
    assert.equal(document.querySelector(".right").hidden,true);
    navigate("today");
    assert.equal(document.querySelector(".right").hidden,false);
    data.settings.showSidebar=false;
    render();
    assert.equal(document.querySelector(".right").hidden,true);
  `);
});

test('新建项目、切换独立看板，删除项目后任务归入未分配项目',()=>{
  browser({}).run(
    'assert.ok(validBackup(data));' +
    'navigate("board");' +
    'const projectForm=$("project-form");' +
    'projectForm.elements={name:{value:"川航云平台",focus(){}}};' +
    'projectEditor(); projectForm.onsubmit({preventDefault(){}});' +
    'const first=boardProject;' +
    'const firstTask={...defaultRow(),title:"川航验收任务"}; data.tasks.push(firstTask);' +
    'assert.equal(firstTask.projectId,first);' +
    'projectForm.elements.name.value="中移金科 POC";' +
    'projectEditor(); projectForm.onsubmit({preventDefault(){}});' +
    'const second=boardProject;' +
    'data.tasks.push({...defaultRow(),title:"中移验收任务"});' +
    'assert.match(board(),/中移验收任务/); assert.doesNotMatch(board(),/川航验收任务/);' +
    'boardProject=first; assert.match(board(),/川航验收任务/); assert.doesNotMatch(board(),/中移验收任务/);' +
    'projectForm.elements.name.value="川航全栈云";' +
    'projectEditor(projectFor(first)); projectForm.onsubmit({preventDefault(){}});' +
    'assert.match(board(),/川航全栈云/);' +
    'assert.ok(validBackup(JSON.parse(localStorage.getItem(key))));' +
    '$("project-delete").onclick(); $("project-delete-confirm").onclick();' +
    'assert.equal(projectFor(first),undefined); assert.equal(boardProject,"");' +
    'assert.match(board(),/川航验收任务/); assert.doesNotMatch(board(),/中移验收任务/);' +
    'assert.ok(projectFor(second)); assert.ok(validBackup(JSON.parse(localStorage.getItem(key))));'
  );
});

test('看板按栏快速建任务，拖入完成栏更新任务并保留项目和清单',()=>{
  browser({}).run(`
    navigate("board");
    data.projects=[{id:"test-project",name:"试用项目"}];
    boardProject="test-project";
    boardList="project";
    const form={dataset:{boardAdd:"doing"},elements:{title:{value:" 快速任务 "}}};
    dispatch("submit",{target:form,preventDefault(){}});
    const task=data.tasks.at(-1);
    assert.equal(task.title,"快速任务");
    assert.equal(stage(task),"doing");
    assert.equal(task.projectId,"test-project");
    assert.equal(task.list,"project");
    assert.match(board(),/draggable="true"/);
    const classes=()=>new Set();
    function column(id) {
      const state=classes();
      return {dataset:{boardStage:id},state,classList:{add:v=>state.add(v),remove:v=>state.delete(v)},
        closest:selector=>selector==="[data-board-stage]"?columns[id]:null};
    }
    const columns={doing:column("doing"),done:column("done")};
    const card={dataset:{boardTask:task.id},classList:{add(){},remove(){}},
      closest:selector=>selector==="[data-board-task]"?card:selector==="[data-board-stage]"?columns.doing:null};
    const dataTransfer={setData(){}};
    const drag=(type,target)=>dispatch(type,{target,dataTransfer,preventDefault(){}});
    drag("drop",columns.done);
    assert.equal(stage(task),"doing");
    drag("dragstart",card);
    drag("dragover",columns.done);
    assert.equal(dataTransfer.dropEffect,"move");
    assert.ok(columns.done.state.has("board-drop-active"));
    drag("drop",columns.done);
    assert.equal(stage(task),"done");
    assert.equal(task.completedDate,currentDay());
    assert.equal(task.list,"project");
    assert.equal(task.projectId,"test-project");
    assert.ok(!columns.done.state.has("board-drop-active"));
    const stored=JSON.parse(localStorage.getItem(key)).tasks.find(item=>item.id===task.id);
    assert.equal(stored.done,true);
  `);
});

test('灵感页可直接保存记录，沿用当前分类，入口与弹窗文案一致',()=>{
  browser({}).run(`
    navigate("notes");
    assert.match($("advanced-panel").innerHTML,/id="note-quick"/);
    assert.match($("advanced-panel").innerHTML,/新建记录/);
    editNote();
    assert.ok($("dialog-body").innerHTML.includes('<h2 id="modal-title">新建记录</h2>'));
    assert.match($("dialog-body").innerHTML,/保存记录/);
    dialog.close();
    const form={id:"note-quick",elements:{title:{value:" 记下交付方案 "}}};
    const submit=()=>dispatch("submit",{target:form,preventDefault(){}});
    submit();
    assert.equal(data.notes[0].type,"idea");
    assert.equal(data.notes[0].title,"记下交付方案");
    noteType="need";
    noteQuery="其他记录";
    form.elements.title.value="客户需求";
    submit();
    assert.equal(data.notes[1].type,"need");
    assert.equal(noteQuery,"");
    assert.match($("note-results").innerHTML,/客户需求/);
    const restored=JSON.parse(localStorage.getItem(key));
    assert.ok(advanced.validData(restored));
    assert.equal(restored.notes.length,2);
    assert.match($("note-results").innerHTML,/编辑记录/);
    editNote(data.notes[0]);
    assert.ok($("dialog-body").innerHTML.includes('<h2 id="modal-title">编辑记录</h2>'));
    assert.match($("dialog-body").innerHTML,/删除记录/);
    dialog.close();
    manageNoteCategories();
    assert.ok($("dialog-body").innerHTML.includes('<h2 id="modal-title">管理分类</h2>'));
    assert.match($("dialog-body").innerHTML,/新建分类/);
  `);
});

test('已归档清单可直接删除，任务转移时保留项目和关联',()=>{
  browser({}).run(`
    data.projects=[{id:"cloud",name:"川航云平台"}];
    data.tasks=[{...defaultRow(),list:"project",projectId:"cloud",title:"川航验收",date:today}];
    saveWorkspace();
    changeListState(listFor("project"),"archive");
    $("list-action-confirm").onclick();
    assert.equal(listState(listFor("project")),"archived");
    assert.match($("advanced-panel").innerHTML,/客户项目/);
    assert.doesNotMatch($("list-nav").innerHTML,/客户项目/);
    navigate("upcoming");
    assert.doesNotMatch($("tasks").innerHTML,/川航验收/);
    assert.doesNotMatch(board(),/川航验收/);
    assert.equal(hearingAssignment({title:"川航：确认验收",listName:"客户项目"}).list,"");
    navigate("list:project");
    assert.match($("tasks").innerHTML,/川航验收/);
    assert.equal($("quick").hidden,true);
    assert.doesNotMatch(listManagement(),/data-list-tab="trash"|移入回收站/);
    assert.match(listManagement(),/永久删除/);
    changeListState(listFor("project"),"restore");
    assert.equal(listState(listFor("project")),"active");
    assert.match(board(),/川航验收/);
    changeListState(listFor("project"),"archive");
    $("list-action-confirm").onclick();
    transferListTasks(listFor("project"),true);
    assert.equal(listState(listFor("project")),"archived");
    assert.match($("dialog-body").innerHTML,/任务不会删除/);
    $("list-transfer-form").onsubmit({preventDefault(){},currentTarget:{elements:{destination:{value:"poc"}}}});
    assert.equal(listFor("project"),undefined);
    assert.equal(data.tasks[0].list,"poc");
    assert.equal(data.tasks[0].projectId,"cloud");
    assert.match(data.tasks[0].activity[0].message,/清单：客户项目 → POC 与测试/);
    assert.ok(validBackup(JSON.parse(localStorage.getItem(key))));
  `);
});

test('项目总览展示整体进度，单个项目概要限定任务、风险和交付节点',()=>{
  browser({}).run(`
    data.projects=[{id:"cloud",name:"川航云平台"},{id:"poc",name:"中移金科",status:"planned"}];
    data.tasks=[
      {...defaultRow(),title:"已完成验收方案",projectId:"cloud",done:true,completedDate:today},
      {...defaultRow(),title:"逾期联调",projectId:"cloud",date:shifted(-1)},
      {...defaultRow(),title:"等客户确认",projectId:"cloud",stage:"waiting"},
      {...defaultRow(),title:"阶段交付",projectId:"cloud",date:shifted(2),milestone:true},
      {...defaultRow(),title:"中移测试",projectId:"poc",date:shifted(2),milestone:true}
    ];
    navigate("projects");
    assert.match($("advanced-panel").innerHTML,/项目总览.*川航云平台.*25%.*中移金科/s);
    projectFilter="planned";
    assert.doesNotMatch(projects(),/川航云平台/);
    navigate("project:cloud");
    const panel=$("advanced-panel").innerHTML;
    assert.match(panel,/项目概要.*25%.*逾期联调.*等客户确认.*阶段交付/s);
    assert.doesNotMatch(panel,/中移测试/);
    assert.equal(defaultRow().projectId,"cloud");
    const clickMetric=(metric,id="")=>{
      const button={id,dataset:{projectMetric:metric},hasAttribute:()=>false,
        closest:selector=>selector==="button"||selector==="#advanced-panel"?button:null};
      dispatch("click",{target:button});
    };
    clickMetric("done");
    assert.match($("advanced-panel").innerHTML,/id="project-metric-title"[^>]*>已完成任务.*已完成验收方案/s);
    assert.match($("advanced-panel").innerHTML,/data-task=/);
    clickMetric("done");
    assert.doesNotMatch($("advanced-panel").innerHTML,/id="project-metric-details"/);
    clickMetric("late");
    assert.match($("advanced-panel").innerHTML,/id="project-metric-title"[^>]*>逾期任务.*逾期联调/s);
    assert.doesNotMatch($("advanced-panel").innerHTML,/中移测试/);
    clickMetric(undefined,"project-metric-close");
    assert.doesNotMatch($("advanced-panel").innerHTML,/id="project-metric-details"/);
    $("project-form").elements={name:{value:"川航云平台",focus(){}},status:{value:"active"},owner:{value:"项目经理"},
      startDate:{value:today},dueDate:{value:shifted(5)},summary:{value:"完成阶段验收"}};
    projectEditor(projectFor("cloud"));
    data.tasks.push({...defaultRow(),id:"alias-task",title:"SCA 进度核对",projectId:""});
    saveWorkspace();
    $("project-form").elements.aliases={value:"SCA"};
    $("project-form").onsubmit({preventDefault(){}});
    assert.equal(data.tasks.find(task=>task.id==="alias-task").projectId,"cloud");
    assert.match($("advanced-panel").innerHTML,/项目经理.*完成阶段验收/s);
    assert.ok(validBackup(JSON.parse(localStorage.getItem(key))));
  `);
});

test('两台独立设备从真实 HTTP 服务增量同步、检测冲突并恢复历史和附件',async t=>{
  const {client,dir,base}=await start(t);
  const a=client(), b=client(), stranger=client();
  assert.equal((await stranger.api('private/head')).status,401);
  assert.equal((await fetch(base+'/private.js')).status,200);
  assert.equal((await a.api('owner/login',{key:ownerKey})).status,200);
  assert.equal((await b.api('owner/login',{key:ownerKey})).status,200);
  const first=browser(a), second=browser(b);
  const file='KubeVirt 验证结果: 通过';
  first.files.set('demo-file',new Blob([file],{type:'text/plain'}));
  first.run(`
    data.tasks[0].title="网络验证";
    data.tasks[0].attachments=[{id:"demo-file",name:"结果.txt",type:"text/plain",size:files.get("demo-file").size}];
    data.notes.push({id:"note-1",type:"idea",title:"资料",text:"资料原文",tags:"",url:"",updated:1});
    data.settings.name="售前工作区";
    reportState.day="2026-11-20";
    reportState.text="当天验证完成";
    reportState.generated=true;
    storeReportDraft();
    Object.assign(reportState,reportDraftFor("week","2026-11-20"));
    reportState.text="本周完成网络验证";
    reportState.generated=true;
    storeReportDraft();
  `);
  await first.run('syncCycle()');
  const firstVersion=(await a.api('private/head')).body.version;
  assert.ok(firstVersion?.id,first.run('privateSync.message'));
  assert.equal((await stranger.api('private/revision?id='+firstVersion.id)).status,401);
  const originalCount=a.transfers.length;
  assert.ok(originalCount>6);
  const dataPath=join(dir,'private','blobs');
  assert.equal(readdirSync(dataPath).length,originalCount);
  await second.run('syncCycle()');
  assert.match(second.run('privateSync.message'),/新设备/);
  await second.run(`(async()=>{
    const head=privateSync.version.id;
    await pullWorkspace(head,workspaceBytes(),localStorage.getItem(key));
    saveSyncMeta({base:head,fingerprint:await workspaceHash(workspaceBytes())});
  })()`);
  assert.equal(second.run('data.settings.name'),'售前工作区');
  assert.equal(second.run('data.notes[0].text'),'资料原文');
  assert.equal(second.run('reportState.text'),'本周完成网络验证');
  assert.equal(second.run('reportDraftFor("day","2026-11-20").text'),'当天验证完成');
  assert.equal(await second.files.get('demo-file').text(),file);
  first.run('data.tasks[0].title="甲电脑新版本";saveWorkspace();');
  second.run('data.tasks[0].title="乙电脑新版本";saveWorkspace();');
  await first.run('syncCycle()');
  assert.equal(a.transfers.length-originalCount,1);
  assert.equal(readdirSync(dataPath).length,originalCount+1);
  const last=(await b.api('private/head')).body.version;
  assert.equal(last.parent,firstVersion.id);
  await second.run('syncCycle()');
  assert.match(second.run('privateSync.message'),/两端都有更新/);
  assert.equal(second.run('data.tasks[0].title'),'乙电脑新版本');
  await assert.rejects(second.run('pushWorkspace(readSyncMeta().base)'),{status:409});
  const history=(await a.api('private/history')).body.versions;
  assert.deepEqual(history.map(row=>row.id),[last.id,firstVersion.id]);
  await first.run(`pullWorkspace("${firstVersion.id}",workspaceBytes(),localStorage.getItem(key))`);
  assert.equal(first.run('data.tasks[0].title'),'网络验证');
  assert.equal((await a.api('private/head')).body.version.id,last.id);
  assert.equal((await a.send('/api/collab/private/blob/'+hash('wrong'),{method:'PUT',
    headers:{origin:base,'Content-Type':'application/octet-stream'},body:'invalid'})).status,422);
});

test('飞书授权、精确通知、回执、签名回复、报表和模型工具相互独立',async t=>{
  const origin='https://workbench.example';
  const env={NIUMA_FEISHU_APP_ID:'cli_test',NIUMA_FEISHU_APP_SECRET:'app-secret',
    NIUMA_FEISHU_VERIFICATION_TOKEN:'verify-token',NIUMA_FEISHU_ENCRYPT_KEY:'encrypt-test-key',
    NIUMA_AI_MODEL:'testing-model',NIUMA_AI_API_KEY:'model-secret'};
  const outbound=[];
  const fetcher=async(input,init)=>{
    const url=new URL(input);
    const body=init.body?JSON.parse(init.body):null;
    outbound.push({path:url.pathname,body});
    if(url.pathname.endsWith('/oauth/token')) {
      assert.ok(body.code_verifier.length>=43);
      assert.equal(body.redirect_uri,origin+'/api/collab/feishu/callback');
      return Response.json({code:0,access_token:body.code});
    }
    if(url.pathname.endsWith('/user_info')) return Response.json({code:0,data:{open_id:'ou_'+init.headers.Authorization.slice(7)}});
    if(url.pathname.endsWith('/tenant_access_token/internal')) return Response.json({code:0,tenant_access_token:'tenant',expire:7200});
    if(url.pathname.endsWith('/messages')) {
      assert.equal(url.searchParams.get('receive_id_type'),'open_id');
      assert.equal(init.headers.Authorization,'Bearer tenant');
      return Response.json({code:0,data:{message_id:'om_sent'}});
    }
    if(url.pathname.endsWith('/chat/completions')) {
      assert.equal(init.headers.Authorization,'Bearer model-secret');
      assert.equal(body.model,'testing-model');
      return Response.json({choices:[{message:{content:'可编辑的 AI 输出'}}]});
    }
    throw Error('Unexpected provider call');
  };
  const {client}=await start(t,{origin,env,fetcher});
  const owner=client(), member=client(), guest=client(), fresh=client();
  await owner.api('owner/login',{key:ownerKey});
  const invite=(await owner.api('members',{name:'网络同事',project:'川航',role:'网络'})).body;
  const person=(await owner.api('overview')).body.members[0];
  assert.equal((await guest.api('feishu/start',{bind:true})).status,401);
  await member.api('activate',{token:invite.path.split('#')[1],proof:invite.proof});
  const startAuth=async(c,bind)=>{
    const auth=(await c.api('feishu/start',{bind})).body;
    const url=new URL(auth.url);
    assert.equal(url.hostname,'accounts.feishu.cn');
    assert.equal(url.searchParams.get('code_challenge_method'),'S256');
    return '/api/collab/feishu/callback?state='+url.searchParams.get('state')+'&code=network';
  };
  const callback=await startAuth(member,true);
  assert.match((await guest.send(callback)).headers.get('location'),/invalid/);
  assert.match((await member.send(callback)).headers.get('location'),/feishu=ok/);
  assert.match((await member.send(callback)).headers.get('location'),/invalid/);
  assert.equal((await member.api('feishu/status')).body.linked,true);
  assert.match((await fresh.send(await startAuth(fresh,false))).headers.get('location'),/feishu=ok/);
  assert.deepEqual((await owner.api('assist',{kind:'draft',mode:'model',title:'验证切换',source:'请反馈阻塞'})).body,
    {text:'可编辑的 AI 输出',mode:'model'});
  const draft={title:'验证切换',detail:'只在收件箱里的协作正文',taskId:'device-local-1',clientId:'test-01',memberId:person.id};
  const {id}=(await owner.api('requests',draft)).body;
  assert.equal(outbound.some(row=>row.path.endsWith('/messages')),false);
  assert.equal((await fresh.api('inbox')).body.requests[0].id,id);
  assert.equal((await member.api('requests/notify',{id})).status,401);
  assert.equal((await owner.api('requests/notify',{id})).body.messageId,'om_sent');
  assert.equal((await owner.api('requests/notify',{id})).body.messageId,'om_sent');
  const notifications=outbound.filter(row=>row.path.endsWith('/messages'));
  assert.equal(notifications.length,1);
  assert.equal(notifications[0].body.receive_id,'ou_network');
  assert.equal(notifications[0].body.uuid,id);
  assert.ok(notifications[0].body.content.includes(origin+'/collaborate.html?request='+id));
  assert.ok(!notifications[0].body.content.includes(draft.detail));

  const event=async(openId,text,{bad=false,challenge=false,expired=false}={})=>{
    const data=challenge?{type:'url_verification',token:env.NIUMA_FEISHU_VERIFICATION_TOKEN,challenge:'challenge-test'}:{
      schema:'2.0',header:{token:env.NIUMA_FEISHU_VERIFICATION_TOKEN,app_id:env.NIUMA_FEISHU_APP_ID,event_type:'im.message.receive_v1'},
      event:{sender:{sender_type:'user',sender_id:{open_id:openId}},
        message:{message_type:'text',chat_type:'p2p',parent_id:'om_sent',content:JSON.stringify({text})}}};
    const iv=randomBytes(16);
    const cipher=createCipheriv('aes-256-cbc',Buffer.from(hash(env.NIUMA_FEISHU_ENCRYPT_KEY),'hex'),iv);
    const encrypted=Buffer.concat([iv,cipher.update(JSON.stringify(data)),cipher.final()]);
    const body=JSON.stringify({encrypt:encrypted.toString('base64')});
    const timestamp=String(Math.floor(Date.now()/1000)-(expired?800:0)), nonce='nonce';
    const signature=hash(timestamp+nonce+env.NIUMA_FEISHU_ENCRYPT_KEY+body);
    return guest.send('/api/collab/feishu/events',{method:'POST',body,
      headers:challenge?{}:{'x-lark-request-timestamp':timestamp,'x-lark-request-nonce':nonce,'x-lark-signature':bad?'bad':signature}});
  };
  assert.deepEqual(await (await event('','',{challenge:true})).json(),{challenge:'challenge-test'});
  assert.equal((await event('ou_network','伪造回复',{bad:true})).status,403);
  assert.equal((await event('ou_network','过期签名',{expired:true})).status,403);
  assert.equal((await event('ou_other','错误账户')).status,200);
  assert.equal((await owner.api('overview')).body.requests[0].status,'sent');
  assert.equal((await event('ou_network','已验证切换成功')).status,200);
  assert.equal((await event('ou_network','重复消息不能覆盖')).status,200);
  const request=(await owner.api('overview')).body.requests[0];
  assert.equal(request.status,'replied');
  assert.deepEqual([request.reply.text,request.reply.source],['已验证切换成功','feishu']);
  assert.equal((await owner.api('assist',{kind:'summary',mode:'model',id})).body.text,'可编辑的 AI 输出');
  const payload=outbound.filter(row=>row.path.endsWith('/chat/completions')).at(-1).body;
  assert.deepEqual(JSON.parse(payload.messages[1].content),{title:draft.title,recipient:'',source:request.reply.text});

  assert.equal((await owner.api('reports/feishu')).status,404);
  await owner.api('members/revoke',{id:person.id});
  assert.equal((await fresh.api('inbox')).status,401);
});

test('离线工作台缓存应用入口，协作与同步接口保持联网',async()=>{
  const events={};
  const preloaded=[];
  const cache={addAll:async entries=>preloaded.push(...entries),match:async path=>preloaded.includes(path)?'cache:'+path:null};
  const ctx=createContext({
    URL, caches:{open:async()=>cache,keys:async()=>[]},
    self:{location:{origin:'https://example.test'},addEventListener:(name,listener)=>{events[name]=listener;},skipWaiting(){}},
    fetch:async()=>{throw Error('Offline');}
  });
  runInContext(readFileSync(new URL('../dist/offline.js',import.meta.url),'utf8'),ctx);
  let pending;
  events.install({waitUntil:value=>{pending=value;}});
  await pending;
  const offline=(pathname,method='GET')=>{
    let reply;
    events.fetch({request:{url:'https://example.test'+pathname,method},respondWith:value=>{reply=value;}});
    return reply;
  };
  assert.equal(await offline('/'),'cache:/');
  assert.equal(await offline('/private.js'),'cache:/private.js');
  assert.equal(await offline('/hearing.js'),'cache:/hearing.js');
  assert.equal(await offline('/api/collab/hearing/records'),undefined);
  assert.equal(await offline('/api/collab/private/head'),undefined);
  assert.equal(await offline('/api/collab/private/commit','POST'),undefined);
  assert.equal(await offline('/collaborate.html'),undefined);
});

test('打开报告即可同步听记待办，日报周报沿用同一任务及其状态',async t=>{
  const token='test-report-hearing-token-01234567890123456789';
  const {client}=await start(t,{env:{NIUMA_HEARING_TOKEN:token}});
  const owner=client();
  await owner.api('owner/login',{key:ownerKey});
  const {run}=browser(owner);
  const dates=JSON.parse(run('JSON.stringify({day:currentDay(),overdue:addDays(currentDay(),-1)})'));
  async function push(path,body) {
    const res=await owner.send('/api/collab/hearing/'+path,{
      method:'POST',authenticated:false,body:JSON.stringify(body),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}
    });
    assert.equal(res.status,201);
    return res.json();
  }
  const record=await push('records',{idempotencyKey:'report-hearing-record-01',title:'上线验收会',
    recordedAt:new Date().toISOString(),summary:'确认试点范围'});
  for(const [i,[title,listName,dueDate]] of [
    ['云平台产品需求确认','客户项目',''],
    ['验收复测反馈','客户项目',''],
    ['项目支撑材料交付','客户项目',dates.overdue],
    ['私人日程','个人事务','']
  ].entries()) {
    await push('tasks',{confirmed:true,idempotencyKey:'report-hearing-task-'+i,recordId:record.id,title,listName,dueDate,notes:'内部备注样例'});
  }
  run(String.raw`
    collaboration.overview={features:{hearing:true}};
    navigate("reports");
    reportState.text="已手写的报告";

  `);
  await run('syncReportHearingTasks()');
  assert.equal(run('reportState.text'),'已手写的报告');
  assert.equal(run('data.tasks.filter(isHearingReportTask).length'),4);
  run(String.raw`
    const completedTask=data.tasks.find(t=>t.title==="云平台产品需求确认");
    completedTask.done=true;
    completedTask.completedDate=currentDay();
    data.tasks.find(t=>t.title==="验收复测反馈").stage="waiting";
    for(const type of ["day","week"]) {
      Object.assign(reportState,{type,day:currentDay()});
      const {body,included}=reviewReport();
      assert.equal(included.filter(row=>row.source==="听记待办").length,3);
      assert.match(body,/## 产品需求与迭代\n- 云平台产品需求确认（已完成/);
      assert.match(body,/验收复测反馈（等反馈）/);
      assert.match(body,/## 风险与阻塞\n- 项目支撑材料交付（已逾期 · 待处理 · 截止 /);
      assert.equal(body.split("验收复测反馈").length,2);
      assert.doesNotMatch(body,/私人日程|内部备注样例/);
    }
  `);
});

test('周报复用已校对日报补充，任务按最新状态汇总一次',()=>{
  browser({}).run(String.raw`
    navigate("reports");
    const day="2026-11-18";
    const task={...defaultRow(),id:"hearing-example",title:"川航验收复测",date:day,created:0,list:"project",notes:"内部备注"};
    data.tasks=[task,{...defaultRow(),id:"review-task",title:"验证告警收敛",date:day,created:0,list:"project",stage:"doing"}];
    data.reviews=[{day,wins:"梳理产品需求",issues:"告警复核待确认",next:"协调回归时间"}];
    data.reportDrafts={["day-"+day]:{text:"历史日报正文",im:"历史 IM 纪要"}};
    Object.assign(reportState,reportDraftFor("day",day));
    assert.match(reportsPanel(),/历史日报正文/);
    assert.doesNotMatch(reportsPanel(),/历史 IM 纪要/);
    reportState.extras=[
      {id:"manual:attached",text:"验证样本覆盖切换与回归",category:"presales",mergeInto:"task:hearing-example"},
      {id:"manual:duplicate",text:"川航 验收复测",category:"other"},
      {id:"manual:exclude",text:"排除的补充",category:"other"}
    ];
    reportState.edits={"manual:exclude":{excluded:true},"task:review-task":{text:"复核告警收敛表现",category:"product"}};
    confirmReport(reviewReport());
    assert.match(reportState.text,/复核告警收敛表现/);
    assert.doesNotMatch(reportState.text,/排除的补充|内部备注/);
    assert.equal(data.tasks[1].title,"验证告警收敛");
    assert.equal(data.reportDrafts["day-"+day].im,"历史 IM 纪要");
    task.done=true;
    task.completedDate="2026-11-19";
    task.activity=[
      {when:+parseDate("2026-11-19"),message:"状态：进行中 → 已完成"},
      {when:+parseDate("2026-11-18"),message:"状态：待处理 → 进行中"}
    ];
    const daily=reviewReport();
    assert.equal(daily.included.find(row=>row.taskId===task.id).status,"进行中");
    assert.doesNotMatch(daily.body,/已完成|完成于 2026-11-19/);
    Object.assign(reportState,reportDraftFor("week",day));
    const {included,body}=reviewReport();
    const row=included.find(row=>row.taskId===task.id);
    assert.equal(row.status,"已完成");
    assert.equal(row.merged[0].text,"验证样本覆盖切换与回归");
    assert.equal(body.split(task.title).length,2);
    assert.match(body,/验证告警收敛（已逾期 · 进行中/);
    assert.doesNotMatch(body,/复核告警收敛表现|排除的补充|历史日报正文|历史 IM 纪要/);
    assert.match(body,/## 风险与阻塞\n- 验证告警收敛[^\n]*\n- 告警复核待确认/);
    assert.match(body,/## 下周计划\n- 协调回归时间/);
  `);
});

test('报告汇总分页与分类只影响浏览，确认时仍使用全部纳入条目',()=>{
  browser({}).run(String.raw`
    navigate("reports");
    data.tasks=[];
    reportState.extras=Array.from({length:11},(_,i)=>({id:"presales-"+i,text:"项目交付条目 "+(i+1)+"。",category:"presales"}));
    reportState.extras.push(
      {id:"product-1",text:"版本优化记录",category:"product"},
      {id:"risk-1",text:"验收时间待确认",category:"issues"},
      {id:"omitted-1",text:"未纳入的记录",category:"training"}
    );
    reportState.edits={"omitted-1":{excluded:true}};
    const activate=(id,dataset)=>dispatch("click",{target:{closest:selector=>selector==="button"?{id,dataset}:null}});
    setReportPhase("review");
    assert.match(reportsPanel(),/data-report-group="issues" aria-pressed="true"/);
    assert.match(reportsPanel(),/验收时间待确认/);
    assert.doesNotMatch(reportsPanel(),/项目交付条目 1。/);
    activate("report-category-presales",{reportGroup:"presales"});
    assert.match(reportsPanel(),/第 1–8 项，共 11 项/);
    assert.match(reportsPanel(),/项目交付条目 8。/);
    assert.doesNotMatch(reportsPanel(),/项目交付条目 9。|版本优化记录/);
    activate("",{reportPage:"1"});
    assert.match(reportsPanel(),/第 9–11 项，共 11 项/);
    assert.doesNotMatch(reportsPanel(),/项目交付条目 1。/);
    activate("report-category-excluded",{reportGroup:"excluded"});
    assert.match(reportsPanel(),/未纳入的记录/);
    confirmReport(reviewReport(),true);
    const material=wechatReportSnapshot("day",reportState.day).text;
    assert.match(material,/项目交付条目 1。/);
    assert.match(material,/项目交付条目 11。/);
    assert.match(material,/版本优化记录/);
    assert.doesNotMatch(material,/未纳入的记录/);
  `);
});

test('报告 AI 润色、重写和扩写支持预览与选段替换',async t=>{
  const prompts=[];
  const {client}=await start(t,{
    env:{NIUMA_AI_API_KEY:'test-key',NIUMA_AI_MODEL:'test-report-model'},
    fetcher:async (url,init)=>{
      assert.equal(url.pathname,'/v1/chat/completions');
      assert.equal(init.headers.Authorization,'Bearer test-key');
      const {model,messages}=JSON.parse(init.body);
      assert.equal(model,'test-report-model');
      prompts.push({system:messages[0].content,input:JSON.parse(messages[1].content)});
      return Response.json({choices:[{message:{content:'完成现场验证，切换通过，告警复核待确认。'},finish_reason:'stop'}]});
    }
  });
  const owner=client(), stranger=client();
  const base={action:'rewrite',type:'week',start:'2026-11-16',end:'2026-11-22',source:'已校对的项目记录',text:'验证通过'};
  assert.equal((await stranger.api('reports/ai',base)).status,401);
  await owner.api('owner/login',{key:ownerKey});
  for(const params of [{end:'2026-11-31'},{text:''},{action:'generate'},{action:'continue'}]) {
    assert.equal((await owner.api('reports/ai',{...base,...params})).status,400);
  }
  assert.equal(prompts.length,0);
  const {run}=browser(owner);
  run(String.raw`
    navigate("reports");
    Object.assign(reportState,reportDraftFor("week","2026-11-22"));
    data.tasks=[
      {...defaultRow(),id:"project-task",title:"川航高可用验证",list:"project",date:"",created:0,done:true,completedDate:"2026-11-19",notes:"任务备注明细"},
      {...defaultRow(),id:"next-task",title:"下周联调",list:"project",done:false,date:"2026-11-24",created:0},
      {...defaultRow(),id:"personal-task",title:"私人事项",list:"personal",done:true,completedDate:"2026-11-19"}
    ];
    data.reviews=[{day:"2026-11-20",wins:"切换通过",issues:"告警复核待确认",next:"协调回归时间"}];
    assert.doesNotMatch(reportsPanel(),/AI 续写|导入飞书|IM 纪要|下载 Markdown/);
    const review=reviewReport();
    confirmReport(review);
    assert.doesNotMatch(reportsPanel(),/AI 润色|AI 重写|AI 扩写|保存报告|测试发微信/);
    assert.match(reportsPanel(),/生成周报/);
    assert.match(reportsPanel(),/复制正文/);
    const editor={value:"第一段\n\n验证通过\n\n最后一段",selectionStart:5,selectionEnd:9};
    reportState.text=editor.value;
    const expansion=makeReportJob("expand",editor,reportState);
    const polish=makeReportJob("polish",editor,reportState);
  `);
  await run('requestReportAi(expansion)');
  assert.equal(prompts.length,1);
  assert.equal(prompts[0].input.start,'2026-11-16');
  assert.match(prompts[0].system,/仅补充本期已校对素材/);
  assert.match(prompts[0].input.source,/川航高可用验证|下周联调|告警复核待确认/);
  assert.doesNotMatch(prompts[0].input.source,/任务备注明细|私人事项/);
  run(String.raw`
    assert.equal(reportState.text,editor.value);
    $("report-ai-cancel").onclick();
    assert.equal(reportState.text,editor.value);
  `);
  await run('requestReportAi(polish)');
  assert.deepEqual(prompts[1].input,{type:'week',start:'2026-11-16',end:'2026-11-22',draft:'验证通过'});
  run(String.raw`
    $("report-ai-output").value="已按验证方案完成切换";
    $("report-ai-preview").onsubmit({preventDefault(){}});
    assert.equal(reportState.text,"第一段\n\n已按验证方案完成切换\n\n最后一段");
    assert.equal(reportDraftFor("week","2026-11-22").text,reportState.text);
    assert.equal(currentReportJob(expansion),false);
  `);
  assert.equal((await owner.api('reports/ai',base)).status,200);
  assert.match(prompts[2].system,/重写指定草稿/);
  assert.equal(prompts[2].input.source,undefined);
});

test('报告模型未配置时提示配置，仍可校对、保存和复制',async t=>{
  const {client}=await start(t);
  const owner=client();
  await owner.api('owner/login',{key:ownerKey});
  const reply=await owner.api('reports/ai',{action:'polish',type:'day',start:'2026-11-22',end:'2026-11-22',source:'',text:'测试通过'});
  assert.equal(reply.status,503);
  assert.match(reply.body.error,/NIUMA_AI_MODEL/);
  const {run}=browser(owner);
  run(String.raw`
    navigate("reports");
    reportState.extras=[{id:"manual:test",text:"测试通过",category:"presales"}];
    confirmReport(reviewReport(),true);
    assert.match(wechatReportSnapshot("day",reportState.day).text,/测试通过/);
  `);
  await run('openReportGeneration()');
  run(`assert.match($("report-body-notice").innerHTML,/配置报告写作模型/);
    assert.doesNotMatch(reportsPanel(),/weekly-test-generate|report-material-sync/);
    dispatch("input",{target:{id:"report-text",value:"测试通过"}});
    assert.equal(reportDraftFor("day",reportState.day).text,"测试通过");
    assert.match(reportsPanel(),/复制正文/);`);
});

test('本机 AI 写作沿用听记工作区权限，检查模型和扩写无需所有者会话',async t=>{
  const {client}=await start(t,{
    env:{
      NIUMA_HEARING_TOKEN:'report-local-test-token-0123456789012345',
      NIUMA_HEARING_CLEAR_PILOT:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      NIUMA_AI_API_KEY:'test-key',NIUMA_AI_MODEL:'test-report-model'
    },
    fetcher:async()=>Response.json({choices:[{message:{content:'已复核交付数据，完成验证。'}}]})
  });
  const guest=client();
  const reply=await guest.send('/api/collab/reports/ai/status');
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),{configured:true});
  const wrongOrigin=await guest.send('/api/collab/reports/ai',{method:'POST',headers:{
    origin:'https://example.test','Content-Type':'application/json'
  },body:'{}'});
  assert.equal(wrongOrigin.status,403);
  const forwarded=await guest.send('/api/collab/reports/ai/status',{headers:{'x-forwarded-host':'example.test'}});
  assert.equal(forwarded.status,403);
  const {run}=browser(guest);
  run(String.raw`
    navigate("reports");
    document.body={dataset:{hearingPersonal:"true"}};
    data.tasks=[];
    reportState.extras=[{id:"manual:test",text:"复核交付数据",category:"presales"}];
    confirmReport(reviewReport());
  `);
  await run('checkReportAi()');
  run(String.raw`
    assert.equal(reportAi.availability,"ready");
    assert.equal(reportActionsEnabled(),true);
    const draft=reportState.text, reviewed=reportState.reviewed;
    const editor={value:draft,selectionStart:0,selectionEnd:0};
    assert.equal(makeReportJob("expand",editor,{...reportState,reviewed:""}).payload.source,"");
    const job=makeReportJob("expand",editor,reportState);
  `);
  await run('requestReportAi(job)');
  run(String.raw`
    assert.match($("dialog-body").innerHTML,/原文.*AI 建议（可编辑）.*应用并更新正文/s);
    assert.doesNotMatch($("dialog-body").innerHTML,/所有者口令/);
    assert.equal(reportState.text,draft);
    reportState.extras=[{id:"manual:test",text:"复核交付与验收数据",category:"presales"}];
    assert.equal(currentReportJob(job),true);
    assert.equal(job.payload.source,reviewed);
    confirmReport(reviewReport(),true);
    assert.equal(currentReportJob(job),false);
    assert.equal(reportState.text,draft);
    assert.match(reportState.reviewed,/复核交付与验收数据/);
  `);
});

test('AI 归类使用关联纪要，只采纳高置信的合法匹配并保护原有归属',async t=>{
  const received=[];
  const token='test-hearing-project-token-0123456789';
  const {client}=await start(t,{
    env:{NIUMA_HEARING_TOKEN:token,NIUMA_HEARING_CLEAR_PILOT:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      NIUMA_AI_API_KEY:'mock-key',NIUMA_AI_MODEL:'mock-project-model'},
    fetcher:async(_url,init)=>{
      received.push(JSON.parse(JSON.parse(init.body).messages[1].content));
      const {tasks}=received.at(-1);
      return Response.json({choices:[{message:{content:JSON.stringify({assignments:[
        {taskId:tasks[0].id,projectId:'demo',confidence:'high'},
        {taskId:tasks[1].id,projectId:'other',confidence:'medium'},
        {taskId:'invented',projectId:'demo',confidence:'high'}
      ]})}}]});
    }
  });
  const guest=client();
  const push=async(path,body)=>{
    const response=await guest.send('/api/collab/hearing/'+path,{method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status,201);
    return response.json();
  };
  const meeting=await push('records',{idempotencyKey:'meeting:ai-test',title:'例会',summary:'北辰迁移项目，需要核对上线检查单。',
    recordedAt:'2026-12-10T08:00:00+08:00'});
  const task=await push('tasks',{idempotencyKey:'task:ai-test',title:'核对上线检查单',recordId:meeting.id,confirmed:true});
  const inbox=await guest.api('hearing/inbox');
  assert.match(inbox.body.items[0].recordSummary,/北辰迁移/);
  const {run}=browser(guest);
  run(`
    document.createElement=()=>({}); $("toast").append=()=>{};
    const demo={id:"demo",name:"北辰迁移"}, other={id:"other",name:"备用项目"};
    data.projects=[demo,other];
    assert.equal(hearingAssignment({title:"核对上线检查单",recordSummary:"北辰迁移项目"}).projectId,"");
    assert.equal(hearingAssignment({title:"核对北辰迁移上线检查单"}).projectId,"demo");
    assert.equal(hearingAssignment({title:"核对备用项目材料",projectName:"北辰迁移"}).projectId,"");
    data.tasks=[
      {...defaultRow(),id:${JSON.stringify('hearing-'+task.id)},title:"核对上线检查单",list:"project"},
      {...defaultRow(),id:"unknown",title:"核对旧材料",list:"project"},
      {...defaultRow(),id:"assigned",title:"已有归属",projectId:"other",list:"project"}
    ];
    boardProject="";
    navigate("board");
  `);
  await run('classifyUnassignedTasks()');
  assert.match(received[0].meetings[0].summary,/北辰迁移/);
  assert.deepEqual(received[0].tasks.map(task=>task.title),['核对上线检查单','核对旧材料']);
  run(`
    assert.equal(data.tasks[0].projectId,"demo");
    assert.equal(data.tasks[1].projectId,"");
    assert.equal(data.tasks[2].projectId,"other");
    assert.match($("advanced-panel").innerHTML,/已归入项目 1 项.*1 项保留未分配/);
  `);
});

test('灵感分类增删改后记录可查，已保存复盘可用日期和项目名称回查',()=>{
  browser({}).run(`
    navigate("notes");
    manageNoteCategories();
    const submit=(id,elements)=>$(id).onsubmit({preventDefault(){},currentTarget:{elements}});
    submit("note-category-add",{categoryName:{value:"方案复用"}});
    const category=data.noteCategories.find(([id,name])=>name==="方案复用")[0];
    data.notes=[{id:"note-test",title:"准备演示",type:category,text:"",tags:"",url:"",updated:1}];
    editNoteCategory(category,false);
    submit("note-category-edit",{categoryName:{value:"交付模板"}});
    assert.match($("note-results").innerHTML,/交付模板.*准备演示/);
    editNoteCategory(category,true);
    submit("note-category-edit",{});
    assert.equal(data.notes[0].type,"uncategorized");
    assert.match($("note-results").innerHTML,/未分类.*准备演示/);
    const date=currentDay(), fields={day:{value:date},wins:{value:"验证通过"},issues:{value:""},next:{value:""}};
    data.tasks=[{...defaultRow(),title:"定版清单",date,done:true,completedDate:date}];
    navigate("review");
    submit("review-form",fields);
    assert.equal(data.reviews[0].snapshot.completed[0].title,"定版清单");
    data.tasks=[];
    reviewQuery="验证通过";
    renderReviewHistory();
    assert.match($("review-history-results").innerHTML,/每日复盘.*验证通过/);
    assert.match(reviewPanel(),/保存时快照.*定版清单/);
    data.projects=[{id:"north",name:"北辰项目"}];
    navigate("project:north");
    editProjectReview(data.projects[0]);
    submit("project-review-form",fields);
    assert.match($("advanced-panel").innerHTML,/项目复盘.*验证通过/);
    navigate("review");
    reviewQuery="北辰";
    renderReviewHistory();
    assert.match($("review-history-results").innerHTML,/北辰项目.*验证通过/);
    assert.doesNotMatch($("review-history-results").innerHTML,/每日复盘/);
    assert.equal(validNotes(data),true);
  `);
});

test('本机可保存报告模型并立即使用，重启后仍沿用且页面读不到 API Key',async t=>{
  const mocked=[];
  const env={NIUMA_HEARING_TOKEN:'local-model-test-token-0123456789012345',
    NIUMA_HEARING_CLEAR_PILOT:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'};
  const fetcher=async(url,request)=>{
    mocked.push({url:url.href,key:request.headers.Authorization,model:JSON.parse(request.body).model});
    return Response.json({choices:[{message:{content:'模拟的报告建议'}}]});
  };
  const {client,dir}=await start(t,{env,fetcher});
  const guest=client();
  const settings='reports/ai/settings';
  const key='synthetic-report-key';
  const input={baseUrl:'https://model.example.test/v1/',model:'report-one',apiKey:key};
  assert.deepEqual((await guest.api(settings)).body,{
    model:'',baseUrl:'https://api.openai.com/v1',hasKey:false,configured:false,readError:false
  });
  const invalidOrigin=await guest.send('/api/collab/'+settings,{method:'POST',headers:{
    origin:'https://other.example.test','Content-Type':'application/json'
  },body:JSON.stringify(input)});
  assert.equal(invalidOrigin.status,403);
  const saved=await guest.api(settings,input);
  assert.equal(saved.status,200);
  assert.deepEqual(saved.body,{
    model:'report-one',baseUrl:'https://model.example.test/v1',hasKey:true,configured:true,readError:false
  });
  assert.equal(statSync(join(dir,'report-ai.json')).mode&0o777,0o600);
  assert.equal((await guest.api(settings,{...input,baseUrl:'https://other.example.test/v1',apiKey:''})).status,400);
  assert.equal((await guest.api(settings,{...input,model:'report-two',apiKey:''})).status,200);
  assert.equal((await guest.api('reports/ai/status')).body.configured,true);
  const write={action:'expand',type:'day',start:'2026-12-07',end:'2026-12-07',text:'交付复核',source:'已核对结果'};
  assert.equal((await guest.api('reports/ai',write)).body.text,'模拟的报告建议');
  const restarted=await start(t,{dir,env,fetcher});
  const second=restarted.client();
  assert.equal((await second.api(settings)).body.model,'report-two');
  assert.equal((await second.api('reports/ai',write)).status,200);
  assert.deepEqual(mocked,Array(2).fill({url:'https://model.example.test/v1/chat/completions',key:'Bearer '+key,model:'report-two'}));
  const remote=await start(t);
  assert.equal((await remote.client().api(settings)).status,404);
});

test('报告唯一更新按钮只刷新所选周期，不重分类或改写手写稿',async()=>{
  const {run}=browser({});
  run(String.raw`
    const friday="2026-12-11";
    data.projects=[{id:"test-project",name:"春城迁移"}];
    data.tasks=[{...defaultRow(),id:"test-task",list:"project",projectId:"",title:"春城迁移：核对前置条件",
      hearingRecordId:"hearing-test",created:new Date("2026-12-10T12:00:00").getTime(),date:"2026-12-11"}];
    const wk=reportKey("week",friday);
    data.reportDrafts={[wk]:{phase:"write",text:"人工周报",reviewed:"原校对",edits:{},extras:[]},
      "day-2026-12-11":{phase:"write",text:"人工日报"}};
    data.reportSelection={type:"week",day:friday};
    navigate("reports");
    selectReportPeriod("week",friday);
    assert.doesNotMatch(reportsPanel(),/id="weekly-update"/);
    setReportPhase("review");
    assert.equal((reportsPanel().match(/id="weekly-update"/g)||[]).length,1);
    assert.match(reportsPanel(),/>更新素材</);
    assert.doesNotMatch(reportsPanel(),/AI 归类未分配任务/);
    assert.equal(isHearingReportTask(data.tasks[0]),true);
    saveWorkspace();
  `);
  await run('updateReportData()');
  run(String.raw`
    assert.equal(data.tasks[0].projectId,"");
    assert.equal(data.reportDrafts[wk].text,"人工周报");
    assert.equal(data.reportDrafts[wk].reviewed,"原校对");
    assert.match(data.reportDrafts[wk].autoBody,/核对前置条件/);
    assert.equal(data.reportDrafts["day-2026-12-11"].text,"人工日报");
    assert.match(reportsPanel(),/汇总已更新/);
    navigate("projects");
    assert.doesNotMatch($("advanced-panel").innerHTML,/id="weekly-update"|id="project-ai-classify"/);
  `);
});

test('周报主体保留未分配任务，只补充有依据的项目下一步和风险',()=>{
  browser({}).run(String.raw`
    const state={type:"week",day:"2026-12-11"};
    const base={category:"presales",source:"任务",merged:[]};
    const rows=[
      {...base,taskId:"1",text:"本周实际工作",projectId:""},
      {...base,taskId:"2",text:"安排下周联调",projectId:"a",project:"项目A",nextCandidate:true},
      {...base,taskId:"3",text:"待补接口文档",projectId:"a",project:"项目A",risk:"已逾期"},
      {...base,taskId:"4",text:"本周项目B进展",projectId:"b",project:"项目B"},
      {...base,text:"手工泛泛建议",projectId:"b",project:"项目B",risk:"风险"}
    ];
    const body=reportBody(state,rows);
    assert.match(body,/本周实际工作/);
    assert.match(body,/项目下一步与风险[\s\S]*项目A[\s\S]*下一步：安排下周联调[\s\S]*风险：待补接口文档/);
    assert.doesNotMatch(body.split("## 项目下一步与风险")[1],/项目B|手工泛泛建议/);
    assert.doesNotMatch(reportBody(state,[rows[0],rows[3]]),/项目下一步与风险/);
  `);
});

test('个人版附件无每日数量配额，保留单文件同步安全上限',async()=>{
  await browser({}).run('(async()=>{'+[
    'const form={};',
    'bindFiles(form,{attachments:[]});',
    'const chosen=$("editor-file-add");',
    'chosen.files=Array.from({length:205},(_,i)=>({name:"sample-"+i+".txt",size:3,type:"text/plain"}));',
    'chosen.onchange();',
    'assert.equal(attachmentEditor.get(form).added.length,205);',
    'assert.doesNotMatch(attachmentFields(),/每日|每天|199/);',
    'assert.match(attachmentFields(),/50 MB/);',
    'let count=0;',
    'dbOpening=Promise.resolve({transaction(stores,mode){',
    '  assert.equal(stores.join(","),"files");assert.equal(mode,"readwrite");',
    '  const tx={objectStore(name){assert.equal(name,"files");return {put(){count++;if(count===205)tx.oncomplete();}}}};',
    '  return tx;',
    '}});',
    'await writeFiles(attachmentEditor.get(form).added);',
    'assert.equal(count,205);'
  ].join('\n')+'})()');
});

test('个人设置可管理任务标签，新增之外不改其他任务和听记关联',()=>{
  browser({}).run([
    'const tagTarget={...defaultRow(),id:"tag-target",title:"测试任务",tags:"需跟进，客户",hearingRecordId:"source-1"};',
    'const otherTagTask={...defaultRow(),id:"tag-other",title:"另一项测试任务",tags:"已复查"};',
    'data.tasks=[tagTarget,otherTagTask];settings();',
    'assert.match($("dialog-body").innerHTML,/id="personal-task-tags"[^]*标签管理/);',
    'assert.match(taskTagFields(tagTarget),/选择或输入标签/);',
    'assert.doesNotMatch(taskTagFields(tagTarget),/<select/);',
    'const createdTags=changeTaskTag(data,"","售前");',
    'assert.equal(createdTags.tasks,data.tasks);',
    'assert.ok(taskTagInventory(createdTags).some(([key,count])=>key==="售前"&&count===0));',
    'const renamedTags=changeTaskTag(createdTags,"需跟进","等待确认");',
    'assert.equal(renamedTags.tasks[0].tags,"等待确认，客户");',
    'assert.equal(renamedTags.tasks[0].hearingRecordId,"source-1");',
    'assert.equal(renamedTags.tasks[1],otherTagTask);',
    'const removedTags=changeTaskTag(renamedTags,"客户","");',
    'assert.equal(removedTags.tasks[0].tags,"等待确认");',
    'assert.throws(()=>changeTaskTag(removedTags,"","不允许，分隔符"));',
    'assert.equal(validBackup(removedTags),true);'
  ].join('\n'));
});

test('历史移除的清单归入已归档入口，不自动删除，确认可恢复；空归档清单无需选转移位置',()=>{
  browser({}).run([
    'data.lists.find(l=>l.id==="project").deletedAt=1;',
    'data.lists.find(l=>l.id==="poc").archivedAt=2;',
    'data.tasks=[];saveWorkspace();openListManagement("archived");',
    'assert.match(listManagement(),/历史移除/);',
    'assert.doesNotMatch(listManagement(),/data-list-tab="trash"/);',
    'changeListState(listFor("project"),"restore");',
    'assert.equal(listState(listFor("project")),"active");',
    'openListManagement("archived");transferListTasks(listFor("poc"),true);',
    'assert.doesNotMatch($("dialog-body").innerHTML,/name="destination"/);',
    'assert.ok(listFor("poc"));',
    '$("list-transfer-form").onsubmit({preventDefault(){},currentTarget:{elements:{}}});',
    'assert.equal(listFor("poc"),undefined);'
  ].join('\n'));
});

test('已完成按项目和清单分组，按完成日期筛周/月并保留归档结果',()=>{
  browser({}).run([
    'data.projects=[{id:"p1",name:"甲项目"},{id:"p2",name:"乙项目"}];',
    'listFor("poc").archivedAt=1;listFor("knowledge").deletedAt=1;',
    'const make=(id,projectId,list,completedDate,done=true)=>({...defaultRow(),id,title:"测试"+id,projectId,list,completedDate,done});',
    'data.tasks=[make("a","p1","project","2026-12-28"),make("b","p1","poc","2027-01-02"),make("c","p2","project","2026-12-27"),make("d","","",""),make("e","p2","knowledge","2027-01-02"),make("f","p2","project","2027-01-02",false)];',
    'const every=completedSummary(data.tasks,"project","all","2027-01-03");',
    'assert.equal(every.rows.length,4);assert.equal(every.groups.find(g=>g.id==="p1").rows.length,2);',
    'assert.ok(every.groups.some(g=>g.name==="未分配项目"));',
    'const weekly=completedSummary(data.tasks,"list","week","2027-01-03");',
    'assert.deepEqual([...weekly.rows.map(t=>t.id)],["b","a"]);',
    'assert.equal(weekly.groups.find(g=>g.id==="poc").rows.length,1);',
    'assert.deepEqual([...completedSummary(data.tasks,"list","month","2027-01-03").rows.map(t=>t.id)],["b"]);',
    'navigate("done");assert.match($("tasks").innerHTML,/项目分布|完成明细/);',
    'assert.match($("tasks").innerHTML,/<div class="completed-mode-cards" role="group"/);',
    'assert.match($("tasks").innerHTML,/id="completed-mode-project"[^>]*aria-pressed="true"/);',
    'assert.match($("tasks").innerHTML,/未记录完成日期/);',
    'assert.doesNotMatch($("tasks").innerHTML,/测试e|测试f/);',
    'Object.assign(completedState,{mode:"list",group:"poc"});renderCompleted();',
    'assert.match($("tasks").innerHTML,/清单分布/);',
    'assert.match($("tasks").innerHTML,/测试b/);assert.doesNotMatch($("tasks").innerHTML,/测试a/);'
  ].join('\n'));
});

test('标签选择按最后输入词查找，旧标签和新建选项共用一个控件',()=>{
  browser({}).run([
    'const names=["已确认","售前","售后"];',
    'const filtered=taskTagSuggestions("已确认，售",names);',
    'assert.deepEqual([...filtered.used],["已确认"]);',
    'assert.deepEqual(filtered.rows.map(row=>row.name+":"+row.create).join("|"),"售前:false|售后:false|售:true");',
    'assert.equal(taskTagSuggestions("售前",names).rows.filter(row=>row.create).length,0);',
    'const browse=taskTagSuggestions("已确认",names,true);',
    'assert.deepEqual([...browse.used],["已确认"]);',
    'assert.equal(browse.rows.map(row=>row.name).join("|"),"售前|售后");'
  ].join('\n'));
});

test('个人微信扫码、验证码、单聊收件和直接建任务，重放不重复写入',async t=>{
  const requests=[];
  const example={message_type:1,from_user_id:'owner',to_user_id:'mybot',create_time_ms:Date.parse('2026-12-11T03:00Z'),
    item_list:[{type:1,text_item:{text:'#待办 明天下午3点提醒我确认川航方案'}}]};
  const messages=[
    {...example,message_id:'a',from_user_id:'not-owner'},{...example,message_id:'b',group_id:'group'},
    {...example,message_id:'c',message_type:2},{...example,message_id:'d',to_user_id:'otherbot'},
    {...example,message_id:'e'},{...example,message_id:'e'},
    {...example,message_id:'f',item_list:[{type:1,text_item:{text:'会议资料需要更新'}}]},
    {...example,message_id:'g',item_list:[{type:3,voice_item:{text:'新增转写记录'}}]},
    {...example,message_id:'h',item_list:[{type:1,text_item:{text:'明天提交川航方案'}}]},
    {...example,message_id:'i',item_list:[{type:1,text_item:{text:'川航交流'}}]},
    {...example,message_id:'j',item_list:[{type:1,text_item:{text:'测试一下'}}]},
    {...example,message_id:'k',item_list:[{type:1,text_item:{text:'下周提交川航方案'}}]},
    {...example,message_id:'l',item_list:[{type:1,text_item:{text:'整理交付材料'}}]}
  ];
  let step=0;
  const {client,dir}=await start(t,{fetcher:async(url,options)=>{
    requests.push({url,options});
    if(url.endsWith('get_bot_qrcode?bot_type=3')) return Response.json({qrcode:'qr-id',qrcode_img_content:'https://example.com/test'});
    if(url.includes('/get_qrcode_status')) {
      if(step++===0) return Response.json({status:'scaned_but_redirect',redirect_host:'region.weixin.qq.com'});
      if(step===2) return Response.json({status:'confirmed_but_need_verifycode'});
      return Response.json({status:'confirmed',bot_token:'private-test-token',ilink_bot_id:'mybot',ilink_user_id:'owner',
        baseurl:'https://region.weixin.qq.com/'});
    }
    return Response.json({ret:0,msgs:messages,get_updates_buf:'cursor-a'});
  }});
  const owner=client();
  assert.equal((await owner.api('im/weixin/bind',{})).status,401);
  await owner.api('owner/login',{key:ownerKey});
  const bind=await owner.api('im/weixin/bind',{});
  assert.match(bind.body.image,/^data:image\/svg\+xml;base64,/);
  const {id}=bind.body;
  assert.equal((await owner.api('im/weixin/poll',{id})).body.status,'scanned');
  assert.equal((await owner.api('im/weixin/poll',{id})).body.status,'pin');
  const result=await owner.api('im/weixin/poll',{id,pin:'1234'});
  assert.deepEqual(result.body,{status:'confirmed'});
  const inbox=(await owner.api('im/inbox?group=inbox')).body;
  assert.equal(inbox.weixin.state,'connected');
  assert.deepEqual(inbox.counts,{inbox:4,tasks:4,archive:0});
  const tasks=(await owner.api('im/inbox?group=tasks&source=weixin')).body.items;
  assert.ok(tasks.every(row=>row.automatic));
  const dated=tasks.find(row=>row.text==='明天提交川航方案');
  assert.equal(dated.draft.title,'提交川航方案');
  assert.equal(dated.draft.date,'2026-12-12');
  assert.equal(tasks.find(row=>row.text==='整理交付材料').draft.date,'');
  assert.equal(tasks.find(row=>row.text==='下周提交川航方案').draft.date,'2026-12-20');
  assert.deepEqual((await owner.api('im/auto-create',{enabled:false})).body,{autoCreate:false});
  assert.equal((await owner.api('im/inbox?group=inbox')).body.autoCreate,false);
  assert.equal(inbox.items[0].source,'weixin');
  assert.doesNotMatch(JSON.stringify(inbox),/private-test-token|cursor-a|qr-id/);
  assert.match(requests[3].url,/^https:\/\/region\.weixin\.qq\.com\/.*verify_code=1234/);
  assert.equal(requests[4].options.headers.Authorization,'Bearer private-test-token');
  assert.equal(JSON.parse(readFileSync(join(dir,'collab.json'))).weixin.cursor,'cursor-a');
  const app=browser(owner);
  app.run('data.projects=[{id:"airline",name:"四川航空",status:"active"}]');
  await owner.api('im/device',{device:app.run('imDevice()')});
  assert.equal(await app.run('importImInbox()'),4);
  assert.equal(await app.run('importImInbox()'),0);
  const task=app.run('data.tasks.find(task=>task.imSource==="weixin")');
  assert.equal(task.title,'确认川航方案');
  assert.equal(task.reminders[0].at,'2026-12-12T15:00');
  assert.equal(task.projectId,'airline');
  assert.match(task.notes,/微信机器人原文/);
  assert.equal((await owner.api('im/weixin/disconnect',{})).body.state,'unbound');
  assert.equal(JSON.parse(readFileSync(join(dir,'collab.json'))).weixin,undefined);
  assert.equal((await owner.api('im/inbox?group=inbox')).body.items.length,4);
});

test('今日聚焦逾期、今日安排与今日完成；长列表按组限量，来源定位仍能展开',()=>{
  browser({}).run(`
    data.tasks=Array.from({length:34},(_,i)=>({...defaultRow(),id:"focus-"+i,title:"今日样例 "+i,date:today,created:i}));
    data.tasks.push({...defaultRow(),title:"上周逾期",date:shifted(-3)});
    data.tasks.push({...defaultRow(),title:"今日结项",done:true,completedDate:today});
    data.tasks.push({...defaultRow(),title:"过去已完成",done:true,completedDate:shifted(-1)});
    navigate("today");
    assert.match($("metrics").innerHTML,/今日安排/);
    assert.match($("metrics").innerHTML,/待补逾期/);
    assert.match($("metrics").innerHTML,/今日完成/);
    assert.ok($("tasks").innerHTML.includes("已显示 12 / 34 项"));
    assert.doesNotMatch($("tasks").innerHTML,/data-task="focus-0"/);
    revealTaskInList("focus-0");
    assert.match($("tasks").innerHTML,/data-task="focus-0"/);
    filter="overdue"; render();
    assert.match($("tasks").innerHTML,/上周逾期/);
    assert.doesNotMatch($("tasks").innerHTML,/今日样例/);
    filter="completed"; render();
    assert.match($("tasks").innerHTML,/今日结项/);
    assert.doesNotMatch($("tasks").innerHTML,/过去已完成/);
    navigate("all");
    assert.doesNotMatch($("task-actions").innerHTML,/今日安排|待补逾期/);
  `);
});

test('归档消息可永久删除，未归档与任务受保护，重投不恢复正文',async t=>{
  const {client}=await start(t);
  const owner=client();
  const guest=client();
  await owner.api('owner/login',{key:ownerKey});
  const capture={text:'这是一条只用于删除验收的消息',clientId:'archive-delete-fixture'};
  const {id}=(await owner.api('im/paste',capture)).body;
  assert.equal((await owner.api('im/delete',{id})).status,409);
  assert.equal((await owner.api('im/archive',{id})).status,200);
  assert.equal((await guest.api('im/delete',{id})).status,401);
  assert.equal((await owner.api('im/inbox?group=archive')).body.canDeleteArchive,true);
  assert.equal((await owner.api('im/delete',{id})).status,200);
  assert.equal((await owner.api('im/delete',{id})).status,200);
  assert.equal((await owner.api('im/restore',{id})).status,404);
  assert.deepEqual((await owner.api('im/paste',capture)).body,{deleted:true});
  assert.equal((await owner.api('im/inbox?group=archive')).body.total,0);
  const other=(await owner.api('im/paste',{text:'另一条已转任务的消息',clientId:'archive-delete-other'})).body;
  assert.equal((await owner.api('im/confirm',{id:other.id,title:'要保留的待办'})).status,200);
  assert.equal((await owner.api('im/delete',{id:other.id})).status,409);
  assert.equal((await owner.api('im/inbox?group=tasks')).body.total,1);
});

test('微信可识别日期在前、客户名先于动作的清楚安排，含糊和取消不误建',async t=>{
  const {createImIntake}=await import('../im-intake.mjs');
  const state={weixin:{bot:'fixture-bot',user:'fixture-owner'}};
  const intake=createImIntake({store:{read:()=>state,write:fn=>fn(state)},env:{},fetcher:()=>{throw Error('no external requests')}});
  const messages=['明天某某航空交流云平台','明天与某某公司沟通验收方案','明天某某航空取消交流云平台','明天某某航空','如果明天某某航空交流云平台','明天某某航空交流云平台吗？'];
  intake.receiveWeixin(state,messages.map((text,i)=>({message_type:1,from_user_id:'fixture-owner',to_user_id:'fixture-bot',
    message_id:'dated-customer-'+i,create_time_ms:Date.parse('2026-12-12T11:34:00+08:00'),item_list:[{type:1,text_item:{text}}]})));
  assert.deepEqual(intake.list(true).map(row=>[row.draft.title,row.draft.date,row.draft.time,row.draft.remindAt]),
    [['某某航空交流云平台','2026-12-13','',''],['与某某公司沟通验收方案','2026-12-13','','']]);
  assert.equal(intake.inbox('inbox',1).total,4);
});

test('消息搜索和听记共享关键词规则，返回带来源的命中片段与非空月份',async()=>{
  const {createImIntake}=await import('../im-intake.mjs');
  const state={imIntake:[
    {id:'a',key:'message-a',status:'review',source:'weixin',created:'2026-11-30T17:02:00Z',text:'前言。复核 ＧＰＵ 资源与网络策略。',draft:{title:'川航测试'}},
    {id:'b',key:'message-b',status:'review',source:'dingtalk',created:'2026-10-23T02:00:00Z',text:'GPU 资源',draft:{title:'日常任务'}},
    {id:'c',key:'message-c',status:'archived',source:'weixin',created:'2026-09-20T02:00:00Z',text:'GPU 资源',draft:{title:'川航测试'}}
  ]};
  const intake=createImIntake({store:{read:()=>state},env:{},fetcher:()=>{throw Error('no external calls')}});
  const {months,items,total}=intake.inbox('inbox',1,{source:'weixin',search:'gpu、川航',month:'2026-12'});
  assert.equal(total,1);
  assert.deepEqual(months,['2026-12']);
  assert.equal(items[0].id,'a');
  assert.match(items[0].match.text,/GPU 资源/);
  assert.equal(items[0].match.label,'消息原文');
  assert.equal(items[0].key,undefined);
  assert.deepEqual(intake.inbox('inbox',1).months,['2026-12','2026-10']);
  assert.equal(intake.inbox('archive',1,{month:'2026-12'}).total,0);
  assert.throws(()=>intake.inbox('inbox',1,{month:'2026-13'}),{status:400});
});

test('收件箱保留待确认分类，区分已识别待同步和实际自动创建',()=>{
  browser({}).run(`
    Object.assign(imInbox,{counts:{inbox:0,tasks:1,archive:0},autoCreate:true,group:"tasks",items:[{
      id:"pending-im",text:"测试消息",draft:{title:"测试待办"},created:new Date().toISOString(),status:"ready",source:"weixin",automatic:true
    }]});
    const panel=imInboxPanel();
    assert.match(panel,/待确认/);
    assert.match(panel,/明确的待办自动转任务/);
    assert.match(panel,/已归档/);
    assert.match(panel,/待同步/);
    assert.doesNotMatch(panel,/微信机器人 · 自动创建/);
    imInbox.autoCreate=false;
    assert.match(imInboxPanel(),/自动建任务已关闭/);
  `);
});

test('消息详情按任务存在与同步状态提供直达或查找入口',()=>{
  browser({}).run(`
    const row={id:"jump",source:"weixin",draft:{title:"原消息任务"},created:new Date().toISOString(),text:"示例",automatic:true};
    data.tasks=[{...defaultRow(),id:"im-jump",title:"保存的任务名"}];
    assert.match(imDetail({...row,status:"imported"}),/跳转到任务/);
    assert.match(imDetail({...row,status:"imported"}),/收集箱/);
    data.tasks=[];
    assert.match(imDetail({...row,status:"imported"}),/按标题查找任务/);
    imInbox.canImport=true;
    imInbox.canRecoverTasks=true;
    assert.match(imDetail({...row,status:"imported"}),/补建任务/);
    data.imDeletedTaskIds=["jump"];
    assert.doesNotMatch(imDetail({...row,status:"imported"}),/补建任务/);
    assert.match(imDetail({...row,status:"imported"}),/任务已删除/);
    data.imDeletedTaskIds=[];
    const saved={...data,tasks:[{...defaultRow(),id:"im-jump",title:"其他标签页同步的任务"}]};
    localStorage.setItem(key,JSON.stringify(saved));
    assert.equal(refreshImWorkspace(),true);
    assert.match(imDetail({...row,status:"imported"}),/跳转到任务/);
    data.tasks=[];
    assert.match(imDetail({...row,status:"ready"}),/同步并定位/);
    imInbox.canImport=false;
    assert.match(imDetail({...row,status:"ready"}),/查看接收设置/);
  `);
});

test('可独立归档已转任务的消息，恢复仍已转，永久删除不重新排队',async t=>{
  const {client}=await start(t);
  const owner=client();
  await owner.api('owner/login',{key:ownerKey});
  const body={text:'模拟已导入任务的消息',clientId:'archive-imported-fixture'};
  const {id}=(await owner.api('im/paste',body)).body;
  await owner.api('im/confirm',{id,title:'示例任务'});
  const device='fixture-browser-archive';
  await owner.api('im/device',{device});
  assert.equal((await owner.api('im/ack',{id,device})).body.status,'imported');
  assert.equal((await owner.api('im/inbox?group=tasks')).body.canArchiveImported,true);
  const archived=await owner.api('im/archive',{id});
  assert.equal(archived.body.archivedFrom,'imported');
  assert.equal((await owner.api('im/inbox?group=tasks')).body.total,0);
  assert.equal((await owner.api('im/task-source?id='+id+'&device='+device)).status,409);
  assert.equal((await owner.api('im/restore',{id})).body.status,'imported');
  assert.equal((await owner.api('im/inbox?pending=1&device='+device)).body.items.length,0);
  assert.equal((await owner.api('im/archive',{id})).body.status,'archived');
  assert.equal((await owner.api('im/delete',{id})).status,200);
  assert.deepEqual((await owner.api('im/paste',body)).body,{deleted:true});
});

test('消息 AI 只读单条原文，复用配置，时间必须有原文依据，不创建任务',async t=>{
  const sent=[];
  const {client}=await start(t,{env:{NIUMA_AI_MODEL:'test-model',NIUMA_AI_API_KEY:'dummy-fixture-key'},
    fetcher:async(_url,options)=>{
      sent.push(JSON.parse(options.body));
      return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({action:'开会',dayEvidence:'明天',timeEvidence:'09:00',period:'早上'})}}]}));
    }});
  const owner=client();
  await owner.api('owner/login',{key:ownerKey});
  const {id}=(await owner.api('im/paste',{text:'明天早上记得开会',clientId:'ai-extract-msg-fixture'})).body;
  assert.equal((await owner.api('im/inbox?group=inbox')).body.imAiConfigured,true);
  const result=await owner.api('im/ai-prepare',{id});
  assert.equal(result.status,200);
  assert.equal(result.body.draft.title,'开会');
  assert.match(result.body.draft.date,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(result.body.draft.period,'早上');
  assert.equal(result.body.draft.time,'');
  assert.equal(result.body.draft.remindAt,'');
  assert.equal(sent.length,1);
  assert.equal(sent[0].model,'test-model');
  const modelInput=JSON.parse(sent[0].messages[1].content);
  assert.deepEqual(Object.keys(modelInput),['text','receivedAt','timeZone']);
  assert.equal(modelInput.text,'明天早上记得开会');
  assert.equal((await owner.api('im/inbox?group=inbox')).body.total,1);
  assert.equal((await owner.api('im/inbox?group=tasks')).body.total,0);
  assert.equal((await client().api('im/ai-prepare',{id})).status,401);
  await owner.api('im/archive',{id});
  assert.equal((await owner.api('im/ai-prepare',{id})).status,409);
  assert.equal(sent.length,1);
});

test('完成的消息任务自动归档，重开回任务记录，手工归档不被改动',async t=>{
  const {client}=await start(t);
  const owner=client();
  await owner.api('owner/login',{key:ownerKey});
  const device='device-fixture-completed';
  await owner.api('im/device',{device});
  const add=async tag=>{
    const {id}=(await owner.api('im/paste',{text:'示例 '+tag,clientId:'complete-test-'+tag})).body;
    await owner.api('im/confirm',{id,title:'验收 '+tag});
    await owner.api('im/ack',{id,device});
    return id;
  };
  const linked=await add('linked'), manual=await add('manual');
  await owner.api('im/archive',{id:manual});
  const sync=(id,done)=>owner.api('im/task-states',{device,items:[{id,done}]});
  assert.equal((await owner.api('im/task-states',{device:'another-device-test',items:[{id:linked,done:true}]})).status,403);
  assert.deepEqual((await sync(linked,true)).body,{changed:1});
  assert.deepEqual((await sync(linked,true)).body,{changed:0});
  const archive=(await owner.api('im/inbox?group=archive')).body;
  assert.equal(archive.items.find(row=>row.id===linked).archiveReason,'task-completed');
  assert.equal((await owner.api('im/restore',{id:linked})).status,409);
  assert.deepEqual((await sync(manual,false)).body,{changed:0});
  assert.deepEqual((await sync(linked,false)).body,{changed:1});
  assert.equal((await owner.api('im/inbox?group=tasks')).body.items[0].id,linked);
  assert.equal((await owner.api('im/inbox?pending=1&device='+device)).body.items.length,0);
});

test('四项 AI 功能各自选模型，留空回退默认，旧客户端保存不抹专用模型',async t=>{
  const requests=[];
  const env={NIUMA_HEARING_TOKEN:'model-routing-test-token-01234567890123456',
    NIUMA_HEARING_CLEAR_PILOT:'cccccccc-cccc-cccc-cccc-cccccccccccc'};
  const fetcher=async(url,request)=>{
    const body=JSON.parse(request.body);
    requests.push(body.model);
    const text=body.model==='im-light'?JSON.stringify({action:'开会'}):
      body.model==='route-fast'?JSON.stringify({assignments:[]}):'测试写作';
    return Response.json({choices:[{message:{content:text}}]});
  };
  const {client,dir}=await start(t,{env,fetcher});
  const owner=client();
  const path='reports/ai/settings',defaults={baseUrl:'https://model.example.test/v1',model:'system-default',apiKey:'test-key'};
  const modules={im:'im-light',project:'route-fast',daily:'',weekly:'write-strong'};
  const saved=await owner.api(path,{...defaults,models:modules});
  assert.equal(saved.status,200);
  assert.deepEqual(saved.body.models,{im:'im-light',project:'route-fast',weekly:'write-strong'});
  assert.equal(saved.body.apiKey,undefined);
  assert.equal((await owner.api(path,{...defaults,apiKey:'',models:{unknown:'wrong'}})).status,400);
  assert.equal((await owner.api(path,{...defaults,apiKey:''})).body.models.im,'im-light');
  const {id}=(await owner.api('im/paste',{text:'测试开会',clientId:'routing-example-msg'})).body;
  assert.equal((await owner.api('im/ai-prepare',{id})).body.draft.title,'开会');
  assert.equal((await owner.api('projects/ai-classify',{projects:[{id:'p',name:'项目'}],tasks:[{id:'t',title:'任务'}]})).status,200);
  const doc={action:'polish',type:'day',start:'2026-12-12',end:'2026-12-12',text:'日报',source:''};
  assert.equal((await owner.api('reports/ai',doc)).status,200);
  assert.equal((await owner.api('reports/ai',{...doc,type:'week',start:'2026-12-07',end:'2026-12-13'})).status,200);
  assert.deepEqual(requests,['im-light','route-fast','system-default','write-strong']);
  const restarted=await start(t,{dir,env,fetcher});
  const next=restarted.client();
  assert.equal((await next.api(path)).body.models.weekly,'write-strong');
  await next.api(path,{...defaults,apiKey:'',models:{...modules,weekly:''}});
  assert.equal((await next.api('reports/ai',{...doc,type:'week',start:'2026-12-07',end:'2026-12-13'})).status,200);
  assert.equal(requests.at(-1),'system-default');
});

test('自动建任务规则优先，AI 只补判新消息，无重复、无编造钟点',async()=>{
  const {createImIntake}=await import('../im-intake.mjs');
  const state={weixin:{bot:'fixture-bot',user:'fixture-owner'}};
  const sent=[],store={read:()=>state,write:fn=>fn(state)};
  const intake=createImIntake({store,env:{},autoAiByDefault:true,aiService:()=>({ai:true,
    async imTaskAssist({text,automatic}){
      assert.equal(automatic,true);
      sent.push(text);
      return {intent:text.includes('还没定')?'review':'task',confidence:'high',
        action:'碰一下云平台方案',dayEvidence:'明天',timeEvidence:'09:00',period:'早上'};
    }})});
  const make=(id,text)=>({message_type:1,from_user_id:'fixture-owner',to_user_id:'fixture-bot',message_id:id,
    create_time_ms:Date.parse('2026-12-12T12:00:00+08:00'),item_list:[{type:1,text_item:{text}}]});
  const simple=make('rules','明天早上记得开会');
  const indirect=make('model','明天早上我们得找个时间碰一下云平台方案');
  intake.receiveWeixin(state,[simple,indirect,make('greeting','收到，谢谢'),make('unclear','明天想碰一下云平台方案，还没定')]);
  intake.receiveWeixin(state,[indirect]);
  await new Promise(setImmediate);
  assert.deepEqual(sent,['明天早上我们得找个时间碰一下云平台方案','明天想碰一下云平台方案，还没定']);
  const ready=intake.list(true);
  assert.equal(ready.length,2);
  assert.equal(ready[0].draft.title,'开会');
  assert.equal(ready[0].draft.date,'2026-12-13');
  assert.equal(ready[0].draft.period,'早上');
  assert.equal(ready[0].draft.remindAt,'');
  assert.equal(ready[1].automaticMethod,'ai');
  assert.equal(ready[1].draft.title,'碰一下云平台方案');
  assert.equal(ready[1].draft.time,'');
  assert.equal(ready[1].draft.date,'2026-12-13');
  assert.equal(ready[1].draft.remindAt,'');
  state.imAutoAi=false;
  intake.receiveWeixin(state,[make('disabled','明天我们得再碰一下云平台方案')]);
  await new Promise(setImmediate);
  assert.equal(sent.length,2);
  assert.equal(intake.inbox('inbox',1).total,3);
});

test('待确认不再展示手动 AI 提取，保留表单和归档入口',()=>{
  browser({}).run(`
    imInbox.aiConfigured=true;
    const row={id:"manual-removed",draft:{title:"测试消息",date:"",time:"",remindAt:""}};
    for(const autoAi of [true,false]){
      imInbox.autoAi=autoAi;
      const html=imConversion(row);
      assert.doesNotMatch(html,/AI 提取待办|手动补提取|im-ai-prepare/);
      assert.match(html,/name="title"/);
      assert.match(html,/转成任务/);
      assert.match(html,/im-archive/);
    }
  `);
});

test('微信只能发送到扫码绑定本人，校验会话来源，发送结果不确定时不重发',async t=>{
  const sent=[];
  const {client,dir}=await start(t,{fetcher:async(url,options)=>{
    if(url.includes('get_bot_qrcode')) return Response.json({qrcode:'qr',qrcode_img_content:'https://example.com/test'});
    if(url.includes('get_qrcode_status')) return Response.json({status:'confirmed',bot_token:'bot-private',
      ilink_bot_id:'bound-bot',ilink_user_id:'bound-owner'});
    if(url.endsWith('/sendmessage')) {
      const {msg}=JSON.parse(options.body);
      sent.push(msg);
      assert.equal(options.headers.Authorization,'Bearer bot-private');
      assert.equal(options.redirect,'error');
      if(msg.item_list[0].text_item.text==='模拟超时') throw Error('network interrupted');
      return Response.json({ret:0});
    }
    const tokenFixture={message_type:1,from_user_id:'bound-owner',to_user_id:'bound-bot',
      context_token:'private-owner-context',message_id:1,create_time_ms:1000};
    return Response.json({ret:0,msgs:[tokenFixture,
      {...tokenFixture,context_token:'unauthorized-group',group_id:'no-group',create_time_ms:2000},
      {...tokenFixture,context_token:'unauthorized-sender',from_user_id:'different-owner',create_time_ms:3000},
      {...tokenFixture,context_token:'unauthorized-bot',to_user_id:'different-bot',create_time_ms:4000},
      {...tokenFixture,context_token:'old-stale-context',create_time_ms:500}]});
  }});
  const owner=client(), url='im/weixin/send';
  const testMessage={id:'fixture-send-11111111',test:true};
  assert.equal((await owner.api(url,testMessage)).status,401);
  await owner.api('owner/login',{key:ownerKey});
  assert.equal((await owner.api(url,testMessage)).status,409);
  const {body:{id:bindingId}}=await owner.api('im/weixin/bind',{});
  await owner.api('im/weixin/poll',{id:bindingId});
  const status=(await owner.api('im/weixin/outbound')).body;
  assert.equal(status.outbound,'ready');
  assert.doesNotMatch(JSON.stringify(status),/private|bound-owner/);
  assert.equal((await owner.api(url,{...testMessage,to:'someone-else'})).status,400);
  assert.deepEqual((await owner.api(url,testMessage)).body,{status:'accepted'});
  assert.deepEqual((await owner.api(url,testMessage)).body,{status:'accepted'});
  assert.equal((await owner.api(url,{id:testMessage.id,text:'篡改'})).status,409);
  assert.equal(sent.length,1);
  assert.equal(sent[0].to_user_id,'bound-owner');
  assert.equal(sent[0].context_token,'private-owner-context');
  assert.equal(sent[0].client_id,testMessage.id);
  assert.match(sent[0].item_list[0].text_item.text,/微信发送测试/);
  const unknown={id:'fixture-send-22222222',text:'模拟超时'};
  assert.equal((await owner.api(url,unknown)).body.status,'unknown');
  assert.equal((await owner.api(url,unknown)).body.status,'unknown');
  assert.equal(sent.length,2);
  assert.doesNotMatch(JSON.stringify(JSON.parse(readFileSync(join(dir,'collab.json'))).weixinSends),/模拟超时|发送测试|private-owner-context/);
  await owner.api('im/weixin/disconnect',{});
  assert.equal((await owner.api(url,{id:'fixture-send-33333333',text:'断开后不发送'})).status,409);
  assert.equal(sent.length,2);
});

test('显式删除来源任务后自动归档，撤销后恢复，单纯找不到任务不归档',async t=>{
  const {client}=await start(t);
  const owner=client();
  await owner.api('owner/login',{key:ownerKey});
  const app=browser(owner), device=app.run('imDevice()');
  await owner.api('im/device',{device});
  for(const [name,clientId] of [['联动测试','fixture-delete-test'],['另一个来源任务','fixture-other-test']]) {
    const {body:{id}}=await owner.api('im/paste',{text:name,clientId});
    await owner.api('im/confirm',{id,title:name});
  }
  await app.run('importImInbox()');
  const row=(await owner.api('im/inbox?group=tasks')).body.items.find(r=>r.text==='联动测试');
  const other=(await owner.api('im/inbox?group=tasks')).body.items.find(r=>r.text==='另一个来源任务');
  await app.run(`
    globalThis.originalImTask=data.tasks.find(task=>task.id==="im-`+row.id+`");
    data.tasks=data.tasks.filter(task=>task.id!=="im-`+row.id+`"&&task.id!=="im-`+other.id+`");
    setImTaskDeleted(originalImTask,true);
    saveWorkspace();
    syncImCompletion(imDevice());
  `);
  const archive=(await owner.api('im/inbox?group=archive')).body.items;
  assert.equal(archive.length,1);
  assert.equal(archive[0].id,row.id);
  assert.equal(archive[0].archiveReason,'task-deleted');
  assert.equal((await owner.api('im/restore',{id:row.id})).status,409);
  assert.equal((await owner.api('im/inbox?group=tasks')).body.items[0].id,other.id);
  assert.equal(await app.run('importImInbox()'),0);
  await app.run('data.tasks.push(originalImTask);setImTaskDeleted(originalImTask,false);saveWorkspace();syncImCompletion(imDevice());');
  assert.equal((await owner.api('im/inbox?group=archive')).body.items.length,0);
  assert.equal((await owner.api('im/inbox?group=tasks')).body.items.find(x=>x.id===row.id).status,'imported');
  assert.equal(await app.run('data.imDeletedTaskIds.length'),0);
});

test('收件箱任务在前、待确认高亮，已转任务优先显示截止日期和跳转入口',()=>{
  browser({}).run(`
    assert.equal(imInbox.group,"tasks");
    imInbox.counts={tasks:1,inbox:2,archive:0};
    imInbox.weixin={outbound:"ready"};
    const row={id:"example",status:"ready",source:"weixin",created:"2026-12-12T04:00:00Z",text:"今天签字",
      draft:{title:"提交方案",date:"2026-12-12",time:"17:00"}};
    imInbox.items=[row];
    const html=imInboxPanel();
    assert.match(html,/data-im-group="tasks"[^]*data-im-group="inbox"[^]*data-attention="true"[^]*data-im-group="archive"/);
    assert.match(html,/id="im-weixin-compose"/);
    assert.doesNotMatch(html,/id="im-(?:paste|settings)"/);
    assert.ok(html.indexOf("截止 2026/12/12 17:00")>html.indexOf("提交方案")&&html.indexOf("截止 2026/12/12 17:00")<html.indexOf('<details class="im-task-source"'));
    assert.doesNotMatch(imDetail({...row,status:"review"}),/<details/);
  `);
});

test('个人待办不混进日报和周报，未分配的真实工作保留',()=>{
  browser({}).run(`
    const day=currentDay();
    data.lists.push({id:"family",name:"家庭日程",color:colors[0]});
    data.tasks=[
      {...defaultRow(),id:"home",list:"",title:"周末安排家宴",date:day},
      {...defaultRow(),id:"family",list:"family",title:"预约体检",date:day},
      {...defaultRow(),id:"work",list:"",title:"整理云平台交付检查单",date:day}
    ];
    for(const type of ["day","week"]){
      const rows=reportRows(reportDraftFor(type,day));
      assert.ok(rows.some(item=>item.taskId==="work"));
      assert.ok(!rows.some(item=>item.taskId==="home"||item.taskId==="family"));
    }
    assert.deepEqual(hearingTaskStart(Date.parse("2026-12-12T17:25:00Z")),{startDate:"2026-12-13",startTime:"01:25"});
    setImNavCount(0,3);
    assert.equal(advanced.imNavCount(),undefined);
    setImNavCount(2,4);
    assert.equal(advanced.imNavCount(),2);
  `);
});

test('微信周报快照沿用当前周汇总，保留周报手写正文与已校对日报补充',()=>{
  browser({}).run(`
    const day="2026-12-13";
    data.projects=[{id:"site-1",name:"演示交付项目"}];
    data.tasks=[
      {...defaultRow(),id:"delivery",projectId:"site-1",title:"核对云平台交付检查单",date:"2026-12-10",created:0},
      {...defaultRow(),id:"home",title:"周末安排家宴",date:"2026-12-12",created:0}
    ];
    data.reportDrafts={
      "week-2026-12-07":{text:"客户已确认交付范围",edits:{}},
      "day-2026-12-11":{reviewedExtras:[{id:"d1",text:"补充演示记录",category:"knowledge"}]}
    };
    const snap=wechatReportSnapshot("week",day);
    assert.equal(snap.end,day);
    assert.deepEqual([...snap.projectNames],["演示交付项目"]);
    assert.equal(snap.text,"客户已确认交付范围");
    assert.match(snap.source,/核对云平台交付检查单/);
    assert.match(snap.source,/补充演示记录/);
    assert.doesNotMatch(snap.source,/家宴/);
    assert.equal(data.reportDrafts["week-2026-12-07"].text,"客户已确认交付范围");
    const updated={...data,tasks:[...data.tasks,{...defaultRow(),id:"im-message",imSource:"weixin",
      title:"补齐项目方案",date:day,created:0,projectId:"site-1"}]};
    assert.doesNotMatch(wechatReportSnapshot("day",day).text,/补齐项目方案/);
    assert.match(wechatReportSnapshot("day",day,day,updated).text,/补齐项目方案.*演示交付项目/);
    assert.match(wechatReportSnapshot("week",day,day,updated).source,/补齐项目方案/);
  `);
});

test('私有同步合并不同任务，同一任务或非任务数据冲突时不改写双方',async t=>{
  const {client}=await start(t);
  const a=client(),b=client();
  await a.api('owner/login',{key:ownerKey});await b.api('owner/login',{key:ownerKey});
  const one=browser(a),two=browser(b);
  one.run(`data.tasks=[{...defaultRow(),id:"one",title:"任务甲"},{...defaultRow(),id:"two",title:"任务乙"}];saveWorkspace();`);
  await one.run('syncCycle()');
  await two.run(`(async()=>{
    const remote=await loadHead();
    await pullWorkspace(remote.id,workspaceBytes(),localStorage.getItem(key));
    saveSyncMeta({base:remote.id,fingerprint:await workspaceHash(workspaceBytes())});
  })()`);
  one.run('data.tasks[0].title="甲设备修改";saveWorkspace();');
  two.run('data.tasks[1].title="乙设备修改";saveWorkspace();');
  await one.run('syncCycle()');await two.run('syncCycle()');
  assert.equal(two.run('privateSync.phase'),'conflict');
  assert.match(two.run('privatePanel()'),/合并不冲突的任务/);
  await two.run('mergePrivateVersions()');
  assert.deepEqual(Array.from(two.run('data.tasks.map(t=>t.title)')),['甲设备修改','乙设备修改']);
  await one.run('syncCycle()');
  assert.deepEqual(Array.from(one.run('data.tasks.map(t=>t.title)')),['甲设备修改','乙设备修改']);
  one.run('data.tasks[0].title="甲设备不同改法";saveWorkspace();');
  two.run('data.tasks[0].title="乙设备不同改法";saveWorkspace();');
  await one.run('syncCycle()');
  const version=(await a.api('private/head')).body.version.id;
  await two.run('syncCycle()');
  await assert.rejects(two.run('mergePrivateVersions()'),/同一任务/);
  assert.equal(two.run('data.tasks[0].title'),'乙设备不同改法');
  assert.equal((await a.api('private/head')).body.version.id,version);
  two.run('data.tasks[0].title="甲设备修改";data.settings.name="新名称";saveWorkspace();');
  await assert.rejects(two.run('mergePrivateVersions()'),/其它|设置/);
  assert.equal(two.run('data.settings.name'),'新名称');
  assert.equal((await a.api('private/head')).body.version.id,version);
});

test('本人设备配对码单次使用，设备只能私有同步，撤销后立即失效',async t=>{
  const origin='https://private.niuma.test';
  const {client,dir}=await start(t,{origin});
  const main=client(),second=client(),other=client();
  assert.equal((await second.api('private/access')).body.role,'none');
  assert.equal((await second.api('private/pair/create',{})).status,403);
  await main.api('owner/login',{key:ownerKey});
  const first=await main.api('private/pair/create',{});
  const newest=await main.api('private/pair/create',{});
  assert.equal(newest.status,201);
  assert.ok(newest.body.expires>Date.now());
  assert.equal((await second.api('private/pair/redeem',{code:first.body.code,name:'过期设备'})).status,403);
  const invalidOrigin=await second.send('/api/collab/private/pair/redeem',{
    method:'POST',headers:{origin:'https://other.test','Content-Type':'application/json'},
    body:JSON.stringify({code:newest.body.code,name:'跨站设备'})});
  assert.equal(invalidOrigin.status,403);
  const redeem=await second.send('/api/collab/private/pair/redeem',{
    method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({code:newest.body.code,name:'本人笔记本'})});
  assert.equal(redeem.status,200);
  assert.match(redeem.headers.get('set-cookie'),/^niuma_sync=.*Path=\/api\/collab\/private; HttpOnly; SameSite=Strict;.*; Secure$/);
  const {device}=await redeem.json();
  assert.equal((await other.api('private/pair/redeem',{code:newest.body.code,name:'重放'})).status,403);
  assert.equal((await second.api('private/access')).body.role,'device');
  assert.equal((await second.api('private/head')).status,200);
  assert.equal((await second.api('private/devices')).status,403);
  assert.equal((await second.api('private/pair/create',{})).status,403);
  assert.equal((await second.api('private/device/revoke',{id:device.id})).status,403);
  assert.equal((await second.api('im/inbox?group=inbox')).status,401);
  const both=(await main.api('private/devices')).body.devices;
  assert.deepEqual(both.map(d=>d.name),['本人笔记本']);
  assert.ok(!readFileSync(join(dir,'collab.json'),'utf8').includes(newest.body.code));
  const app=browser(second);
  app.run('data.tasks[0].title="第二台设备测试";saveWorkspace()');
  await app.run('syncCycle()');
  assert.ok((await main.api('private/head')).body.version?.id);
  assert.equal((await main.api('private/device/revoke',{id:device.id})).status,200);
  assert.equal((await second.api('private/head')).status,401);
  assert.equal((await second.api('private/access')).body.role,'none');
  assert.equal((await main.api('private/devices')).body.devices.length,0);
});

test('外出同步入口仅认指定私网账号，不能调用管理、微信或听记接口',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'niuma-sync-ingress-'));
  const remote='https://sample.device-tail.ts.net';
  const local='http://127.0.0.1:64034';
  const web=createCollabServer({dir,ownerKey,origin:local,
    env:{NIUMA_SYNC_REMOTE_ORIGIN:remote,NIUMA_SYNC_TAILSCALE_LOGIN:'owner@example.test'}});
  web.listen(0,'127.0.0.1');await once(web,'listening');
  const bridge=createServer(web.syncIngress);
  bridge.listen(0,'127.0.0.1');await once(bridge,'listening');
  t.after(async()=>{
    for(const listener of [web,bridge]) {listener.closeAllConnections();await new Promise(resolve=>listener.close(resolve));}
    rmSync(dir,{recursive:true,force:true});
  });
  const server='http://127.0.0.1:'+web.address().port;
  const proxy='http://127.0.0.1:'+bridge.address().port;
  const login=await fetch(server+'/api/collab/owner/login',{method:'POST',
    headers:{origin:local,'Content-Type':'application/json'},body:JSON.stringify({key:ownerKey})});
  const owner=login.headers.get('set-cookie').split(';')[0];
  const invite=await (await fetch(server+'/api/collab/private/pair/create',{method:'POST',
    headers:{origin:local,cookie:owner,'Content-Type':'application/json'},body:'{}'})).json();
  const approved={'x-forwarded-host':new URL(remote).host,'tailscale-user-login':'owner@example.test'};
  assert.equal((await fetch(proxy+'/',{headers:{'x-forwarded-host':approved['x-forwarded-host']}})).status,403);
  assert.equal((await fetch(proxy+'/',{headers:{...approved,'tailscale-user-login':'another@example.test'}})).status,403);
  assert.equal((await fetch(proxy+'/',{headers:{...approved,'x-forwarded-host':'different.device-tail.ts.net'}})).status,403);
  assert.match(await (await fetch(proxy+'/',{headers:approved})).text(),/data-private-remote="true"/);
  assert.doesNotMatch(await (await fetch(server+'/')).text(),/data-private-remote="true"/);
  const post=(path,body,headers={})=>fetch(proxy+path,{method:'POST',
    headers:{...approved,origin:remote,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  assert.equal((await post('/api/collab/owner/login',{key:ownerKey})).status,404);
  assert.equal((await post('/api/collab/private/pair/create',{}, {cookie:owner})).status,404);
  assert.equal((await fetch(proxy+'/api/collab/im/inbox',{headers:approved})).status,404);
  assert.equal((await fetch(proxy+'/api/collab/hearing/records',{headers:approved})).status,404);
  const redeem=await post('/api/collab/private/pair/redeem',{code:invite.code,name:'远程测试机'});
  assert.equal(redeem.status,200);
  const header=redeem.headers.get('set-cookie');
  assert.match(header,/HttpOnly.*Secure$/);
  const cookie=header.split(';')[0];
  assert.equal((await fetch(proxy+'/api/collab/private/head',{headers:{...approved,cookie}})).status,200);
  assert.equal((await post('/api/collab/private/missing',{hashes:[]},{cookie,origin:local})).status,403);
  assert.equal((await fetch(proxy+'/api/collab/private/head',{headers:{...approved,cookie:owner}})).status,401);
});

test('模型设置升级保留旧路由，多接口隔离密钥，失败不跨接口回退',async t=>{
  const requests=[];
  const env={NIUMA_HEARING_TOKEN:'model-profiles-test-token-01234567890123456',
    NIUMA_HEARING_CLEAR_PILOT:'dddddddd-dddd-dddd-dddd-dddddddddddd'};
  const fetcher=async(url,request)=>{
    const body=JSON.parse(request.body);
    requests.push({url:String(url),key:request.headers.Authorization,body,redirect:request.redirect});
    if(body.model==='failing') return Response.json({error:'bad'},{status:502});
    return Response.json({choices:[{message:{content:'模拟建议'}}]});
  };
  const {client,dir}=await start(t,{env,fetcher});
  const owner=client(),route='reports/ai/settings?schema=2';
  writeFileSync(join(dir,'report-ai.json'),JSON.stringify({baseUrl:'https://old.example.test/v1',
    model:'legacy-default',apiKey:'legacy-fixture-key',models:{weekly:'legacy-week'}}),{mode:0o600});
  const restarted=await start(t,{env,dir,fetcher});
  const c=restarted.client();
  const legacy=(await c.api(route)).body;
  assert.deepEqual(legacy.routes.weekly,{providerId:'legacy',model:'legacy-week'});
  assert.equal(legacy.providers[0].apiKey,undefined);
  const providers=[{...legacy.providers[0],apiKey:''},
    {id:'company',name:'公司网关',baseUrl:'https://company.example.test/v1',models:['other','failing'],apiKey:'company-fixture-key',noKey:false},
    {id:'local',name:'本机',baseUrl:'http://127.0.0.1:11434/v1',models:['local'],apiKey:'',noKey:true}];
  const payload={providers,defaultRoute:{providerId:'legacy',model:'legacy-default'},
    routes:{daily:{providerId:'local',model:'local'},weekly:{providerId:'company',model:'other'}}};
  assert.equal((await c.api(route,payload)).status,200);
  assert.equal((await c.api(route)).body.providers[1].apiKey,undefined);
  assert.equal(requests.length,0);
  const doc={action:'polish',type:'day',start:'2026-12-12',end:'2026-12-12',text:'测试日记',source:''};
  const week={...doc,type:'week',start:'2026-12-07',end:'2026-12-13'};
  assert.equal((await c.api('reports/ai',doc)).status,200);
  assert.equal((await c.api('reports/ai',week)).status,200);
  assert.equal((await c.api('reports/ai/settings/test',{providerId:'legacy',model:'legacy-default'})).status,200);
  assert.deepEqual(requests.map(x=>[x.url,x.key,x.body.model,x.redirect]),[
    ['http://127.0.0.1:11434/v1/chat/completions',undefined,'local','error'],
    ['https://company.example.test/v1/chat/completions','Bearer company-fixture-key','other','error'],
    ['https://old.example.test/v1/chat/completions','Bearer legacy-fixture-key','legacy-default','error']
  ]);
  assert.deepEqual(requests.at(-1).body.messages,[{role:'user',content:'Reply OK.'}]);
  const blank=providers.map(p=>({...p,apiKey:''}));
  assert.equal((await c.api(route,{...payload,providers:blank.map(p=>p.id==='company'?{...p,baseUrl:'https://new.example.test/v1'}:p)})).status,400);
  assert.equal((await c.api(route,{...payload,providers:blank.filter(p=>p.id!=='company')})).status,400);
  assert.equal((await c.api(route,{...payload,providers:blank.map(p=>p.id==='local'?{...p,baseUrl:'https://cloud.example.test/v1'}:p)})).status,400);
  assert.equal((await c.api(route,{...payload,providers:blank,routes:{...payload.routes,weekly:{providerId:'company',model:'failing'}}})).status,200);
  assert.equal((await c.api('reports/ai',week)).status,502);
  assert.equal(requests.length,4);
  assert.equal(requests.at(-1).url,'https://company.example.test/v1/chat/completions');
  const next=(await start(t,{env,dir,fetcher})).client();
  assert.deepEqual((await next.api(route)).body.routes.weekly,{providerId:'company',model:'failing'});
  assert.equal(statSync(join(dir,'report-ai.json')).mode&0o777,0o600);
  assert.equal((await owner.api('reports/ai/settings/test',{providerId:'legacy',model:'legacy-default'})).status,400);
});

test('听记本机提炼默认不调用模型，手动触发绑定纪要版本及实际接口',async t=>{
  const token='listening-model-fixture-token-0123456789';
  const calls=[];
  const {client}=await start(t,{env:{NIUMA_HEARING_TOKEN:token,
    NIUMA_HEARING_CLEAR_PILOT:'dddddddd-dddd-dddd-dddd-dddddddddddd'},fetcher:async(url,request)=>{
      calls.push([String(url),JSON.parse(request.body)]);
      return Response.json({choices:[{message:{content:'模拟提炼'}}]});
    }});
  const c=client(), settings='reports/ai/settings?schema=2';
  const created=await c.send('/api/collab/hearing/records',{method:'POST',headers:{
    'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({idempotencyKey:'hearing-model-test',title:'测试标题',summary:'测试正文',
      recordedAt:'2026-12-12T13:00:00+08:00',sourceUrl:'https://example.test/sensitive-link'})});
  assert.equal(created.status,201);
  const {id}=await created.json();
  const providers=[{id:'test',name:'本地测试',baseUrl:'http://localhost:11434/v1',apiKey:'',noKey:true,models:['cheap','other']}];
  const route={providerId:'test',model:'cheap'};
  await c.api(settings,{providers,defaultRoute:route,routes:{}});
  const detail='hearing/records?id='+id;
  assert.equal((await c.api(detail)).body.aiSummary,undefined);
  assert.equal((await c.api('hearing/model-summary',{id,revision:0,target:'not-configured'})).status,409);
  assert.equal(calls.length,0);
  await c.api(settings,{providers,defaultRoute:route,routes:{hearing:route}});
  const row=(await c.api(detail)).body;
  const input={id,revision:row.revision,target:row.aiSummary.target};
  assert.equal(calls.length,0);
  assert.equal((await c.api('hearing/model-summary',{...input,revision:999})).status,409);
  const out=await c.api('hearing/model-summary',input);
  assert.deepEqual(out,{status:200,body:{text:'模拟提炼'}});
  assert.equal(calls.length,1);
  assert.deepEqual(JSON.parse(calls[0][1].messages[1].content),{title:'测试标题',summary:'测试正文'});
  await c.api(settings,{providers,defaultRoute:route,routes:{hearing:{...route,model:'other'}}});
  assert.equal((await c.api('hearing/model-summary',input)).status,409);
  assert.equal(calls.length,1);
  assert.equal((await c.api(detail)).body.summary,'测试正文');
});

test('新接口可先测试后保存，试连不写设置，也不把旧密钥带到新地址',async t=>{
  const sent=[];
  const {client,dir}=await start(t,{env:{NIUMA_DESKTOP_PERSONAL:'1'},fetcher:async(url,req)=>{
    sent.push([String(url),req.headers.Authorization,JSON.parse(req.body).messages]);
    return Response.json({choices:[{message:{content:'OK'}}]});
  }});
  const c=client(), path='reports/ai/settings?schema=2', testPath='reports/ai/settings/test';
  const draft={id:'fresh',name:'预览接口',baseUrl:'https://fixture.example.test/v1',models:['test'],apiKey:'fixture-key',noKey:false};
  const route={providerId:draft.id,model:'test'};
  const testInput={...route,draft};
  assert.equal((await c.api(testPath,testInput)).status,200);
  assert.deepEqual((await c.api(path)).body.providers,[]);
  assert.ok(!readdirSync(dir).includes('report-ai.json'));
  assert.equal((await c.api(path,{providers:[draft],defaultRoute:route,routes:{}})).status,200);
  assert.equal((await c.api(testPath,{...route,draft:{...draft,apiKey:''}})).status,200);
  assert.equal((await c.api(testPath,{...route,draft:{...draft,baseUrl:'https://new.example.test/v1',apiKey:''}})).status,400);
  assert.deepEqual(sent,Array(2).fill(['https://fixture.example.test/v1/chat/completions','Bearer fixture-key',[{role:'user',content:'Reply OK.'}]]));
  assert.equal((await c.api(path)).body.providers[0].baseUrl,draft.baseUrl);
});

test('Anthropic 原生 Messages 可试连、路由并持久化；不混用 OpenAI 密钥或协议',async t=>{
  const requests=[];
  const env={NIUMA_DESKTOP_PERSONAL:'1'};
  const fetcher=async(url,req)=>{
    const body=JSON.parse(req.body);
    requests.push({url:String(url),headers:req.headers,body,redirect:req.redirect});
    if(String(url).includes('anthropic')) return Response.json({type:'message',stop_reason:body.model==='incomplete'?'max_tokens':'end_turn',
      content:[{type:'thinking',thinking:'not for users'},{type:'text',text:'模拟'},{type:'text',text:'摘要'}]});
    return Response.json({choices:[{message:{content:'模拟 OpenAI'}}]});
  };
  const {client,dir}=await start(t,{env,fetcher}),c=client(),settings='reports/ai/settings?schema=2';
  const providers=[
    {id:'openai',name:'原兼容接口',baseUrl:'https://open.example.test/v1',models:['open-test'],apiKey:'open-test-secret',noKey:false},
    {id:'anthropic',name:'Claude 网关',format:'anthropic',baseUrl:'https://anthropic.example.test/proxy/v1/messages',models:['claude-test','incomplete'],apiKey:'claude-test-secret',noKey:false},
  ];
  const route={providerId:'anthropic',model:'claude-test'};
  const draft={providers,defaultRoute:{providerId:'openai',model:'open-test'},routes:{weekly:route}};
  const preview=await c.api('reports/ai/settings/test',{...route,draft:providers[1]});
  assert.equal(preview.status,200);
  assert.equal((await c.api(settings)).body.providers.length,0);
  const result=await c.api(settings,draft);
  assert.equal(result.status,200);
  assert.equal(result.body.providers[0].format,'openai');
  assert.equal(result.body.providers[1].format,'anthropic');
  assert.equal(result.body.providers[1].apiKey,undefined);
  assert.equal(result.body.providers[1].baseUrl,'https://anthropic.example.test/proxy/v1');
  const next=(await start(t,{env,dir,fetcher})).client();
  assert.equal((await next.api(settings)).body.providers[1].format,'anthropic');
  const doc={action:'polish',type:'day',start:'2026-12-12',end:'2026-12-12',text:'现有日报',source:''};
  const week={...doc,type:'week',start:'2026-12-07',end:'2026-12-13'};
  assert.equal((await next.api('reports/ai',doc)).body.text,'模拟 OpenAI');
  assert.equal((await next.api('reports/ai',week)).body.text,'模拟摘要');
  assert.deepEqual(requests.map(x=>[x.url,x.headers.Authorization,x.headers['x-api-key'],x.headers['anthropic-version'],x.redirect]),[
    ['https://anthropic.example.test/proxy/v1/messages',undefined,'claude-test-secret','2023-06-01','error'],
    ['https://open.example.test/v1/chat/completions','Bearer open-test-secret',undefined,undefined,'error'],
    ['https://anthropic.example.test/proxy/v1/messages',undefined,'claude-test-secret','2023-06-01','error']
  ]);
  assert.equal(requests[0].body.max_tokens,16);
  assert.deepEqual(requests[0].body.messages,[{role:'user',content:'Reply OK.'}]);
  assert.ok(requests[2].body.system);
  assert.equal(requests[2].body.messages[0].role,'user');
  const blank=providers.map(p=>({...p,apiKey:''}));
  const switched=blank.map(p=>p.id==='anthropic'?{...p,format:'openai',baseUrl:'https://anthropic.example.test/proxy/v1'}:p);
  assert.equal((await next.api(settings,{...draft,providers:switched})).status,400);
  assert.equal(requests.length,3);
  assert.equal((await next.api(settings,{...draft,providers:blank,routes:{weekly:{...route,model:'incomplete'}}})).status,200);
  assert.equal((await next.api('reports/ai',week)).status,502);
  assert.equal(requests.length,4);
});

test('日报和周报按各自模板生成并保存草稿，预览不会调用微信发送',async t=>{
  const modelCalls=[];
  const {client}=await start(t,{env:{NIUMA_AI_MODEL:'weekly-fixture',NIUMA_AI_API_KEY:'fixture-secret'},
    fetcher:async(url,req)=>{
      assert.match(String(url),/chat\/completions$/);
      modelCalls.push(JSON.parse(req.body));
      const {material,type}=JSON.parse(modelCalls.at(-1).messages.at(-1).content);
      const project=material.startsWith('模拟省略')?'':material.startsWith('模拟虚构')?'无依据项目':'南区平台试点';
      const summary=material.startsWith('模拟模型照抄')?'【跟进引导】演示项目（待处理）':'南区平台试点：完成演示方案校对。';
      const sections=[
        {name:type==='day'?'下一步安排':'下周计划',items:[{project,summary:'确认方案评审时间。'}]},
        {name:'售前项目支撑',items:[{project,summary},{project,summary:'已整理环境检查清单。'}]}
      ];
      return Response.json({choices:[{message:{content:JSON.stringify({sections})}}]});
    }});
  const owner=client();
  const path='im/weixin/weekly-preview';
  assert.equal((await owner.api(path)).status,401);
  await owner.api('owner/login',{key:ownerKey});
  const meta=await owner.api(path);
  assert.equal(meta.body.model.label,'weekly-fixture');
  assert.doesNotMatch(JSON.stringify(meta.body),/fixture-secret/);
  assert.equal(modelCalls.length,0);
  const week={end:'2026-12-13',text:'南区平台试点：完成演示方案校对，整理环境检查清单，评审时间待确认。',source:'',
    projectNames:['南区平台试点'],tooLong:false};
  assert.equal((await owner.api(path,{target:'stale',week})).status,409);
  const preview=await owner.api(path,{target:meta.body.model.target,week});
  assert.equal(preview.status,200);
  assert.match(preview.body.text,/周报发送测试】\n周报｜2026-12-07 至 2026-12-13/);
  assert.match(preview.body.text,/一、售前项目支撑[\s\S]*八、下周计划/);
  assert.match(preview.body.text,/• 南区平台试点：完成演示方案校对。 已整理环境检查清单。/);
  assert.doesNotMatch(preview.body.text,/南区平台试点：南区平台试点/);
  assert.equal((preview.body.text.match(/• 南区平台试点：/g)||[]).length,2);
  assert.match(meta.body.template,/项目名称：本周行动/);
  assert.equal(modelCalls.length,1);
  assert.equal(modelCalls[0].model,'weekly-fixture');
  assert.equal(JSON.parse(modelCalls[0].messages.at(-1).content).template,meta.body.template);
  assert.equal((await owner.api(path+'?end='+week.end)).body.draft,null);
  const saved=await owner.api(path,{target:meta.body.model.target,week,saveDraft:true});
  assert.equal(saved.status,200);
  assert.match(saved.body.draft.body,/完成演示方案校对/);
  assert.deepEqual((await owner.api(path+'?end='+week.end)).body.draft,saved.body.draft);
  for(const text of ['模拟模型照抄原始任务','模拟省略项目','模拟虚构项目']) {
    const invalid=await owner.api(path,{target:meta.body.model.target,week:{...week,text},saveDraft:true});
    assert.equal(invalid.status,502);
  }
  assert.deepEqual((await owner.api(path+'?end='+week.end)).body.draft,saved.body.draft);
  const app=browser(owner);
  app.run(`
    data.reportDrafts={"week-2026-12-07":{phase:"write",text:"测试任务（待处理）",reviewed:"测试任务（待处理）"}};
    Object.assign(reportState,reportDraftFor("week","2026-12-13"));
    assert.equal(reportState.text,"");
    assert.match(reportsPanel(),/生成周报/);
    assert.doesNotMatch(reportsPanel(),/测试任务（待处理）/);
  `);
  await app.run('view="reports"; saveWorkspace(); loadGeneratedReportDraft()');
  assert.match(app.run('reportState.text'),/完成演示方案校对/);
  app.run('reportState.text="使用者已修改的正文";storeReportDraft()');
  await app.run('loadGeneratedReportDraft()');
  assert.equal(app.run('reportState.text'),'使用者已修改的正文');
  const state=await owner.api('im/weixin/reminders');
  assert.equal(state.body.weekly,false);
  assert.equal(state.body.weeklyLast,null);
  const dailyPath='im/weixin/daily-preview';
  const dailyMeta=await owner.api(dailyPath);
  assert.equal(dailyMeta.status,200);
  assert.match(dailyMeta.body.template,/日报｜报告日期[\s\S]*下一步安排/);
  assert.equal(dailyMeta.body.draft,null);
  assert.equal((await owner.api(dailyPath,{target:meta.body.model.target,report:week})).status,409);
  const daily=await owner.api(dailyPath,{target:dailyMeta.body.model.target,report:week,saveDraft:true});
  assert.equal(daily.status,200);
  assert.match(daily.body.draft.body,/^日报｜2026-12-13[\s\S]*八、下一步安排/);
  assert.doesNotMatch(daily.body.draft.body,/下周计划/);
  assert.deepEqual((await owner.api(dailyPath+'?end='+week.end)).body.draft,daily.body.draft);
  assert.deepEqual((await owner.api(path+'?end='+week.end)).body.draft,saved.body.draft);
  assert.equal((await owner.api('im/weixin/reminders')).body.last,null);
});

test('手动发微信日报时从关联任务添加编号，不改变日报正文',()=>{
  const b=browser({fetch:async()=>Response.json({})});
  const result=b.run(`(() => {
    const id="manual-daily-ref";
    const body="四川航空：客户已确认范围。";
    const rows=dailyReportTaskRefs([{taskId:id,text:"核对范围",merged:[{taskId:id,text:"重复"},{text:"人工补充"}]}]);
    return {text:intakeRules.appendReportTaskRefs(body,rows,1970,()=>12), ref:intakeRules.taskReference(12),body,snapshot:rows.length};
  })()`);
  assert.equal(result.snapshot,1);
  assert.equal(result.text,result.body+'\n\n本期关联任务（编号）\n• '+result.ref+' 核对范围');
});

test('本机任务编号接口按创建时间编号，并在服务重启后继续递增',async t=>{
  const env={NIUMA_DESKTOP_PERSONAL:'1'};
  const first=await start(t,{env});
  const payload={tasks:[{id:'later',created:20},{id:'earlier',created:10}]};
  assert.deepEqual(await first.client().api('workspace/task-numbers',payload),{status:200,body:{numbers:{earlier:1,later:2}}});
  const reopened=await start(t,{dir:first.dir,env});
  assert.deepEqual(await reopened.client().api('workspace/task-numbers',{tasks:[{id:'next',created:30},{id:'later',created:20}]}),
    {status:200,body:{numbers:{later:2,next:3}}});
  const invalid=await reopened.client().send('/api/collab/workspace/task-numbers',{
    method:'POST',headers:{origin:'https://other.invalid','Content-Type':'application/json'},body:JSON.stringify(payload)});
  assert.equal(invalid.status,403);
});

test('微信写回保留原描述与日期，实际进展自动推进，日报读取进展',()=>{
 const app=browser({fetch:async()=>Response.json({})});
 const result=JSON.parse(app.run(`JSON.stringify((()=>{
   const day=currentDay();
   const workspace={...data,tasks:[{...defaultRow(),id:"target",title:"样例跟进",list:"project",notes:"原要求",date:day,stage:"todo"}]};
   const target=workspace.tasks[0];
   applyWechatTaskUpdate(workspace,{taskId:"target",progress:"已完成需求核对"});
   const before={stage:target.stage,notes:target.notes,date:target.date,done:target.done};
   applyWechatTaskUpdate(workspace,{taskId:"target",stage:"waiting",progress:"待客户反馈"});
   applyWechatTaskUpdate(workspace,{taskId:"target",notes:"新版要求"});
   const missing=applyWechatTaskUpdate(workspace,{taskId:"not-found",progress:"进展"});
   const report=reviewReport({type:"day",day,edits:{},extras:[]},workspace).body;
   return {day,before,after:target,missing,report,total:workspace.tasks.length};
 })())`));
 assert.deepEqual(result.before,{stage:'doing',notes:'原要求',date:result.day,done:false});
 assert.equal(result.after.stage,'waiting');
 assert.equal(result.after.notes,'新版要求');
 assert.equal(result.after.date,result.day);
 assert.equal(result.total,1);
 assert.equal(result.missing.result,'missing');
 assert.match(result.report,/进展：待客户反馈/);
 assert.equal(result.after.activity.filter(row=>row.message.startsWith('微信进展：')).length,2);
});

test('微信更新队列只交给本机接收设备，回执重复提交不会二次发送',async t=>{
 const first=await start(t,{env:{NIUMA_DESKTOP_PERSONAL:'1'}});
 const device='browser-task-updates';
 const account={bot:'fixture-bot',user:'fixture-owner',token:'fixture-token'};
 const binding=hash(JSON.stringify([account.bot,account.user,account.token]));
 const id='weixin:'+hash('fixture-message');
 writeFileSync(join(first.dir,'collab.json'),JSON.stringify({members:[],invites:[],requests:[],sessions:[],
   intakeContext:{device,lists:[],projects:[]},weixin:account,
   weixinTaskUpdates:[{id,account:binding,number:12,taskId:'existing-task',progress:'已核对'},
     {id:'query-new',account:binding,action:'query-all',page:1,taskId:null}]}));
 const service=await start(t,{env:{NIUMA_DESKTOP_PERSONAL:'1'},dir:first.dir,fetcher:async()=>{throw Error('test blocks network');}});
 const local=service.client();
 assert.equal((await local.api('im/weixin/task-updates?device=different-browser-device')).status,403);
 const todo=await local.api('im/weixin/task-updates?device='+device);
 assert.equal(todo.body.items[0].taskId,'existing-task');
 assert.equal(todo.body.items.length,1);
 const compatible=await local.api('im/weixin/task-updates?protocol=2&device='+device);
 assert.equal(compatible.body.items[1].action,'query-all');
 assert.equal((await local.api('im/weixin/task-updates',{device,id:'query-new',result:'missing'})).status,409);
 assert.equal((await local.api('im/weixin/task-updates',{device,protocol:2,id:'query-new',result:'listed',summary:'当前任务 1 项'})).body.ok,true);
 const receipt={device,id,result:'applied',title:'验收任务'};
 assert.equal((await local.api('im/weixin/task-updates',receipt)).body.ok,true);
 assert.equal((await local.api('im/weixin/task-updates',receipt)).body.ok,true);
 assert.deepEqual((await local.api('im/weixin/task-updates?device='+device)).body.items,[]);
 const persisted=JSON.parse(readFileSync(join(first.dir,'collab.json'),'utf8'));
 assert.equal(persisted.weixinTaskUpdates[0].result,'applied');
 assert.equal(persisted.weixinTaskUpdates[0].progress,undefined);
});


test('关闭任务不删除或计入已完成，仍可单独查询；默认查询跨清单列当前任务',()=>{
 const result=JSON.parse(browser({fetch:async()=>Response.json({})}).run(`JSON.stringify((()=>{
  const task={...defaultRow(),id:"task12",title:"交验收清单",notes:"私密原文",date:"2026-12-30",time:"15:30",stage:"doing"};
  const other={...defaultRow(),id:"task13",title:"另一个清单",list:"personal",date:""};
  const already={...defaultRow(),id:"task14",title:"已完成任务",done:true};
  const ws={...data,tasks:[task,other,already]};
  workspaceTaskNumbers.set("task12",12);workspaceTaskNumbers.set("task13",13);
  const list=applyWechatTaskUpdate(ws,{action:"query-all"});
  const base={taskId:task.id,number:12};
  const wrong=applyWechatTaskUpdate(ws,{...base,action:"close",copiedTitle:"不对应的任务"});
  const closed=applyWechatTaskUpdate(ws,{...base,action:"close",copiedTitle:"交验收清单"});
  const closedAgain=applyWechatTaskUpdate(ws,{...base,action:"close"});
  const summary=applyWechatTaskUpdate(ws,{...base,action:"query"});
  const after=applyWechatTaskUpdate(ws,{action:"query-all"});
  return {list,closed,closedAgain,wrong,summary,after,task,total:ws.tasks.length,completed:completedInWorkspace(task)};
 })())`));
 assert.match(result.list.summary,/#12.*截止 2026-12-30 15:30\n#13.*未设截止/);
 assert.doesNotMatch(result.list.summary,/已完成任务|私密原文/);
 assert.equal(result.wrong.result,'title-mismatch');
 assert.equal(result.closed.result,'closed');assert.equal(result.closedAgain.result,'closed');
 assert.equal(result.task.done,false);assert.equal(result.completed,false);
 assert.equal(result.task.notes,'私密原文');assert.equal(result.total,3);
 assert.equal(result.task.activity.filter(row=>row.message.includes('关闭任务')).length,1);
 assert.match(result.summary.summary,/已关闭/);assert.doesNotMatch(result.after.summary,/#12/);
});

test('微信实际跟进只从待处理推进到进行中，不把计划、描述或完成误作推进',()=>{
 const app=browser({fetch:async()=>Response.json({})});
 const result=JSON.parse(app.run(`JSON.stringify((()=>{
   const cases=[
     ["已跟客户交流云平台国产数据库，等客户反馈","todo"],
     ["可观测方案：前端看到要到明年1月份了","todo"],
     ["已联系客户","waiting"],["已跟进","done"],
     ["明天计划跟进，今天还没联系上","todo"],
     ["确认是否已完成？","todo"],
     ["修改说明，不算跟进","todo"],
     ["已跟进","todo","waiting"]
   ];
   return cases.map(([progress,stage,explicit],i)=>{
     const task={...defaultRow(),id:"case"+i,title:"测试",stage,done:stage==="done"};
     const ws={...data,tasks:[task]};
     const receipt=applyWechatTaskUpdate(ws,{taskId:task.id,progress,...(explicit?{stage:explicit}:{})});
     return [task.stage,task.done,Boolean(receipt.autoAdvanced)];
   });
 })())`));
 assert.deepEqual(result,[['doing',false,true],['doing',false,true],['waiting',false,false],['done',true,false],
   ['todo',false,false],['todo',false,false],['todo',false,false],['waiting',false,false]]);
});

test('另一标签页的任务状态改动刷新看板，与任务详情用同一状态',()=>{
 const app=browser({fetch:async()=>Response.json({})});
 const r=JSON.parse(app.run(`JSON.stringify((()=>{
   const task={...defaultRow(),id:"state-demo",title:"样例任务",stage:"todo",done:false};
   data.tasks=[task]; view="board"; boardProject="*"; boardList="*"; saveWorkspace();
   const before=board();
   localStorage.setItem(key,JSON.stringify({...data,tasks:[{...task,stage:"doing"}]}));
   dialog.open=true;
   const held=refreshOpenWorkspaceView();
   dialog.open=false;
   const refreshed=refreshOpenWorkspaceView(), live=data.tasks[0];
   return {before,after:board(),selected:taskStatusFields(live),held,refreshed};
 })())`));
 const lane=(markup,id)=>markup.split('data-board-stage="'+id+'"')[1].split('</section>')[0];
 assert.match(lane(r.before,'todo'),/样例任务/);
 assert.equal(r.held,false);
 assert.equal(r.refreshed,true);
 assert.doesNotMatch(lane(r.after,'todo'),/样例任务/);
 assert.match(lane(r.after,'doing'),/样例任务/);
 assert.match(r.selected,/<option value="doing" selected>进行中/);
});

test('微信关闭结果写入任务动态和当期报告，不算完成不重复',()=>{
 const app=browser({fetch:async()=>Response.json({})});
 const r=JSON.parse(app.run(`JSON.stringify((()=>{
  const task={...defaultRow(),id:"task15",title:"容器部署测试",list:"project",notes:"原任务描述",stage:"doing",done:false,date:currentDay()};
  const ws={...data,tasks:[task]}, cmd={action:"close",taskId:task.id,closeNote:"已经完成部署"};
  const ack=applyWechatTaskUpdate(ws,cmd);
  applyWechatTaskUpdate(ws,cmd);
  const query=applyWechatTaskUpdate(ws,{action:"query",taskId:task.id});
  const report=reviewReport({type:"day",day:currentDay(),edits:{},extras:[]},ws);
  return {ack,task,query,report:report.body,completed:completedInWorkspace(task)};
 })())`));
 assert.equal(r.ack.resultRecorded,true);assert.equal(r.completed,false);
 assert.equal(r.task.notes,'原任务描述');
 assert.equal(r.task.activity.filter(row=>row.message==='微信关闭结果：已经完成部署').length,1);
 assert.match(r.query.summary,/关闭结果：已经完成部署/);
 assert.match(r.report,/容器部署测试.*进展：已经完成部署.*已关闭/);
});

test('已关闭任务只进入已关闭分组，列表不混用旧状态，详情不可误改旧状态',()=>{
 const app=browser({fetch:async()=>Response.json({})});
 const r=JSON.parse(app.run(`JSON.stringify((()=>{
   view="all";filter="any";
   const task={...defaultRow(),id:"closed-demo",title:"容器测试环境部署",closedAt:Date.now(),stage:"doing",date:"2000-01-01"};
   const groups=taskGroups([task]).map(([id,,rows])=>[id,rows.length]);
   const html=taskHtml(task), detail=taskStatusFields(task), oldStage=task.stage;
   filter="closed";
   return {groups,html,detail,oldStage,closedFilter:taskGroups([task]).find(x=>x[0]==="closed")[2].length};
 })())`));
 assert.deepEqual(r.groups,[['overdue',0],['open',0],['done',0],['closed',1]]);
 assert.equal(r.closedFilter,1);
 assert.match(r.html,/已关闭/);assert.doesNotMatch(r.html,/进行中|已逾期/);
 assert.match(r.detail,/value="已关闭" readonly/);assert.doesNotMatch(r.detail,/name="stage"/);
 assert.equal(r.oldStage,'doing');
});

test('微信完成指令带结果，已关闭任务直接转为已完成而不重复录入',()=>{
 const app=browser({fetch:async()=>Response.json({})});
 const result=JSON.parse(app.run(`JSON.stringify((()=>{
  const task={...defaultRow(),id:"task15",title:"容器部署",list:"project",stage:"doing",closedAt:Date.now(),closureResult:"已经完成部署"};
  const ws={...data,tasks:[task]};
  const receipt=applyWechatTaskUpdate(ws,{taskId:"task15",action:"finish"});
  applyWechatTaskUpdate(ws,{taskId:"task15",action:"finish",finishNote:"已经完成部署"});
  return {task,receipt,reported:reviewReport({type:"day",day:currentDay(),edits:{},extras:[]},ws).body};
 })())`));
 assert.equal(result.receipt.result,'finished');assert.equal(result.task.done,true);
 assert.equal(result.task.closedAt,undefined);assert.equal(result.task.completionResult,'已经完成部署');
 assert.equal(result.task.activity.filter(r=>r.message.endsWith('完成结果：已经完成部署')).length,1);
 assert.match(result.reported,/已经完成部署.*已完成/);
});


test('日报周报进入和切换时使用当前周期，历史稿仍可按日期打开',()=>{
  browser({}).run(String.raw`
    const reference=currentDay(), old=addDays(reference,-21);
    data.reportSelection={type:"day",day:old};
    data.reportDrafts={
      [reportKey("day",old)]:{text:"历史日报"},
      [reportKey("day",reference)]:{text:"今天的日报"},
      [reportKey("week",reference)]:{text:"本周的周报"}
    };
    restoreReportDraft(true);
    assert.equal(reportState.text,"今天的日报");
    navigate("reports");
    assert.equal(reportState.day,reference);
    assert.doesNotMatch(reportsPanel(),/report-period-current|report-period-range/);
    selectReportPeriod("day",old);
    assert.equal(reportState.text,"历史日报");
    assert.match(reportsPanel(),/回到今天/);
    const activate=(id,dataset={})=>dispatch("click",{target:{closest:selector=>selector==="button"?{id,dataset}:null}});
    activate("report-type-week",{reportType:"week"});
    assert.equal(reportState.day,reference);
    assert.equal(reportState.text,"本周的周报");
    assert.match(reportsPanel(),/data-range-start=/);
    selectReportPeriod("week",old);
    assert.match(reportsPanel(),/回到本周/);
    activate("report-period-current");
    assert.equal(reportState.text,"本周的周报");
    selectReportPeriod("day",old);
    navigate("today");
    navigate("reports");
    assert.equal(reportState.text,"今天的日报");
    assert.equal(data.reportDrafts[reportKey("day",old)].text,"历史日报");
  `);
});

test('每日复盘进入时定位今天，少量完成项直显，长清单按需展开',()=>{
  browser({}).run(String.raw`
    const reference=currentDay(), old=addDays(reference,-1);
    reviewDate=old;
    reviewPane="history";
    reviewDrafts.set(old,{wins:"保留昨天的草稿"});
    data.tasks=Array.from({length:2},(_,i)=>({...defaultRow(),id:"review-done-"+i,title:"已完成任务 "+i,done:true,completedDate:reference}));
    navigate("review");
    assert.equal(reviewDate,reference);
    assert.equal(reviewPane,"write");
    assert.match(reviewPanel(),/data-task="review-done-0"/);
    assert.doesNotMatch(reviewPanel(),/<details class="review-completed"/);
    for(let i=2;i<6;i++) data.tasks.push({...defaultRow(),id:"review-done-"+i,title:"已完成任务 "+i,done:true,completedDate:reference});
    const markup=reviewPanel();
    assert.match(markup,/data-task="review-done-3"[\s\S]*<details class="review-completed"><summary>其余 2 项<\/summary>[\s\S]*data-task="review-done-5"/);
    assert.equal(reviewDrafts.get(old).wins,"保留昨天的草稿");
  `);
});

test('微信补记历史工作归实际完成日期，今天日报只显示今天的任务',()=>{
  browser({}).run(`
    const day=currentDay(),yesterday=addDays(day,-1);
    data.tasks=[
      imTaskFromRow({id:"past",source:"weixin",text:"昨日沟通",created:new Date().toISOString(),
        draft:{title:"示例甲云平台迁移方案沟通",date:yesterday,time:"",remindAt:"",completedDate:yesterday}}),
      imTaskFromRow({id:"today",source:"weixin",text:"今日材料",created:new Date().toISOString(),
        draft:{title:"准备示例甲云平台迁移汇报材料",date:day,time:"",remindAt:""}})
    ];
    assert.equal(data.tasks[0].done,true);
    assert.equal(data.tasks[0].completedDate,yesterday);
    assert.equal(data.tasks[1].done,false);
    const report=day=>reviewReport({...reportDraftFor("day",day),asOf:currentDay()}).body;
    assert.match(report(yesterday),/示例甲云平台迁移方案沟通.*已完成/);
    assert.doesNotMatch(report(day),/示例甲云平台迁移方案沟通/);
    assert.match(report(day),/准备示例甲云平台迁移汇报材料/);
  `);
});


test('一个按钮同步最新素材并保存正文，旧稿可撤回且不外发',async()=>{
  const {run}=browser({});
  run(`
    navigate("reports");
    selectReportPeriod("week",currentDay());
    const day=reportState.day;
    reportState.text="人工周报旧稿：待推进";
    reportState.extras=[{id:"manual:test",text:"测试已完成",category:"presales"}];
    storeReportDraft();
    let calls=[];
    const reply=value=>({ok:true,json:async()=>value});
    fetch=async(path,options)=>{
      const request=options.body&&JSON.parse(options.body);
      if(!path.includes("weekly-preview")) return reply({});
      calls.push({path,request});
      return reply(request?{text:"【牛马罗盘｜周报发送测试】\\n新稿：测试已完成"}:{model:{target:"model"},draft:null});
    };
    assert.match(reportsPanel(),/更新正文/);
    assert.doesNotMatch(reportsPanel(),/更新这一条|我已核对正文/);
  `);
  await run("openReportGeneration()");
  run(`
    assert.equal(calls.length,2);
    assert.equal(calls[1].request.saveDraft,false);
    assert.match(calls[1].request.report.text,/测试已完成/);
    assert.doesNotMatch(calls[1].request.report.text,/待推进/);
    assert.equal(calls[1].request.report.source,"");
    assert.equal(reportDraftFor("week",day).text,"新稿：测试已完成");
    assert.equal(reportDraftFor("week",day).previousBody.text,"人工周报旧稿：待推进");
    assert.match(reportsPanel(),/正文已按最新素材更新/);
  `);
  await run("openReportGeneration()");
  run(`
    assert.equal(calls.filter(call=>call.request).length,1);
    undoReportBody();
    assert.equal(reportDraftFor("week",day).text,"人工周报旧稿：待推进");
    assert.equal(reportDraftFor("week",day).previousBody,null);
  `);
});

test('一键更新请求期间继续编辑或失败时不会覆盖正文',async()=>{
  const {run}=browser({});
  run(`
    navigate("reports");
    reportState.text="原始日报";
    reportState.extras=[{id:"manual:test",text:"素材",category:"presales"}];
    storeReportDraft();
    let finish;
    const reply=value=>({ok:true,json:async()=>value});
    fetch=async(path,options)=>{
      const request=options.body&&JSON.parse(options.body);
      if(!path.includes("daily-preview")) return reply({});
      return request?new Promise(resolve=>{finish=value=>resolve(reply(value))}):reply({model:{target:"model"},draft:null});
    };
    let job=openReportGeneration();
  `);
  for(let i=0;i<12&&!run("Boolean(finish)");i++) await Promise.resolve();
  run(`
    assert.equal(typeof finish,"function");
    dispatch("input",{target:{id:"report-text",value:"生成期间编辑"}});
    finish({text:"【牛马罗盘｜日报发送测试】\\n不能覆盖"});
  `);
  await run("job");
  run(`
    assert.equal(reportState.text,"生成期间编辑");
    assert.match(reportsPanel(),/本次未覆盖/);
    fetch=async()=>{throw Error("模型连接中断")};
  `);
  await run("openReportGeneration()");
  run(`assert.equal(reportState.text,"生成期间编辑");assert.match(reportsPanel(),/模型连接中断/);`);
});

test('前端、缓存、服务和 macOS 版本一致',async t=>{
  const {client,base}=await start(t);
  const {body}=await client().api('version');
  assert.match(body.version,/^\d+\.\d+\.\d+$/);
  const html=await (await fetch(base+'/')).text();
  assert.equal(html.match(/sidebar-version[^>]*>v([^<]+)/)[1],body.version);
  const cache=readFileSync(new URL('../dist/offline.js',import.meta.url),'utf8');
  assert.ok(cache.includes('niuma-shell-v'+body.version));
  const plist=readFileSync(new URL('../desktop/macos/Info.plist',import.meta.url),'utf8');
  assert.equal(plist.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)[1],body.version);
});

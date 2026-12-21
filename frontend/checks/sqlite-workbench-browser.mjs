import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {request} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../../database/sqlite.mjs';
import {createPreviewServer} from '../../database/preview-server.mjs';
import {createTaskService} from '../../database/task-service.mjs';
import {createCatalogService} from '../../database/catalog-service.mjs';
import {createWorkspaceAdapters} from '../../database/workspace-adapters.mjs';
import {createImIntake} from '../../im-intake.mjs';
import {checkSqliteOrganizer} from './sqlite-organizer-parity.mjs';
import {checkSqliteCatalog} from './sqlite-catalog-parity.mjs';

const root=await mkdtemp(join(tmpdir(),'niuma-sqlite-workbench-browser-'));
const dbPath=join(root,'test.sqlite');
const folder=fileURLToPath(new URL('../../dist/',import.meta.url));
const key='browser-test-key-only';
const hearingToken='preview_'+'h'.repeat(35);
const chrome=process.env.CHROME_BIN??(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome');
let db=openDatabase(dbPath), server,child,socket,childError;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function poll(callback,label='condition') {
  let last;
  const deadline=Date.now()+14000;
  while(Date.now()<deadline) {
    if(childError) throw childError;
    if(child&&(child.exitCode!==null||child.signalCode!==null))throw Error("Chrome exited before "+label);
    try{const current=await callback();if(current)return current;}catch(error){last=error;}
    await wait(80);
  }
  throw new Error(label+' did not become ready',{cause:last});
}
async function start(port=0) {
  server=createPreviewServer({db,key,workbenchDirectory:folder,workspaceDirectory:root,hearingFixture:true,hearingImportToken:hearingToken});
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  return server.address().port;
}
async function stop() {
  if(!server?.listening) return;
  const closed=once(server,'close');
  server.closeEventStreams();
  server.close();
  server.closeAllConnections();
  await closed;
}
try {
  const catalog=createCatalogService(db);
  const project=catalog.createProject({name:'集成测试项目'});
  const list=catalog.createList({name:'客户项目'});
  const created=createTaskService(db).create({title:'初始样例',projectId:project.id,listId:list.id,priority:'high'});
  const day=new Date(Date.now()+28800000).toISOString().slice(0,10);
  const intake=createWorkspaceAdapters(db);
  intake.acceptDraft({kind:'weixin',scope:'fixture',id:'fixture-weixin',
    body:'联调消息：建议确认演示范围，是否合适？'});
  intake.acceptDraft({kind:'dingtalk',scope:'fixture',id:'fixture-im-nov',body:'十一月合成对照消息，尚待确认。'});
  db.prepare('UPDATE messages SET received_at=? WHERE source_id=?').run(Date.parse('2026-11-30T16:05:00Z'),'fixture-weixin');
  db.prepare('UPDATE messages SET received_at=? WHERE source_id=?').run(Date.parse('2026-11-30T15:55:00Z'),'fixture-im-nov');
  const port=await start();
  const address='http://127.0.0.1:'+port;
  const hearingHeaders={'Content-Type':'application/json',Authorization:'Bearer '+hearingToken};
  const hearingCall=(route,payload)=>new Promise((resolve,reject)=>{
    const req=request(address+'/api/collab/hearing/'+route,{headers:hearingHeaders,method:payload?'POST':'GET'},async res=>{
      try {
        const parts=[];for await(const data of res) parts.push(data);
        resolve({status:res.statusCode,json:async()=>JSON.parse(Buffer.concat(parts).toString())});
      } catch(error) {reject(error);}
    });
    req.on('error',reject);
    req.end(payload?JSON.stringify(payload):undefined);
  });
  const meetingInput={idempotencyKey:'fixture-meeting-key',title:'联调合成会议',recordedAt:new Date().toISOString(),
    summary:'## 会议决定\n- 核对合成环境',sourceUrl:'https://example.invalid/synthetic-minutes'};
  const recordResponse=await hearingCall('records',meetingInput);
  assert.equal(recordResponse.status,201);
  const {id:meetingId}=await recordResponse.json();
  const alternate=await (await hearingCall('records',{...meetingInput,idempotencyKey:'fixture-alternate-key',
    title:'第二条合成听记',summary:'仅涉及另外一条记录',sourceUrl:'https://example.invalid/another-synthetic'})).json();
  assert.ok(alternate.id);
  const confirmedInput={idempotencyKey:'fixture-action-key',recordId:meetingId,confirmed:true,title:'合成会议外部确认待办',notes:'下周复核，不是截止时刻'};
  const externalResponse=await hearingCall('tasks',confirmedInput);
  assert.equal(externalResponse.status,201);
  const external=await externalResponse.json();
  assert.equal(createTaskService(db).get(external.id).dueDate,null);
  assert.equal((await hearingCall('tasks',confirmedInput)).status,200);
  assert.equal((await fetch(address+'/api/workspace')).status,401);
  assert.match(await (await fetch(address)).text(),/data-workbench-sqlite="true"/);
  child=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--remote-debugging-port=0','--user-data-dir='+join(root,'profile'),'about:blank'],{stdio:'ignore'});
  child.on('error',error=>{childError=error;});
  const endpoint=(await poll(()=>readFile(join(root,'profile','DevToolsActivePort'),'utf8'),'Chrome')).split('\n')[0];
  const [target]=(await (await fetch('http://127.0.0.1:'+endpoint+'/json/list')).json());
  socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let next=0;
  const pending=new Map();
  socket.addEventListener('message',event=>{const msg=JSON.parse(event.data);if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id);}});
  const cdp=async(method,params={})=>{
    const id=++next;let timer;
    try {
      const result=await new Promise((resolve,reject)=>{
        pending.set(id,resolve);timer=setTimeout(()=>reject(Error('Chrome command timed out: '+method)),8000);
        socket.send(JSON.stringify({id,method,params}));
      });
      if(result.error)throw Error(JSON.stringify(result.error));return result.result;
    } finally {clearTimeout(timer);pending.delete(id);}
  };
  async function evaluate(expression) {
    const result=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);
    return result.result.value;
  }
  async function clickVisible(selector,{between}={}) {
    const point=await poll(()=>evaluate('(()=>{const el=document.querySelector('+JSON.stringify(selector)+');if(!el)return;'+
      'el.scrollIntoView({block:"center",inline:"nearest"});const {x,y,width,height}=el.getBoundingClientRect();'+
      'const p={x:x+width/2,y:y+height/2};if(el.contains(document.elementFromPoint(p.x,p.y)))return p;})()'),'clickable '+selector);
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    if(between)await between();
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  }
  const signIn=async()=>{
    await poll(()=>evaluate("Boolean(document.querySelector('#workbench-sqlite-unlock'))"),'SQLite unlock dialog');
    await evaluate("(()=>{const f=document.querySelector('#workbench-sqlite-unlock');f.elements.key.value="+JSON.stringify(key)+";f.requestSubmit();})()");
    await poll(()=>evaluate("workbenchSqliteState.authenticated&&!document.querySelector('#dialog').open"),'SQLite session');
  };
  await cdp('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false});
  await cdp('Page.navigate',{url:address});
  await signIn();
  await evaluate("settings()");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.personal-settings-tab')).map(x=>x.innerText.trim())"),
    ['工作区','消息与通知','AI 模型','数据与同步']);
  await clickVisible('#personal-tab-notify');
  await poll(()=>evaluate("document.querySelector('#personal-settings-subview')?.innerText.includes('当前版本未启用微信接入')"),'RC message connections remain unavailable');
  assert.ok(await evaluate("!document.querySelector('#im-weixin-start,#im-ding-settings')"));
  assert.ok(await evaluate("document.querySelector('#personal-wechat-reminders')?.innerText.includes('提醒计划')"));
  await clickVisible('#personal-tab-backup');
  await clickVisible('#open-private-sync');
  assert.ok(await evaluate("document.querySelector('#personal-settings-subview')?.innerText.includes('当前测试版未启用私有同步')"));
  await clickVisible('#personal-harness');
  assert.ok(await evaluate("document.querySelector('#personal-settings-subview')?.innerText.includes('当前测试版未启用真实 Harness 接入')"));
  await evaluate("document.querySelector('#dialog').close()");

  await evaluate("settings(data.settings,'ai')");
  await clickVisible('#model-provider-add');
  await evaluate(`(()=>{for(const [id,value] of Object.entries({'model-provider-name':'合成测试接口','model-provider-url':'http://127.0.0.1:65432/v1',
    'model-provider-key':'synthetic-browser-key','model-provider-models':'fixture-model'})){
      const el=document.getElementById(id);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
    }})()`);
  await clickVisible('#model-make-default');
  await clickVisible('#model-settings-save');
  await poll(()=>evaluate("document.querySelector('#model-dirty')?.textContent.includes('设置已保存')"),'save actual SQLite model settings through existing UI');
  const settings=await evaluate("workbenchSqliteRequest('/api/settings/ai-models')");
  assert.equal(settings.defaultRoute.model,'fixture-model');
  assert.equal(settings.automaticUse,false);
  assert.doesNotMatch(JSON.stringify(settings),/synthetic-browser-key/);
  await evaluate("document.querySelector('#dialog').close()");

  assert.equal(await evaluate("document.body.dataset.vueWorkbench"),'true');
  assert.equal(await evaluate("data.tasks[0].id"),created.id);
  assert.equal(await evaluate("Boolean(document.querySelector('.sidebar > .brand #settings'))"),true);
  assert.equal(await evaluate("Boolean(document.querySelector('.sidebar-foot button,.sidebar-foot #sidebar-version'))"),false);
  await clickVisible('#settings');
  await clickVisible('#personal-about');
  await poll(()=>evaluate("document.querySelector('.settings-about')?.innerText.includes('v1.3.0-rc.6')"),'version under settings about');
  await evaluate("document.querySelector('#dialog').close()");
  await clickVisible('#reminder-open');
  await poll(()=>evaluate("document.querySelector('.operations-workspace')?.innerText.includes('暂无通知回执')"),'operations navigation and receipts');
  assert.equal(await evaluate("document.querySelector('.operations-workspace')?.innerText.includes('待完成任务')"),false);
  await clickVisible('#view-run-records');
  assert.equal(await evaluate('document.activeElement?.id'),'operation-run-records');
  await evaluate("Array.from(document.querySelectorAll('.operations-workspace button')).find(b=>b.textContent==='自动化作业').click()");
  await poll(()=>evaluate("document.querySelector('.operations-workspace')?.innerText.includes('暂无自动化作业')"),'operations jobs');
  assert.equal(await evaluate("document.querySelector('#sidebar-connection-text').innerText"),'本机已连接');
  // The corner gear and the passive footer must remain inside on short displays.
  for(const width of [1360,390]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:420,deviceScaleFactor:1,mobile:false});
    if(width===390)await evaluate("toggleNav(true)");
    await poll(()=>evaluate(`(()=>{
      const side=document.querySelector('.sidebar').getBoundingClientRect();
      const gear=document.querySelector('.sidebar > .brand #settings').getBoundingClientRect();
      const status=document.querySelector('.sidebar-foot #sidebar-connection').getBoundingClientRect();
      return [gear,status].every(r=>r.width>0&&r.height>0&&r.top>=side.top&&r.bottom<=Math.min(side.bottom,innerHeight)+1&&r.right<=Math.min(side.right,innerWidth)+1)
        && gear.top<90 && status.bottom>=innerHeight-25;
    })()`),'settings gear and status on '+width+'px');
    if(width===390)await evaluate("toggleNav(false)");
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false});

  // Cross-module visual contract: measure the visible header rather than relying on screenshots.
  let reference;
  for(const route of ['all','done','hearing','im','filters','board','projects','templates','notes','review','reports','operations','week','month','matrix','lists']) {
    await evaluate("navigate("+JSON.stringify(route)+")");
    const layout=await poll(()=>evaluate(`(()=>{
      const h=[...document.querySelectorAll('.workbench-page-heading')].find(el=>el.getClientRects().length);
      const mark=h?.querySelector('.visual-mark-module'), title=h?.querySelector('h1');
      const top=document.querySelector('#reminder-open'), b=document.querySelector('.topbar .crumb');
      if(!mark||!title||!top.getClientRects().length)return null;
      const r=mark.getBoundingClientRect(),t=title.getBoundingClientRect(),c=b.getBoundingClientRect();
      return {left:r.left,top:r.top,width:r.width,height:r.height,titleLeft:t.left,titleTop:t.top,crumbLeft:c.left,globalCreate:Boolean(document.querySelector(".top-actions #add-task")),headingText:title.textContent};
    })()`),route+' page heading');
    reference??=layout;
    for(const key of ['left','top','width','height','titleLeft','titleTop']) assert.ok(Math.abs(layout[key]-reference[key])<=1,route+' '+key+' '+layout[key]+' != '+reference[key]);
    assert.ok(Math.abs(layout.left-layout.crumbLeft)<=1,route+' frame alignment');
    assert.equal(layout.globalCreate,false,route);
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:false});
  await evaluate("navigate('filters')");
  await poll(()=>evaluate(`(()=>{
    const header=[...document.querySelectorAll('.workbench-page-heading')].find(el=>el.getClientRects().length);
    return header?.querySelector('h1')?.textContent==='筛选器';
  })()`),'narrow header');
  assert.ok(await evaluate(`(()=>{
    const top=document.querySelector('#reminder-open').getBoundingClientRect();
    const action=document.querySelector('#new-custom-filter').getBoundingClientRect();
    return [top,action].every(r=>r.left>=0&&r.right<=innerWidth+1);
  })()`),'narrow header actions fit viewport');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false});
  await evaluate("navigate('all')");
  assert.ok(await evaluate(`document.querySelector('[data-task="${created.id}"] .task-number')?.textContent.includes('#${created.number}')`));
  await evaluate("document.querySelector('#quick-title').value='联调新增任务';document.querySelector('#quick').requestSubmit()");
  const task=await poll(()=>evaluate("data.tasks.find(t=>t.title==='联调新增任务')"),'quick create');
  assert.equal(createTaskService(db).get(task.id).number,task.number);
  await evaluate("navigate('board');");
  await evaluate("(()=>{const s=document.querySelector('[data-task-stage=\""+task.id+"\"]');s.value='doing';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await poll(()=>evaluate("data.tasks.find(t=>t.id==='"+task.id+"')?.stage==='doing'"),'board stage');
  assert.equal(createTaskService(db).get(task.id).status,'doing');
  await evaluate("(()=>{const f=document.querySelector('[data-board-add=done]');f.elements.title.value='标完成的联调任务';f.requestSubmit()})()");
  const done=await poll(()=>evaluate("data.tasks.find(t=>t.title==='标完成的联调任务')"),'done lane create');
  assert.equal(createTaskService(db).get(done.id).completedDate,day);
  await evaluate(`taskEditor(data.tasks.find(t=>t.id===${JSON.stringify(done.id)}))`);
  assert.ok(await evaluate("document.querySelector('#task-form').elements.notes.readOnly && document.querySelector('#dismiss-task-detail') && document.querySelector('#reopen-closed-task') && !document.querySelector('#task-form [type=submit],#step-add,#editor-reminder-add')"),'terminal task detail is read-only with valid state actions');
  await evaluate("document.querySelector('#dismiss-task-detail').click()");

  await evaluate("document.querySelector('[data-task=\""+task.id+"\"]').click()");
  await poll(()=>evaluate("Boolean(document.querySelector('#task-form [data-vue-native-picker] input[name=startTime]'))"),'shared native task controls');
  await evaluate("(()=>{const input=document.querySelector('#task-form [name=startTime]');globalThis.pickerSource=input;globalThis.pickerChanges=0;input.addEventListener('change',()=>pickerChanges++)})()");
  await clickVisible('#task-form [data-vue-native-picker]:has(input[name=startTime]) .ui-control-trigger');
  await poll(()=>evaluate("Boolean(document.querySelector('#dialog .schedule-panel [data-clock-part=hour]'))"),'shared time picker');
  await clickVisible('#dialog [data-clock-part=hour] [data-clock-option="09"]');
  await clickVisible('#dialog [data-clock-part=minute] [data-clock-option="35"]');
  await clickVisible('#dialog [data-calendar-apply]');
  assert.equal(await evaluate("pickerSource.value"),'09:35');assert.equal(await evaluate("pickerChanges"),1);
  await clickVisible('#task-form [data-vue-native-picker]:has(input[name=startTime]) .ui-control-trigger');
  await poll(()=>evaluate("Boolean(document.querySelector('#dialog [data-calendar-clear]'))"),'optional time clear');
  await clickVisible('#dialog [data-calendar-clear]');assert.equal(await evaluate("pickerSource.value"),'');assert.equal(await evaluate("pickerChanges"),2);
  assert.ok(await evaluate("pickerSource===document.querySelector('#task-form [name=startTime]')"),'native form identity preserved');
  await evaluate("(()=>{const f=document.querySelector('#task-form');f.elements.notes.value='后端编辑确认';f.elements.tags.value='甲，乙';document.querySelector('#step-add').click();f.querySelector('.step-title').value='检查进展';f.requestSubmit()})()");
  await poll(()=>evaluate("data.tasks.find(t=>t.id==='"+task.id+"')?.notes==='后端编辑确认'"),'task editor save');
  await evaluate(`document.querySelector('[data-task="${task.id}"]').click()`);
  await evaluate(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['synthetic attachment'],'联调附件.txt',{type:'text/plain'}));const input=document.querySelector('#editor-file-add');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#task-form').requestSubmit()})()`);
  const attachment=await poll(()=>evaluate(`data.tasks.find(t=>t.id===${JSON.stringify(task.id)})?.attachments?.[0]`),'attachment save');
  assert.equal(attachment.name,'联调附件.txt');
  assert.equal(await evaluate(`workbenchSqliteDownload(${JSON.stringify(attachment.id)}).then(blob=>blob.text())`),'synthetic attachment');
  await evaluate(`document.querySelector('[data-task="${task.id}"]').click()`);
  await evaluate(`(()=>{document.querySelector('[data-remove-file="${attachment.id}"]').click();document.querySelector('#task-form').requestSubmit()})()`);
  await poll(()=>evaluate(`data.tasks.find(t=>t.id===${JSON.stringify(task.id)})?.attachments?.length===0`),'attachment removal');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attachments WHERE task_id=?').get(task.id).n,0);
  const persisted=createTaskService(db).get(task.id);
  assert.equal(persisted.tags,'甲，乙');
  assert.equal(persisted.steps[0].title,'检查进展');
  await evaluate("document.querySelector('[data-task=\""+task.id+"\"]').click()");
  createTaskService(db).update(task.id,{notes:'并行改动'},{expectedRevision:persisted.revision,actor:'integration-e2e'});
  await evaluate("(()=>{const f=document.querySelector('#task-form');f.elements.notes.value='未覆盖的表单文字';f.requestSubmit()})()");
  await poll(()=>evaluate("document.querySelector('#toast').innerText.includes('记录已变化')"),'optimistic write conflict');
  assert.equal(await evaluate("document.querySelector('#task-form').elements.notes.value"),'未覆盖的表单文字');
  assert.equal(createTaskService(db).get(task.id).notes,'并行改动');
  await evaluate("document.querySelector('#dialog').close(); refreshWorkbenchSqlite()");
  await evaluate("document.querySelector('[data-task=\""+task.id+"\"]').click()");
  await evaluate("document.querySelector('#delete-task').click()");
  await poll(()=>evaluate("!data.tasks.some(t=>t.id==='"+task.id+"')"),'task delete');
  assert.ok(createTaskService(db).get(task.id).deletedAt);
  assert.equal(await evaluate("localStorage.getItem('presales-compass-v1')"),null);
  // One SQLite task must retain its identity across every task/date projection.
  const cross=await evaluate(`workbenchSqliteRequest('/api/tasks/create',${JSON.stringify({
    title:'跨页面联动验收',startDate:day,startTime:'08:00',dueDate:day,dueTime:'10:00',priority:'high'
  })}).then(r=>r.task)`);
  await evaluate("refreshWorkbenchSqlite()");
  for(const route of ['today','upcoming','inbox','all','date','week','month','timeline','board','matrix']){
    await evaluate(`navigate(${JSON.stringify(route)});selectedDate=${JSON.stringify(day)};plannerDay=selectedDate;weekDay=selectedDate;render()`);
    await poll(()=>evaluate(`Boolean(document.querySelector('main [data-task="${cross.id}"]'))`),route+' same database task');
  }
  await evaluate(`workbenchSqliteRequest('/api/tasks/transition',${JSON.stringify({id:cross.id,expectedRevision:cross.revision,action:'complete'})})`);
  await evaluate("refreshWorkbenchSqlite()");
  await evaluate("navigate('done')");
  await poll(()=>evaluate(`Boolean(document.querySelector('main [data-task="${cross.id}"]'))`),'completed task projection');
  // Archive period is the same Vue-owned compact picker as the task toolbar.
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:false});
  await clickVisible('#completed-period-value');
  await poll(()=>evaluate("Boolean(document.querySelector('#completed-period-panel [role=option]'))"),'completed period picker');
  assert.ok(await evaluate("(()=>{const r=document.querySelector('#completed-period-panel').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()"),'compact picker stays inside viewport');
  await evaluate("document.querySelector('#completed-period-panel [role=option][aria-selected=true]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));document.activeElement.click()");
  assert.equal(await evaluate("completedState.period"),'week');
  assert.ok(await evaluate("document.activeElement.id==='completed-period-value'&&!document.querySelector('#completed-period-panel')"));
  assert.ok(await evaluate(`Boolean(document.querySelector('main [data-task="${cross.id}"]'))`));
  await clickVisible('#completed-period-value');
  await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
  assert.ok(await evaluate("document.activeElement.id==='completed-period-value'&&!document.querySelector('#completed-period-panel')"));
  await cdp('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false});
  await evaluate("navigate('all');globalThis.originalSortControl=document.querySelector('#task-sort-order-value')");
  await clickVisible('#task-sort-order-value');
  await poll(()=>evaluate("Boolean(document.querySelector('#task-sort-order-panel [role=option]'))"),'task sorting picker');
  await evaluate("[...document.querySelectorAll('#task-sort-order-panel [role=option]')].at(-1).click()");
  assert.equal(await evaluate("data.settings.sort"),'newest');
  assert.ok(await evaluate("document.activeElement===globalThis.originalSortControl&&globalThis.originalSortControl===document.querySelector('#task-sort-order-value')"));
  await clickVisible('#task-status-filter-value');
  await poll(()=>evaluate("Boolean(document.querySelector('#task-status-filter-panel'))"),'task status picker');
  await evaluate("navigate('done')");
  assert.ok(await evaluate("!document.querySelector('#task-status-filter-panel')"),'unmount clears teleported control on navigation');
  assert.equal(createTaskService(db).get(cross.id).number,cross.number);
  const materials=await evaluate("workbenchSqliteRequest('/api/workspace?kind=daily&day="+day+"')");
  assert.ok(materials.report.materials.items.some(row=>JSON.stringify(row).includes(done.id)));
  assert.ok(materials.report.materials.items.some(row=>JSON.stringify(row).includes(cross.id)));

  await checkSqliteCatalog(evaluate,poll,{clickVisible,setWidth:width=>cdp('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false}),
    fixtureTasks:projectId=>[createTaskService(db).create({title:'合成统计目标任务',projectId,dueDate:'2026-01-01'}),
      createTaskService(db).create({title:'其他项目统计对照',projectId:project.id,dueDate:'2026-01-01'})]});
  const organizer=await checkSqliteOrganizer(evaluate,poll);
  await evaluate("navigate('hearing');loadHearingRecords()");
  const meetingSelector=JSON.stringify('[data-hearing-record="'+meetingId+'"]');
  await poll(()=>evaluate('Boolean(document.querySelector('+meetingSelector+'))'),'hearing list');
  await evaluate('document.querySelector('+meetingSelector+').click()');
  await poll(()=>evaluate("Boolean(document.querySelector('#hearing-edit'))"),'hearing details');
  await evaluate("document.querySelector('#hearing-edit').click();");
  await evaluate("(()=>{const f=document.querySelector('#hearing-edit-form');f.elements.summary.value='## 已校对\\n- 核对合成环境';f.requestSubmit()})()");
  await poll(()=>evaluate("!document.querySelector('#dialog').open&&document.querySelector('#advanced-panel').innerText.includes('已校对')"),'hearing proofread save');
  assert.ok(db.prepare('SELECT summary FROM meetings WHERE id=?').get(meetingId).summary.includes('已校对'));
  assert.equal((await hearingCall('records',meetingInput)).status,200);
  assert.ok(db.prepare('SELECT summary FROM meetings WHERE id=?').get(meetingId).summary.includes('已校对'));
  assert.deepEqual(await (await hearingCall('tasks?id='+external.id)).json(),external);
  await poll(()=>evaluate("document.querySelector('#advanced-panel')?.innerText.includes('合成会议外部确认待办')"),'ingested hearing item is visible');
  const lookup='(()=>{const f=document.querySelector("#hearing-question-form");f.elements.question.value='+JSON.stringify('合成环境')+';f.elements.question.dispatchEvent(new Event("input",{bubbles:true}));f.requestSubmit()})()';
  const answerHas=text=>evaluate('document.querySelector("#hearing-answer")?.textContent.includes('+JSON.stringify(text)+')');
  const taskCount=()=>db.prepare('SELECT count(*) n FROM tasks').get().n;
  const beforeLookup=taskCount();
  assert.equal(await evaluate("Boolean(document.querySelector('#hearing-model-summary'))"),false);
  assert.equal(await evaluate("document.querySelector('.hearing-assistant').textContent.includes('不调用模型')"),true);
  await clickVisible('[data-hearing-assist="summary"]');
  await poll(()=>answerHas('核对合成环境'),'local hearing extract');
  await clickVisible('#hearing-answer [data-hearing-chapter]');
  assert.match(await evaluate("document.activeElement.textContent"),/核对合成环境/);
  await evaluate(lookup);
  await poll(()=>answerHas('纪要依据'),'local hearing question');
  await evaluate("document.querySelector('#hearing-dismiss').focus();document.querySelector('#hearing-dismiss').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
  assert.equal(await evaluate("document.activeElement.id"),'hearing-question');
  assert.equal(await evaluate("document.querySelector('#hearing-answer').textContent"),'');
  await evaluate(lookup.replace('合成环境','完全未提及的霸王龙'));
  await poll(()=>answerHas('未找到相关依据'),'no evidence, no invented answer');
  assert.equal(taskCount(),beforeLookup);
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:false});
  await clickVisible('#hearing-list-back');
  await clickVisible('[data-hearing-record="'+alternate.id+'"]');
  await poll(()=>evaluate("document.querySelector('.hearing-detail-head h2')?.textContent==='第二条合成听记'"),'next hearing on narrow viewport');
  assert.equal(await evaluate("document.querySelector('#hearing-question').value"),'');
  assert.equal(await evaluate("document.querySelector('#hearing-answer').textContent"),'');
  await clickVisible('#hearing-list-back');
  await clickVisible(JSON.parse(meetingSelector));
  await poll(()=>evaluate("document.querySelector('.hearing-detail-head h2')?.textContent==='联调合成会议'"),'original hearing on narrow viewport');
  // An earlier detail response must not overwrite the newly selected meeting.
  await evaluate('(()=>{const real=window.fetch;window.fetch=(url,...args)=>{if(String(url).includes('+
    JSON.stringify('/api/meetings/detail?id='+alternate.id)+')){window.fetch=real;return real(url,...args).then(response=>new Promise(resolve=>{window.releaseDelayedHearing=()=>resolve(response)}))}return real(url,...args)}})()');
  await evaluate('void showHearingRecord('+JSON.stringify(alternate.id)+')');
  await poll(()=>evaluate('typeof window.releaseDelayedHearing==="function"'),'first detail response delayed');
  await evaluate('showHearingRecord('+JSON.stringify(meetingId)+')');
  await evaluate('(async()=>{window.releaseDelayedHearing();await new Promise(r=>setTimeout(r,50));delete window.releaseDelayedHearing;})()');
  assert.equal(await evaluate('hearingRecords.detail.id'),meetingId);
  assert.equal(await evaluate("document.querySelector('#hearing-answer').textContent"),'');
  await clickVisible('#hearing-source-edit');
  const revisedLink='https://example.invalid/corrected-minutes';
  const beforeSource=db.prepare('SELECT summary,title FROM meetings WHERE id=?').get(meetingId);
  const setSource=url=>evaluate("(()=>{const f=document.querySelector('#hearing-source-form');f.elements.source.value="+JSON.stringify(url)+";f.querySelector('button[type=submit]').click()})()");
  await setSource('https://example.invalid/another-synthetic');
  await poll(()=>evaluate("document.querySelector('#toast').textContent.includes('另')"),'cannot reuse source link');
  await setSource(revisedLink);
  await poll(()=>evaluate("document.querySelector('.hearing-source-actions a')?.href==="+JSON.stringify(revisedLink)),'source link saved from original form');
  assert.deepEqual(db.prepare('SELECT summary,title FROM meetings WHERE id=?').get(meetingId),beforeSource);
  assert.equal((await (await hearingCall('records',{...meetingInput,idempotencyKey:'fixture-replay-corrected-link'})).json()).id,meetingId);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false});
  createTaskService(db).transition(external.id,'close',{expectedRevision:createTaskService(db).get(external.id).revision,result:'合成验收关闭'});
  await evaluate("refreshWorkbenchSqlite()");
  await poll(()=>evaluate("Array.from(document.querySelectorAll('.hearing-task-row')).some(el=>el.innerText.includes('已关闭')&&el.innerText.includes('合成会议外部确认待办'))"),'closed hearing item status');
  await clickVisible('[data-hearing-assist="followups"]');
  await poll(()=>answerHas('暂无明确的后续事项'),'closed hearing item excluded from follow-up evidence');
  await evaluate("document.querySelector('#hearing-manual-task').click()");
  await evaluate("(()=>{const f=document.querySelector('#task-form');f.elements.title.value='联调听记关联任务';f.requestSubmit()})()");
  const linked=await poll(()=>evaluate("data.tasks.find(t=>t.title==='联调听记关联任务')"),'hearing to task');
  assert.equal(linked.hearingRecordId,meetingId);
  await poll(()=>evaluate("Boolean(document.querySelector('#hearing-delete'))"),'delete action ready');
  await evaluate("document.querySelector('#hearing-delete').click();document.querySelector('#hearing-delete-confirm').click()");
  await poll(()=>evaluate('!document.querySelector('+meetingSelector+')'),'removed from hearing list');
  assert.equal((await hearingCall('records',meetingInput)).status,410);
  assert.equal((await hearingCall('tasks',confirmedInput)).status,410);
  assert.equal((await hearingCall('tasks?id='+external.id)).status,410);
  for(const id of [linked.id,external.id]) assert.equal(createTaskService(db).get(id).deletedAt,null);
  await evaluate("navigate('im');showImGroup('inbox')");
  await poll(()=>evaluate("document.querySelector('#im-search-form select[name=month] option[value=\"2026-11\"]')"),'message month options');
  const filterMonth=month=>evaluate("(()=>{const el=document.querySelector('#im-search-form select[name=month]');el.value="+JSON.stringify(month)+";el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  const visibleMessages=()=>evaluate("Array.from(document.querySelectorAll('.im-row')).map(el=>el.innerText)");
  await filterMonth('2026-11');
  await poll(async()=>{const rows=await visibleMessages();return rows.length===1&&rows[0].includes('十一月合成对照消息');},'Beijing November match only');
  await filterMonth('2026-12');
  await poll(async()=>{const rows=await visibleMessages();return rows.length===1&&rows[0].includes('联调消息');},'Beijing December match only');
  await clickVisible('[data-im-select]');
  const reminder=day+'T13:45';
  await evaluate("(()=>{const f=document.querySelector('#im-convert-form');f.elements.title.value='联调消息生成任务';f.elements.remindAt.value="+JSON.stringify(reminder)+";f.requestSubmit()})()");
  const converted=await poll(()=>evaluate("data.tasks.find(t=>t.title==='联调消息生成任务')"),'message to task');
  const convertedRow=createTaskService(db).get(converted.id);
  assert.equal(convertedRow.dueDate,null);
  assert.deepEqual(convertedRow.reminders,[{id:'im',kind:'at',at:reminder}]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM task_sources WHERE task_id=? AND source_kind='weixin'").get(converted.id).n,1);
  const compound={kind:'weixin',scope:'fixture',id:'fixture-multiple',body:'合成联调：检查方案；跟进交付'};
  const first={...compound,itemKey:'part1',draft:{title:'合成复合事项：检查方案',projectName:'集成测试项目',listName:'客户项目'}};
  const second={...compound,itemKey:'part2',draft:{title:'合成复合事项：跟进交付',projectName:'不明确'}};
  const a=intake.acceptDraft(first).task,b=intake.acceptDraft(second).task;
  assert.equal(a.projectId,project.id);assert.equal(a.listId,list.id);
  assert.equal(b.projectId,null);
  assert.equal(intake.acceptDraft(first).task.number,a.number);
  assert.equal(intake.acceptDraft(second).task.number,b.number);
  const compoundId=db.prepare('SELECT id FROM messages WHERE source_id=?').get(compound.id).id;
  await evaluate("refreshWorkbenchSqlite()");
  await evaluate("navigate('im');showImGroup('tasks')");
  await clickVisible('[data-im-select="'+compoundId+'"]');
  const secondTask='[data-im-linked-task="'+b.id+'"]';
  await poll(()=>evaluate("document.querySelector('[aria-label=\"该消息关联的任务\"]')?.textContent.includes("+JSON.stringify(a.title)+")"),'both compound items listed');
  await evaluate('data.tasks=data.tasks.filter(row=>row.id!=='+JSON.stringify(b.id)+')');
  await clickVisible(secondTask);
  await poll(()=>evaluate('document.activeElement?.dataset.task==='+JSON.stringify(b.id)),'linked action focuses exact second task');
  await clickVisible('[data-task="'+b.id+'"]');
  await poll(()=>evaluate("document.querySelector('#task-form')?.elements.title.value==="+JSON.stringify(b.title)),'open focused task editor');
  await evaluate("document.querySelector('#dialog').close()");
  db.prepare("INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,'legacy-v1.2.3',?,?,?,'ready')")
    .run('fixture-reconcile','weixin','fixture-unresolved',Date.now(),'待对账合成消息原文');
  await evaluate("navigate('im');showImGroup('tasks',1,"+JSON.stringify(compoundId)+")");
  await clickVisible('#im-archive');
  await clickVisible('[data-im-group="archive"]');
  await clickVisible('[data-im-select="'+compoundId+'"]');
  await clickVisible('#im-delete-archive');
  await clickVisible('#im-cancel-delete');
  assert.equal(db.prepare('SELECT deleted_at FROM messages WHERE id=?').get(compoundId).deleted_at,null);
  await clickVisible('#im-delete-archive');
  await clickVisible('#im-confirm-delete');
  await poll(()=>evaluate('!document.querySelector('+JSON.stringify('[data-im-select="'+compoundId+'"]')+')'),'deleted message disappears from archive');
  assert.deepEqual(db.prepare('SELECT body,state FROM messages WHERE id=?').get(compoundId),Object.assign(Object.create(null),{body:null,state:'deleted'}));
  assert.equal(intake.acceptDraft({...first,itemKey:'new-key'}).state,'deleted');
  for(const t of [a,b]) assert.equal(createTaskService(db).get(t.id).number,t.number);
  const expectedGroups=['tasks','inbox','archive'];
  const displayedGroups=()=>evaluate("Array.from(document.querySelectorAll('.im-tabs [data-im-group]')).map(t=>t.dataset.imGroup)");
  assert.deepEqual(await displayedGroups(),expectedGroups);
  for (const group of expectedGroups) {
    await clickVisible('[data-im-group="'+group+'"]');
    await poll(()=>evaluate("!imInboxRequest && !imInbox.error && imInbox.group==="+JSON.stringify(group)),'ordinary inbox group '+group);
    assert.ok(await evaluate("!document.querySelector('[data-im-select=fixture-reconcile]')"));
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:850,deviceScaleFactor:1,mobile:false});
  await poll(()=>evaluate("document.querySelector('.im-tabs')?.getBoundingClientRect().right<=innerWidth && document.documentElement.scrollWidth===innerWidth"),'three inbox tabs fit at 390px');
  assert.deepEqual(await displayedGroups(),expectedGroups);
  assert.equal(db.prepare('SELECT body FROM messages WHERE id=?').get('fixture-reconcile').body,'待对账合成消息原文');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false});

  // Historical input shapes with fictional customers. Run the normal receiver
  // and SQLite handoff, not a manually inserted or form-converted task.
  const people={weixin:{bot:'demo-bot',user:'demo-owner'}};
  const receiver=createImIntake({store:{read:()=>people,write:fn=>fn(people)},env:{}});
  const scope='workbench-synthetic-receiver';
  const client=catalog.createProject({name:'海岚平台',aliases:['海岚研究中心']});
  const education=catalog.createProject({name:'远岚学院ITP项目'});
  const samples=['海岚研究中心 准备平台交流材料 多准备些场景案例','远岚学院ITP项目对接问题沟通',
    '远岚学院ITP项目','远岚学院ITP项目对接问题沟通了吗','远岚学院ITP项目已完成接口沟通'];
  const batch=samples.map((text,i)=>({message_type:1,from_user_id:'demo-owner',to_user_id:'demo-bot',message_id:'historical-shape-'+i,
    create_time_ms:Date.now(),item_list:[{type:1,text_item:{text}}]}));
  assert.equal(receiver.receiveWeixin(people,batch),samples.length);
  assert.equal(receiver.receiveWeixin(people,batch),0);
  const intakeResults=intake.acceptLegacyState(people,{scope});
  assert.deepEqual(intakeResults.map(row=>row.state),['created','created','review','review','review']);
  const generated=intakeResults.slice(0,2).map(row=>row.task);
  assert.deepEqual(generated.map(t=>[t.title,t.projectId,t.dueDate,t.dueTime]),[
    ['海岚研究中心：准备平台交流材料',client.id,null,null],
    ['远岚学院ITP项目对接问题沟通',education.id,null,null]
  ]);
  assert.match(generated[0].notes,/多准备些场景案例/);
  assert.deepEqual(intake.acceptLegacyState(people,{scope}).map(row=>row.state),['duplicate','duplicate','review','review','review']);
  const progress=intake.applyWechatCommand({scope,id:'historical-update',body:'更新 #'+generated[0].number+'：已联系客户',receivedAt:new Date().toISOString()});
  assert.match(progress.text,/进行中/);
  assert.match(intake.applyWechatCommand({scope,id:'historical-query',body:'查询 #'+generated[0].number}).text,/进行中.*未设截止/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM task_sources WHERE source_kind='weixin' AND source_scope=?").get(scope).n,2);
  await stop();
  db.close();
  db=openDatabase(dbPath);
  await start(port);
  await cdp('Page.reload',{ignoreCache:true});
  await signIn();
  assert.equal((await hearingCall('records',{...meetingInput,idempotencyKey:'fixture-replay-new-key'})).status,410);
  assert.equal((await hearingCall('tasks?id='+external.id)).status,410);
  assert.equal(createWorkspaceAdapters(db).acceptDraft(second).state,'deleted');
  assert.equal(db.prepare('SELECT body FROM messages WHERE id=?').get(compoundId).body,null);

  assert.ok(await evaluate("data.tasks.some(t=>t.id==='"+done.id+"'&&t.done)"));
  assert.equal(createTaskService(db).get(task.id).number,task.number);
  assert.ok(createTaskService(db).get(task.id).deletedAt);
  assert.ok(await evaluate(`data.taskTemplates.some(t=>t.id===${JSON.stringify(organizer.templateId)})`));
  assert.equal(await evaluate(`data.notes.find(n=>n.id===${JSON.stringify(organizer.ideaId)})?.taskId`),organizer.linked);
  await evaluate("navigate('all')");
  for(const original of generated){
    const taskAfterRestart=createTaskService(db).get(original.id);
    assert.equal(taskAfterRestart.number,original.number);assert.equal(taskAfterRestart.dueDate,null);
    const card=await poll(()=>evaluate(`document.querySelector('[data-task="${original.id}"]')?.closest('.task-row')?.textContent||
      document.querySelector('[data-task="${original.id}"]')?.textContent`),'visible received task');
    assert.match(card,new RegExp(original.title));
  }
  assert.deepEqual(createWorkspaceAdapters(db).acceptLegacyState(people,{scope}).slice(0,2).map(row=>row.task.number),generated.map(t=>t.number));

  // Formal mode in a separate disposable workspace: save settings through the
  // actual form, read them back on the operations page, and verify hidden placeholders.
  await stop();
  db.close();
  const formalRoot=await mkdtemp(join(root,'formal-'));
  db=openDatabase(join(formalRoot,'test.sqlite'));
  const formalList=createCatalogService(db).createList({name:'正式版合成清单'});
  const formalTask=createTaskService(db).create({title:'正式版合成任务',listId:formalList.id});
  server=createPreviewServer({db,key,workbenchDirectory:folder,workspaceDirectory:formalRoot,localRelease:true});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/#niuma-open='+server.issueDesktopLaunch()});
  await poll(()=>evaluate("document.body.dataset.niumaLocalLaunch==='true'&&workbenchSqliteState.authenticated&&data.tasks.length===1"),'formal workspace loads');
  await evaluate("navigate('all');document.activeElement?.blur()");
  await poll(()=>evaluate("workbenchConnectionStream?.readyState===1"),'formal change stream connected');
  await evaluate(`globalThis.formalOriginalTaskButton=document.querySelector('[data-task="${formalTask.id}"]')`);
  const background=createTaskService(db).create({title:'后台同步合成任务'});
  await poll(()=>evaluate(`Boolean(document.querySelector('[data-task="${background.id}"]'))`),'backend changes reach an already open task page');
  assert.ok(await evaluate(`globalThis.formalOriginalTaskButton===document.querySelector('[data-task="${formalTask.id}"]')`),'SSE patches existing task row without destroying its DOM identity');
  await clickVisible('#operations-nav-link');
  await poll(()=>evaluate("document.querySelector('.operations-plan')?.innerText.includes('每天 22:00') && document.querySelector('#operations-nav-link').getAttribute('aria-current')==='page'"),'formal default schedule overview');
  assert.ok(await evaluate("!document.querySelector('.operations-workspace .control-segment,.operations-workspace .empty-mark,#view-run-records')"));
  assert.ok(await evaluate("!document.querySelector('.operations-plan button')&&!document.querySelector('.operations-plan').innerText.includes('本人微信')"));
  await evaluate("openWechatReminders()");
  await poll(()=>evaluate("document.querySelector('#wechat-reminders-form')"),'operation settings shortcut');
  assert.ok(await evaluate("!document.querySelector('#wechat-reminders-form [name=weekly],#wechat-reminders-form [name=daily]')"));
  assert.ok(await evaluate("document.querySelector('#wechat-reminders-form [name=enabled]').checked && !document.querySelector('#wechat-reminders-form [name=livePush]').checked && !document.querySelector('#wechat-reminders-form').innerText.includes('本人微信')"));
  await poll(()=>evaluate(`(()=>{
    const form=document.querySelector('#weekly-release-plan-form'), before=document.querySelector('#wechat-reminders-form');
    const [day,time,save]=Array.from(form.querySelectorAll('select,input,button')).map(el=>el.getBoundingClientRect()).filter(rect=>rect.width>5);
    return form.getBoundingClientRect().top-before.getBoundingClientRect().bottom>=15 &&
      Math.abs(day.bottom-time.bottom)<=2 && Math.abs(time.bottom-save.bottom)<=2;
  })()`),'weekly fields and save align in one row');
  assert.ok(await evaluate("document.querySelector('#report-delivery-plan-form') && document.querySelector('#report-delivery-authorize')?.disabled"));
  await evaluate("document.querySelector('#wechat-reminders-form').elements.clock.value='19:10'");
  const beforeWeekly=await evaluate("workbenchSqliteRequest('/api/settings/notifications')");
  await evaluate("(()=>{const f=document.querySelector('#weekly-release-plan-form');f.elements.weeklyDay.value='5';f.elements.weeklyClock.value='18:30';f.requestSubmit();})()");
  await poll(()=>evaluate("document.querySelector('#weekly-release-plan-status')?.innerText.includes('已保存')"),'weekly plan saves without enabling sending');
  assert.equal(await evaluate("document.querySelector('#wechat-reminders-form').elements.clock.value"),'19:10','weekly save retains unsaved notification clock');
  const afterWeekly=await evaluate("workbenchSqliteRequest('/api/settings/notifications')");
  assert.deepEqual(afterWeekly.settings,beforeWeekly.settings);
  assert.deepEqual(afterWeekly.livePush,beforeWeekly.livePush);
  assert.deepEqual(afterWeekly.reports,{...beforeWeekly.reports,revision:beforeWeekly.reports.revision+1,weeklyDay:5,weeklyClock:'18:30'});
  await evaluate("(()=>{const f=document.querySelector('#wechat-reminders-form');f.elements.clock.value='19:25';f.elements.first.value='12';f.elements.second.value='1';f.requestSubmit();})()");
  await poll(()=>evaluate("document.querySelector('#wechat-reminders-status')?.innerText.includes('已保存')"),'formal plan save');
  const plan=await evaluate("workbenchSqliteRequest('/api/operations').then(x=>({plan:x.notificationPlan,state:x.livePush.state}))");
  assert.equal(plan.plan.clock,'19:25');
  assert.equal(plan.plan.first,12);
  assert.equal(plan.state,'off');
  await evaluate("document.querySelector('#dialog').close();navigate('all');navigate('operations')");
  await poll(()=>evaluate("document.querySelector('.operations-plan')?.innerText.includes('每天 19:25')&&document.querySelector('.operations-plan')?.innerText.includes('提前 12、1 小时')"),'saved schedule visible and still not enabled');
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:800,deviceScaleFactor:1,mobile:false});
  await poll(()=>evaluate("document.querySelector('.operations-plan').getBoundingClientRect().right<=innerWidth && document.documentElement.scrollWidth===innerWidth"),'reminder layout fits at 390px');
  await evaluate("openWechatReminders()");
  await poll(()=>evaluate(`(()=>{
    const form=document.querySelector('#weekly-release-plan-form');if(!form)return false;
    const bounds=form.getBoundingClientRect(), [day,time,save]=Array.from(form.querySelectorAll('select,input,button')).map(el=>el.getBoundingClientRect()).filter(rect=>rect.width>5);
    return bounds.right<=innerWidth && day.width>0 && time.width>0 && Math.abs(day.top-time.top)<=2 &&
      save.top>=time.bottom && save.right<=bounds.right+1;
  })()`),'weekly controls fit in narrow settings');
  await evaluate("document.querySelector('#dialog').close();settings()");
  assert.ok(await evaluate("!document.querySelector('#settings-form [name=name],#personal-about')"));
  assert.match(await evaluate("document.querySelector('#sidebar-connection #sidebar-version').textContent"),/^v/);
  await evaluate("document.querySelector('#dialog').close();openListManagement('active')");
  assert.ok(await evaluate("document.querySelector('[data-list-action=archive]')&&!document.querySelector('[data-list-action=transfer],[data-list-action=remove]')"));
  console.log('Formal operations: saved reminders visible, weekly/daily report controls absent, no real push enabled, compact 390px, dead controls absent.');
  console.log('Original Vue workbench ↔ SQLite: auth, task creation/editor/checklist/tags/attachments, board stage, completion to report materials, stale conflict, hearing proofread/link, message conversion and archive tombstone, three inbox groups at 390px and hidden history preserved, template and note conversion, categories, synthetic WeChat receiver-to-UI with replay and no guessed deadlines, delete and restart persistence passed.');
} finally {
  socket?.close();
  if(child?.pid&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();const force=setTimeout(()=>child.kill('SIGKILL'),2000);try{await exited;}finally{clearTimeout(force);}}
  await stop();
  db?.close();
  await rm(root,{recursive:true,force:true});
}

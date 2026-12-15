import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createContext,runInContext} from 'node:vm';

function setup(storage=new Map()) {
  const handlers=[], elements=new Map(), requests=[];
  const node=()=>({innerHTML:"",style:{},dataset:{},isConnected:true,addEventListener(type,fn){this[type]=fn;},
    setAttribute(){},toggleAttribute(){},focus(){},showModal(){this.open=true;},close(){this.open=false;},
    querySelector:()=>node(),querySelectorAll:()=>[],classList:{toggle(){},contains(){return false;}}});
  const document={getElementById(id){if(!elements.has(id))elements.set(id,node());return elements.get(id);},
    querySelector:node,querySelectorAll:()=>[],addEventListener(type,handler){handlers.push({type,handler});}};
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
  const fakeFetch=async(path,init)=>{
    requests.push([path,init?.method??"GET"]);
    const query=new URL(path,"https://test.invalid").searchParams;
    const meeting={id:"meeting-a",title:"样例会议",recordedAt:"2026-12-10T03:00:00Z",summary:"已确认补充方案",tasks:[]};
    if(query.has("id")) return Response.json({...meeting,id:query.get("id")});
    if(query.get("before")==="next-page") return Response.json({items:[{...meeting,taskIds:["remote-a"]}]});
    if(query.has("taskIds")) return Response.json({items:[{...meeting,id:"not-the-source",taskIds:["other"]}],next:"next-page"});
    return Response.json({items:[]});
  };
  const ctx=createContext({document,localStorage,crypto:webcrypto,fetch:fakeFetch,URL,TextEncoder,TextDecoder,Blob,
    location:{hash:"",pathname:"/hearing-workbench"},clearTimeout(){},setTimeout(){},setInterval(){}});
  const run=code=>runInContext(code,ctx);
  let hearingClicks=[];
  for(const name of ['intake-rules.js','app.js','advanced.js','planner.js','reports.js','collab.js','hearing.js','private.js']) {
    const from=handlers.length;
    run(readFileSync(new URL('../dist/'+name,import.meta.url),'utf8'));
    if(name==="hearing.js") hearingClicks=handlers.slice(from).filter(x=>x.type==="click");
  }
  const click=(id,dataset={})=>hearingClicks.forEach(x=>x.handler({target:{closest:()=>({id,dataset,isConnected:true})}}));
  return {run,click,requests,elements};
}

test('会议待办手动创建、保存并跨刷新保留双向关联，不发送远端任务回执',async()=>{
  const storage=new Map();
  const {run,click,requests,elements}=setup(storage);
  run('data.tasks=[]; data.projects=[{id:"sample-project",name:"样例项目",status:"active"}]; saveWorkspace(); view="hearing"; hearingRecords.detail={id:"meeting-a",title:"样例会议",recordedAt:"2026-12-10T03:00:00Z",summary:"样例项目：已确认补充方案",tasks:[]};');
  assert.match(run('hearingTaskList(hearingRecords.detail)'),/hearing-create-manual[^>]*>.*<\/svg><span>手动创建任务<\/span>/);
  run('planner.bindTaskFields=()=>{}; planner.saveEditor=async()=>{};');
  const form=run('$("task-form")');
  const start=JSON.parse(run('JSON.stringify(hearingTaskStart(Date.now()))'));
  form.elements=Object.fromEntries(Object.entries({title:"形成样例交付清单",date:"",time:"",priority:"none",list:"project",projectId:"sample-project",
    tags:"自定义标签",notes:"从会议临时补建",startDate:start.startDate,startTime:start.startTime,repeat:"none",stage:"todo",milestone:""})
    .map(([key,value])=>[key,{value,checked:false,focus(){}}]));
  click("hearing-manual-task");
  const draft=elements.get("dialog-body").innerHTML;
  assert.doesNotMatch(draft,/id="task-reference"/);
  assert.match(draft,/关联听记.*样例会议/);
  assert.match(draft,/name="projectId"><option value="" selected>未分配项目/);
  assert.match(draft,/name="tags"[^>]*value=""/);
  await form.submit({preventDefault(){}});
  const stored=JSON.parse(storage.get("presales-compass-v1")).tasks;
  assert.equal(stored.length,1);
  assert.equal(stored[0].hearingRecordId,"meeting-a");
  assert.equal(stored[0].projectId,"sample-project");
  assert.equal(stored[0].startDate,start.startDate);
  assert.equal(stored[0].date,"");
  assert.equal(stored[0].tags,"自定义标签");
  assert.match(run('hearingTaskList(hearingRecords.detail)'),/手动补充.*查看任务/);
  assert.match(run('hearingAssistantEntries(hearingRecords.detail).tasks[0].text'),/形成样例交付清单/);
  assert.doesNotMatch(run('hearingTaskList({id:"meeting-b",tasks:[]})'),/形成样例交付清单/);
  const fresh=setup(storage);
  fresh.run('planner.bindTaskFields=()=>{}; $("task-form").elements={title:{focus(){}}}; taskEditor(data.tasks[0]);');
  assert.match(fresh.elements.get("dialog-body").innerHTML,/data-task-hearing-record="meeting-a"/);
  fresh.click("",{taskHearingRecord:"meeting-a"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fresh.run('view'),"hearing");
  assert.equal(fresh.run('hearingRecords.detail.id'),"meeting-a");
  assert.equal(requests.filter(([,method])=>method==="POST").length,0);
  assert.equal(fresh.requests.filter(([,method])=>method==="POST").length,0);
});

test('自动导入也保留来源、不重复展示，旧任务仍可从会议信息回链',()=>{
  const {run}=setup();
  run('data.tasks=[]; saveWorkspace(); const remote={id:"remote-a",title:"同步任务",status:"pending",created:"2026-12-10T06:05:00Z",dueDate:"2026-11-01",recordId:"meeting-a"}; const meeting={id:"meeting-a",title:"样例会议",tasks:[remote]}; saveHearingTasks([remote],meeting);');
  assert.equal(run('data.tasks[0].hearingRecordId'),"meeting-a");
  assert.equal(run('data.tasks[0].tags'),"");
  assert.equal(run('data.tasks[0].startDate'),undefined);
  assert.equal(run('data.tasks[0].date'),"2026-11-01");
  assert.equal(run('hearingLinkedTasks(meeting).length'),1);
  run('delete data.tasks[0].hearingRecordId; hearingRecords.items=[{id:"meeting-a",title:"样例会议",taskIds:["remote-a"]}];');
  assert.equal(run('hearingSourceForTask(data.tasks[0]).id'),"meeting-a");
});

test('旧任务刷新后从未加载页面按任务 ID 找到同一条听记，不改历史标签',async()=>{
  const storage=new Map();
  setup(storage).run('data.tasks=[{...defaultRow(),id:"hearing-remote-a",title:"旧任务",tags:"听记,客户"}]; saveWorkspace();');
  const {run,click,requests,elements}=setup(storage);
  run('planner.bindTaskFields=()=>{}; $("task-form").elements={title:{focus(){}}}; taskEditor(data.tasks[0]);');
  const markup=elements.get("dialog-body").innerHTML;
  assert.match(markup,/id="task-reference-slot"/);
  assert.match(markup,/data-task-hearing-lookup="remote-a"/);
  assert.match(markup,/name="tags"[^>]*value="听记,客户"/);
  click("",{taskHearingLookup:"remote-a"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run('view'),"hearing");
  assert.equal(run('hearingRecords.detail.id'),"meeting-a");
  assert.ok(requests.some(([path])=>path.includes("before=next-page")));
  assert.ok(requests.some(([path])=>path.endsWith("?id=meeting-a")));
  assert.ok(requests.every(([,method])=>method==="GET"));
  assert.equal(JSON.parse(storage.get("presales-compass-v1")).tasks[0].tags,"听记,客户");
});

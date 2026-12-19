"use strict";

const harnessOptInKey="niuma-harness-optin";
const harnessStages={pending:"todo",doing:"doing",waiting:"waiting"};
const harnessTaskStatus=t=>t.closedAt?"closed":t.done?"done":({todo:"pending",doing:"doing",waiting:"waiting"}[stage(t)]??"pending");
let harnessSyncRequest,harnessPreviousWorkspace,harnessPreviousDay,harnessLastSent=0;
const harnessAvailable=()=>isPersonalHearing()&&globalThis.location?.hostname==="127.0.0.1";
const harnessCanWrite=()=>localStorage.getItem(harnessOptInKey)==="1";
function harnessTaskView(t) {
  return {id:t.id,number:workspaceTaskNumber(t.id)??null,title:t.title.trim().slice(0,240),listId:t.list||"",
    projectId:t.projectId||"",status:harnessTaskStatus(t),dueDate:validDay(t.date)?t.date:"",
    dueTime:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t.time??"")&&validDay(t.date)?t.time:""};
}
function harnessSnapshot(workspace=data) {
  const now=wechatDay.format(Date.now());
  const periods=new Map();
  function append(kind,day) {
    if(!validDay(day)||!["day","week"].includes(kind)) return;
    const date=reportPeriod(kind,day).end;
    periods.set(kind+":"+date,{kind,date});
  }
  for(let i=0;i<7;i++) append("day",addDays(now,-i));
  for(let i=0;i<4;i++) append("week",addDays(now,-7*i));
  for(const date of Object.keys(workspace.reportDrafts??{}).sort().reverse().slice(0,20)) append(date.split("-")[0],date.slice(date.indexOf("-")+1));
  const reports=[...periods.values()].slice(0,20).map(({kind,date})=>{
    const draft=reportDraftFor(kind,date,workspace);
    const body=(draft.text.trim()||reviewReport({...draft,asOf:date>now?now:date},workspace).body).trim();
    return {kind,date,title:(kind==="day"?"日报":"周报")+" "+date,body:body.length>23800?body.slice(0,23800)+"\n\n[素材过长，已截断]":body};
  }).filter(row=>row.body);
  const lists=workspace.lists.filter(l=>listState(l)==="active").map(({id,name})=>({id,name}));
  const projects=(workspace.projects??[]).filter(p=>["active","planned"].includes(projectStatus(p))).map(({id,name})=>({id,name}));
  let unsettled=0;
  const tasks=workspace.tasks.filter(t=>!t.sample&&t.id?.length<=240&&t.title?.trim()&&
    !workspace.lists.some(l=>l.id===t.list&&(l.deletedAt||l.archivedAt)))
    .map(t=>{
      const row=harnessTaskView(t);
      if(!row.number) unsettled++;
      return row;
    });
  if(tasks.length>5000) throw Error("工作区超过 5000 项，请缩小同步范围后重试");
  if(unsettled) throw Error("有任务编号尚未同步");
  return {device:imDevice(),tasks,lists,projects,reports};
}
function applyHarnessResource(workspace,cmd) {
  const {action}=cmd;
  if(action==="save_report_draft") {
    if(!["day","week"].includes(cmd.kind)||!reportDayValid(cmd.date)||!cmd.body?.trim()) return {result:"invalid"};
    const id=reportKey(cmd.kind,cmd.date);
    const previous=workspace.reportDrafts?.[id];
    if(previous?.text?.trim()&&previous.text.trim()!==cmd.body.trim()&&cmd.overwrite!==true) return {result:"conflict"};
    workspace.reportDrafts??={};
    workspace.reportDrafts[id]={...previous,phase:"write",text:cmd.body};
    return {result:"applied",resource:{kind:"report",id,title:(cmd.kind==="week"?"周报":"日报")+" "+reportPeriod(cmd.kind,cmd.date).end}};
  }
  const project=action.endsWith("_project");
  if(!project&&!action.endsWith("_list")) return {result:"invalid"};
  const collection=project?(workspace.projects??=[]):workspace.lists;
  const name=cmd.title?.trim();
  if(!name||name.length>(project?60:32)) return {result:"invalid"};
  const kind=project?"project":"list";
  const existing=action.startsWith("rename_")?collection.find(row=>row.id===(project?cmd.projectId:cmd.listId)):null;
  if(action.startsWith("rename_")&&(!existing||(!project&&listState(existing)!=="active"))) return {result:"missing"};
  const n=s=>s.normalize("NFKC").trim().toLocaleLowerCase();
  if(collection.some(row=>row.id!==existing?.id&&n(row.name)===n(name))) return {result:"conflict"};
  const id=existing?.id??"harness-"+cmd.id;
  if(existing) existing.name=name;
  else collection.push(project?{id,name,status:"planned"}:{id,name,color:colors[collection.length%colors.length]});
  return {result:"applied",resource:{kind,id,title:name}};
}
function applyHarnessCommand(workspace,cmd) {
  const {action}=cmd;
  if(["create_list","rename_list","create_project","rename_project","save_report_draft"].includes(action)) return applyHarnessResource(workspace,cmd);
  if(!["create","update","complete","close","reopen","assign"].includes(action)) return {result:"invalid"};
  const hasList=Object.hasOwn(cmd,"listId"),hasProject=Object.hasOwn(cmd,"projectId");
  if(hasList&&cmd.listId&&!workspace.lists.some(l=>l.id===cmd.listId&&listState(l)==="active")||
    hasProject&&cmd.projectId&&!(workspace.projects??[]).some(p=>p.id===cmd.projectId&&["active","planned"].includes(projectStatus(p)))) return {result:"stale"};
  if(Object.hasOwn(cmd,"dueDate")&&cmd.dueDate&&!validDay(cmd.dueDate)) return {result:"invalid"};
  if(action==="create") {
    if(cmd.dueTime&&!cmd.dueDate) return {result:"invalid"};
    if(!cmd.title?.trim()) return {result:"invalid"};
    const target={id:"harness-"+cmd.id,title:cmd.title,list:cmd.listId??"",projectId:cmd.projectId??"",priority:"none",
      date:cmd.dueDate??"",time:cmd.dueTime??"",tags:"",notes:cmd.notes??"",done:false,milestone:false,completedDate:"",created:Date.now()};
    if(!hasList) target.list=autoListForNewTask(target);
    planner?.record(target,"通过 Harness 创建任务",{initial:true});
    workspace.tasks.push(target);
    return {result:"applied",target};
  }
  if(!Number.isSafeInteger(cmd.number)||cmd.number<1) return {result:"invalid"};
  const t=workspace.tasks.find(row=>workspaceTaskNumber(row.id)===cmd.number);
  if(!t||t.sample||workspace.lists.some(l=>l.id===t.list&&listState(l)!=="active")) return {result:"missing"};
  if(cmd.targetId&&cmd.targetId!==t.id||cmd.expectedTitle&&cmd.expectedTitle!==t.title) return {result:"stale"};
  if(t.closedAt&&["update","assign"].includes(action)) return {result:"stale"};
  const chosenDate=Object.hasOwn(cmd,"dueDate")?cmd.dueDate:t.date;
  if(cmd.dueTime&&!chosenDate||chosenDate&&t.startDate&&chosenDate<t.startDate) return {result:"invalid"};
  if(action==="complete") {
    const result=cmd.result||t.closureResult||"";
    delete t.closedAt;delete t.closureResult;
    completeTask(t,"done",workspace);
    if(result&&result!==t.completionResult) {t.completionResult=result;planner?.record(t,"Harness 完成结果："+result);}
  } else if(action==="close") {
    if(t.done) return {result:"stale"};
    if(!t.closedAt) {
      t.closedAt=Date.now();
      if(cmd.result) t.closureResult=cmd.result;
      planner?.record(t,cmd.result?"Harness 关闭原因："+cmd.result:"通过 Harness 关闭任务");
    }
  } else if(action==="reopen") {
    if(t.closedAt) {delete t.closedAt;delete t.closureResult;planner?.record(t,"通过 Harness 重新打开任务");}
    else if(t.done) {delete t.completionResult;completeTask(t,"todo",workspace);}
  } else {
    const previous={title:t.title,date:t.date,time:t.time,list:t.list,projectId:t.projectId,notes:t.notes};
    if(hasList) t.list=cmd.listId;
    if(hasProject) t.projectId=cmd.projectId;
    if(Object.hasOwn(cmd,"dueDate")) {t.date=cmd.dueDate;if(!t.date) {t.time="";t.remindAt="";}}
    if(Object.hasOwn(cmd,"dueTime")) t.time=cmd.dueTime;
    if(Object.hasOwn(cmd,"title")) t.title=cmd.title;
    if(Object.hasOwn(cmd,"notes")) t.notes=cmd.notes;
    if(cmd.stage&&Object.hasOwn(harnessStages,cmd.stage)) completeTask(t,harnessStages[cmd.stage],workspace);
    else if(action==="update"&&!t.done&&stage(t)==="todo"&&wechatProgressShowsWork(cmd.progress)) completeTask(t,"doing",workspace);
    if(Object.entries(previous).some(([field,value])=>value!==t[field])) planner?.record(t,"通过 Harness 更新任务字段");
    if(cmd.progress) planner?.record(t,"Harness 进展："+cmd.progress);
  }
  return {result:"applied",target:t};
}
async function pushHarnessSnapshot(force=false) {
  if(!harnessCanWrite()) return;
  const day=wechatDay.format(Date.now());
  const signature=lastWorkspaceValue;
  if(!force&&signature===harnessPreviousWorkspace&&day===harnessPreviousDay&&Date.now()-harnessLastSent<60000) return;
  const projection=harnessSnapshot();
  await collabApi("harness/sync",projection,8000);
  harnessPreviousWorkspace=signature;harnessPreviousDay=day;harnessLastSent=Date.now();
}
function syncHarnessWorkspace(force=false) {
  if(!harnessAvailable()||!harnessCanWrite()||dialog.open&&!force) return;
  if(harnessSyncRequest) return harnessSyncRequest;
  harnessSyncRequest=(async()=>{
    refreshImWorkspace();
    if(localStorage.getItem(key)!==lastWorkspaceValue) return;
    await syncWorkspaceTaskNumbers();
    await pushHarnessSnapshot(force);
    // Do not apply queued changes while a user is in a modal editor.
    if(dialog.open||!harnessCanWrite()) return;
    const device=imDevice();
    const {items}=await collabApi("harness/poll",{device},8000);
    let edited=false,reportChanged=false;
    for(const cmd of items??[]) {
      if(dialog.open||!harnessCanWrite()||localStorage.getItem(key)!==lastWorkspaceValue) break;
      if(cmd.action==="save_report_draft"&&view==="reports"&&
        (globalThis.document?.activeElement?.id==="report-text"||reportAi.busy)) continue;
      let receipt=(data.harnessReceipts??[]).find(r=>r.id===cmd.id);
      if(!receipt) {
        const next=structuredClone(data);
        const {result,target,resource}=applyHarnessCommand(next,cmd);
        receipt={id:cmd.id,result,...(target?{taskId:target.id}:{}),...(resource?{resource}:{})};
        // Save the idempotency marker with the task, before returning any receipt.
        next.harnessReceipts=[...(next.harnessReceipts??[]).slice(-1999),receipt];
        saveWorkspace(next);
        data=next;
        edited||=result==="applied";
        if(resource?.kind==="report"&&view==="reports") reportChanged||=reportKey(reportState.type,reportState.day)===resource.id;
      }
      if(receipt.taskId) await syncWorkspaceTaskNumbers();
      const target=receipt.taskId&&data.tasks.find(t=>t.id===receipt.taskId);
      const task=target&&workspaceTaskNumber(target.id)?harnessTaskView(target):undefined;
      if(receipt.taskId&&target&&!task) break; // Retry after getting a real stable number.
      await collabApi("harness/ack",{device,id:receipt.id,result:receipt.taskId&&!target?"stale":receipt.result,...(task?{task}:{}),...(receipt.resource?{resource:receipt.resource}:{})},8000);
    }
    if(edited) {
      if(view==="reports"&&reportChanged) {
        Object.assign(reportState,reportDraftFor(reportState.type,reportState.day));
        reportAi.suggestion=null;
        render();
      } else if(view==="reports") {renderNav();refreshReportAfterHearingImport();}
      else render();
      await pushHarnessSnapshot(true);
    }
  })().finally(()=>{harnessSyncRequest=null;});
  return harnessSyncRequest;
}
function openHarnessSettings() {
  const renderer=globalThis.NiumaBoardUI;
  if(typeof renderer?.mountHarnessSettings==="function"&&typeof renderer?.unmountPersonalSettings==="function") {
    settingsSubpageView("DeepSeek Harness",renderer,renderer.mountHarnessSettings,{allowed:harnessCanWrite()});
  } else settingsSubpage("DeepSeek Harness",'<p class="settings-note">启用后，将任务标题、编号、截止、项目清单和近期工作报告同步到本机罗盘服务，供独立授权的 Harness 访问。不上传备注、凭据或附件；模型仍可能接收你调用的工具结果。</p><label class="toggle-field"><input id="harness-optin" type="checkbox"'+(harnessCanWrite()?" checked":"")+'>允许这台浏览器同步到 Harness</label><p id="harness-optin-result" role="status"></p>');
  const input=$("harness-optin"),status=$("harness-optin-result");
  input.onchange=async()=>{
    input.disabled=true;
    try {
      if(input.checked) {
        localStorage.setItem(harnessOptInKey,"1");
        await syncHarnessWorkspace(true);
        status.textContent="已授权工作区同步。关闭窗口后可处理已确认的任务指令。";
      } else {
        localStorage.removeItem(harnessOptInKey);
        await harnessSyncRequest?.catch(()=>{});
        await collabApi("harness/disconnect",{device:imDevice()},8000);
        harnessPreviousWorkspace=null;
        status.textContent="已停止同步并撤销本机工作区副本。";
      }
    } catch (error) {
      if(input.checked) {localStorage.removeItem(harnessOptInKey);input.checked=false;}
      status.textContent=(error.status===404?"罗盘服务还未启用 Harness 授权。":error.message)+(input.checked?"":" 请确认服务状态；停用时也可撤销服务端令牌。");
    } finally {input.disabled=false;}
  };
}
if(harnessAvailable()) {
  const check=()=>syncHarnessWorkspace()?.catch(()=>{});
  setInterval(check,12000);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible") void check();});
  void check();
}

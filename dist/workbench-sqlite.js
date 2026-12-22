"use strict";

// Loaded only in the original-workbench SQLite review mode. The old browser
// store is never a fallback database when a server write fails.
function isWorkbenchSqlite() {
  return document.body?.dataset?.workbenchSqlite==="true";
}
const workbenchSqliteState={authenticated:false,busy:false,request:null,sessionGeneration:0,pending:false,reloading:false};
const workbenchLocalPreferences="niuma-sqlite-review-preferences-v1";
async function workbenchSqliteRequest(path,body) {
  if(!isWorkbenchSqlite()) throw Error("工作台 API 只能用于 SQLite 工作区");
  const request=globalThis.NiumaBoardUI?.requestWorkspaceJson;
  if(typeof request!=="function") throw Error("工作台 API 组件未加载，请刷新页面");
  const sessionGeneration=workbenchSqliteState.sessionGeneration;
  try {return await request(path,body);}
  catch(error) {
    if(error.status===401&&workbenchSqliteState.authenticated&&sessionGeneration===workbenchSqliteState.sessionGeneration) expireWorkbenchSession();
    throw error;
  }
}
async function workbenchSqliteUpload(file) {
  if(!workbenchSqliteState.attachmentFiles)throw Error("当前预览未启用附件文件服务");
  const stage=globalThis.NiumaBoardUI?.stageAttachment;
  if(typeof stage!=="function")throw Error("附件组件未加载，请刷新页面");
  const generation=workbenchSqliteState.sessionGeneration;
  try{return await stage({name:file.name,type:file.type??"",size:file.blob.size,blob:file.blob});}
  catch(error){
    if(error.status===401&&workbenchSqliteState.authenticated&&generation===workbenchSqliteState.sessionGeneration)expireWorkbenchSession();
    throw error;
  }
}
async function workbenchSqliteDownload(id) {
  const response=await fetch("/api/attachments/download?"+new URLSearchParams({id}),{credentials:"same-origin",redirect:"error",cache:"no-store"});
  if(!response.ok)throw Error((await response.json().catch(()=>({}))).error??"附件下载失败");
  return response.blob();
}
function applyWorkbenchSqlite(snapshot) {
  workbenchSqliteState.attachmentFiles=snapshot.attachmentFiles===true;
  const ui=globalThis.NiumaBoardUI;
  let preferences;
  try{preferences=JSON.parse(localStorage.getItem(workbenchLocalPreferences)??"null");}catch{}
  if(!workbenchSqliteState.authenticated) data.settings={...defaults,...ui.classicLegacyPreferences(snapshot.legacyLayout),...preferences};
  const projection=ui.projectClassicWorkspace(snapshot,colors,Object.keys(priorities));
  Object.assign(data,projection);
  if(Array.isArray(snapshot.taskReminders)) data.sqliteReminders=snapshot.taskReminders;
  if(snapshot.savedFilters) {
    data.customFilters=snapshot.savedFilters;
    if(typeof filterId!=="undefined"&&filterId.startsWith("saved:")&&!data.customFilters.some(row=>"saved:"+row.id===filterId))filterId="";
    if(typeof plannerFilter!=="undefined"&&plannerFilter.startsWith("saved:")&&!data.customFilters.some(row=>"saved:"+row.id===plannerFilter))plannerFilter="";
  }
  if(snapshot.organizer) {
    data.taskTemplates=snapshot.organizer.templates.filter(row=>!row.id.startsWith("builtin:")).map(row=>({...row,list:row.listId??"",projectId:row.projectId??""})).reverse();
    data.notes=snapshot.organizer.ideas.map(row=>({id:row.id,title:row.title,type:row.categoryId??"uncategorized",text:row.body,
      tags:row.tags,url:row.url,updated:row.updatedAt,taskId:row.taskId,revision:row.revision}));
    data.noteCategories=snapshot.organizer.categories.map(row=>[row.id,row.name]);
    workbenchSqliteState.ideaCategoryRevisions=new Map(snapshot.organizer.categories.map(row=>[row.id,row.revision]));
  }
  if(typeof workspaceTaskNumbers!=="undefined") {
    workspaceTaskNumbers.clear();
    for(const task of data.tasks) workspaceTaskNumbers.set(task.id,task.number);
  }
}
function setWorkbenchConnection(state) {
  const host=globalThis.document?.getElementById?.("sidebar-connection"),label=globalThis.document?.getElementById?.("sidebar-connection-text");if(!host||!label)return;
  host.hidden=false;host.dataset.state=state;label.textContent=state==="connected"?"本机已连接":state==="connecting"?"正在连接":"连接中断";
}
function arrangeWorkbenchUtilities() {
  const settings=$("settings"),brand=document.querySelector(".sidebar .brand");
  if(isLocalDesktopLaunch()){
    const version=$("sidebar-version"), status=$("sidebar-connection");
    if(version&&status&&version.parentElement!==status)status.append(version);
  }
  if(settings&&brand&&settings.parentElement!==brand) {
    settings.title="个人设置";
    settings.removeAttribute("aria-describedby");
    brand.append(settings);
  }
}
let workbenchConnectionStream,workbenchEventSubscription,sqliteWorkspaceRefreshQueue,sqliteWorkspacePointerDown=false;
const sqliteLiveTaskViews=new Set(["today","upcoming","inbox","all","done","date","week","month","timeline","board","matrix"]);
function canRefreshSqliteTaskView(current=view) {
  const active=document.activeElement;
  return current===view&&(sqliteLiveTaskViews.has(view)||view.startsWith("list:")||view.startsWith("project:"))&&
    !dialog.open&&!document.hidden&&!sqliteWorkspacePointerDown&&!(typeof draggedCard!=="undefined"&&draggedCard)&&
    (!active||active===document.body||active===document.documentElement)&&
    workbenchSqliteState.authenticated&&!workbenchSqliteState.busy&&!workbenchSqliteState.request;
}
function queueSqliteTaskRefresh(wait=160) {
  if(!workbenchSqliteState.authenticated)return;
  sqliteWorkspaceRefreshQueue??=globalThis.NiumaBoardUI.createWorkspaceRefreshQueue({
    canRefresh:()=>canRefreshSqliteTaskView(),
    refresh:()=>refreshWorkbenchSqlite({backgroundView:view}),
    setTimer:(callback,delay)=>setTimeout(callback,delay),
    clearTimer:timer=>clearTimeout(timer)
  });
  sqliteWorkspaceRefreshQueue.notify(wait);
}
function expireWorkbenchSession() {
  workbenchEventSubscription?.close();workbenchEventSubscription=undefined;workbenchConnectionStream=undefined;
  sqliteWorkspaceRefreshQueue?.stop();sqliteWorkspaceRefreshQueue=undefined;
  workbenchSqliteState.authenticated=false;workbenchSqliteState.sessionGeneration++;
  setWorkbenchConnection("offline");
  // Never replace an unsaved editor on session expiry. The next operation
  // remains blocked until the user reconnects.
  if(!dialog.open) openWorkbenchSqliteLogin();
  else if(!$("workbench-sqlite-unlock")&&typeof toast==="function") {
    workbenchSqliteState.reconnectAfterEditor=true;
    toast("工作台连接已过期，当前修改未丢失。请先保留输入，再重新连接。");
  }
}
document.addEventListener("pointerdown",()=>{sqliteWorkspacePointerDown=true;},true);
for(const event of ["pointerup","pointercancel","dragend"]) document.addEventListener(event,()=>{sqliteWorkspacePointerDown=false;},true);
globalThis.addEventListener?.("blur",()=>{sqliteWorkspacePointerDown=false;});
function observeWorkbenchConnection() {
  if(workbenchConnectionStream||typeof EventSource==="undefined")return;
  const invalidate=()=>{
    queueSqliteTaskRefresh();
    if(view==="reports"&&!dialog.open&&typeof loadSqliteReport==="function"&&sqliteReportEntry().candidateStatus&&!sqliteReportEntry().candidateBusy)
      void loadSqliteReport();
  };
  workbenchEventSubscription=globalThis.NiumaBoardUI.subscribeWorkspaceEvents({
    EventSourceImpl:EventSource,
    // A fresh read also closes the snapshot-to-subscription race, and a
    // reconnect catches changes missed while the stream was interrupted.
    onReady:()=>{setWorkbenchConnection("connected");invalidate();},
    onChanged:invalidate,
    onOffline:()=>{setWorkbenchConnection("offline");queueSqliteTaskRefresh(3000);}
  });
  workbenchConnectionStream=workbenchEventSubscription?.source;
}
// A polling read that makes no visible change must not remount interactive
// rows between pointer-down and pointer-up (or discard their keyboard focus).
function sqliteWorkbenchProjection() {
  return JSON.stringify([data.lists,data.projects,data.tasks,data.sqliteReminders,data.customFilters,
    data.taskTemplates,data.notes,data.noteCategories,workbenchSqliteState.attachmentFiles]);
}
async function refreshWorkbenchSqlite({backgroundView}={}) {
  if(!isWorkbenchSqlite()) return false;
  if(backgroundView!==undefined&&!canRefreshSqliteTaskView(backgroundView)) return null;
  if(workbenchSqliteState.request) {
    try {await workbenchSqliteState.request;} catch {return false;}
    return refreshWorkbenchSqlite({backgroundView});
  }
  const sessionGeneration=workbenchSqliteState.sessionGeneration;
  const request=workbenchSqliteRequest("/api/workspace");
  workbenchSqliteState.request=request;
  try {
    const snapshot=await request;
    if(sessionGeneration!==workbenchSqliteState.sessionGeneration)return false;
    // If interaction started in flight, preserve form values and original focus.
    // This request itself is not a competing refresh.
    if(backgroundView!==undefined){
      workbenchSqliteState.request=null;
      if(!canRefreshSqliteTaskView(backgroundView)) return null;
    }
    const first=!workbenchSqliteState.authenticated;
    const before=first?null:sqliteWorkbenchProjection();
    applyWorkbenchSqlite(snapshot);
    workbenchSqliteState.authenticated=true;workbenchSqliteState.reconnectAfterEditor=false;
    setWorkbenchConnection("connected");observeWorkbenchConnection();
    if(first||before!==sqliteWorkbenchProjection()) render();
    if(first&&view==="reports"&&typeof openReportWorkspace==="function") openReportWorkspace();
    return true;
  } catch(error) {
    if(sessionGeneration!==workbenchSqliteState.sessionGeneration)return false;
    setWorkbenchConnection("offline");
    if(error.status===401&&sessionGeneration===workbenchSqliteState.sessionGeneration) expireWorkbenchSession();
    return false;
  } finally {if(workbenchSqliteState.request===request) workbenchSqliteState.request=null;}
}
function saveWorkbenchSqlitePreferences(message) {
  try {
    const {name,showMetrics,showSidebar,sort}=data.settings;
    localStorage.setItem(workbenchLocalPreferences,JSON.stringify({name,showMetrics,showSidebar,sort}));
    render();
    if(message)toast(message);
  } catch {toast("本浏览器没有保存显示设置");}
}
function blockWorkbenchSqliteWrite() {
  toast("这项操作暂未接入 SQLite，未保存");
  void refreshWorkbenchSqlite();
}
function nativeWorkbenchDraft(row,options={}) {
  return globalThis.NiumaBoardUI.classicTaskInput(row,{makeId:uid,...options});
}
function runWorkbenchTaskCommand(command,message,options={}) {
  return runWorkbenchSqliteMutation(command.path,command.body,message,options);
}
async function runWorkbenchSqliteMutation(path,body,message,{onSaved}={}) {
  if(workbenchSqliteState.busy) return false;
  if(!workbenchSqliteState.authenticated) {
    if(dialog.open)toast("连接已过期，请保留修改内容后重新连接。");
    else openWorkbenchSqliteLogin();
    return false;
  }
  workbenchSqliteState.busy=true;
  try {
    const result=await workbenchSqliteRequest(path,body);
    onSaved?.(result);
    const refreshed=await refreshWorkbenchSqlite();
    toast(refreshed?message:(message+"，请重新打开页面读取最新数据"));
    return result;
  } catch(error) {
    if(error.status===401) toast("工作台连接已过期，本次未保存。请保留输入，再重新连接。");
    else if(error.status===409) toast("记录已变化，本次未保存。请保留修改内容，关闭后重新打开核对。");
    else toast(error.message||"SQLite 保存失败，本次未保存");
    return false;
  } finally {workbenchSqliteState.busy=false;}
}
function workbenchSqliteTaskTransition(task,action,message,options={}) {
  const ui=globalThis.NiumaBoardUI;
  return runWorkbenchTaskCommand(ui.taskCommands.transition(ui.classicTaskRef(task),action),message,options);
}
async function importDesktopBackup(file) {
  if(workbenchSqliteState.busy)return;
  workbenchSqliteState.busy=true;
  let backup,check;
  try {
    if(file.size>70*1024*1024)throw Error("备份文件超过 70 MB。当前未导入，请保留原文件。");
    try {backup=JSON.parse(await file.text());} catch {throw Error("请选择牛马罗盘导出的有效 JSON 备份。");}
    check=await workbenchSqliteRequest("/api/legacy-import/check",{backup});
  }catch(error){toast(error.message);return;}
  finally{workbenchSqliteState.busy=false;}
  const stats=[["tasks","任务"],["projects","项目"],["lists","清单"],["reports","日报和周报"],
    ["reviews","复盘"],["attachments","附件"],["ideas","灵感"],["task_templates","模板"]]
    .map(([k,label])=>label+" "+Number(check.counts[k]??0)+" 条").join(" · ");
  modal("导入备份",'<p class="settings-note">已识别：'+(check.kind==="workspace"?"新版工作区备份":"旧版 JSON 备份")+'</p><p class="settings-note">'+esc(stats)+'</p>'+
    '<p class="settings-note">仅导入到当前空工作区，不会覆盖数据。原备份和现有账号绑定不变，历史通知不会补发。</p>'+
    (check.warnings.includes("NUMBER_ASSIGNED")?'<p class="settings-note">备份中没有编号的任务会由新版分配编号。</p>':'')+
    (check.warnings.includes("LEGACY_FILTERS_REQUIRE_REVIEW")?'<p class="settings-note">部分旧筛选器无法还原。</p>':'')+
    (check.warnings.includes("UNSAFE_IDEA_URL_NOT_IMPORTED")?'<p class="settings-note">不受支持的灵感链接不会导入。</p>':'')+
    '<div class="modal-foot"><button class="secondary" id="legacy-import-cancel">取消</button>'+
    '<button class="primary" id="legacy-import-confirm">确认导入</button></div>');
  $("legacy-import-cancel").onclick=()=>settings(data.settings,"backup");
  $("legacy-import-confirm").onclick=async event=>{
    if(workbenchSqliteState.busy)return;
    const button=event.currentTarget;
    button.disabled=true;workbenchSqliteState.busy=true;
    try{
      const result=await workbenchSqliteRequest("/api/legacy-import/apply",{backup,previewId:check.previewId});
      if($("legacy-import-confirm")===button)dialog.close();
      await refreshWorkbenchSqlite();
      toast("已导入备份："+Number(result.counts.tasks)+" 条任务");
    }catch(error){toast(error.message);}
    finally{workbenchSqliteState.busy=false;button.disabled=false;}
  };
}
function isLocalDesktopLaunch() {return document.body?.dataset?.niumaLocalLaunch==="true";}
function openWorkbenchSqliteLogin() {
  if(isLocalDesktopLaunch()){
    modal("从罗盘应用打开工作台",'<p class="settings-note">请重新点「启动牛马罗盘」，或从 Mac 菜单栏的罗盘图标打开工作台。不需要输入口令。</p>');
    return;
  }
  modal("解锁牛马罗盘联调",'<form id="workbench-sqlite-unlock" class="collab-form">'+
    '<p class="settings-note">原界面现连接独立的 SQLite 验收库。请使用启动窗口显示的临时口令。</p>'+
    '<label class="field full"><span>临时口令</span><input type="password" name="key" required maxlength="256" autocomplete="off"></label>'+
    '<p id="workbench-sqlite-auth-status" role="status" class="settings-note"></p>'+
    '<div class="modal-foot"><button class="primary" type="submit">进入联调</button></div></form>');
  const form=$("workbench-sqlite-unlock"),status=$("workbench-sqlite-auth-status");
  form.elements.key.focus();
  form.onsubmit=async event=>{
    event.preventDefault();
    const button=form.querySelector("button[type=submit]");
    button.disabled=true;
    try {
      await workbenchSqliteRequest("/api/session",{key:form.elements.key.value});
      form.elements.key.value="";
      if(await refreshWorkbenchSqlite()) dialog.close();
      else if(status.isConnected) status.textContent="已验证口令，但未能读取工作区；请重试。";
    } catch(error) {
      if(status.isConnected) status.textContent=error.message;
    } finally {button.disabled=false;}
  };
}
document.addEventListener("DOMContentLoaded",()=>{
  if(!isWorkbenchSqlite()) return;
  setWorkbenchConnection("connecting");
  arrangeWorkbenchUtilities();
  void (async()=>{
    if(isLocalDesktopLaunch()&&location.hash.startsWith("#niuma-open=")){
      const ticket=location.hash.slice("#niuma-open=".length);
      history.replaceState(history.state,"",location.pathname+location.search);
      if(/^[A-Za-z0-9_-]{43}$/.test(ticket)){
        try {await workbenchSqliteRequest("/api/desktop-session",{ticket});}catch{}
      }
    }
    const ok=await refreshWorkbenchSqlite();
    if(!ok&&!isLocalDesktopLaunch()&&!$("workbench-sqlite-unlock"))openWorkbenchSqliteLogin();
  })();
  dialog.addEventListener?.("close",()=>{
    if(workbenchSqliteState.reconnectAfterEditor&&!workbenchSqliteState.authenticated&&!dialog.open){
      workbenchSqliteState.reconnectAfterEditor=false;openWorkbenchSqliteLogin();
    }
  });
  globalThis.addEventListener("focus",()=>{
    if(workbenchSqliteState.authenticated) queueSqliteTaskRefresh();
  });
});

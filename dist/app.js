"use strict";

globalThis.NiumaBoardUI?.mountOriginalWorkbenchShell?.();

const icons = {
  mic:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm0 3h18"/>',
  report:'<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 16v2m3-5v5m3-8v8"/>',
  review:'<path d="M4 11a8 8 0 1 1 1.5 6M4 6v5h5m3-3v4l3 2"/>',
  alert:'<path d="M10.5 4.4 2.9 18a1.4 1.4 0 0 0 1.2 2.1h15.8a1.4 1.4 0 0 0 1.2-2.1L13.5 4.4a1.7 1.7 0 0 0-3 0ZM12 9v4m0 3h.01"/>',
  bolt:'<path d="m13 2-8 12h6l-1 8 9-12h-6z"/>',
  chat:'<path d="M20 11a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 4-12h5a7 7 0 0 1 7 7Zm-11 0h6"/>',
  tag:'<path d="M4 4h8l8 8-8 8-8-8zm4 4h.01"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/>',
  inbox:'<path d="M4 5h16l2 10v4H2v-4zM2 15h6l2 2h4l2-2h6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  checkcircle:'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  panels:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  settings:'<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m10 3-.5 2.1-2 .9-1.8-1.1-1.8 1.8L5 8.5l-.9 2L2 11v2l2.1.5.9 2-1.1 1.8 1.8 1.8L7.5 18l2 .9.5 2.1h4l.5-2.1 2-.9 1.8 1.1 1.8-1.8L19 15.5l.9-2L22 13v-2l-2.1-.5-.9-2 1.1-1.8-1.8-1.8L16.5 6l-2-.9L14 3z"/>',
  flag:'<path d="M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sort:'<path d="M5 4h14M5 9h11M5 14h8M5 19h5"/>',
  filter:'<path d="M4 6h16M7 12h10m-7 6h4"/><circle cx="8" cy="6" r="1.5" fill="currentColor"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  external:'<path d="M13 5h6v6m0-6-8 8m7 1v5H5V6h5"/>',
  more:'<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/>',
  transfer:'<path d="M4 8h15m-4-4 4 4-4 4m5 4H5m4-4-4 4 4 4"/>',
  restore:'<path d="M4 5v6h6M4 11a8 8 0 1 1 2 7"/>',
  edit:'<path d="m14 6 4 4M4 20l4.7-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  left:'<path d="m15 6-6 6 6 6"/>',
  right:'<path d="m9 6 6 6-6 6"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'
};
const views = [
  ["today","今日","sun"], ["upcoming","最近 7 天","calendar"], ["inbox","收集箱","inbox"],
  ["all","全部任务","layers"], ["done","已完成","checkcircle"]
];
const navModules = globalThis.NiumaBoardUI?.formalNavModules ?? [
  ["task",["hearing","im","today","upcoming","inbox","all","done","filters","matrix"]],
  ["project",["projects","board","week","month","templates","collab"]],
  ["knowledge",["notes","review","reports"]]
];
const sidebarGroupIds = [...navModules.map(([id])=>id+"-module"),"list-module"];
const priorities = {high:["高优先级","red"],medium:["中优先级","amber"],low:["低优先级","blue"],none:["无优先级",""]};
const colors = ["#ad9aff","#8fa9ff","#efb783","#71dabe","#df9fdb","#f58fa8"];
const projectStatuses = {planned:"待启动",active:"进行中",paused:"已暂停",completed:"已完成"};
const defaults = {name:"我的工作空间",showMetrics:true,showSidebar:true,sort:"priority"};
const key = "presales-compass-v1";
const tabViewKey = "niuma-workbench-view-v1";
const sidebarStateKey = "niuma-workbench-sidebar-v1";
const $ = id => document.getElementById(id);
const isRemoteSyncWorkspace=()=>document.body?.dataset?.privateRemote==="true";
const uid = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
const dateKey = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
function refreshToday() {
  now=new Date();
  today=dateKey(now);
  if(view==="today") calendarMonth=new Date(now.getFullYear(),now.getMonth(),1);
  render();
}
const parseDate = d => new Date(d + "T00:00:00");
const validDay = value => typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !isNaN(parseDate(value)) && dateKey(parseDate(value))===value;
let now = new Date();
let today = dateKey(now);
const shifted = n => dateKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()+n));
const dateLabel = d => new Intl.DateTimeFormat("zh-CN",{month:"long",day:"numeric",weekday:"long"}).format(parseDate(d));
const shortDate = d => Number(d.slice(5,7)) + "/" + Number(d.slice(8,10));
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const attr = (name,val) => ' ' + name + '="' + esc(val) + '"';
const tone = color => ' style="--tone:' + color + '"';

const seedExamples = [
  ["梳理项目汇报要点与待决策事项","project","high",0,"汇报材料","14:00",false,false],
  ["核对招标评分索引与证明材料","bid","high",0,"标书","16:00",false,false],
  ["补充云平台高可用测试用例","poc","medium",0,"高可用测试","",false,false],
  ["跟进客户反馈并更新问题清单","project","medium",0,"客户沟通","",false,false],
  ["整理桌面与本周待办","personal","low",0,"个人","",false,false],
  ["整理本周售前项目进展","knowledge","medium",0,"周报","",false,true],
  ["归档本次客户会议纪要","project","none",0,"客户沟通","",false,true],
  ["提交项目阶段汇报材料","project","high",1,"材料交付","",true,false],
  ["确认 POC 测试范围与验收标准","poc","high",2,"POC 准备","",true,false],
  ["完成投标技术响应复核","bid","medium",4,"投标检查","",true,false],
  ["收集可复用的行业方案案例","","none",null,"方案沉淀","",false,false]
];

function seed() {
  const lists = [
    ["project","客户项目"],["bid","投标与方案"],["poc","POC 与测试"],
    ["knowledge","周报与知识沉淀"],["personal","个人事务"]
  ].map(([id,name],i)=>({id,name,color:colors[i]}));
  return {lists,settings:{...defaults},tasks:seedExamples.map(([title,list,priority,offset,tags,time,milestone,done])=>({
    id:uid(),title,list,priority,date:offset===null?"":shifted(offset),tags,time,milestone,done,notes:"",
    completedDate:done?today:"",created:Date.now(),sample:true
  }))};
}
function validBackup(data) {
  if (!data || !Array.isArray(data.lists) || !Array.isArray(data.tasks)) return false;
  if([data.imImportReceipts,data.imDeletedTaskIds].some(ids=>ids!==undefined&&(!Array.isArray(ids)||
    !ids.every(id=>typeof id==="string"&&/^[a-f0-9-]{36}$/.test(id))))) return false;
  const projects=data.projects??[];
  if(!Array.isArray(projects)) return false;
  if(data.taskTagNames!==undefined&&(!Array.isArray(data.taskTagNames)||!data.taskTagNames.every(validTaskTagName))) return false;
  const projectIds=new Set();
  for(const p of projects) {
    if(!p||typeof p.id!=="string"||!p.id||p.id==="*"||projectIds.has(p.id)||
       typeof p.name!=="string"||!p.name.trim()||p.name.length>60||
       (p.status!==undefined&&(typeof p.status!=="string"||!Object.hasOwn(projectStatuses,p.status)))||
       ![[p.owner,60],[p.summary,1500],[p.aliases,180]].every(([value,max])=>value===undefined||typeof value==="string"&&value.length<=max)||
       ![p.startDate,p.dueDate].every(d=>d===undefined||d===""||validDay(d))||
       (p.startDate&&p.dueDate&&p.startDate>p.dueDate)) return false;
    projectIds.add(p.id);
  }
  const ids = new Set();
  for (const l of data.lists) {
    if(!l || typeof l.id!=="string" || !l.id || ids.has(l.id) || typeof l.name!=="string" || !l.name.trim() || !colors.includes(l.color) ||
       ![l.archivedAt,l.deletedAt].every(at=>at===undefined||Number.isFinite(at)&&at>0)) return false;
    ids.add(l.id);
  }
  const taskIds = new Set();
  for (const t of data.tasks) {
    if(!t || typeof t.id!=="string" || !t.id || taskIds.has(t.id) || typeof t.title!=="string" || !t.title.trim() ||
       (t.projectId!==undefined&&t.projectId!==""&&!projectIds.has(t.projectId)) ||
       !Object.hasOwn(priorities,t.priority) || (t.list!==""&&!ids.has(t.list)) || typeof t.done!=="boolean" ||
       typeof t.milestone!=="boolean" || !["date","time","tags","notes","completedDate"].every(k=>typeof t[k]==="string") ||
       ![t.date,t.completedDate].every(d=>!d || validDay(d)) ||
       (t.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time)) || !Number.isFinite(t.created)) return false;
    taskIds.add(t.id);
  }
  const s=data.settings;
  return !s || (typeof s.name==="string" && s.name.trim() && typeof s.showMetrics==="boolean" &&
    typeof s.showSidebar==="boolean" && ["priority","date","newest"].includes(s.sort));
}
let lastWorkspaceValue;
function read() {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
    return {lists:[],projects:[],tasks:[],settings:{...defaults}};
  }
  try {
    lastWorkspaceValue=localStorage.getItem(key);
    const cached=JSON.parse(lastWorkspaceValue);
    if(validBackup(cached)) return {...cached,settings:{...defaults,...cached.settings}};
  } catch {}
  const fresh=seed();
  if(document.body?.dataset?.workbenchReview==="true") {
    fresh.projects=[{id:"review-demo-project",name:"示例：云平台交付",status:"active",owner:"验收演示",summary:"这是合成项目，不包含真实业务数据。"}];
    fresh.tasks.filter(t=>t.list==="project"||t.list==="poc").forEach(t=>t.projectId="review-demo-project");
  }
  return isRemoteSyncWorkspace()||document.body?.dataset?.niumaDesktop==="true"?{...fresh,tasks:[]}:fresh;
}
let data = read();
let advanced;
let planner;
let view = "today", selectedDate = today, filter = "any";
let calendarMonth = new Date(now.getFullYear(),now.getMonth(),1);
let collapsed = new Set();
const taskGroupPageSize=12;
const taskGroupLimits=new Map();
let toastTimer;
let lastNavView;
let sidebarRestored=false;
let sidebarScrollTop=0;
function readTabState(name) {
  try { return JSON.parse(globalThis.sessionStorage?.getItem(name)??"null"); }
  catch { return null; }
}
function saveTabState(name,value) {
  try { globalThis.sessionStorage?.setItem(name,JSON.stringify(value)); }
  catch { /* Navigation still works when tab storage is unavailable. */ }
}
function linkedView() {
  const hash=globalThis.location?.hash;
  if(hash==="#im") return "im";
  if(hash==="#hearing"||hash==="#hearing-echo") return "hearing";
}
function saveTabView() {
  saveTabState(tabViewKey,{view,date:selectedDate,filter});
}
function saveSidebarState() {
  if(!sidebarRestored) return;
  const nav=$("sidebar-navigation");
  if(nav.clientHeight) sidebarScrollTop=Math.max(0,nav.scrollTop);
  const groups=Object.fromEntries(sidebarGroupIds.map(id=>[id,Boolean($(id).open)]));
  saveTabState(sidebarStateKey,{view,groups,scrollTop:sidebarScrollTop});
}
function restoreTabView() {
  const saved=readTabState(tabViewKey);
  const previous=saved?.view;
  const linked=linkedView();
  if(linked) view=linked;
  else if(typeof previous==="string"&&(previous==="date"||previous==="lists"||
    views.some(([id])=>id===previous)||advanced?.viewEntry(previous)||
    previous.startsWith("list:")||previous.startsWith("project:"))) view=previous;
  if(view===previous) {
    if(validDay(saved.date)) {
      selectedDate=saved.date;
      const day=parseDate(selectedDate);
      if(view==="date") calendarMonth=new Date(day.getFullYear(),day.getMonth(),1);
    }
    if(Object.hasOwn(filters,saved.filter)) filter=saved.filter;
  }
  const sidebar=readTabState(sidebarStateKey);
  for(const id of sidebarGroupIds) {
    const open=sidebar?.groups?.[id];
    $(id).open=typeof open==="boolean"?open:false;
  }
  const savedSidebarView=sidebar?.view===view?view:undefined;
  lastNavView=savedSidebarView;
  render();
  if(savedSidebarView===view&&Number.isFinite(sidebar?.scrollTop)) {
    sidebarScrollTop=Math.max(0,sidebar.scrollTop);
    $("sidebar-navigation").scrollTop=sidebarScrollTop;
  }
  sidebarRestored=true;
  saveSidebarState();
}
function toast(message,undo) {
  clearTimeout(toastTimer);
  const node=$("toast");
  node.textContent=message;
  node.hidden=false;
  if(undo) {
    const button=document.createElement("button");
    button.textContent="撤销";
    button.onclick=()=>{node.hidden=true;undo();};
    node.append(button);
  }
  toastTimer=setTimeout(()=>{node.hidden=true;},undo?7500:3800);
}
function saveWorkspace(workspace=data) {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) throw Error("不能将联调数据写入旧浏览器存储");
  const value=JSON.stringify(workspace);
  const previous=lastWorkspaceValue;
  localStorage.setItem(key,value);
  lastWorkspaceValue=value;
  if(typeof recordHearingChanges==="function"&&previous) {
    try {
      const before=JSON.parse(previous);
      if(Array.isArray(before?.tasks)) recordHearingChanges(before.tasks,workspace.tasks);
    } catch { /* Keep the saved workspace intact if this optional sync fails. */ }
  }
  if(typeof scheduleImCompletionSync==="function") scheduleImCompletionSync(workspace.tasks);
  if(typeof syncIntakeCatalog==="function") void syncIntakeCatalog(workspace);
  if(typeof syncWorkspaceTaskNumbers==="function") void syncWorkspaceTaskNumbers(workspace);
  if(typeof scheduleWechatReminderSync==="function") scheduleWechatReminderSync(workspace);
  if(typeof localChanged==="function") localChanged();
}
function persist(message,undo) {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) return blockWorkbenchSqliteWrite();
  render();
  try {
    saveWorkspace();
    if(message) toast(message,undo);
  } catch {
    toast("浏览器存储写入失败，当前修改可通过设置导出");
  }
}
const listFor = id => data.lists.find(l=>l.id===id);
const listStates = {active:"使用中",archived:"已归档",trash:"历史移除"};
const listState = list => list?.deletedAt ? "trash" : list?.archivedAt ? "archived" : "active";
const activeLists = () => data.lists.filter(l=>listState(l)==="active");
const activeTasks = () => data.tasks.filter(t=>!t.closedAt&&listState(listFor(t.list))==="active");
const isInboxTask = task=>!task.list;
function isPrivateWorkspaceTask(task,workspace=data) {
  return intakeRules.isPrivateWorkspaceTask(task,workspace.lists);
}
const listOptions = current => [["","收集箱"],...activeLists().map(l=>[l.id,l.name]),
  ...(current&&listState(current)==="archived"?[[current.id,current.name+"（已归档）"]]:[])];
const projectFor = id => (data.projects??[]).find(p=>p.id===id);
const currentProject = () => view.startsWith("project:")?projectFor(view.slice(8)):undefined;
const projectName = id => projectFor(id)?.name??"未分配项目";
const projectOptions = () => [["","未分配项目"],...(data.projects??[]).map(p=>[p.id,p.name])];
const listName = id => listFor(id)?.name ?? "收集箱";
const listColor = id => listFor(id)?.color ?? "#a5a1b6";
function taskOnDay(task,day) {
  if(globalThis.NiumaBoardUI?.taskOnCalendarDay)return globalThis.NiumaBoardUI.taskOnCalendarDay(task,day);
  const first=task.startDate||task.date, last=task.date||task.startDate;
  return Boolean(first&&day>=first&&(day<last||day===last&&(day===first||task.time!=="00:00")));
}
const rowInToday = t => globalThis.NiumaBoardUI?.taskInToday ? globalThis.NiumaBoardUI.taskInToday(t,today) : taskOnDay(t,today) || (!t.done && t.date && t.date < today) || (t.done && t.completedDate === today);
const rowUpcoming = t => globalThis.NiumaBoardUI?.taskInUpcoming ? globalThis.NiumaBoardUI.taskInUpcoming(t,today,shifted(6)) : (t.date||t.startDate) >= today && (t.startDate||t.date) <= shifted(6);
const completedInWorkspace=t=>globalThis.NiumaBoardUI?.completedInTaskScope ? globalThis.NiumaBoardUI.completedInTaskScope(t,listFor(t.list)) : !t.closedAt&&t.done&&!listFor(t.list)?.deletedAt;
function scope(t) {
  if(globalThis.NiumaBoardUI?.taskInWorkspaceScope)return globalThis.NiumaBoardUI.taskInWorkspaceScope(t,listFor(t.list),{view,today,through:shifted(6),selectedDate});
  if(t.closedAt) return !listFor(t.list)?.deletedAt&&(view==="all"||view==="list:"+t.list);
  if(view.startsWith("list:")) return t.list===view.slice(5);
  if(view==="done") return completedInWorkspace(t);
  if(listState(listFor(t.list))!=="active") return false;
  if (view==="today") return rowInToday(t);
  if (view==="upcoming") return rowUpcoming(t);
  if (view==="inbox") return isInboxTask(t);
  if (view==="date") return taskOnDay(t,selectedDate);
  return true;
}
function currentTitle() {
  if(view==="date") return dateLabel(selectedDate);
  if(currentProject()) return currentProject().name;
  const tool=advanced?.viewTitle();
  if(tool) return tool;
  if(view.startsWith("list:")) return listName(view.slice(5));
  return views.find(v=>v[0]===view)?.[1] ?? "全部任务";
}
function navigate(next) {
  if(["focus","habits","private"].includes(next)) next="today";
  const changed=next!==view;
  const linked=linkedView();
  if(linked&&next!==linked) {
    const {pathname,search}=globalThis.location;
    globalThis.history?.replaceState(globalThis.history.state,"",pathname+search);
  }
  view=next;
  if(changed&&next==="reports") restoreReportDraft(true);
  if(changed&&next==="review") resetDailyReview();
  filter="any";
  collapsed.clear();
  taskGroupLimits.clear();
  if(next==="today") calendarMonth=new Date(now.getFullYear(),now.getMonth(),1);
  toggleNav(false);
  render();
  if(changed) globalThis.scrollTo?.(0,0);
  saveTabView();
  saveSidebarState();
  if(next==="reports") openReportWorkspace();
  if(next==="im") void refreshImInbox();
}
function keepCurrentNavInView(nav=$("sidebar-navigation")) {
  const selected=nav?.querySelector?.('.module-group[data-current]:not([open]) > summary')??
    nav?.querySelector?.('[aria-current="page"]');
  if(!nav?.clientHeight||!selected?.getBoundingClientRect) return;
  const frame=nav.getBoundingClientRect(), target=selected.getBoundingClientRect();
  if(target.bottom>frame.bottom-5) nav.scrollTop+=target.bottom-frame.bottom+5;
  else if(target.top<frame.top+5) nav.scrollTop-=frame.top-target.top+5;
}
const coreRegionOwners=new WeakMap();
function mountWorkbenchCore(id,model) {
  const ui=globalThis.NiumaBoardUI,host=$(id);
  if(!host) return false;
  if(typeof ui?.renderWorkbenchCore!=="function") {
    coreRegionOwners.get(host)?.unmountWorkbenchCore?.(host);
    coreRegionOwners.delete(host);
    return false;
  }
  coreRegionOwners.set(host,ui);
  ui.renderWorkbenchCore(host,model);
  return true;
}
function renderNav() {
  const scrollArea=$("sidebar-navigation");
  const scrollTop=scrollArea?.scrollTop??0;
  const currentEntry=view==="timeline"?"month":currentProject()?"projects":view;
  const inList=view==="lists"||view.startsWith("list:");
  const viewChanged=lastNavView!==view;
  const button=(id,label,leading,count)=>'<button class="nav-btn" data-view="'+esc(id)+'"'+(currentEntry===id?' aria-current="page"':'')+'>'+leading+'<span class="nav-title">'+esc(label)+'</span>'+(id==="im"?'<small data-im-nav-count title="待确认消息"'+(count==null?" hidden":"")+">"+(count??"")+"</small>":count==null?"":"<small>"+count+"</small>")+'</button>';
  const tasks=activeTasks();
  const counts={
    today:tasks.filter(t=>!t.done&&rowInToday(t)).length,
    upcoming:tasks.filter(t=>!t.done&&rowUpcoming(t)).length,
    inbox:tasks.filter(isInboxTask).length,
    hearing:advanced?.hearingCount?.(),
    im:advanced?.imNavCount?.(),
    all:tasks.filter(t=>!t.done).length, done:data.tasks.filter(completedInWorkspace).length
  };
  const ui=globalThis.NiumaBoardUI;
  const vueNavigation=typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()&&typeof ui?.renderWorkbenchNavigation==="function";
  const groups=[];
  for(const [group,ids] of navModules) {
    const active=ids.includes(currentEntry)||(group==="task"&&(inList||view==="date"));
    const section=$(group+"-module");
    const open=Boolean(section.open||active&&viewChanged);
    const buttons=ids.flatMap(id=>{
      if(isRemoteSyncWorkspace()&&["im","hearing","collab"].includes(id)||
        id==="collab"&&typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch())return [];
      const entry=views.find(row=>row[0]===id)??advanced?.viewEntry(id);
      if(!entry) return [];
      const [,label,glyph]=entry;
      const canonical=vueNavigation?ui.formalNavItem?.(id):undefined;
      return [{id,label:canonical?.formalLabel??canonical?.label??(id==="month"?"日历":label),glyph:moduleGlyphs[id]??glyph,count:counts[id],current:currentEntry===id}];
    });
    if(vueNavigation) groups.push({id:group,label:{"task":"任务管理","project":"项目与排程","knowledge":"知识与复盘"}[group],open,current:active,buttons});
    else {
      section.toggleAttribute("data-current",active);
      section.open=open;
      if(!mountWorkbenchCore(group+"-nav",{kind:"nav",buttons})) {
        $(group+"-nav").innerHTML=buttons.map(row=>button(row.id,row.label,icon(row.glyph),row.count)).join("");
      }
    }
  }
  const listsOpen=Boolean($("list-module").open||inList&&viewChanged);
  const listNav=[{id:"lists",label:"清单管理",glyph:"layers",current:currentEntry==="lists"},...activeLists().map(l=>({
    id:"list:"+l.id,label:l.name,color:l.color,count:tasks.filter(t=>!t.done&&t.list===l.id).length,current:currentEntry==="list:"+l.id
  }))];
  if(vueNavigation) {
    ui.renderWorkbenchNavigation(scrollArea,{groups,lists:{open:listsOpen,current:inList,buttons:listNav}});
    // Native details can be changed by the existing keyboard/click adapter.
    // Reconcile their open state even when virtual props have not changed.
    for(const group of groups) $(group.id+"-module").open=group.open;
    $("list-module").open=listsOpen;
  } else {
    $("list-module").toggleAttribute("data-current",inList);
    $("list-module").open=listsOpen;
    if(!mountWorkbenchCore("list-nav",{kind:"nav",buttons:listNav})) $("list-nav").innerHTML=listNav.map(l=>
      button(l.id,l.label,l.glyph?icon(l.glyph):'<i class="list-dot" style="color:'+l.color+'"></i>',l.count)).join("");
  }
  if(scrollArea?.clientHeight) {
    scrollArea.scrollTop=scrollTop;
    if(viewChanged) keepCurrentNavInView(scrollArea);
  }
  lastNavView=view;
  $("profile-name").textContent=data.settings.name;
  $("avatar").textContent=data.settings.name===defaults.name?"工":[...data.settings.name][0];
  $("crumb-current").textContent=currentTitle();
  const operationsLink=$("operations-nav-link");
  if(vueNavigation&&operationsLink) {
    if(view==="operations")operationsLink.setAttribute("aria-current","page");
    else operationsLink.removeAttribute("aria-current");
  }
}
$("sidebar-navigation").onclick=event=>{
  if(event.target.closest("#add-list")?.id==="add-list"){toggleNav(false);listEditor();return;}
  const section=event.target.closest("summary")?.parentElement;
  if(!sidebarGroupIds.includes(section?.id)) return;
  event.preventDefault();
  section.open=!section.open;
  saveSidebarState();
};
$("sidebar-navigation").onscroll=saveSidebarState;
const moduleAccents={
  today:"planning",upcoming:"planning",date:"planning",week:"planning",month:"planning",timeline:"planning",
  inbox:"neutral",all:"neutral",filters:"neutral",done:"success",hearing:"hearing",im:"neutral",operations:"planning",
  projects:"project",board:"project",lists:"project",templates:"project",matrix:"project",collab:"project",
  notes:"knowledge",review:"knowledge",reports:"report"
};
function moduleKey(id) {
  return id.startsWith("list:")?"lists":id.startsWith("project:")?"projects":id;
}
const moduleGlyphs={hearing:"note",im:"chat",operations:"clock",projects:"folder",reports:"report",review:"review",notes:"note",date:"calendar",timeline:"calendar",lists:"layers"};
const visualMark=(name,tint,kind="section")=>'<span class="visual-mark visual-mark-'+kind+'"'+attr("data-visual-tone",tint)+' aria-hidden="true">'+icon(name)+'</span>';
function pageHeading(title,summary="",actions="",context="") {
  const id=moduleKey(view);
  const glyph=moduleGlyphs[id]??(views.find(([key])=>key===id)??advanced?.viewEntry(id))?.[2];
  const marker=visualMark(glyph??"layers",moduleAccents[id]??"neutral","module");
  return '<header class="page-heading workbench-page-heading"><div class="page-heading-identity">'+marker+'<div class="page-heading-copy"><h1>'+title+'</h1>'+context+
    (summary?'<p>'+summary+'</p>':"")+'</div></div>'+(actions?'<div class="page-heading-actions">'+actions+'</div>':"")+'</header>';
}
function renderOverview(rows) {
  const header=view==="today"?"今日任务":currentTitle();
  const overview=activeListView()?.archivedAt?"已归档，可在清单管理中恢复。":
    ({upcoming:"查看今天起七天内到期的任务。",inbox:"查看尚未归入清单的任务，包含已完成项。",done:""})[view]??"";
  const date=view==="today"?'<div class="hero-date">'+icon("calendar")+esc(dateLabel(today))+'</div>':"";
  const key=moduleKey(view);
  const glyph=moduleGlyphs[key]??(views.find(([id])=>id===key)??advanced?.viewEntry(key))?.[2]??"layers";
  if(!mountWorkbenchCore("hero",{kind:"hero",title:header,summary:overview,date:view==="today"?dateLabel(today):"",glyph,tone:moduleAccents[key]??"neutral",templateAction:view==="templates"}))
    $("hero").innerHTML=pageHeading(esc(header),overview,view==="templates"?'<button type="button" class="primary tool-button" id="template-add">'+icon("plus")+'新建模板</button>':"",date);
  const metrics=view==="today"?[
    ["scheduled","今日安排","calendar","#b6a4ff",rows.filter(t=>!t.done&&!taskIsOverdue(t)).length],
    ["overdue","待补逾期","alert","#f3a2a9",rows.filter(taskIsOverdue).length],
    ["completed","今日完成","checkcircle","#87d6b6",rows.filter(t=>t.done&&t.completedDate===today).length]
  ]:[    ["open","待完成","layers","#b6a4ff",rows.filter(t=>!t.done&&!t.closedAt).length],
    ["high","高优先级","flag","#f3a2a9",rows.filter(t=>!t.closedAt&&!t.done&&t.priority==="high").length],
    ["completed","已完成","checkcircle","#87d6b6",rows.filter(t=>t.done&&!t.closedAt).length]
  ];
  $("metrics").hidden=view==="done"||!data.settings.showMetrics;
  if(mountWorkbenchCore("metrics",{kind:"metrics",rows:metrics.map(([id,label,glyph,color,count])=>({id,label,glyph,color,count,active:filter===id}))})) return;
  $("metrics").innerHTML=metrics.map(([id,label,glyph,color,count])=>'<button class="metric'+(filter===id?' selected':'')+'" data-metric="'+id+'" aria-pressed="'+(filter===id)+'"'+tone(color)+'><span class="metric-icon">'+icon(glyph)+'</span><span><strong>'+count+'</strong><small>'+label+'</small></span></button>').join("");
}
const taskIsOverdue=t=>Boolean(!t.closedAt&&!t.done&&t.date&&t.date<today);
function matchingFilter(t) {
  if(typeof globalThis.NiumaBoardUI?.taskListMatches==="function")return globalThis.NiumaBoardUI.taskListMatches(t,{view,today,filter});
  if(t.closedAt) return ["any","closed"].includes(filter);
  if(filter==="closed") return false;
  if(filter==="scheduled"&&view==="today") return !t.done&&!taskIsOverdue(t);
  if(filter==="overdue"&&view==="today") return taskIsOverdue(t);
  if(filter==="open") return !t.done&&!t.closedAt;
  if(filter==="high") return !t.done&&t.priority==="high";
  if(filter==="completed") return t.done&&(view!=="today"||t.completedDate===today);
  if(filter==="milestone") return !t.done&&t.milestone;
  return true;
}
const filters={any:"全部状态",open:"待完成",high:"高优先级",completed:"已完成",closed:"已关闭",milestone:"交付节点",scheduled:"今日安排",overdue:"待补逾期"};
const taskFilterChoices=()=>Object.entries(filters).filter(([id])=>view==="today"||!["scheduled","overdue"].includes(id))
  .map(([id,label])=>[id,view==="today"&&id==="completed"?"今日完成":label]);
const sorts={priority:"优先级",date:"截止日期",newest:"创建时间"};
function compareTasks(a,b) {
  const dateOrder=(a.date||"9999").localeCompare(b.date||"9999") || (a.time||"99:99").localeCompare(b.time||"99:99");
  if(data.settings.sort==="date") return dateOrder || b.created-a.created;
  if(data.settings.sort==="newest") return b.created-a.created;
  const order=Object.keys(priorities);
  return order.indexOf(a.priority)-order.indexOf(b.priority) || dateOrder || b.created-a.created;
}
function taskSchedule(t) {
  if(!t.date&&!t.startDate) return "";
  const displayDay=day=>{
    if(day===today) return "今天";
    const [year,month,date]=day.split("-");
    return (year===today.slice(0,4)?"":year+"年")+Number(month)+"月"+Number(date)+"日";
  };
  const time=(day,hour,label)=>'<time'+attr("datetime",day+(hour?"T"+hour:""))+'>'+esc(label)+'</time>';
  const date=t.date||t.startDate, hour=t.date?t.time:t.startTime;
  const label=displayDay(date);
  const range=t.startDate&&t.date&&(t.startDate!==t.date||t.startTime&&t.time);
  const labelAt=(date,time)=>displayDay(date)+(time?" "+time:"");
  const value=range
    ?time(t.startDate,t.startTime,labelAt(t.startDate,t.startTime))+" 至 "+time(t.date,t.time,t.startDate===t.date?t.time:labelAt(t.date,t.time))
    :time(date,hour,label+(hour?" "+hour:""));
  return '<span class="task-date'+(!t.done&&t.date<today?' late':'')+'">'+icon("calendar")+
    '<span>'+(range?"日程 ":t.date?"截止 ":"开始 ")+value+'</span></span>';
}
function workbenchTaskCard(t) {
  const [priority,color]=priorities[t.priority];
  const steps=t.steps??[],badges=[];
  if(advanced) {
    if(t.repeat&&t.repeat!=="none") badges.push({icon:"repeat",title:repeatOptions[t.repeat],chip:true});
    if(!t.closedAt&&(planner?.hasReminders(t)??(t.reminder&&t.reminder!=="none"))) badges.push({icon:"bell",title:"任务或子任务提醒",chip:true});

    if(steps.length) badges.push({title:"子任务",text:steps.filter(step=>step.done).length+"/"+steps.length});
    if(planner&&t.attachments?.length) badges.push({text:"附件 "+t.attachments.length});
  }
  const dayLabel=day=>{
    if(day===today) return "今天";
    const [year,month,date]=day.split("-");
    return (year===today.slice(0,4)?"":year+"年")+Number(month)+"月"+Number(date)+"日";
  };
  const timeRecord=(day,hour,label)=>({value:day+(hour?"T"+hour:""),label});
  const at=(day,hour)=>dayLabel(day)+(hour?" "+hour:"");
  const end=t.date||t.startDate, hour=t.date?t.time:t.startTime;
  const range=t.startDate&&t.date&&(t.startDate!==t.date||t.startTime&&t.time);
  const schedule=end?{label:range?"日程":t.date?"截止":"开始",late:!t.done&&t.date<today,
    times:range?[timeRecord(t.startDate,t.startTime,at(t.startDate,t.startTime)),timeRecord(t.date,t.time,t.startDate===t.date?t.time:at(t.date,t.time))]
      :[timeRecord(end,hour,at(end,hour))]}:null;
  return {id:t.id,title:t.title,number:t.number,status:t.closedAt?"closed":t.done?"done":(["doing","waiting"].includes(t.stage)?t.stage:"todo"),done:Boolean(t.done),closed:Boolean(t.closedAt),priority,color,list:listName(t.list),
    listColor:listColor(t.list),tags:t.tags.split(/[，,]/).map(s=>s.trim()).filter(Boolean),badges,schedule};
}
function taskHtml(t) {
  const [priority,color]=priorities[t.priority];
  const tags=t.tags.split(/[，,]/).map(s=>s.trim()).filter(Boolean);
  return '<article class="task'+(t.done&&!t.closedAt?' done':'')+'"><button '+(t.closedAt?'disabled ':'')+'class="check '+color+'" data-check="'+esc(t.id)+'" aria-pressed="'+t.done+'" aria-label="'+esc((t.done?"重新打开 ":"完成 ")+t.title)+'"><span>'+(t.done?icon("check"):"")+'</span></button>'+
    '<button class="task-open" data-task="'+esc(t.id)+'"><span class="task-title">'+esc(t.title)+'</span><span class="task-meta">'+
    (t.closedAt?' <span class="tag">已关闭</span>':taskSchedule(t))+'<span class="task-list-label"><i'+tone(listColor(t.list))+'></i>'+esc(listName(t.list))+'</span>'+
    (t.priority==="none"?"":'<span class="task-priority"'+tone("var(--"+color+")")+'>'+icon("flag")+priority+'</span>')+
    (advanced?.taskBadges(t)??"")+tags.map(tag=>'<span class="tag">'+esc(tag)+'</span>').join("")+'</span></button></article>';
}
const completedState={mode:"project",period:"all",group:null,page:1};
const completedPageSize=12;
function completedWindow(day,period) {
  if(period==="month") return [day.slice(0,7)+"-01",day];
  if(period==="week") {
    const monday=parseDate(day);
    monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
    return [dateKey(monday),day];
  }
  return null;
}
function completedSummary(tasks,mode,period,day=today) {
  if(globalThis.NiumaBoardUI?.summarizeCompleted)return globalThis.NiumaBoardUI.summarizeCompleted(tasks,data.lists,data.projects??[],mode,period,day);
  const window=completedWindow(day,period);
  const rows=tasks.filter(task=>completedInWorkspace(task)&&(!window||task.completedDate>=window[0]&&task.completedDate<=window[1]))
    .sort((a,b)=>b.completedDate.localeCompare(a.completedDate)||b.created-a.created);
  const grouping=new Map();
  for(const task of rows) {
    const id=mode==="project"?projectFor(task.projectId)?.id??"":listFor(task.list)?.id??"";
    if(!grouping.has(id)) grouping.set(id,{id,name:mode==="project"?projectName(id):listName(id),rows:[]});
    grouping.get(id).rows.push(task);
  }
  return {rows,groups:[...grouping.values()].sort((a,b)=>b.rows.length-a.rows.length||a.name.localeCompare(b.name,"zh-CN")),
    projects:new Set(rows.map(task=>projectFor(task.projectId)?.id).filter(Boolean)).size,
    lists:new Set(rows.map(task=>listFor(task.list)?.id).filter(Boolean)).size};
}
function completedRow(task,mode,selected) {
  const project=projectFor(task.projectId)?.name||"未分配项目";
  const list=listName(task.list);
  const context=selected?(mode==="project"?list:project):[project,list].filter((value,index,all)=>all.indexOf(value)===index).join(" · ");
  return '<li class="completed-result"><button class="completed-task-link" type="button"'+attr("data-task",task.id)+
    '><span class="completed-task-icon">'+icon("check")+'</span><span class="completed-task-content"><strong>'+esc(task.title)+
    '</strong><small>'+esc(context)+'</small></span><span class="completed-task-chevron">'+icon("right")+'</span></button></li>';
}
function renderCompleted() {
  const archive=globalThis.NiumaBoardUI?.buildCompletedArchive?.(data.tasks,data.lists,data.projects??[],completedState,today);
  if(archive&&mountWorkbenchCore("tasks",{kind:"completed",result:archive.model})) {
    Object.assign(completedState,{group:archive.group,page:archive.model.page,mode:archive.model.mode,period:archive.model.period});
    return;
  }
  const {mode,period}=completedState;
  const {rows,groups}=completedSummary(data.tasks,mode,period);
  const selected=groups.find(g=>g.id===completedState.group);
  if(!selected) completedState.group=null;
  const chosen=selected?.rows??rows;
  const pages=Math.max(1,Math.ceil(chosen.length/completedPageSize));
  completedState.page=Math.max(1,Math.min(pages,completedState.page));
  const page=completedState.page,start=(page-1)*completedPageSize;
  const rangeLabel={all:"全部时间",week:"本周",month:"本月"}[period];
  const groupButton=(id,label,count,pressed,glyph,tint)=>'<button type="button" class="completed-group"'+attr("data-completed-group",id)+
    attr("aria-pressed",String(pressed))+attr("data-visual-tone",tint)+'><span class="completion-group-top">'+visualMark(glyph,tint)+
    '<span class="completion-group-name">'+esc(label)+'</span></span><strong>'+count+'</strong>'+
    '<span class="completion-share" aria-hidden="true"><i'+attr("style","--share:"+(rows.length?100*count/rows.length:0)+"%")+'></i></span></button>';
  const pageButton=(id,label,glyph,disabled)=>'<button class="secondary" type="button"'+attr("id",id)+
    attr("data-completed-page",id==="completed-prev"?page-1:page+1)+(disabled?" disabled":"")+'>'+icon(glyph)+label+'</button>';
  const days=new Map();
  for(const task of chosen.slice(start,start+completedPageSize)) {
    const day=validDay(task.completedDate)?task.completedDate:"";
    if(!days.has(day)) days.set(day,[]);
    days.get(day).push(task);
  }
  const groupsHtml=rows.length?groupButton("*","全部完成",rows.length,!selected,"checkcircle","success")+groups.map(group=>
      groupButton("g:"+group.id,group.name,group.rows.length,selected?.id===group.id,
        group.id?(mode==="project"?"folder":"layers"):"inbox",group.id?(mode==="project"?"project":"planning"):"neutral")).join(""):"";
  $("tasks").innerHTML='<section class="completed-workspace completion-archive" aria-label="完成任务总览">'+
    '<div class="completion-overview"><div class="completion-summary">'+visualMark("checkcircle","success","module")+
    '<div><div class="completion-number"><strong>'+rows.length+'</strong><span> 项完成</span></div>'+
    '<p>'+rangeLabel+(groups.length?" · "+groups.length+(mode==="project"?" 个项目分组":" 个清单分组"):"")+'</p></div></div>'+
    '<div class="completion-filters"><div class="completed-mode-cards" role="group" aria-label="分组方式">'+
    [["project","按项目","folder"],["list","按清单","layers"]].map(([id,label,glyph])=>
      '<button class="completed-mode-card" type="button"'+attr("id","completed-mode-"+id)+attr("data-completed-mode",id)+
      attr("aria-pressed",String(mode===id))+'>'+icon(glyph)+label+'</button>').join("")+'</div>'+
    '<div class="completed-controls"><select id="completed-period" aria-label="完成时间范围">'+
    options([["all","全部时间"],["week","本周完成"],["month","本月完成"]],period)+'</select></div></div></div>'+
    (groupsHtml?'<section class="completion-distribution" aria-label="完成分组"><h2>'+(mode==="project"?"项目分布":"清单分布")+'</h2>'+
      '<div class="completion-group-grid">'+groupsHtml+'</div></section>':"")+
    '<section class="completion-timeline" aria-labelledby="completed-detail-title"><header class="completion-detail-head"><h2 id="completed-detail-title">'+
    esc(selected?.name??"完成明细")+'</h2><span aria-live="polite">'+chosen.length+' 项</span></header>'+
    ([...days].map(([day,items])=>'<section class="completion-day"><h3>'+icon("calendar")+
      (day?'<time'+attr("datetime",day)+'>'+esc(dateLabel(day))+(day.slice(0,4)!==today.slice(0,4)?" · "+day.slice(0,4):"")+'</time>':'<span>未记录完成日期</span>')+
      '</h3><ul class="completed-results">'+items.map(task=>completedRow(task,mode,Boolean(selected))).join("")+'</ul></section>').join("")||
      '<p class="completed-empty">这个时间范围内还没有已完成的任务。</p>')+
    (pages>1?'<footer class="completed-pagination">'+pageButton("completed-prev","上一页","left",page===1)+
      '<span tabindex="-1" id="completed-page-label" aria-live="polite">第 '+page+' / '+pages+' 页</span>'+
      pageButton("completed-next","下一页","right",page===pages)+'</footer>':"")+'</section></section>';
}
function taskGroups(rows) {
  if(typeof globalThis.NiumaBoardUI?.buildTaskListGroups==="function")
    return globalThis.NiumaBoardUI.buildTaskListGroups(rows,{view,today,filter,sort:data.settings.sort,priorityOrder:Object.keys(priorities)});
  const visible=rows.filter(matchingFilter).sort(compareTasks);
  return [
    ["overdue","已逾期",visible.filter(taskIsOverdue)],
    ["open",view==="today"?"今日安排":"待完成",visible.filter(t=>!t.closedAt&&!t.done&&!taskIsOverdue(t))],
    ["done","已完成",visible.filter(t=>!t.closedAt&&t.done)],
    ["closed","已关闭",visible.filter(t=>t.closedAt).sort((a,b)=>b.closedAt-a.closedAt)]
  ];
}
function revealTaskInList(id) {
  for(const [group,,items] of taskGroups(data.tasks.filter(scope))) {
    const offset=items.findIndex(t=>t.id===id);
    if(offset<0) continue;
    const changed=collapsed.delete(group);
    const limit=taskGroupLimits.get(group)??taskGroupPageSize;
    if(offset>=limit) taskGroupLimits.set(group,Math.ceil((offset+1)/taskGroupPageSize)*taskGroupPageSize);
    if(changed||offset>=limit) renderTasks(data.tasks.filter(scope));
    break;
  }
}
function renderTasks(rows) {
  if(view==="done") {
    $("quick").hidden=true;
    $("quick").style.display="none";
    renderCompleted();
    return;
  }
  const groups=taskGroups(rows);
  const count=groups.reduce((sum,[,,items])=>sum+items.length,0);
  $("task-caption").textContent=count+" 项";
  if(!mountWorkbenchCore("task-actions",{kind:"toolbar",filter,sort:data.settings.sort,filters:taskFilterChoices(),sorts:Object.entries(sorts)})) $("task-actions").innerHTML=
    '<span class="task-toolbar-select"><select id="task-status-filter" aria-label="筛选任务" data-control-icon="filter">'+
      options(taskFilterChoices(),filter)+'</select></span>'+
    '<span class="task-toolbar-select"><select id="task-sort-order" aria-label="排序方式" data-control-icon="sort">'+
      options(Object.entries(sorts),data.settings.sort)+'</select></span>';
  $("quick").hidden=view==="done"||Boolean(activeListView()?.archivedAt);
  $("quick").style.display=$("quick").hidden?"none":"";
  const empty=filter==="any"?(view==="today"?"今天还没有安排。可以快速新建一项任务。":"这里还没有任务"):"没有符合当前筛选的任务";
  const pages=globalThis.NiumaBoardUI?.taskListPage?.(groups,collapsed,taskGroupLimits,taskGroupPageSize);
  if(pages&&mountWorkbenchCore("tasks",{kind:"tasks",empty,groups:pages.map(({rows,...group})=>({...group,cards:rows.map(workbenchTaskCard)}))})) return;
  $("tasks").innerHTML=groups.filter(g=>g[2].length).map(([id,label,items])=>{
    const limit=taskGroupLimits.get(id)??taskGroupPageSize, hidden=collapsed.has(id);
    const remaining=items.length-limit;
    const more=remaining>0?'<div class="task-group-footer"><span>已显示 '+limit+' / '+items.length+' 项</span>'+
      '<button type="button" class="secondary" data-task-more="'+id+'" aria-controls="tasks-'+id+'">'+icon("down")+
      '再显示 '+Math.min(remaining,taskGroupPageSize)+' 项</button></div>':"";
    return '<section class="group"><button type="button" class="group-head" data-group="'+id+'" aria-controls="tasks-'+id+
      '" aria-expanded="'+!hidden+'">'+icon(hidden?"right":"down")+label+'<small>'+items.length+'</small></button>'+
      '<div id="tasks-'+id+'"'+(hidden?" hidden":"")+'>'+(hidden?"":'<div class="task-group">'+items.slice(0,limit).map(taskHtml).join("")+'</div>'+more)+'</div></section>';
  }).join("") || '<p class="empty">'+(filter==="any"?(view==="today"?"今天还没有安排。可以快速新建一项任务。":"这里还没有任务"):"没有符合当前筛选的任务")+'</p>';
}
function renderCalendar() {
  const yr=calendarMonth.getFullYear(),mo=calendarMonth.getMonth();
  const first=(calendarMonth.getDay()+6)%7;
  const last=new Date(yr,mo+1,0).getDate();
  const scheduled=activeTasks().filter(t=>!t.done&&(t.date||t.startDate));
  const cells=Array.from({length:Math.ceil((first+last)/7)*7},(_,i)=>{
    const d=new Date(yr,mo,i-first+1), day=dateKey(d);
    return {day,label:dateLabel(day),number:d.getDate(),outside:d.getMonth()!==mo,today:day===today,
      scheduled:scheduled.some(t=>taskOnDay(t,day)),selected:view==="date"&&selectedDate===day};
  });
  if(mountWorkbenchCore("calendar",{kind:"calendar",year:yr,month:mo+1,cells})) return;
  const days=cells.map(cell=>{
    const classes=["day",cell.outside?"outside":"",cell.today?"today":"",cell.scheduled?"has-task":""].join(" ");
    return '<button class="'+classes+'" data-date="'+cell.day+'" aria-label="'+esc(cell.label)+'" aria-pressed="'+cell.selected+'">'+cell.number+'</button>';
  });
  $("calendar").innerHTML='<div class="panel-title"><h2>'+icon("calendar")+'日历</h2><button class="icon-btn" data-action="today" aria-label="回到今天" title="回到今天">'+icon("target")+'</button></div>'+
    '<div class="calendar-header"><strong>'+yr+' 年 '+(mo+1)+' 月</strong><span class="calendar-nav"><button class="icon-btn" data-month="-1" aria-label="上个月">'+icon("left")+'</button><button class="icon-btn" data-month="1" aria-label="下个月">'+icon("right")+'</button></span></div>'+
    '<div class="calendar-grid">'+[..."一二三四五六日"].map(d=>'<span class="weekday">'+d+'</span>').join("")+days.join("")+'</div>'+
    '<div class="panel-foot"><button data-action="full-calendar">打开完整日历</button></div>';
}
function renderMilestones() {
  const list=activeTasks().filter(t=>!t.done&&t.milestone&&t.date).sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
  if(mountWorkbenchCore("milestones",{kind:"milestones",count:list.length,items:list.slice(0,4).map(t=>({
    id:t.id,title:t.title,list:listName(t.list),color:listColor(t.list),date:t.date,label:shortDate(t.date)
  }))})) return;
  $("milestones").innerHTML='<div class="panel-title"><h2>'+icon("flag")+'近期交付节点</h2></div><div class="milestone-list">'+
    (list.slice(0,4).map(t=>'<button class="milestone" data-task="'+esc(t.id)+'"><i class="milestone-dot"'+tone(listColor(t.list))+'></i><span><strong class="mile-title">'+esc(t.title)+'</strong><small>'+esc(listName(t.list))+'</small></span><time datetime="'+t.date+'">'+shortDate(t.date)+'</time></button>').join("")||'<p class="settings-note">为带截止日期的任务标记交付节点后即可在这里查看。</p>')+'</div>'+
    (list.length?'<div class="panel-foot"><button data-action="milestones">查看全部节点 '+list.length+' '+(list.length===1?"项":"项")+'</button></div>':"");
}
function render() {
  if(view.startsWith("project:")&&!currentProject()) view="projects";
  if(view.startsWith("list:")&&(!activeListView()||activeListView().deletedAt)) view="lists";
  const rows=data.tasks.filter(scope);
  renderNav();
  renderOverview(rows);
  const custom=advanced?.renderPanel();
  const showSidebar=view==="today"&&data.settings.showSidebar;
  $("hero").hidden=Boolean(custom)&&view!=="templates";
  $("work").setAttribute("aria-label",currentTitle());
  const toolbarHidden=Boolean(custom)||view==="done";
  document.querySelector(".task-toolbar").hidden=toolbarHidden;
  if(toolbarHidden) {
    const host=$("task-actions");
    coreRegionOwners.get(host)?.unmountWorkbenchCore?.(host);
    coreRegionOwners.delete(host);
  }
  $("tasks").hidden=Boolean(custom);
  if(custom) {
    const host=$("tasks");
    coreRegionOwners.get(host)?.unmountWorkbenchCore?.(host);
    coreRegionOwners.delete(host);
    $("quick").hidden=true; $("quick").style.display="none";
  }
  else renderTasks(rows);
  document.querySelector(".right").hidden=!showSidebar;
  document.querySelector(".canvas").classList.toggle("no-right",!showSidebar);
  if(showSidebar) {
    renderCalendar();
    renderMilestones();
  }
  advanced?.renderReminderButton();
}
const dialog=$("dialog");
let personalSettingsMount,settingsSubviewMount;
function clearSettingsSubviewMount() {
  if(!settingsSubviewMount) return;
  settingsSubviewMount.ui.unmountPersonalSettings(settingsSubviewMount.target);
  settingsSubviewMount=undefined;
}
function clearPersonalSettingsMount() {
  const host=$("personal-settings-subview");
  if(personalSettingsMount&&host&&!host.hidden) host.dispatchEvent(new Event("settings-subview-leave"));
  clearSettingsSubviewMount();
  if(!personalSettingsMount) return;
  personalSettingsMount.ui.unmountPersonalSettings(personalSettingsMount.target);
  personalSettingsMount=undefined;
}
dialog.addEventListener?.("close",()=>{if(!dialog.open) clearPersonalSettingsMount();});
function modal(title,body,headerAction="") {
  clearPersonalSettingsMount();
  const lastTaskEditor=$("task-vue-editor")??$("workbench-core-form");
  if(lastTaskEditor) globalThis.NiumaBoardUI?.unmountWorkbenchCore?.(lastTaskEditor);
  dialog.setAttribute("aria-labelledby","modal-title");
  $("dialog-body").innerHTML='<div class="modal"><div class="modal-head"><h2 id="modal-title">'+title+'</h2>'+headerAction+'<button class="icon-btn" data-close aria-label="关闭">'+icon("close")+'</button></div>'+body+'</div>';
  if(!dialog.open) dialog.showModal();
  dialog.querySelector("[data-close]").onclick=()=>dialog.close();
}
function options(values,selected) {
  return values.map(([id,label])=>'<option'+attr("value",id)+(id===selected?" selected":"")+'>'+esc(label)+'</option>').join("");
}
function field(label,content,full=false) {
  return '<label class="field'+(full?' full':'')+'"><span>'+label+'</span>'+content+'</label>';
}
function defaultRow() {
  const boardDefaults=view==="board"?advanced?.boardDefaults():null;
  const list=activeListView();
  return {
    id:uid(), title:"", list:boardDefaults?.list??(list&&!list.archivedAt?list.id:""), priority:"none",
    projectId:boardDefaults?.projectId??currentProject()?.id??"",
    date:view==="date"?selectedDate:["today","upcoming"].includes(view)?today:"",
    time:"",tags:"",notes:"",done:false,milestone:false,completedDate:"",created:Date.now()
  };
}
function reconcileNewTask(t) {
  if(view==="done" || (view==="inbox"&&t.list) || (view.startsWith("list:")&&view.slice(5)!==t.list) ||
     (view==="date"&&!taskOnDay(t,selectedDate)) || (view==="today"&&!rowInToday(t)) || (view==="upcoming"&&!rowUpcoming(t))) {
    view=t.list?"list:"+t.list:"inbox";
    collapsed.clear();
    taskGroupLimits.clear();
  }
  if(!matchingFilter(t)) filter="any";
  revealTaskInList(t.id);
}
function autoListForNewTask(task) {
  const project=task.projectId || (typeof projectAssignmentIndex==="function"&&intakeRules.matchTaskProject(task,projectAssignmentIndex()));
  return intakeRules.matchTaskList(task,activeLists(),{hasProject:!!project});
}
function taskEditor(existing,preset) {
  const t=existing??{...defaultRow(),...planner?.taskDefaults(),...preset};
  const list=listFor(t.list);
  const sqlite=typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
  const automaticListOption=existing?null:"auto-"+t.id;
  const automaticProjectOption=sqlite&&!existing?"auto-project-"+t.id:null;
  const editorProjectOptions=[...(automaticProjectOption?[[automaticProjectOption,"自动分配"]]:[]),...projectOptions()];
  const explicitUnassigned=view==="board"&&typeof boardProject!=="undefined"&&boardProject==="";
  const editorProjectValue=t.projectId||(explicitUnassigned?"":automaticProjectOption||"");
  const editorListOptions=[...(automaticListOption?[[automaticListOption,"自动分配"]]:[]),...listOptions(existing?list:null)];
  const hearingSource=typeof hearingSourceForTask==="function"?hearingSourceForTask(t):null;
  if(list?.deletedAt) return toast("请先到清单管理的「已归档」恢复该清单");
  const referenceButton=existing?'<span id="task-reference-slot"></span>':"";
  const ui=globalThis.NiumaBoardUI;
  const readOnly=Boolean(sqlite&&existing&&(t.done||t.closedAt)&&typeof ui?.renderWorkbenchTaskEditor==="function");
  if(typeof ui?.renderWorkbenchTaskEditor==="function") {
    modal(existing?"任务详情":"新建任务",'<div id="task-vue-editor" style="display:contents"></div>',referenceButton);
    const fieldModel=(name,label,value,options)=>({name,label,value,options});
    const dateModel=(name,label,type)=>({name,label,type,value:t[name]??""});
    const activity=existing&&planner?activityEntries(t).map(({when,message})=>{
      const at=new Date(when);
      if(!Number.isFinite(at.getTime())) return {message};
      return {message,date:at.toISOString(),label:at.toLocaleString("zh-CN",{hour12:false,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"})};
    }):[];
    ui.renderWorkbenchTaskEditor($("task-vue-editor"),{
      id:t.id,title:t.title,existing:Boolean(existing),tags:t.tags,notes:t.notes,hearing:hearingSource,closed:Boolean(t.closedAt),done:Boolean(t.done),readOnly,
      personal:document.body?.dataset?.hearingPersonal==="true",milestone:Boolean(t.milestone),advanced:Boolean(advanced),planner:Boolean(planner),
      info:[
        fieldModel("list","所属清单",t.list||automaticListOption||"",editorListOptions),
        fieldModel("projectId","所属项目",editorProjectValue,editorProjectOptions),
        fieldModel("priority","优先级",t.priority,Object.entries(priorities).map(([id,value])=>[id,value[0]]))
      ],
      schedule:[...(planner?[dateModel("startDate","开始日期","date"),dateModel("startTime","开始时间","time")]:[]),
        dateModel("date","截止日期","date"),dateModel("time","结束时间","time")],
      stateFields:advanced?[fieldModel("repeat","重复",t.repeat??"none",Object.entries(repeatOptions)),
        ...(!t.closedAt&&!t.done?[fieldModel("stage","状态",stage(t),Object.entries(stages).filter(([k])=>k!=="done"))]:[])]:[],
      steps:t.steps??[],reminders:planner?taskReminders(t):[],
      reminderChoices:planner?Object.entries(reminderSlots):advanced?Object.entries(reminderOptions):[],
      reminderMode:t.reminder??"none",activity
    });
  } else modal(existing?"任务详情":"新建任务",'<form id="task-form"><div class="task-editor-body">'+
    field("任务名称",'<input name="title" maxlength="120" required'+attr("value",t.title)+'>')+
    (hearingSource?'<div class="task-hearing-source" aria-label="关联听记"><span class="task-hearing-caption">'+icon("note")+'关联听记</span>'+
      (hearingSource.deleted?'<span class="task-hearing-value">原听记已删除</span>':!existing?'<span class="task-hearing-value"'+attr("title",hearingSource.title)+'>'+esc(hearingSource.title)+'</span>':
        '<button type="button" class="task-hearing-link"'+(hearingSource.id?attr("data-task-hearing-record",hearingSource.id):attr("data-task-hearing-lookup",hearingSource.remoteId))+
          attr("title",hearingSource.title)+'><span>'+esc(hearingSource.title)+'</span>'+icon("right")+'</button>')+'</div>':"")+
    '<div class="task-editor-columns"><div class="task-editor-column">'+
      '<div class="fields" role="group" aria-label="任务信息">'+
        field("所属清单",'<select name="list">'+options(editorListOptions,t.list||automaticListOption||"")+'</select>')+
        field("所属项目",'<select name="projectId">'+options(editorProjectOptions,editorProjectValue)+'</select>')+
        field("优先级",'<select name="priority">'+options(Object.entries(priorities).map(([id,value])=>[id,value[0]]),t.priority)+'</select>')+
        taskTagFields(t)+
        field("备注",'<textarea name="notes" rows="3" maxlength="3000">'+esc(t.notes)+'</textarea>',true)+
      '</div>'+(advanced?.taskStepFields(t)??"")+(planner?.attachmentFields()??"")+
    '</div><div class="task-editor-column">'+
      '<div class="fields" role="group" aria-label="时间与状态">'+
        (planner?.rangeFields(t)??"")+
        field("截止日期",'<input type="date" name="date" min="1900-01-01" max="9999-12-31"'+attr("value",t.date)+'>')+
        field("结束时间",'<input type="time" name="time"'+attr("value",t.time)+'>')+
        (advanced?.taskStatusFields(t)??"")+
      '</div><label class="toggle-field"><input type="checkbox" name="milestone"'+(t.milestone?" checked":"")+'>标记为交付节点</label>'+
      (advanced?.taskReminderFields(t)??"")+(existing?(planner?.activityFields(t)??""):"")+
    '</div></div></div>'+
    '<div class="modal-foot">'+(existing?'<button type="button" class="secondary danger" id="delete-task">删除</button>'+(document.body?.dataset?.hearingPersonal==="true"?"":'<button type="button" class="secondary" data-collab-task="'+esc(t.id)+'">发起协作</button>')+'':'')+
    (t.closedAt?'<button type="button" class="secondary" id="reopen-closed-task">重新打开任务</button><button type="button" class="secondary" id="finish-closed-task">标为已完成</button>':"")+
    '<button type="submit" class="primary">保存任务</button></div></form>',referenceButton);
  const form=$("task-form");
  if(existing&&typeof syncWorkspaceTaskNumbers==="function") {
    const slot=$("task-reference-slot");
    void (sqlite?Promise.resolve():syncWorkspaceTaskNumbers()).then(()=>{
      if(!slot?.isConnected||typeof intakeRules==="undefined") return;
      const reference=intakeRules.taskReference(workspaceTaskNumber(t.id));
      if(!reference) return;
      slot.innerHTML='<button id="task-reference" type="button" class="task-reference" aria-label="复制任务编号 '+esc(reference)+'" title="复制任务编号">'+icon("copy")+'<span>'+esc(reference)+'</span></button>';
      $("task-reference").addEventListener("click",async event=>{
        const button=event.currentTarget;
        try {
          await navigator.clipboard.writeText(reference);
          toast("已复制任务编号 "+reference);
        } catch {
          const selection=window.getSelection(),range=document.createRange();
          range.selectNodeContents(button.querySelector("span"));
          selection.removeAllRanges();
          selection.addRange(range);
          toast("已选中编号，请手动复制");
        }
      });
    });
  }
  const openedWorkspace=lastWorkspaceValue;
  const taskEditorIsCurrent=()=>localStorage.getItem(key)===lastWorkspaceValue&&
    (!existing||openedWorkspace===lastWorkspaceValue||data.tasks.find(task=>task.id===t.id)===existing);
  const staleTaskEditor=()=>toast("任务在其他页面已更新。先关闭详情，再打开查看最新状态。");
  if(readOnly) {
    $("dismiss-task-detail").onclick=()=>dialog.close();
    $("dismiss-task-detail").focus();
    planner?.bindTaskFields(form,t,{readOnly:true});
  } else {
    form.elements.title.focus();
    bindTaskTagChooser(form);
    advanced?.bindTaskFields(form);
    planner?.bindTaskFields(form,t);
  }
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(readOnly)return;
    const submit=form.querySelector("[type=submit]");
    if(submit.disabled) return;
    if(!sqlite&&!taskEditorIsCurrent()) return staleTaskEditor();
    const title=form.elements.title.value.trim();
    if(!title) return reportInput(form.elements.title,"请输入任务名称");
    if(!existing&&t.hearingRecordId&&typeof isHearingRecordDeleted==="function"&&isHearingRecordDeleted(t.hearingRecordId)) {
      return toast("原听记已删除，无法创建关联任务");
    }
    const date=form.elements.date.value;
    if(!date && (form.elements.time.value || form.elements.milestone.checked || advanced?.needsDate(form))) return reportInput(form.elements.date,"设置时间、重复、提醒或交付节点时，请填写截止日期");
    const next={...t,title,date,list:form.elements.list.value,priority:form.elements.priority.value,time:form.elements.time.value,
      projectId:form.elements.projectId.value,
      tags:splitTaskTags(form.elements.tags.value).join("，"),notes:form.elements.notes.value.trim(),milestone:form.elements.milestone.checked};
    const automatic=Boolean(automaticListOption&&next.list===automaticListOption);
    const automaticProject=Boolean(automaticProjectOption&&next.projectId===automaticProjectOption);
    if(automaticProject) next.projectId="";
    if(automatic) next.list=sqlite?"":autoListForNewTask({...next,list:""});
    if(!existing||title!==t.title||next.list!==t.list||next.projectId!==(t.projectId??"")||next.notes!==t.notes||next.tags!==t.tags) next.sample=false;
    if(planner&&!planner.readRange(form,next)) return;
    advanced?.readTaskFields(form,t,next);
    if(sqlite) {
      try {planner?.readReminders(form,next);} catch(error) {return toast(error.message);}
      const draft=nativeWorkbenchDraft(next,{automaticList:automatic,automaticProject});
      submit.disabled=true;
      let prepared;
      try {
        prepared=await planner?.prepareSqliteAttachments(form);
        if(!form.isConnected||!dialog.open)return;
        const command=globalThis.NiumaBoardUI.classicTaskSave(t,draft,Boolean(existing),prepared?.edit);
        await runWorkbenchTaskCommand(command,existing?"已保存任务":"已新建任务",{onSaved:()=>{if(form.isConnected)dialog.close();}});
      } catch(error) {toast(error.message||"附件保存失败");}
      finally {await prepared?.release();submit.disabled=false;}
      return;
    }
    if(planner) {
      submit.disabled=true;
      try { await planner.saveEditor(form,next); }
      catch(error) { toast(error.message);return; }
      finally { submit.disabled=false; }
    }
    if(!taskEditorIsCurrent()) return staleTaskEditor();
    const destination=listFor(next.list);
    if(next.list&&(!destination||destination.deletedAt||destination.archivedAt&&existing?.list!==next.list)) {
      return toast("所属清单已变更，请重新打开任务后选择可用清单");
    }
    if(existing&&!data.tasks.some(task=>task.id===t.id)) return toast("任务已移除，请重新打开任务列表");
    if(next.projectId&&!projectFor(next.projectId)) next.projectId="";
    planner?.recordSave(existing,next);
    const savedTags=splitTaskTags(next.tags).filter(validTaskTagName);
    if(savedTags.length) data.taskTagNames=[...new Set([...(data.taskTagNames??[]),...savedTags])];
    if(existing) data.tasks=data.tasks.map(task=>task.id===t.id?next:task);
    else {data.tasks.push(next);advanced?.onTaskCreated(next);reconcileNewTask(next);}
    if(form.isConnected) dialog.close();
    persist(existing?"已保存任务":"已新建任务");
  });
  if(t.closedAt) $("finish-closed-task").onclick=()=>{
    if(sqlite) return workbenchSqliteTaskTransition(t,"complete","已标为完成",{onSaved:()=>dialog.close()});
    if(!taskEditorIsCurrent()) return staleTaskEditor();
    const live=data.tasks.find(task=>task.id===t.id);
    if(!live?.closedAt) return;
    finishTaskWithResult(live);
    dialog.close();
    persist("已标为完成");
  };
  if(t.closedAt||readOnly&&t.done) $("reopen-closed-task").onclick=()=>{
    if(sqlite) return workbenchSqliteTaskTransition(t,"reopen","已重新打开任务",{onSaved:()=>dialog.close()});
    if(localStorage.getItem(key)!==lastWorkspaceValue) return toast("其他标签页已更新，请刷新后再试");
    const live=data.tasks.find(task=>task.id===t.id);
    if(!live?.closedAt) return;
    delete live.closedAt;
    delete live.closureResult;
    planner?.record(live,"重新打开已关闭任务");
    dialog.close();
    persist("已重新打开任务");
  };
  if(existing) $("delete-task").onclick=()=>{
    if(sqlite) return workbenchSqliteTaskTransition(t,"delete","任务已删除",{onSaved:()=>dialog.close()});
    data.tasks=data.tasks.filter(task=>task.id!==t.id);
    if(typeof setImTaskDeleted==="function") setImTaskDeleted(t,true);
    dialog.close();
    persist("任务已删除",()=>{
      const restored={...t,list:listFor(t.list)?.id??"",projectId:projectFor(t.projectId)?.id??""};
      planner?.record(restored,"恢复任务");
      data.tasks.push(restored);
      if(typeof setImTaskDeleted==="function") setImTaskDeleted(restored,false);
      persist("已恢复任务");
      if(typeof restoreHearingTask==="function") restoreHearingTask(restored);
    });
  };
}
function reportInput(input,message) {
  input.setCustomValidity(message);
  input.reportValidity();
  input.setCustomValidity("");
}
function activeListView() {
  return view.startsWith("list:")?listFor(view.slice(5)):undefined;
}
let listTab="active";
function openListManagement(tab) {
  listTab=tab==="active"?"active":"archived";
  navigate("lists");
}
function openWorkbenchCoreDialog(title,model) {
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderWorkbenchCoreDialog!=="function") return false;
  modal(title,'<div id="workbench-core-form" style="display:contents"></div>');
  ui.renderWorkbenchCoreDialog($("workbench-core-form"),model);
  return true;
}
function listEditor(existing) {
  const title=existing?"编辑清单":"新建清单",name=existing?.name??"",color=existing?.color??colors[data.lists.length%colors.length];
  const colorChoices=colors.map((id,index)=>[id,["紫色","蓝色","橙色","绿色","粉色","红色"][index]]);
  if(!openWorkbenchCoreDialog(title,{kind:"list",existing:Boolean(existing),name,color,colors:colorChoices})) modal(title,'<form id="list-form"><div class="fields">'+
    field("清单名称",'<input name="name" required maxlength="32"'+attr("value",existing?.name??"")+'>',true)+
    field("清单颜色",'<select name="color">'+options(colors.map((c,i)=>[c,["紫色","蓝色","橙色","绿色","粉色","红色"][i]]),existing?.color??colors[data.lists.length%colors.length])+'</select>',true)+
    '</div><div class="modal-foot">'+(existing?'<button type="button" class="secondary" data-view="lists" id="open-list-manager">清单管理</button>':'')+'<button class="primary">保存清单</button></div></form>');
  const form=$("list-form");
  form.elements.name.focus();
  if(existing) $("open-list-manager").onclick=()=>{
    listTab=listState(listFor(existing.id))==="active"?"active":"archived";
    dialog.close();
  };
  let pendingSqliteSave=false;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(pendingSqliteSave) return;
    const name=form.elements.name.value.trim();
    if(!name) return reportInput(form.elements.name,"请输入清单名称");
    const live=existing&&listFor(existing.id);
    if(existing&&(!live||live.deletedAt)) return toast("该清单已移出，请刷新后重试");
    if(document.body?.dataset?.workbenchSqlite==="true") {
      const submit=form.querySelector(".modal-foot .primary");
      pendingSqliteSave=true;
      submit.disabled=true;
      try {
        const patch={name,color:form.elements.color.value};
        const {list}=await workbenchSqliteRequest(existing?"/api/lists/update":"/api/lists/create",
          existing?{id:existing.id,patch}:patch);
        const active=form.isConnected&&dialog.open;
        if(active) dialog.close();
        let loaded;
        try { loaded=await refreshWorkbenchSqlite(); }
        catch { return toast("清单已保存，暂未刷新工作区。"); }
        if(loaded===false) return toast("清单已保存，暂未刷新工作区。");
        if(active) navigate("list:"+list.id);
        toast("已保存清单");
      } catch(error) { toast(error?.message||"保存清单失败，请重试"); }
      finally { pendingSqliteSave=false;submit.disabled=false; }
      return;
    }
    const next={...live,id:live?.id??uid(),name,color:form.elements.color.value};
    if(existing) data.lists=data.lists.map(l=>l.id===existing.id?next:l);
    else data.lists.push(next);
    dialog.close();
    navigate("list:"+next.id);
    persist("已保存清单");
  };
}
function changeListState(list,action) {
  const expected=listState(list);
  if(action!=="archive"&&action!=="restore") return;
  if(action==="archive"&&expected!=="active"||action==="restore"&&expected==="active") return;
  const apply=()=>{
    const live=listFor(list.id);
    if(!live||listState(live)!==expected) return toast("清单状态已变更，请重新操作");
    if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) return runWorkbenchSqliteMutation("/api/lists/"+action,{id:live.id},
      action==="archive"?"清单已归档":"清单已恢复",{onSaved:()=>{dialog.close();listTab=action==="archive"?"archived":"active";}});
    if(action==="archive") live.archivedAt=Date.now();
    if(action==="restore") {
      if(live.deletedAt) delete live.deletedAt;
      else delete live.archivedAt;
    }
    dialog.close();
    openListManagement(listState(live));
    persist(action==="archive"?"清单已归档":"清单已恢复");
  };
  if(action==="restore") return apply();
  const [title,description]=["归档清单","清单及任务将移出日常工作视图，可随时恢复。"];
  if(typeof openCatalogConfirmation!=="function"||!openCatalogConfirmation(title,{kind:"list-archive",name:list.name})) modal(title,'<p>「'+esc(list.name)+'」'+description+'</p><div class="modal-foot">'+
    '<button class="secondary" id="list-action-cancel">取消</button><button class="primary" id="list-action-confirm">'+title+'</button></div>');
  $("list-action-cancel").onclick=()=>dialog.close();
  $("list-action-confirm").onclick=apply;
}
function transferListTasks(list,remove) {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) return toast("清单批量转移及永久删除尚未接入本次联调");
  const title=remove?"永久删除清单":"转移清单任务";
  const expected=listState(list);
  if(remove?expected==="active":expected==="trash") return toast("请先归档或恢复清单，再进行此操作");
  const count=data.tasks.filter(t=>t.list===list.id).length;
  const targets=listOptions().filter(([id])=>id!==list.id);
  if(typeof openCatalogConfirmation!=="function"||!openCatalogConfirmation(title,{kind:"list-transfer",name:list.name,count,remove,targets})) modal(title,'<form id="list-transfer-form"><p>「'+esc(list.name)+'」有 '+count+' 项任务。'+
    (remove?"删除后无法恢复该清单。":"任务将移至选定清单。")+
    (count?" 任务不会删除，将移至下方选择的位置，并保留原有项目关联。":"")+'</p>'+
    (count?field("任务转移到",'<select name="destination">'+options(targets,"")+'</select>',true):"")+
    '<div class="modal-foot"><button type="button" class="secondary" id="list-transfer-cancel">取消</button><button class="primary">'+title+'</button></div></form>');
  $("list-transfer-cancel").onclick=()=>dialog.close();
  $("list-transfer-form").onsubmit=event=>{
    event.preventDefault();
    const id=event.currentTarget.elements.destination?.value??"";
    const live=listFor(list.id), target=listFor(id);
    if(!live||listState(live)!==expected||data.tasks.filter(t=>t.list===list.id).length!==count||
       id&&(!target||target.id===list.id||listState(target)!=="active")) return toast("清单状态或任务数量已变化，请重新操作");
    const tasks=data.tasks.map(task=>{
      if(task.list!==list.id) return task;
      const moved={...task,list:id};
      planner?.recordSave(task,moved);
      return moved;
    });
    const lists=remove?data.lists.filter(l=>l.id!==list.id):data.lists;
    const message=remove?(count?"清单已删除，任务已移至「"+listName(id)+"」":"空清单已删除"):"任务已移至「"+listName(id)+"」";
    if(commitOrganizer({...data,tasks,lists},message)) dialog.close();
  };
}
function splitTaskTags(value="") {
  return [...new Set(value.split(/[,，]/).map(token=>token.trim()).filter(Boolean))];
}
function validTaskTagName(name) {
  return typeof name==="string"&&name.trim()===name&&name.length>0&&name.length<=100&&!/[,，\r\n]/.test(name);
}
function taskTagInventory(workspace=data) {
  const counts=new Map((workspace.taskTagNames??[]).map(name=>[name,0]));
  for(const task of workspace.tasks) for(const tag of splitTaskTags(task.tags)) counts.set(tag,(counts.get(tag)??0)+1);
  return [...counts].sort(([a],[b])=>a.localeCompare(b,"zh-CN"));
}
function taskTagFields(task) {
  return '<div class="task-tag-fields" data-task-tag-picker><label for="task-tag-input">标签</label>'+
    '<div class="task-tag-combo"><input id="task-tag-input" name="tags" maxlength="100" autocomplete="off" role="combobox" '+
    'aria-autocomplete="list" aria-expanded="false" aria-controls="task-tag-options" placeholder="选择或输入标签，逗号分隔"'+
    attr("value",task.tags)+'><button type="button" class="task-tag-toggle" aria-label="展开已有标签" aria-controls="task-tag-options" aria-expanded="false">'+
    icon("down")+'</button></div><div id="task-tag-options" class="task-tag-options" role="listbox" aria-label="任务标签" hidden></div></div>';
}
function taskTagSuggestions(value,names,browse=false) {
  const parts=value.split(/[,，]/);
  const query=browse?"":parts.pop().trim();
  const used=splitTaskTags(browse?value:parts.join("，"));
  const available=names.filter(name=>!used.includes(name)&&name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const rows=available.slice(0,12).map(name=>({name,create:false}));
  if(query&&validTaskTagName(query)&&!names.includes(query)&&!used.includes(query))
    rows.push({name:query,create:true});
  return {used,rows};
}
function bindTaskTagChooser(form) {
  const root=form.querySelector("[data-task-tag-picker]"),input=form.elements.tags;
  const menu=root?.querySelector("#task-tag-options"),toggle=root?.querySelector(".task-tag-toggle");
  if(!menu||!toggle||!input?.addEventListener) return;
  let suggestions=[],used=[],active=-1;
  const ui=globalThis.NiumaBoardUI;
  const drawVue=typeof ui?.renderWorkbenchTaskTags==="function"?()=>ui.renderWorkbenchTaskTags(menu,suggestions,active):null;
  const close=()=>{menu.hidden=true;input.setAttribute("aria-expanded","false");toggle.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");};
  const names=()=>taskTagInventory().map(([name])=>name);
  const open=(browse=false)=>{
    ({rows:suggestions,used}=taskTagSuggestions(input.value,names(),browse));
    active=-1;
    if(drawVue) drawVue();
    else menu.innerHTML=suggestions.map(({name,create},index)=>'<button type="button" tabindex="-1" role="option" aria-selected="false"'+
      attr("id","task-tag-option-"+index)+attr("data-tag-option",index)+'>'+
      (create?icon("plus"):'<span class="task-tag-option-dot" aria-hidden="true"></span>')+
      '<span>'+(create?"新建标签：":"")+esc(name)+'</span></button>').join("")||
      '<div class="task-tag-empty" role="option" aria-disabled="true">输入名称，保存任务时新建标签</div>';
    menu.hidden=false;input.setAttribute("aria-expanded","true");toggle.setAttribute("aria-expanded","true");input.removeAttribute("aria-activedescendant");
  };
  function choose(index) {
    const row=suggestions[index];
    if(!row) return;
    const value=[...new Set([...used,row.name])].join("，");
    if(value.length>100) return toast("任务标签合计不能超过 100 字");
    input.value=value;
    close();
    if(document.activeElement!==input) input.focus();
    close();
  }
  input.addEventListener("focus",()=>open(true));
  input.addEventListener("click",()=>{if(menu.hidden)open(true);});
  input.addEventListener("input",()=>open(false));
  input.addEventListener("keydown",event=>{
    if(event.isComposing||event.keyCode===229) return;
    if(event.key==="Escape"&&!menu.hidden) {event.preventDefault();event.stopPropagation();close();return;}
    if(event.key==="Enter"&&!menu.hidden&&active>=0) {event.preventDefault();choose(active);return;}
    if(!["ArrowDown","ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    if(menu.hidden) open(true);
    if(!suggestions.length) return;
    active=active<0?(event.key==="ArrowDown"?0:suggestions.length-1):
      (active+(event.key==="ArrowDown"?1:suggestions.length-1))%suggestions.length;
    if(drawVue) drawVue();
    else for(const option of menu.querySelectorAll("[data-tag-option]")) option.setAttribute("aria-selected",String(Number(option.dataset.tagOption)===active));
    const option=menu.querySelector('[data-tag-option="'+active+'"]');
    input.setAttribute("aria-activedescendant",option.id);
    option.scrollIntoView({block:"nearest"});
  });
  root.addEventListener("focusout",event=>{if(!root.contains(event.relatedTarget)) close();});
  menu.addEventListener("pointerdown",event=>{if(event.target.closest("[data-tag-option]")) event.preventDefault();});
  menu.addEventListener("click",event=>{const option=event.target.closest("[data-tag-option]");if(option) choose(Number(option.dataset.tagOption));});
  toggle.addEventListener("pointerdown",event=>event.preventDefault());
  toggle.addEventListener("click",()=>{const wasOpen=!menu.hidden;if(document.activeElement!==input) input.focus();if(wasOpen) close();else open(true);});
}
function changeTaskTag(workspace,previous,next) {
  if(previous===next) return workspace;
  if(next&&!validTaskTagName(next)) throw Error("请输入一个不含逗号的标签");
  const names=new Set(workspace.taskTagNames??[]);
  if(previous) names.delete(previous);
  if(next) names.add(next);
  const tasks=previous?workspace.tasks.map(task=>{
    const tags=splitTaskTags(task.tags);
    if(!tags.includes(previous)) return task;
    const value=[...new Set(tags.map(tag=>tag===previous?next:tag).filter(Boolean))].join("，");
    if(value.length>100) throw Error("更名后有任务的标签超过 100 字，请缩短名称");
    return {...task,tags:value};
  }):workspace.tasks;
  return {...workspace,taskTagNames:[...names],tasks};
}
function activeSettingsSubview() {
  const host=$("personal-settings-subview");
  return dialog.open&&host&&!host.hidden?host:null;
}
function settingsSubpage(title,html) {
  const host=activeSettingsSubview();
  if(!host) {modal(title,html);return;}
  host.dispatchEvent(new Event("settings-subview-leave"));
  clearSettingsSubviewMount();
  host.innerHTML='<h3 class="personal-subpage-title" tabindex="-1">'+esc(title)+'</h3>'+html;
}
// Vue owns only the nodes it renders. Existing async settings use the same
// original subview and retain its scoped leave event when navigating.
function settingsSubpageView(title,ui,renderView,model) {
  const host=activeSettingsSubview();
  let target=host;
  if(host) {
    host.dispatchEvent(new Event("settings-subview-leave"));
    clearSettingsSubviewMount();
    host.replaceChildren();
  } else {
    modal(esc(title),"");
    target=$("dialog-body").querySelector(".modal");
  }
  renderView(target,model);
  settingsSubviewMount={ui,target};
  if(host) {
    const heading=document.createElement("h3");
    heading.className="personal-subpage-title";
    heading.tabIndex=-1;
    heading.textContent=title;
    host.prepend(heading);
  }
}
function manageTaskTags(back,edit="",remove=false,prefs={query:"",page:1}) {
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.mountTaskTagSettings==="function"&&typeof ui?.unmountPersonalSettings==="function") {
    const inventory=()=>taskTagInventory().sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"zh-CN",{numeric:true}));
    settingsSubpageView("标签管理",ui,ui.mountTaskTagSettings,{
      edit:!remove&&edit&&new Map(inventory()).has(edit)?edit:"",
      pending:remove?edit:"",query:prefs.query,page:prefs.page,inventory,onBack:back,
      onValidate:(input,next,previous)=>{
        if(!validTaskTagName(next)) {reportInput(input,"请输入一个不含逗号的标签");return false;}
        if(next!==previous&&new Map(inventory()).has(next)) {reportInput(input,"已有同名标签，请换一个名称");return false;}
        return true;
      },
      onUpdate:(previous,next)=>{
        try {
          const updated=changeTaskTag(data,previous,next);
          return updated===data||commitOrganizer(updated,!next?"标签已移除":previous?"标签已更名":"标签已添加");
        } catch(error) {toast(error.message);return false;}
      }
    });
    return;
  }
  const inventory=()=>taskTagInventory().sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"zh-CN",{numeric:true}));
  const shown=!remove&&edit&&new Map(inventory()).has(edit);
  let query=prefs.query,page=prefs.page,pending=remove?edit:"";
  const pageSize=5;
  const control=(id,label,name)=>'<button type="button" class="secondary"'+attr(id,name)+attr("aria-label",label+"标签 "+name)+'>'+label+'</button>';
  const submitText=shown?"保存名称":"添加标签";
  settingsSubpage("标签管理",'<div class="task-tag-manager"><p class="settings-note">更名或移除会同步到使用该标签的任务。</p>'+
    '<form id="task-tag-form" class="tag-manage-form">'+
    '<label class="field"><span>'+(shown?"更名标签":"新增标签")+'</span>'+
    '<input name="tagName" required maxlength="100"'+attr("value",shown?edit:"")+' placeholder="例如：客户跟进"></label>'+
    '<button class="primary" type="submit">'+submitText+'</button>'+
    (shown?'<button class="secondary" type="button" id="cancel-task-tag">取消</button>':"")+'</form>'+
    '<div class="tag-manage-toolbar">'+field("搜索标签",'<input type="search" id="task-tag-search" placeholder="按标签名称搜索" maxlength="100"'+attr("value",query)+'>')+
    '<span class="tag-manage-count" id="task-tag-count" role="status"></span></div>'+
    '<div id="task-tag-list" class="tag-manage-list"></div>'+
    '<div class="tag-manage-footer"><button type="button" class="secondary" id="task-tags-back">返回</button>'+
    '<div class="tag-manage-pages" id="task-tag-pages" aria-label="标签分页" hidden>'+
    '<button type="button" class="icon-btn" id="task-tag-prev" aria-label="上一页">'+icon("left")+'</button>'+
    '<span id="task-tag-page"></span>'+
    '<button type="button" class="icon-btn" id="task-tag-next" aria-label="下一页">'+icon("right")+'</button></div></div></div>');
  function draw() {
    const entries=inventory();
    const needle=query.normalize("NFKC").trim().toLowerCase();
    const matches=needle?entries.filter(([name])=>name.normalize("NFKC").toLowerCase().includes(needle)):entries;
    const pages=Math.max(1,Math.ceil(matches.length/pageSize));
    page=Math.max(1,Math.min(page,pages));
    $("task-tag-count").textContent=needle?"找到 "+matches.length+" / "+entries.length:"共 "+entries.length+" 个";
    $("task-tag-list").innerHTML=matches.length?matches.slice((page-1)*pageSize,page*pageSize).map(([name,count])=>
      '<div class="tag-manage-row"'+attr("data-tag-confirming",name===pending?"true":null)+'><strong'+attr("title",name)+'>'+esc(name)+'</strong>'+
      (name===pending?'<div class="tag-remove-actions"><button class="secondary" type="button" id="tag-remove-cancel">取消</button>'+
        '<button class="secondary danger" type="button" id="tag-remove-confirm" aria-describedby="tag-remove-impact">确认移除</button></div>'+
        '<p class="tag-remove-impact" id="tag-remove-impact" role="status">'+
        (count?'会从 '+count+' 项任务中移除此标签，任务不会删除。':'没有任务使用此标签。')+'</p>':
        '<small>'+count+' 项任务</small>'+control("data-edit-task-tag","更名",name)+control("data-remove-task-tag","移除",name))+'</div>').join(""):
      '<p class="tool-empty">'+(needle?"没有匹配的标签。":"暂无标签，创建后可在任务里选择。")+'</p>';
    $("task-tag-pages").hidden=pages===1;
    $("task-tag-page").textContent=page+" / "+pages;
    $("task-tag-prev").disabled=page<=1;
    $("task-tag-next").disabled=page>=pages;
  }
  draw();
  $("task-tag-search").oninput=event=>{query=event.currentTarget.value;page=1;pending="";draw();};
  $("task-tag-prev").onclick=()=>{page--;pending="";draw();if($("task-tag-prev").disabled)$("task-tag-next").focus();};
  $("task-tag-next").onclick=()=>{page++;pending="";draw();if($("task-tag-next").disabled)$("task-tag-prev").focus();};
  $("task-tags-back").onclick=back;
  if(shown) $("cancel-task-tag").onclick=()=>manageTaskTags(back,"",false,{query,page});
  $("task-tag-list").onclick=event=>{
    const button=event.target.closest("button");
    if(button?.dataset.editTaskTag) manageTaskTags(back,button.dataset.editTaskTag,false,{query,page});
    if(button?.dataset.removeTaskTag) {
      pending=button.dataset.removeTaskTag;
      draw();$("tag-remove-cancel")?.focus({preventScroll:true});
      $("tag-remove-impact")?.scrollIntoView?.({block:"nearest"});
    }
    if(button?.id==="tag-remove-cancel") {
      const old=pending;pending="";draw();
      [...$("task-tag-list").querySelectorAll("[data-remove-task-tag]")].find(b=>b.dataset.removeTaskTag===old)?.focus({preventScroll:true});
    }
    if(button?.id==="tag-remove-confirm"&&pending) {
      try {
        const removeName=pending;
        if(!new Map(inventory()).has(removeName)) {pending="";draw();return;}
        const updated=changeTaskTag(data,removeName,"");
        if(updated!==data&&!commitOrganizer(updated,"标签已移除")) return;
        if(shown&&edit===removeName) {manageTaskTags(back,"",false,{query,page});return;}
        pending="";draw();$("task-tag-search").focus({preventScroll:true});
      } catch(error) {toast(error.message);}
    }
  };
  $("task-tag-form").onsubmit=event=>{
    event.preventDefault();
    try {
      const input=event.currentTarget.elements.tagName;
      const next=input.value.trim();
      if(!validTaskTagName(next)) return reportInput(input,"请输入一个不含逗号的标签");
      if(next!==edit&&new Map(inventory()).has(next)) return reportInput(input,"已有同名标签，请换一个名称");
      const updated=changeTaskTag(data,shown?edit:"",next);
      if(updated!==data&&!commitOrganizer(updated,shown?"标签已更名":"标签已添加")) return;
      manageTaskTags(back,"",false,{query,page});
    } catch(error) {toast(error.message);}
  };
}
function settings(draft=data.settings,section="workspace") {
  const s=data.settings;
  const sqlite=typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
  const localDesktop=typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch();
  const unavailable=(title,text)=>()=>settingsSubpage(title,'<p class="settings-note" role="status">'+esc(text)+'</p>');
  const tabs=[["workspace","工作区","panels"],["notify","消息与通知","bell"],["ai","AI 模型","spark"],["backup",localDesktop?"数据备份":"数据与同步","archive"]];
  const routes={
    workspace:[["preferences","基础偏好"],["personal-task-tags","标签管理",manageTaskTags],
      ...(sqlite&&!localDesktop?[["personal-about","关于",()=>settingsSubpage("关于牛马罗盘",'<dl class="settings-about"><div><dt>当前版本</dt><dd>'+esc($("sidebar-version")?.textContent??"未知")+'</dd></div><div><dt>工作区</dt><dd>'+esc(data.settings.name)+'</dd></div></dl>')]]:[])],
    notify:[["personal-im-connections","消息接入",openImConnections],
      ["personal-wechat-reminders","提醒计划",openWechatReminders]],
    ai:[["personal-model-settings","AI 模型设置",openReportModelSettings]],
    backup:[["local-backup","本地备份"],...(localDesktop?[]:[
      ["open-private-sync","私有同步",sqlite?unavailable("私有同步","当前测试版未启用私有同步，不会连接旧工作区。"):openPrivateSettings],
      ...(typeof harnessAvailable==="function"&&harnessAvailable()?[["personal-harness","高级接入",sqlite?unavailable("高级接入 · DeepSeek Harness","当前测试版未启用真实 Harness 接入，不会读取或复用旧授权。"):openHarnessSettings]]:[])
    ])]
  };
  if(!Object.hasOwn(routes,section)) section="workspace";
  const selected=Object.fromEntries(Object.entries(routes).map(([id,rows])=>[id,rows[0][0]]));
  const tabId=id=>"personal-tab-"+id;
  const paneId=id=>"personal-pane-"+id;
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.mountPersonalSettings==="function"&&typeof ui?.unmountPersonalSettings==="function") {
    modal("个人设置","");
    const target=$("dialog-body").querySelector(".modal");
    ui.mountPersonalSettings(target,{
      section,tabs,draft,localDesktop,routes:Object.fromEntries(Object.entries(routes).map(([group,rows])=>[group,rows.map(([id,label])=>[id,label])]))
    });
    personalSettingsMount={ui,target};
  } else {
    const panel=(id,title,detail)=>'<section id="'+paneId(id)+'" aria-label="'+title+'"'+
      (section===id?"":" hidden")+'><h3>'+title+'</h3><p class="personal-pane-intro">'+detail+'</p><div class="personal-settings-panel">';
    const menu=tabs.map(([id,name,glyph])=>'<button type="button" role="tab" class="personal-settings-tab" id="'+tabId(id)+'"'+
      attr("aria-selected",String(section===id))+attr("aria-controls","personal-settings-pane")+attr("tabindex",section===id?"0":"-1")+
      '>'+icon(glyph)+'<span>'+name+'</span></button>').join("");
    const subnav=Object.entries(routes).map(([group,rows])=>'<div class="personal-settings-segments" role="group" aria-label="功能分类" id="personal-segments-'+group+'"'+
      (section===group&&rows.length>1?"":" hidden")+'>'+rows.map(([id,label],i)=>'<button type="button" id="'+id+'" aria-pressed="'+(i===0)+'">'+label+'</button>').join("")+'</div>').join("");
    const toggle=(name,label,checked)=>'<label class="personal-setting-row personal-toggle">'+
      '<span>'+label+'</span><input type="checkbox" role="switch"'+attr("name",name)+(checked?" checked":"")+
      '><span class="personal-switch" aria-hidden="true"></span></label>';
    modal("个人设置",'<div id="personal-settings-frame"><div class="personal-settings-shell"><div role="tablist" aria-label="设置分类" class="personal-settings-nav">'+menu+
      '</div><div class="personal-settings-main" role="tabpanel" id="personal-settings-pane"'+attr("aria-labelledby",tabId(section))+'>'+
      '<div class="personal-settings-subnav" id="personal-settings-subnav"'+(routes[section].length>1?"":" hidden")+'>'+subnav+'</div><div class="personal-settings-body" id="personal-settings-body">'+
      panel("workspace","工作区偏好",localDesktop?"调整今日页的显示。":"调整工作区名称和今日页的显示。")+'<form id="settings-form" novalidate>'+
      (localDesktop?"":'<label class="personal-setting-row personal-workspace-name"><span>工作区名称</span>'+
      '<input name="name" required maxlength="30"'+attr("value",draft.name)+'></label>')+
      toggle("metrics","显示任务统计",draft.showMetrics)+
      toggle("sidebar","在今日页显示日历和交付节点",draft.showSidebar)+'</form></div></section>'+
      panel("backup","本地备份","用 JSON 文件迁移或恢复工作区。")+
      '<div class="personal-setting-row personal-backup-row"><span><strong>工作区备份</strong><small>导出前请妥善保管备份文件</small></span>'+
      '<div class="personal-backup-actions"><button type="button" class="secondary" id="export">'+icon("download")+'导出备份</button>'+
      '<button type="button" class="secondary" id="import">'+icon("archive")+'导入备份</button></div></div></div></section>'+
      '<section id="personal-settings-subview" class="personal-settings-subview" aria-label="设置详情" hidden></section></div></div></div><footer class="personal-settings-footer"><span class="personal-save-status" role="status" id="personal-save-status"></span>'+
      '<button type="button" class="secondary" id="personal-settings-cancel">关闭</button>'+
      '<button type="submit" form="settings-form" class="primary" id="personal-settings-save" hidden>保存设置</button></footer></div>');
  }
  const form=$("settings-form");
  const read=()=>{
    const {name,metrics,sidebar}=form.elements;
    return {name:name?.value??s.name,showMetrics:metrics.checked,showSidebar:sidebar.checked};
  };
  const subview=$("personal-settings-subview");
  function select(id,focus=false,which=selected[id]) {
    if(!subview.hidden) {
      subview.dispatchEvent(new Event("settings-subview-leave"));
      clearSettingsSubviewMount();
      subview.hidden=true;
      subview.innerHTML="";
    }
    section=id;
    const rows=routes[id];
    const active=rows.find(([key])=>key===which)??rows[0];
    const [key,,open]=active;
    selected[id]=key;
    $("personal-settings-pane").setAttribute("aria-labelledby",tabId(id));
    $("personal-settings-subnav").hidden=rows.length<2;
    for(const [group] of tabs) {
      const tab=$(tabId(group)),pane=$(paneId(group));
      tab.setAttribute("aria-selected",String(group===id));tab.tabIndex=group===id?0:-1;
      $("personal-segments-"+group).hidden=group!==id||rows.length<2;
      if(pane) pane.hidden=group!==id||Boolean(open);
    }
    for(const [leaf] of rows) $(leaf).setAttribute("aria-pressed",String(leaf===key));
    $("personal-settings-body").scrollTop=0;
    if(open) {
      subview.hidden=false;
      void open(()=>{
        if(section===id&&selected[id]===key) select(id,false,rows[0][0]);
      });
    }
    if(focus) $(tabId(id)).focus();
  }
  for(const [id] of tabs) {
    const tab=$(tabId(id));
    tab.onclick=()=>select(id);
    tab.onkeydown=event=>{
      const index=tabs.findIndex(([key])=>key===id);
      const next={ArrowDown:index+1,ArrowRight:index+1,ArrowUp:index-1,ArrowLeft:index-1,Home:0,End:tabs.length-1}[event.key];
      if(next===undefined) return;
      event.preventDefault();
      select(tabs[(next+tabs.length)%tabs.length][0],true);
    };
  }
  function dirtyState(value) {
    return value.name.trim()!==s.name||value.showMetrics!==s.showMetrics||value.showSidebar!==s.showSidebar;
  }
  function refreshSave(value) {
    const dirty=dirtyState(value);
    $("personal-settings-save").hidden=!dirty;
    $("personal-settings-cancel").textContent=dirty?"取消":"关闭";
    $("personal-save-status").textContent=dirty?"工作区偏好有未保存的改动":"";
  }
  form.oninput=()=>refreshSave(read());
  form.onchange=form.oninput;
  refreshSave(draft);
  $("personal-settings-cancel").onclick=()=>dialog.close();
  form.onsubmit=event=>{
    event.preventDefault();
    const next=read();
    if(!dirtyState(next)) return;
    if(!next.name.trim()) {
      select("workspace",false,"preferences");
      return reportInput(form.elements.name,"请输入工作区名称");
    }
    data.settings={...s,...next,name:next.name.trim()};
    dialog.close();
    if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) saveWorkbenchSqlitePreferences("已保存本浏览器显示设置");
    else persist("已保存设置");
  };
  for(const [group,rows] of Object.entries(routes)) {
    for(const [key] of rows) $(key).onclick=()=>select(group,false,key);
  }
  if(section!=="workspace") select(section);
  $("export").onclick=async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    let backup;
    try { backup=localDesktop?await workbenchSqliteRequest('/api/workspace-backup'):planner?await planner.exportBackup(data):data; }
    catch(error) { toast(error.message);return; }
    finally { button.disabled=false; }
    const a=document.createElement("a");
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:"application/json"}));
    a.href=url;
    a.download=(localDesktop?"niuma-workspace-":"presales-compass-")+today+".json";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast("已导出备份");
  };
  $("import").onclick=()=>$("import-file").click();
}
function locateWorkspaceTask(id) {
  const task=data.tasks.find(task=>task.id===id);
  if(!task) return false;
  const list=listFor(task.list);
  if(list?.deletedAt) {toast("请先到清单管理的「已归档」恢复该清单");return false;}
  navigate(list?"list:"+list.id:"inbox");
  revealTaskInList(id);
  const target=[...$("tasks").querySelectorAll("[data-task]")].find(button=>button.dataset.task===id);
  if(target) {
    target.closest(".task").classList.add("task-located");
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"center"});
  }
  return Boolean(target);
}
function search(initial="") {
  if(!openWorkbenchCoreDialog("搜索任务",{kind:"search",initial:typeof initial==="string"?initial:""})) modal("搜索任务",field("标题、标签、清单、项目或备注",'<input type="search" id="search-input" placeholder="输入关键词" maxlength="120"'+attr("value",typeof initial==="string"?initial:"")+'>',true)+'<div class="search-results" id="search-results"></div>');
  const input=$("search-input");
  input.focus();
  input.oninput=()=>{
    const q=input.value.trim().toLocaleLowerCase();
    const matches=q?data.tasks.filter(t=>!listFor(t.list)?.deletedAt&&[t.title,t.tags,t.notes,listName(t.list),projectName(t.projectId)]
      .some(value=>value.toLocaleLowerCase().includes(q))).sort(compareTasks):[];
    if(mountWorkbenchCore("search-results",{kind:"search",empty:q?"未找到匹配的任务":"输入关键字搜索全部任务",items:matches.slice(0,30).map(t=>({
      id:t.id,title:t.title,description:"清单 "+listName(t.list)+" · 项目 "+projectName(t.projectId)+(t.done?" · 已完成":"")
    }))})) return;
    $("search-results").innerHTML=matches.slice(0,30).map(t=>'<button class="result" data-task="'+esc(t.id)+'"><strong>'+esc(t.title)+'</strong><small>'+
      '清单 '+esc(listName(t.list))+' · 项目 '+esc(projectName(t.projectId))+(t.done?" · 已完成":"")+'</small></button>').join("")||
      '<p class="settings-note">'+(q?"未找到匹配的任务":"输入关键字搜索全部任务")+'</p>';
  };
  input.oninput();
}
document.addEventListener("change",event=>{
  const {id,value}=event.target;
  const focusId=event.target.hasAttribute?.("data-vue-control")?id+"-value":id;
  if(id==="completed-period"&&view==="done"&&["all","week","month"].includes(value)) {
    Object.assign(completedState,{period:value,group:null,page:1});
    renderCompleted();
    $(focusId)?.focus();
    return;
  }
  if(id==="task-status-filter"&&Object.hasOwn(filters,value)) {
    filter=value;collapsed.clear();taskGroupLimits.clear();render();saveTabView();$(focusId)?.focus();
  }
  if(id==="task-sort-order"&&Object.hasOwn(sorts,value)) {
    data.settings.sort=value;taskGroupLimits.clear();
    if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) saveWorkbenchSqlitePreferences();
    else persist();
    $(focusId)?.focus();
  }
});
function toggleNav(open) {
  document.querySelector(".shell").classList.toggle("nav-open",open);
  $("mobile-nav").setAttribute("aria-expanded",String(open));
  if(open) {
    const nav=$("sidebar-navigation");
    nav.scrollTop=sidebarScrollTop;
    keepCurrentNavInView(nav);
  }
}
$("quick").onsubmit=event=>{
  event.preventDefault();
  if(activeListView()?.archivedAt) return;
  const input=$("quick-title");
  const title=input.value.trim();
  if(!title) return reportInput(input,"请输入任务名称");
  const t={...defaultRow(),title,sample:false};
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
    const draft=nativeWorkbenchDraft(t,{automaticList:!t.list,automaticProject:!t.projectId});
    const raw=input.value,button=event.currentTarget.querySelector("[type=submit]");
    if(workbenchSqliteState.busy||button.disabled)return;
    button.disabled=true;
    void runWorkbenchTaskCommand(globalThis.NiumaBoardUI.classicTaskSave(t,draft,false),"已新建任务",
      {onSaved:()=>{if(input.value===raw)input.value="";}}).finally(()=>{button.disabled=false;});
    return;
  }
  if(!t.list) t.list=autoListForNewTask(t);
  planner?.recordSave(null,t);
  data.tasks.push(t);
  reconcileNewTask(t);
  input.value="";
  persist("已新建任务");
};
$("settings").onclick=()=>{toggleNav(false);settings();};
$("search-open").onclick=()=>{toggleNav(false);search();};
$("mobile-nav").onclick=()=>toggleNav(!document.querySelector(".shell").classList.contains("nav-open"));
$("import-file").onchange=async event=>{
  const file=event.currentTarget.files[0];
  event.currentTarget.value="";
  if(!file) return;
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
    if(typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch())return importDesktopBackup(file);
    return toast("请通过迁移工具制作独立验收副本；此处未导入任何数据");
  }
  try {
    const next=JSON.parse(await file.text());
    if(!validBackup(next) || (advanced && !advanced.validData(next))) throw new Error("Invalid backup");
    modal("导入备份",'<p>将用备份中的清单、任务和设置覆盖当前数据。</p><div class="modal-foot"><button class="secondary" id="cancel-import">取消</button><button class="primary" id="confirm-import">导入并覆盖</button></div>');
    $("cancel-import").onclick=()=>settings();
    $("confirm-import").onclick=async event=>{
      const button=event.currentTarget;
      button.disabled=true;
      try { await planner?.restoreAttachments(next); }
      catch(error) { toast(error.message);return; }
      finally { button.disabled=false; }
      data={...next,settings:{...defaults,...next.settings}};
      advanced?.afterImport();
      if(typeof restoreReportDraft==="function") restoreReportDraft();
      if(typeof localChanged==="function") localChanged(true);
      dialog.close();
      navigate("today");
      persist("已导入备份");
    };
  } catch {
    toast("无法导入，请选择工作台导出的有效 JSON 文件");
  }
};
document.addEventListener("keydown",event=>{
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){
    event.preventDefault();
    toggleNav(false);
    search();
  }
  if(event.key==="Escape") toggleNav(false);
});
document.addEventListener("click",event=>{
  const shell=document.querySelector(".shell");
  if(shell.classList.contains("nav-open")&&!event.target.closest(".sidebar,#mobile-nav")) toggleNav(false);
  const button=event.target.closest("button");
  if(!button) return;
  const item=button.dataset;
  if(item.view) navigate(item.view);
  if(item.metric) {
    filter=filter===item.metric?"any":item.metric;
    collapsed.clear();taskGroupLimits.clear();
    render();
    $("metrics").querySelector('[data-metric="'+item.metric+'"]')?.focus();
    saveTabView();
  }
  if(item.task) {
    const task=data.tasks.find(t=>t.id===item.task);
    if(task) taskEditor(task);
  }
  if(view==="done"&&["project","list"].includes(item.completedMode)) {
    Object.assign(completedState,{mode:item.completedMode,group:null,page:1});
    renderCompleted();
    $("completed-mode-"+completedState.mode)?.focus();
    return;
  }
  if(view==="done"&&item.completedGroup!==undefined) {
    completedState.group=item.completedGroup==="*"?null:item.completedGroup.slice(2);
    completedState.page=1;
    renderCompleted();
    [...$("tasks").querySelectorAll("[data-completed-group]")].find(b=>b.dataset.completedGroup===item.completedGroup)?.focus();
    return;
  }
  if(view==="done"&&item.completedPage!==undefined) {
    const page=Number(item.completedPage);
    if(!Number.isInteger(page)||page<1) return;
    completedState.page=page;
    renderCompleted();
    $("completed-page-label")?.focus();
    return;
  }
  if(item.check) {
    const t=data.tasks.find(task=>task.id===item.check);
    if(t) {
      if(advanced) advanced.toggleTask(t);
      else {
        t.done=!t.done;
        t.completedDate=t.done?today:"";
        persist(t.done?"已完成任务":"已重新打开任务");
      }
    }
  }
  if(item.taskMore) {
    const group=item.taskMore;
    if(!["overdue","open","done","closed"].includes(group)) return;
    const limit=taskGroupLimits.get(group)??taskGroupPageSize;
    taskGroupLimits.set(group,limit+taskGroupPageSize);
    renderTasks(data.tasks.filter(scope));
    $("tasks-"+group)?.querySelectorAll(".task-open")[limit]?.focus();
    return;
  }
  if(item.group) {
    if(collapsed.has(item.group)) collapsed.delete(item.group);
    else collapsed.add(item.group);
    renderTasks(data.tasks.filter(scope));
    document.querySelector('[data-group="'+item.group+'"]')?.focus();
  }
  if(item.date) {
    selectedDate=item.date;
    const d=parseDate(item.date);
    calendarMonth=new Date(d.getFullYear(),d.getMonth(),1);
    navigate("date");
  }
  if(item.month) {
    calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+Number(item.month),1);
    renderCalendar();
    $("calendar").querySelector('[data-month="'+item.month+'"]')?.focus();
  }
  if(item.action==="today") navigate("today");
  if(item.action==="full-calendar") navigate("month");
  if(item.action==="milestones") {
    navigate("all");
    filter="milestone";
    render();
    saveTabView();
  }
});
document.querySelectorAll("[data-icon]").forEach(el=>{el.innerHTML=icon(el.dataset.icon);});
// Remove the banner if an older cached page still includes it.
$("hearing-home")?.remove?.();
render();

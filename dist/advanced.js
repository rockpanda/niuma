"use strict";

Object.assign(icons, {
  repeat:'<path d="m17 2 4 4-4 4M3 10V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14 0v1a3 3 0 0 1-3 3H3"/>',
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  board:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',
  grid:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16M4 12h16"/>',
  spark:'<path d="M12 2 9 9l-7 3 7 3 3 7 3-7 7-3-7-3z"/>',
  note:'<path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"/>'
});

const repeatOptions=globalThis.NiumaBoardUI?.taskRepeatOptions?Object.fromEntries(globalThis.NiumaBoardUI.taskRepeatOptions.map(({value,label})=>[value,label])):{none:"不重复",daily:"每天",weekdays:"工作日",weekly:"每周",monthly:"每月"};
const reminderOptions={none:"不提醒",due:"到期时","10":"提前 10 分钟","30":"提前 30 分钟","60":"提前 1 小时","1440":"提前 1 天"};
const stages={todo:"待处理",doing:"进行中",waiting:"等反馈",done:"已完成"};
const toolsNav=[
  ["projects","项目总览","grid"],["board","项目看板","board"],["week","周计划","calendar"],["matrix","四象限","grid"],
  ["templates","任务模板","layers"]
];
const builtinTemplates=[
  {id:"builtin:discovery",name:"客户需求调研",list:"project",tags:"需求调研",steps:["整理客户现状与业务背景","确认核心需求、边界和优先级","输出纪要及下一步计划"]},
  {id:"builtin:bid",name:"投标材料复核",list:"bid",tags:"投标检查",steps:["核对实质性及评分条款","检查截图、证书和承诺材料","更新评分索引与交付清单"]},
  {id:"builtin:poc",name:"POC 测试推进",list:"poc",tags:"POC",steps:["明确测试范围和验收标准","落实环境、数据与测试用例","记录阻塞项与复测结果","输出测试报告"]},
  {id:"builtin:weekly",name:"售前周报整理",list:"knowledge",tags:"周报",steps:["售前项目支撑","产品需求与迭代","产品方案建设","内外部赋能","知识沉淀","行业洞察"]}
];
const customTemplates=()=>Array.isArray(data.taskTemplates)?data.taskTemplates:[];
const validTemplateDays=days=>Number.isInteger(days)&&days>=0&&days<=365;
const boardFilterKey="niuma-board-filters";
const savedBoardFilters=readTabState(boardFilterKey);
let boardList=savedBoardFilters?.list??"*", boardProject=savedBoardFilters?.project??"*", weekDay="";
function setBoardFilters(project,list="*") {
  boardProject=project;
  boardList=list;
  saveTabState(boardFilterKey,{project,list});
}
let draggedCard=null, boardDropColumn=null;
let lastClockDate=today;
let reminderItems=[];

function validAdvanced(d) {
  const saved=d.taskTemplates??[];
  if(!Array.isArray(saved)||!saved.every(t=>t&&typeof t.id==="string"&&t.id&&!t.id.startsWith("builtin:")&&
    typeof t.name==="string"&&t.name.trim()&&t.name.length<=60&&
    [[t.title,120],[t.tags,100],[t.notes,3000]].every(([s,max])=>typeof s==="string"&&s.length<=max)&&
    typeof t.list==="string"&&typeof t.projectId==="string"&&Object.hasOwn(priorities,t.priority)&&
    (t.dueAfter===null||validTemplateDays(t.dueAfter))&&Array.isArray(t.steps)&&t.steps.length<=30&&
    t.steps.every(s=>typeof s==="string"&&s.trim()&&s.length<=120))||new Set(saved.map(t=>t.id)).size!==saved.length) return false;
  const reminders=d.reminded??{};
  if(typeof reminders!=="object" || Array.isArray(reminders) || !Object.values(reminders).every(v=>Number.isFinite(v))) return false;
  if(!Array.isArray(d.habits??[]) || !(d.habits??[]).every(h=>h && typeof h.id==="string" && typeof h.name==="string" &&
    Array.isArray(h.days) && h.days.every(validDay))) return false;
  if(!Array.isArray(d.focusLogs??[]) || !(d.focusLogs??[]).every(f=>f && validDay(f.day) &&
    Number.isInteger(f.minutes) && f.minutes>=1 && f.minutes<=120 && typeof f.title==="string")) return false;
  if(d.focusState && (!["work","break"].includes(d.focusState.mode) ||
    !Number.isInteger(d.focusState.minutes) || d.focusState.minutes<1 || d.focusState.minutes>120 ||
    !Number.isFinite(d.focusState.remaining) || d.focusState.remaining<0 || !Number.isFinite(d.focusState.end) ||
    typeof d.focusState.taskId!=="string")) return false;
  return d.tasks.every(t=>
    Object.hasOwn(stages,t.stage??"todo") && Object.hasOwn(repeatOptions,t.repeat??"none") &&
    Object.hasOwn(reminderOptions,t.reminder??"none") &&
    (t.repeatAnchor==null || (Number.isInteger(t.repeatAnchor)&&t.repeatAnchor>=1&&t.repeatAnchor<=31)) &&
    (t.nextId==null||typeof t.nextId==="string") &&
    Array.isArray(t.steps??[]) && (t.steps??[]).every(s=>s && typeof s.title==="string" && typeof s.done==="boolean"));
}
function ensureAdvanced() {
  data.habits??=[];
  data.focusLogs??=[];
  data.reminded??={};
}
const currentDay=()=>dateKey(new Date());
const addDays=(key,days)=>{
  const d=parseDate(key);
  d.setDate(d.getDate()+days);
  return dateKey(d);
};
const stage=t=>t.done?"done":t.stage??"todo";
const isTool=()=>view==="operations"&&typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()||Boolean(currentProject())||view==="lists"||toolsNav.some(([id])=>view===id);
function nextOccurrence(t,from) {
  let next=t.date;
  const advance=key=>{
    if(t.repeat==="daily") return addDays(key,1);
    if(t.repeat==="weekly") return addDays(key,7);
    if(t.repeat==="weekdays") {
      let day=addDays(key,1);
      while([0,6].includes(parseDate(day).getDay())) day=addDays(day,1);
      return day;
    }
    const d=parseDate(key), y=d.getFullYear(), m=d.getMonth()+1;
    const anchor=t.repeatAnchor??parseDate(t.date).getDate();
    return dateKey(new Date(y,m,Math.min(anchor,new Date(y,m+1,0).getDate())));
  };
  if(!next||!t.repeat||t.repeat==="none") return "";
  if(t.repeat==="daily"&&next<from) return addDays(from,1);
  do { next=advance(next); } while(next<=from && validDay(next));
  return validDay(next)?next:"";
}
function completeTask(t,newStage,workspace=data) {
  const previous=stage(t);
  const wasDone=t.done;
  t.done=newStage==="done";
  if(previous!==newStage) planner?.record(t,"状态："+stages[previous]+" → "+stages[newStage]);
  if(!t.done) {
    t.stage=newStage;
    t.completedDate="";
    return "";
  }
  if(wasDone) return "";
  t.completedDate=currentDay();
  const due=nextOccurrence(t,t.completedDate);
  if(!due||workspace.tasks.some(task=>task.id===t.nextId)) return "";
  const next={...t,id:uid(),date:due,done:false,completedDate:"",stage:"todo",
    nextId:null,completionResult:undefined,steps:(t.steps??[]).map(s=>({...s,done:false})),created:Date.now()};
  planner?.repeatTask(t,next);
  t.nextId=next.id;
  workspace.tasks.push(next);
  return due;
}
function finishTaskWithResult(task,result,workspace=data,source="") {
  const text=result||task.closureResult||"";
  delete task.closedAt;
  delete task.closureResult;
  completeTask(task,"done",workspace);
  if(text&&task.completionResult!==text) {
    task.completionResult=text;
    planner?.record(task,(source?"微信":"")+"完成结果："+text);
  }
  return Boolean(text);
}
function changeStage(t,newStage) {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) return runWorkbenchTaskCommand(globalThis.NiumaBoardUI.taskCommands.boardMove(globalThis.NiumaBoardUI.classicTaskRef(t),newStage),newStage==="done"?"已完成任务":"已移至「"+stages[newStage]+"」");
  if(localStorage.getItem(key)!==lastWorkspaceValue) {
    if(typeof refreshOpenWorkspaceView==="function") refreshOpenWorkspaceView();
    return toast("状态已在其他页面更新，请在最新看板上重试。");
  }
  const due=completeTask(t,newStage);
  persist(due?"已完成，下次任务 "+shortDate(due):newStage==="done"?"已完成任务":"已移至「"+stages[newStage]+"」");
}
function selectField(label,name,values,selected) {
  return field(label,'<select name="'+name+'">'+options(Object.entries(values),selected)+'</select>');
}
function stepRow(step={title:"",done:false}) {
  return '<div class="step-row"'+attr("data-step-id",step.id??"")+'><input type="checkbox" class="step-done" aria-label="完成子任务"'+(step.done?" checked":"")+'>'+
    '<input class="step-title" aria-label="子任务名称" placeholder="子任务名称" maxlength="120"'+attr("value",step.title)+'>'+
    (planner?.stepReminderField(step)??"")+
    '<button type="button" class="icon-btn step-remove" aria-label="移除子任务">'+icon("close")+'</button></div>';
}
function taskStatusFields(t) {
  return selectField("重复","repeat",repeatOptions,t.repeat??"none")+
    (t.closedAt?field("状态",'<input type="text" value="已关闭" readonly aria-label="状态：已关闭">'):
      !t.done?selectField("状态","stage",{todo:stages.todo,doing:stages.doing,waiting:stages.waiting},stage(t)):"");
}
function taskStepFields(t) {
  return '<div class="field task-editor-section" role="group" aria-labelledby="task-step-label">'+
    '<div class="task-editor-section-head"><span id="task-step-label">子任务</span>'+
    '<button type="button" class="secondary step-add" id="step-add">'+icon("plus")+'添加子任务</button></div>'+
    '<div id="step-list">'+(t.steps??[]).map(stepRow).join("")+'</div></div>';
}
function bindTaskFields() {
  const list=$("step-list");
  $("step-add").onclick=()=>{
    list.insertAdjacentHTML("beforeend",stepRow());
    list.lastElementChild.querySelector(".step-title").focus();
  };
  list.onclick=event=>event.target.closest(".step-remove")?.closest(".step-row").remove();
}
function readTaskFields(form,t,next) {
  next.repeat=form.elements.repeat.value;
  next.reminder=form.elements.reminder?.value??"none";
  next.stage=form.elements.stage?.value??t.stage??"todo";
  next.steps=[...form.querySelectorAll(".step-row")].map(row=>({
    title:row.querySelector(".step-title").value.trim(),done:row.querySelector(".step-done").checked,...planner?.readStep(row)
  })).filter(s=>s.title);
  if(next.repeat==="monthly") next.repeatAnchor=t.date===next.date&&t.repeatAnchor?t.repeatAnchor:parseDate(next.date).getDate();
  else delete next.repeatAnchor;
  if(!planner&&(t.date!==next.date||t.time!==next.time||t.reminder!==next.reminder)) delete data.reminded[next.id];
}
function taskBadges(t) {
  const steps=t.steps??[];
  return (t.repeat&&t.repeat!=="none"?'<span class="tag task-chip" title="'+repeatOptions[t.repeat]+'">'+icon("repeat")+'</span>':"")+
    (!t.closedAt&&(planner?.hasReminders(t)??(t.reminder&&t.reminder!=="none"))?'<span class="tag task-chip" title="任务或子任务提醒">'+icon("bell")+'</span>':"")+
    (!t.closedAt&&!t.done&&stage(t)!=="todo"?'<span class="tag">'+stages[stage(t)]+'</span>':"")+
    (steps.length?'<span class="tag" title="子任务">'+steps.filter(s=>s.done).length+'/'+steps.length+'</span>':"")+
    (planner?.attachmentBadge(t)??"");
}
function reminderDue(t) {
  if(t.done||!t.date||!t.reminder||t.reminder==="none") return NaN;
  const start=new Date(t.date+"T"+(t.time||"09:00")).getTime();
  return start-(t.reminder==="due"?0:Number(t.reminder))*60000;
}
function renderReminderButton() {
  if(planner) return planner.renderReminderButton();
  const button=$("reminder-open");
  const count=activeTasks().filter(t=>reminderDue(t)<=Date.now() && !Object.hasOwn(data.reminded,t.id)).length;
  button.innerHTML=icon("bell")+(count?'<span class="reminder-count">'+count+'</span>':"");
}
function reminderList() {
  if(planner) return planner.reminderList();
  const due=activeTasks().filter(t=>Number.isFinite(reminderDue(t))).sort((a,b)=>reminderDue(a)-reminderDue(b));
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderReminderOrganizer==="function") {
    modal("提醒中心",'<div data-vue-reminders style="display:contents"></div>');
    ui.renderReminderOrganizer(dialog.querySelector("[data-vue-reminders]"),{
      rows:due.map(t=>{
        const at=reminderDue(t),when=new Date(at),label=Object.hasOwn(data.reminded,t.id)?"已读":at<=Date.now()?"已到期":"待提醒";
        return {id:t.id,taskId:t.id,title:t.title,detail:shortDate(dateKey(when))+" "+
          when.toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false})+" · "+label,
          readAttribute:label==="已到期"?"reminder":undefined};
      }),note:"页面打开时会检查到期提醒。仅设置日期的任务默认按 09:00 计算。",empty:"还没有设置任务提醒",grouped:false
    });
    return;
  }
  modal("提醒中心",'<p class="settings-note reminder-note">页面打开时会检查到期提醒。仅设置日期的任务默认按 09:00 计算。</p>'+
    (due.map(t=>{
      const id=esc(t.id), alertAt=new Date(reminderDue(t));
      const label=Object.hasOwn(data.reminded,t.id)?"已读":reminderDue(t)<=Date.now()?"已到期":"待提醒";
      return '<div class="reminder-row"><button class="result" data-task="'+id+'"><strong>'+esc(t.title)+'</strong><small>'+
        shortDate(dateKey(alertAt))+' '+alertAt.toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false})+' · '+label+'</small></button>'+
        (label==="已到期"?'<button class="secondary" data-read-reminder="'+id+'">标为已读</button>':"")+'</div>';
    }).join("")||'<p class="empty">还没有设置任务提醒</p>'));
}
function checkReminders() {
  if(planner) return planner.checkReminders();
  const due=activeTasks().filter(t=>reminderDue(t)<=Date.now() && !Object.hasOwn(data.reminded,t.id)).map(t=>t.id);
  const pending=due.filter(id=>!reminderItems.includes(id));
  reminderItems=due;
  if(pending.length) {
    const t=data.tasks.find(t=>t.id===pending[0]);
    toast(pending.length===1?"任务提醒："+t.title:"有 "+pending.length+" 项任务到达提醒时间");
  }
  renderReminderButton();
}
const listButton=(label,id,glyph,primary=false)=>'<button class="'+(primary?"primary":"secondary")+' tool-button" id="'+id+'">'+(glyph?icon(glyph):"")+label+'</button>';
const toolHead=(title,subtitle,actions="")=>'<header class="tool-head"><div><h2>'+title+'</h2>'+(subtitle?'<p>'+subtitle+'</p>':"")+'</div>'+actions+'</header>';
function operationSteps(title,steps) {
  return '<details class="tool-tile operation-steps"><summary>'+esc(title)+'</summary><ol>'+
    steps.map(step=>'<li>'+esc(step)+'</li>').join("")+'</ol></details>';
}
const smallTask=t=>'<button class="tile-open" data-task="'+esc(t.id)+'"><strong>'+esc(t.title)+'</strong><small>'+
  esc(listName(t.list))+(t.date?" · "+shortDate(t.date):"")+'</small></button>';
const projectMetricPageSize=8;
const projectSummaryLimit=3;
let projectMetric={scope:null,key:"",page:1};
const metricScope=()=>view==="projects"?"@projects":view;
function changeProjectMetric(scope,key) {
  projectMetric={scope,key,page:1};
}
function projectMetricPaging(total,page) {
  const pages=Math.max(1,Math.ceil(total/projectMetricPageSize));
  const current=Math.max(1,Math.min(page||1,pages));
  const offset=(current-1)*projectMetricPageSize;
  return {pages,current,offset,end:Math.min(total,offset+projectMetricPageSize)};
}
function workspaceStats(items,scope) {
  return '<div class="workspace-stats" role="group" aria-label="项目指标">'+items.map(([label,value,glyph,tint,key])=>
    '<button type="button" class="tool-tile workspace-stat"'+attr("data-visual-tone",tint)+attr("data-project-metric",key)+
    attr("aria-pressed",String(projectMetric.scope===scope&&projectMetric.key===key))+
    '><span class="workspace-stat-label">'+visualMark(glyph,tint)+label+'</span><strong class="workspace-stat-value">'+value+'</strong>'+
    '<span class="workspace-stat-arrow">'+icon("right")+'</span></button>').join("")+'</div>';
}
function projectMetricDetails(title,rows,{showProject=false,empty="暂无符合条件的任务"}={}) {
  const {pages,current,offset,end}=projectMetricPaging(rows.length,projectMetric.page);
  projectMetric.page=current;
  const pageButton=(page,label,glyph,disabled)=>'<button type="button" class="secondary"'+attr("data-project-metric-page",page)+
    (disabled?" disabled":"")+'>'+icon(glyph)+label+'</button>';
  return '<section id="project-metric-details" class="tool-tile project-metric-details" aria-labelledby="project-metric-title">'+
    '<header><h3 id="project-metric-title" tabindex="-1">'+esc(title)+'</h3><div class="project-metric-head-actions"><small>'+
    rows.length+' 项</small><button type="button" class="secondary" id="project-metric-close">'+icon("close")+'收起</button></div></header>'+
    (rows.length?'<ul class="project-metric-list">'+rows.slice(offset,end).map(t=>'<li>'+taskHtml(t)+(showProject?
      '<button type="button" class="project-metric-project"'+attr("data-view","project:"+t.projectId)+'>'+icon("folder")+esc(projectName(t.projectId))+'</button>':"")+'</li>').join("")+
    '</ul>':'<p class="tool-empty">'+empty+'</p>')+
    (pages>1?'<footer class="project-metric-pagination"><span id="project-metric-range" role="status" tabindex="-1">第 '+
    (offset+1)+'–'+end+' 项，共 '+rows.length+' 项 · 第 '+current+'/'+pages+' 页</span><div>'+
    pageButton(current-1,"上一页","left",current===1)+pageButton(current+1,"下一页","right",current===pages)+'</div></footer>':"")+'</section>';
}
const listLayoutKey="niuma-list-management-layout";
let listLayout=readTabState(listLayoutKey)==="list"?"list":"cards";
function listManagement() {
  const visibleIn=(list,tab)=>tab==="active"?listState(list)==="active":listState(list)!=="active";
  const lists=data.lists.filter(l=>visibleIn(l,listTab));
  const tabs='<div class="control-segment workspace-tabs" role="group" aria-label="清单状态">'+["active","archived"].map(id=>
    '<button type="button" class="secondary" data-list-tab="'+id+'" aria-pressed="'+(id===listTab)+'">'+listStates[id]+' '+data.lists.filter(l=>visibleIn(l,id)).length+'</button>').join("")+'</div>';
  const layouts='<div class="control-segment" role="group" aria-label="清单展示方式">'+
    [["cards","卡片","panels"],["list","列表","layers"]].map(([id,label,glyph])=>
      '<button type="button" class="secondary"'+attr("id","list-layout-"+id)+attr("data-list-layout",id)+
      attr("aria-pressed",String(listLayout===id))+'>'+icon(glyph)+label+'</button>').join("")+'</div>';
  const action=(id,label,l)=>{
    if(typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch()&&["transfer","remove"].includes(id))return "";
    const dangerous=id==="remove";
    return '<button type="button" class="list-menu-action'+(dangerous?' list-menu-destructive':'')+'" data-list-action="'+id+'"'+
      attr("data-list-id",l.id)+'>'+icon(dangerous?"trash":id)+'<span>'+label+'</span></button>';
  };
  const counts=new Map(lists.map(l=>[l.id,{open:0,done:0}]));
  for(const task of data.tasks) {
    const count=counts.get(task.list);
    if(count) count[task.done?"done":"open"]++;
  }
  return pageHeading("清单管理","按工作类型整理任务。",listButton("新建清单","manage-list-add","plus",true))+
    '<div class="list-management-controls">'+tabs+layouts+'</div><div class="list-management-items"'+attr("data-list-layout-view",listLayout)+'>'+
    (lists.map(l=>{
      const {open,done}=counts.get(l.id),total=open+done;
      const dated=l.deletedAt??l.archivedAt;
      const controls=l.deletedAt?action("restore","恢复",l)+action("remove","永久删除",l):
        action("edit","编辑",l)+(total?action("transfer","转移任务",l):"")+
        (l.archivedAt?action("restore","恢复使用",l)+action("remove","永久删除",l):action("archive","归档",l));
      const date=dated?'<span class="list-management-date">'+(l.deletedAt?"历史移除":"归档于")+' '+esc(new Date(dated).toLocaleDateString("zh-CN"))+'</span>':"";
      const isCard=listLayout==="cards";
      const glyph=isCard?'<span class="list-card-emblem" aria-hidden="true">'+icon("layers")+'</span>':
        '<i class="list-dot" aria-hidden="true"></i>';
      const stats=(key,count,text)=>'<span class="list-management-'+key+'"><b>'+count+'</b><span>'+text+'</span></span>';
      const ratio=total?Math.round(done/total*100):0;
      const footer='<span class="list-card-progress"><span class="list-card-progress-label">'+
        (total?'<span>完成进度</span><strong>'+ratio+'%</strong>':'<span>还没有任务</span>')+'</span>'+
        '<progress class="list-management-progress" max="'+Math.max(total,1)+'" value="'+done+'" aria-label="清单任务完成比例"></progress></span>';
      const label='<span class="list-management-name">'+glyph+'<strong'+attr("title",l.name)+'>'+esc(l.name)+'</strong>'+
        (l.deletedAt?"":icon("right"))+'</span>'+
        '<span class="list-management-stats">'+stats("open",open,isCard?"待完成":"项待完成")+
        stats("done",done,isCard?"已完成":"项已完成")+(isCard?"":date)+'</span>'+
        (isCard?footer+date:"");
      const content=l.deletedAt?'<div class="list-management-main">'+label+'</div>':
        '<button type="button" class="list-management-main"'+attr("data-view","list:"+l.id)+'>'+label+'</button>';
      return '<article class="tool-tile list-management-item"'+tone(l.color)+'>'+content+
        '<details class="list-row-actions"><summary'+attr("aria-label","操作清单："+l.name)+attr("title","清单操作")+'>'+
        icon("more")+'</summary><div class="list-row-menu">'+controls+'</div></details></article>';
    }).join("")||'<p class="empty">'+({active:"暂无使用中的清单",archived:"暂无已归档清单"})[listTab]+'</p>')+'</div>';
}
// Vue catalog compatibility adapter: legacy state, routing and delegated actions stay authoritative.
function catalogHeading(title,summary="") {
  const id=moduleKey(view);
  return {title,summary,glyph:moduleGlyphs[id]??(views.find(([key])=>key===id)??advanced?.viewEntry(id))?.[2],
    tone:moduleAccents[id]??"neutral"};
}
function catalogListsModel() {
  const visibleIn=(list,tab)=>tab==="active"?listState(list)==="active":listState(list)!=="active";
  const lists=data.lists.filter(l=>visibleIn(l,listTab));
  const counts=new Map(lists.map(l=>[l.id,{open:0,done:0}]));
  for(const t of data.tasks) {
    const count=counts.get(t.list);
    if(count) count[t.done?"done":"open"]++;
  }
  return {kind:"lists",heading:catalogHeading("清单管理","按工作类型整理任务。"),activeTab:listTab,layout:listLayout,
    tabs:["active","archived"].map(id=>[id,listStates[id]+" "+data.lists.filter(l=>visibleIn(l,id)).length]),
    rows:lists.map(l=>{
      const {open,done}=counts.get(l.id),total=open+done;
      const dated=l.deletedAt??l.archivedAt;
      const date=dated?(l.deletedAt?"历史移除":"归档于")+" "+new Date(dated).toLocaleDateString("zh-CN"):"";
      const controls=l.deletedAt?[["restore","恢复"],["remove","永久删除"]]:[
        ["edit","编辑"],...(total?[["transfer","转移任务"]]:[]),
        ...(l.archivedAt?[["restore","恢复使用"],["remove","永久删除"]]:[["archive","归档"]])
      ];
      return {id:l.id,name:l.name,color:l.color,deleted:Boolean(l.deletedAt),date,open,done,controls:typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch()?controls.filter(([id])=>id!=="transfer"&&id!=="remove"):controls};
    })};
}
function catalogProject(p) {
  const status=projectStatus(p);
  return {id:p.id,name:p.name,owner:p.owner,status,statusLabel:projectStatuses[status],startDate:p.startDate,dueDate:p.dueDate,summary:p.summary};
}
function catalogMetricModel(items,scope) {
  return items.map(([label,value,glyph,tint,key])=>({label,value,glyph,tint,key,active:projectMetric.scope===scope&&projectMetric.key===key}));
}
function catalogMetricDetail(title,rows,{showProject=false,empty="暂无符合条件的任务"}={}) {
  const {pages,current,offset,end}=projectMetricPaging(rows.length,projectMetric.page);
  projectMetric.page=current;
  const tasks=rows.slice(offset,end);
  return {detail:{title,total:rows.length,pages,page:current,first:offset+1,end,empty,
    rows:tasks.map(t=>({id:t.id,task:workbenchTaskCard(t),projectId:showProject?t.projectId:undefined,
      projectName:showProject?projectName(t.projectId):undefined}))},tasks};
}
function catalogTaskGroup(title,items,empty,kind,expanded) {
  return {title,total:items.length,empty,kind,expanded,more:items.length>projectSummaryLimit,
    rows:items.slice(0,projectSummaryLimit).map(t=>{
      const late=overdue(t);
      return {id:t.id,title:t.title,caption:listName(t.list)+(t.date?" · "+shortDate(t.date):""),late,done:Boolean(t.done),
        status:late?"已逾期":kind==="risk"?"等反馈":stages[stage(t)]};
    })};
}
function catalogOverview() {
  const items=data.projects??[], tasks=activeTasks();
  const shared=globalThis.NiumaBoardUI?.catalogOverviewModel?.(items,tasks,today,projectFilter);
  const lateTasks=shared?.lateTasks??tasks.filter(t=>projectFor(t.projectId)&&overdue(t)).sort(dueOrder);
  const metric=projectMetric.scope==="@projects"&&projectMetric.key==="late"?
    catalogMetricDetail("项目逾期任务",lateTasks,{showProject:true,empty:"暂无项目逾期任务"}):{};
  return {model:{kind:"projects",heading:catalogHeading("项目总览","按项目查看进度、风险和交付节点。"),
      filter:projectFilter,statuses:[["all","全部状态"],...Object.entries(projectStatuses)],
      metrics:catalogMetricModel(overviewMetricItems(items,lateTasks),"@projects"),detail:metric.detail,
      hasProjects:Boolean(items.length),unassigned:shared?.unassigned??tasks.filter(t=>!t.projectId).length,
      items:shared?shared.rows.map(({project,progress,late,next})=>({...catalogProject(project),progress,late,nextDate:next?.date,nextLabel:next?shortDate(next.date):""})):items.filter(p=>projectFilter==="all"||projectStatus(p)===projectFilter).map(p=>{
        const related=tasks.filter(t=>t.projectId===p.id),late=related.filter(overdue).length;
        const next=related.filter(t=>!t.done&&t.milestone&&t.date>=today).sort(dueOrder)[0];
        return {...catalogProject(p),progress:projectProgress(related),late,nextDate:next?.date,nextLabel:next?shortDate(next.date):""};
      })},tasks:metric.tasks};
}
function catalogBoardModel(lanes) {
  const unassigned=boardProject==="", project=projectFor(boardProject);
  return {kind:"board-toolbar",heading:catalogHeading("项目看板",boardProject==="*"?"":projectName(boardProject)),
    projects:[["*","全部项目"],...projectOptions()],lists:[["*","全部清单"],...listOptions()],
    project:boardProject,list:boardList,selectedProjectId:project?.id??"",lane:boardLane,
    lanes:lanes.map(({id,label,items})=>({id,label,count:items.length})),
    canMatch:unassigned&&typeof projectAssignmentButton==="function"&&Boolean(projectAssignmentButton()),
    notice:unassigned&&typeof projectAiNotice!=="undefined"?projectAiNotice:"",
    canAi:unassigned&&typeof projectAiBusy!=="undefined"&&!projectAiBusy&&Boolean(unassignedWorkTasks().length)};
}
const catalogHost='<div data-vue-catalog style="display:contents"></div>';
const hasCatalogUI=ui=>typeof ui?.renderCatalog==="function"&&typeof ui?.unmountCatalog==="function";
let mountedCatalog, mountedProjectForm;
// Retain classic modal validation and focus; this adapter owns only the Vue confirmation DOM.
function openCatalogConfirmation(title,model) {
  const ui=globalThis.NiumaBoardUI;
  if(!hasCatalogUI(ui)) return false;
  modal(title,catalogHost);
  const body=$("dialog-body"),target=body.querySelector("[data-vue-catalog]");
  ui.renderCatalog(target,model);
  const dispose=()=>{
    observer.disconnect();
    dialog.removeEventListener("close",closed);
    ui.unmountCatalog(target);
  };
  const closed=()=>{if(!dialog.open) dispose();};
  const observer=new MutationObserver(()=>{if(!body.contains(target)) dispose();});
  observer.observe(body,{childList:true,subtree:true});
  dialog.addEventListener("close",closed);
  return true;
}
function unmountProjectForm() {
  if(!mountedProjectForm) return;
  mountedProjectForm.ui.unmountCatalog(mountedProjectForm.target);
  mountedProjectForm=undefined;
}
dialog.addEventListener?.("close",()=>{if(!dialog.open) unmountProjectForm();});
let projectFilter="all";
const projectStatus = p => p.status??"active";
function projectProgress(tasks) {
  const done=tasks.filter(t=>t.done).length;
  return {done,total:tasks.length,percent:tasks.length?Math.round(done/tasks.length*100):0};
}
function progressBar({done,total,percent}) {
  return '<div class="workspace-progress"><span>任务进度 <strong>'+done+'/'+total+'</strong></span><span>'+percent+'%</span>'+
    '<progress max="100" value="'+percent+'" aria-label="项目任务完成比例"></progress></div>';
}
const projectBadge=p=>'<span class="workspace-status"'+attr("data-project-status",projectStatus(p))+'>'+projectStatuses[projectStatus(p)]+'</span>';
const overdue = t => !t.done&&Boolean(t.date&&t.date<today);
const dueOrder = (a,b) => a.date.localeCompare(b.date)||a.time.localeCompare(b.time);
function overviewMetricItems(items,lateTasks) {
  return [["全部项目",items.length,"folder","project","all"],["进行中",items.filter(p=>projectStatus(p)==="active").length,"clock","active","active"],
    ["已完成",items.filter(p=>projectStatus(p)==="completed").length,"checkcircle","success","completed"],["项目逾期任务",lateTasks.length,"alert","risk","late"]];
}
function projectOverviewMetrics(items,lateTasks) {
  return workspaceStats(overviewMetricItems(items,lateTasks),"@projects")+
    (projectMetric.scope==="@projects"&&projectMetric.key==="late"?
      projectMetricDetails("项目逾期任务",lateTasks,{showProject:true,empty:"暂无项目逾期任务"}):"");
}
function projects() {
  const items=data.projects??[], tasks=activeTasks();
  const unassigned=tasks.filter(t=>!t.projectId).length;
  const statusControl='<label class="tool-control">项目状态 <select id="project-filter">'+
    options([["all","全部状态"],...Object.entries(projectStatuses)],projectFilter)+'</select></label>';
  const lateTasks=tasks.filter(t=>projectFor(t.projectId)&&overdue(t)).sort(dueOrder);
  const projectRows=items.filter(p=>projectFilter==="all"||projectStatus(p)===projectFilter);
  return pageHeading("项目总览","按项目查看进度、风险和交付节点。",'<div class="tool-controls">'+statusControl+
    listButton("新建项目","board-project-add","plus",true)+'</div>')+
    projectOverviewMetrics(items,lateTasks)+
    '<div class="workspace-cards">'+(projectRows.map(p=>{
      const related=tasks.filter(t=>t.projectId===p.id),late=related.filter(overdue).length;
      const next=related.filter(t=>!t.done&&t.milestone&&t.date>=today).sort(dueOrder)[0];
      return '<button class="tool-tile project-card"'+attr("data-view","project:"+p.id)+attr("data-project-status",projectStatus(p))+'><div class="project-card-head"><span class="project-card-name">'+visualMark("folder","project")+'<strong>'+esc(p.name)+'</strong></span>'+projectBadge(p)+'</div>'+
        '<div class="project-card-meta"><span>'+esc(p.owner?"负责人 "+p.owner:"未设负责人")+'</span><span>'+esc(p.dueDate?"计划完成 "+p.dueDate:"未设截止日期")+'</span></div>'+
        progressBar(projectProgress(related))+'<div class="project-card-meta"><span'+(late?' class="workspace-late"':'')+'>逾期 '+late+' 项</span>'+
        (next?'<span>下个节点 <time datetime="'+next.date+'">'+shortDate(next.date)+'</time></span>':"")+'</div></button>';
    }).join("")||'<p class="empty">'+(items.length?"当前状态暂无项目":"暂无项目，创建后可将任务分配到项目中。")+'</p>')+'</div>'+
    (unassigned?'<button class="secondary workspace-unassigned" data-open-board="">查看 '+unassigned+' 项未分配项目的任务</button>':"");
}
function projectOverview(p,useVue=false) {
  const tasks=activeTasks().filter(t=>t.projectId===p.id);
  const archivedLists=[...new Set(data.tasks.filter(t=>t.projectId===p.id&&listState(listFor(t.list))==="archived").map(t=>t.list))];
  const shared=globalThis.NiumaBoardUI?.projectTaskSlices?.(tasks,today,compareTasks);
  const progress=shared?.progress??projectProgress(tasks);
  const late=shared?.late??tasks.filter(overdue).sort(dueOrder);
  const waiting=shared?.waiting??tasks.filter(t=>!t.done&&!overdue(t)&&stage(t)==="waiting").sort(compareTasks);
  const milestones=shared?.milestones??tasks.filter(t=>t.milestone).sort((a,b)=>Number(a.done)-Number(b.done)||dueOrder(a,b));
  const slices={
    open:["待完成任务",shared?.open??tasks.filter(t=>!t.done).sort(compareTasks)],
    done:["已完成任务",shared?.done??tasks.filter(t=>t.done).sort((a,b)=>b.completedDate.localeCompare(a.completedDate))],
    late:["逾期任务",late],
    milestones:["交付节点",milestones],
    allTasks:["全部项目任务",shared?.allTasks??[...tasks].sort(compareTasks)],
    risk:["风险与待跟进",[...late,...waiting]]
  };
  const shown=projectMetric.scope===view&&Object.hasOwn(slices,projectMetric.key)?slices[projectMetric.key]:null;
  const metricItems=[["待完成",progress.total-progress.done,"layers","project","open"],["已完成",progress.done,"checkcircle","success","done"],["逾期任务",late.length,"alert","risk","late"],
    ["交付节点",milestones.filter(t=>t.done).length+"/"+milestones.length,"flag","planning","milestones"]];
  if(useVue) {
    const metric=shown?catalogMetricDetail(...shown):{};
    const groups=[catalogTaskGroup("风险与待跟进",[...late,...waiting],"暂无逾期或等反馈任务","risk",shown===slices.risk),
      catalogTaskGroup("交付节点",milestones,"暂无交付节点","milestones",shown===slices.milestones)];
    return {model:{kind:"project",heading:catalogHeading(p.name),item:catalogProject(p),progress,
      metrics:catalogMetricModel(metricItems,view),detail:metric.detail,groups,
      showingAll:shown===slices.allTasks,archived:archivedLists.map(id=>({id,name:listName(id)}))},tasks:metric.tasks,reviewProject:p};
  }
  const summaryList=(title,items,empty,kind)=>'<section class="tool-tile project-section"><h3 class="visual-section-title">'+visualMark(kind==="risk"?"alert":"flag",kind==="risk"?"risk":"planning")+title+' <small>'+items.length+'</small></h3>'+
    (items.length?'<div class="project-task-list">'+items.slice(0,projectSummaryLimit).map(t=>'<div class="project-task'+(t.done?' tile-done':'')+'">'+smallTask(t)+
      '<span class="workspace-status'+(overdue(t)?' workspace-late':'')+'">'+(overdue(t)?"已逾期":kind==="risk"?"等反馈":stages[stage(t)])+'</span></div>').join("")+'</div>'+
      (items.length>projectSummaryLimit?'<button type="button" class="project-summary-more" data-project-summary'+
        attr("data-project-metric",kind==="risk"?"risk":"milestones")+' aria-pressed="'+
        (shown===slices[kind==="risk"?"risk":"milestones"])+'">'+
        (shown===slices[kind==="risk"?"risk":"milestones"]?"收起明细":"查看全部 "+items.length+" 项")+
        icon("right")+'</button>':""):
      '<p class="tool-empty">'+empty+'</p>')+'</section>';
  const tail=workspaceStats(metricItems,view)+
    (shown?projectMetricDetails(...shown):"")+
    '<div class="project-sections">'+summaryList("风险与待跟进",[...late,...waiting],"暂无逾期或等反馈任务","risk")+
    summaryList("交付节点",milestones,"暂无交付节点")+'</div>'+projectReviewSection(p);
  return pageHeading(esc(p.name),"",'<button class="secondary tool-button" data-view="projects">'+icon("left")+'项目总览</button>'+listButton("编辑项目","board-project-edit","edit")+
      '<button class="secondary"'+attr("data-open-board",p.id)+'>'+icon("board")+'项目看板</button>')+
    '<section class="tool-tile project-profile"><div class="project-profile-head"><h3 class="visual-section-title">'+visualMark("folder","project")+'项目概要</h3>'+projectBadge(p)+'</div>'+
    '<dl class="project-facts"><div><dt>负责人</dt><dd>'+esc(p.owner||"未设置")+'</dd></div><div><dt>计划开始</dt><dd>'+esc(p.startDate||"未设置")+
    '</dd></div><div><dt>计划完成</dt><dd>'+esc(p.dueDate||"未设置")+'</dd></div></dl>'+
    (p.summary?'<p class="workspace-summary">'+esc(p.summary)+'</p>':"")+
    '<button type="button" class="project-progress-link" data-project-metric="allTasks" aria-pressed="'+
    (shown===slices.allTasks)+'">'+progressBar(progress)+'<span class="project-progress-hint">'+(shown===slices.allTasks?"收起全部任务 ":"查看全部任务 ")+icon("right")+'</span></button><button type="button" class="secondary project-task-create" id="project-task-add">'+icon("plus")+'添加项目任务</button></section>'+
    tail+
    (archivedLists.length?'<section class="tool-tile project-section workspace-unassigned"><h3>归档任务所在清单</h3><div class="tool-controls workspace-tabs">'+
      archivedLists.map(id=>'<button class="secondary"'+attr("data-view","list:"+id)+'>'+esc(listName(id))+'</button>').join("")+'</div></section>':"");
}
const boardStageGlyph={todo:"inbox",doing:"clock",waiting:"note",done:"checkcircle"};
function boardCard(t,id) {
  const project=boardProject==="*"&&t.projectId?projectFor(t.projectId)?.name:"";
  const list=boardList==="*"?listName(t.list):"";
  const due=t.date||t.startDate;
  const followUp=/^【跟进引导】\s*/.test(t.title);
  const shortTitle=(followUp?t.title.replace(/^【跟进引导】\s*/,""):t.title)||t.title;
  const projectMeta=project?'<span class="board-meta-label board-meta-project"'+attr("title","项目："+project)+'>'+
    icon("layers")+'<span>'+esc(project)+'</span></span>':"";
  const listMeta=list&&list!==project?'<span class="board-meta-label board-meta-list"'+attr("title","清单："+list)+'>'+
    '<i aria-hidden="true"'+tone(listColor(t.list))+'></i><span>'+esc(list)+'</span></span>':"";
  const dueMeta=due?'<time class="board-meta-date'+(overdue(t)?" is-overdue":"")+'"'+attr("datetime",due)+
    attr("title",(t.date?"截止 ":"开始 ")+due)+'>'+icon("calendar")+' '+esc(due===currentDay()?"今天":shortDate(due))+'</time>':"";
  return '<article class="board-card board-task-card" draggable="true"'+attr("data-board-task",t.id)+'>'+
    '<div class="board-card-head"><button type="button" class="tile-open board-task-title"'+attr("data-task",t.id)+
    attr("title",t.title)+attr("aria-label",t.title)+'><strong>'+
    (followUp?'<span class="board-follow-up" aria-hidden="true">跟进</span>':"")+esc(shortTitle)+'</strong></button>'+
    '<span class="board-stage-pill"'+attr("data-stage-tone",id)+attr("title","更改状态： "+stages[id])+'>'+
    '<select'+attr("aria-label",t.title+"的状态")+attr("data-task-stage",t.id)+attr("data-control-icon",boardStageGlyph[id])+
    '>'+options(Object.entries(stages),id)+'</select></span></div>'+
    (projectMeta||listMeta||dueMeta?'<div class="board-task-footer"><div class="board-task-meta">'+projectMeta+listMeta+'</div>'+dueMeta+'</div>':"")+
    '</article>';
}
let boardLane="todo";
// One source of business truth while the original workbench migrates component by component.
function boardCardModel(t) {
  const project=(boardProject==="*"&&t.projectId?projectFor(t.projectId)?.name:"")||"";
  const list=boardList==="*"?listName(t.list):"";
  const due=t.date||t.startDate||"";
  const prefix=/^【跟进引导】\s*/;
  const followUp=prefix.test(t.title);
  return {
    id:t.id,number:t.number,title:t.title,shortTitle:(followUp?t.title.replace(prefix,""):t.title)||t.title,followUp,
    project,list:list===project?"":list,listColor:listColor(t.list),due,
    dueLabel:due?(t.date?"截止 ":"开始 ")+(due===currentDay()?"今天":shortDate(due)):"",
    dueTitle:due?(t.date?"截止 ":"开始 ")+due:"",
    overdue:Boolean(due&&overdue(t))
  };
}
const boardTasks=()=>globalThis.NiumaBoardUI?.boardTaskScope?.(activeTasks(),boardProject,boardList,compareTasks)??activeTasks().filter(t=>(boardProject==="*"||(t.projectId??"")===boardProject)&&
  (boardList==="*"||t.list===boardList)).sort(compareTasks);
function boardLanes() {
  const tasks=boardTasks();
  const lanes=globalThis.NiumaBoardUI?.groupBoardTasks?.(tasks);
  return Object.entries(stages).map(([id,label])=>({id,label,items:lanes?.[id]??tasks.filter(t=>stage(t)===id)}));
}
function board(lanes=boardLanes(),useVueGrid=false,useVueToolbar=false) {
  const project=projectFor(boardProject);
  const controls='<div class="tool-controls board-controls"><label class="tool-control">项目 <select id="board-project">'+
    options([["*","全部项目"],...projectOptions()],boardProject)+'</select></label>'+
    '<label class="tool-control">清单 <select id="board-list">'+
    options([["*","全部清单"],...listOptions()],boardList)+'</select></label>'+
    listButton("新建项目","board-project-add","plus")+
    (boardProject===""&&typeof projectAssignmentButton==="function"?projectAssignmentButton():"")+
    (project?'<button class="secondary"'+attr("data-view","project:"+project.id)+'>项目概要</button>'+listButton("编辑项目","board-project-edit"):"")+'</div>';
  return (useVueToolbar?catalogHost:pageHeading("项目看板",boardProject==="*"?"":esc(projectName(boardProject)))+
    controls+(boardProject===""&&typeof projectAiStatus==="function"?projectAiStatus():"")+'<div class="control-segment board-lanes" role="group" aria-label="任务状态">'+lanes.map(({id,label,items})=>
      '<button type="button"'+attr("data-board-lane",id)+attr("aria-pressed",String(boardLane===id))+'>'+label+' <small>'+items.length+'</small></button>').join("")+'</div>')+
    (useVueGrid?('<div class="board-grid" data-vue-board-grid></div>'):('<div class="board-grid">'+lanes.map(({id,label,items})=>{
      return '<section class="tool-tile board-column'+(boardLane===id?' board-column-current':'')+'"'+attr("data-board-stage",id)+'>'+
        '<header class="board-lane-head"'+attr("data-stage-tone",id)+'><h3>'+icon(boardStageGlyph[id])+'<span>'+label+'</span></h3><small>'+items.length+'</small></header>'+
        '<form class="board-quick" data-board-add="'+id+'"><input name="title" required maxlength="120" aria-label="在'+label+'列新建任务" placeholder="快速新建任务">'+
        '<button class="icon-btn" type="submit" aria-label="在'+label+'列新建任务">'+icon("plus")+'</button></form>'+
        (items.map(t=>boardCard(t,id)).join("")||'<p class="tool-empty board-lane-empty">暂无任务</p>')+'</section>';
    }).join("")+'</div>'));
}
function boardGridModel(lanes) {
  return {activeLane:boardLane, lanes:lanes.map(({id,label,items})=>({
    id,label,glyph:boardStageGlyph[id],cards:items.map(boardCardModel)
  }))};
}
function addBoardTask(form) {
  const input=form.elements.title, lane=form.dataset.boardAdd;
  const title=input.value.trim();
  if(!title) return reportInput(input,"请输入任务名称");
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) return runWorkbenchTaskCommand(globalThis.NiumaBoardUI.taskCommands.boardCreate(
    {title,status:lane,...(boardProject!=="*"?{projectId:boardProject||null}:{}),...(boardList!=="*"?{listId:boardList||null}:{})}),
    "已在「"+stages[lane]+"」新建任务",{onSaved:()=>{input.value="";}});
  const task={...defaultRow(),title,sample:false};
  planner?.recordSave(null,task);
  completeTask(task,lane);
  data.tasks.push(task);
  persist("已在「"+stages[lane]+"」新建任务");
  $("advanced-panel").querySelector('[data-board-add="'+lane+'"] input')?.focus();
}
function setBoardDropColumn(column) {
  if(boardDropColumn===column) return;
  boardDropColumn?.classList.remove("board-drop-active");
  boardDropColumn=column;
  boardDropColumn?.classList.add("board-drop-active");
}
function endBoardDrag() {
  draggedCard?.classList.remove("board-card-dragging");
  draggedCard=null;
  setBoardDropColumn(null);
}
document.addEventListener("dragstart",event=>{
  if(view!=="board"||!event.dataTransfer||event.target.closest("input, select")) return;
  const card=event.target.closest("[data-board-task]");
  if(!card) return;
  event.dataTransfer.setData("application/x-niuma-board-card",card.dataset.boardTask);
  event.dataTransfer.effectAllowed="move";
  draggedCard=card;
  card.classList.add("board-card-dragging");
});
document.addEventListener("dragover",event=>{
  if(view!=="board"||!draggedCard||!event.dataTransfer) return;
  const column=event.target.closest("[data-board-stage]");
  const target=column&&column!==draggedCard.closest("[data-board-stage]")?column:null;
  setBoardDropColumn(target);
  if(target) {
    event.preventDefault();
    event.dataTransfer.dropEffect="move";
  }
});
document.addEventListener("dragleave",event=>{
  if(boardDropColumn&&event.target.closest("[data-board-stage]")===boardDropColumn&&
    !boardDropColumn.contains(event.relatedTarget)) setBoardDropColumn(null);
});
document.addEventListener("drop",event=>{
  if(view!=="board"||!draggedCard) return;
  const column=event.target.closest("[data-board-stage]");
  if(!column) return;
  event.preventDefault();
  const task=data.tasks.find(t=>t.id===draggedCard.dataset.boardTask);
  const newStage=column.dataset.boardStage;
  endBoardDrag();
  if(task&&Object.hasOwn(stages,newStage)&&stage(task)!==newStage&&listState(listFor(task.list))==="active") {
    changeStage(task,newStage);
  }
});
document.addEventListener("dragend",endBoardDrag);
function projectEditor(existing) {
  unmountProjectForm();
  const ui=globalThis.NiumaBoardUI;
  const useVue=hasCatalogUI(ui);
  modal(existing?"编辑项目":"新建项目",useVue?catalogHost:'<form id="project-form"><div class="fields">'+
    field("项目名称",'<input name="name" required maxlength="60"'+attr("value",existing?.name??"")+'>',true)+
    field("负责人",'<input name="owner" maxlength="60"'+attr("value",existing?.owner??"")+'>')+
    selectField("项目状态","status",projectStatuses,existing?projectStatus(existing):"planned")+
    field("计划开始",'<input type="date" name="startDate" min="1900-01-01" max="9999-12-31"'+attr("value",existing?.startDate??"")+'>')+
    field("计划完成",'<input type="date" name="dueDate" min="1900-01-01" max="9999-12-31"'+attr("value",existing?.dueDate??"")+'>')+
    field("项目简称",'<input name="aliases" maxlength="180" placeholder="可选，多个简称用逗号分隔"'+attr("value",existing?.aliases??"")+'>',true)+
    field("项目目标与说明",'<textarea name="summary" maxlength="1500">'+esc(existing?.summary??"")+'</textarea>',true)+
    '</div><div class="modal-foot">'+(existing?'<button type="button" class="secondary danger" id="project-delete">删除项目</button>':"")+
    '<button class="primary">保存项目</button></div></form>');
  if(useVue) {
    const target=$("dialog-body").querySelector("[data-vue-catalog]");
    ui.renderCatalog(target,{kind:"project-form",
      item:existing?{...catalogProject(existing),aliases:existing.aliases}:undefined,statuses:Object.entries(projectStatuses)});
    mountedProjectForm={ui,target};
  }
  const form=$("project-form");
  form.elements.name.focus();
  let pendingSqliteSave=false;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(pendingSqliteSave) return;
    const fields=form.elements, input=fields.name;
    const name=input.value.trim();
    const projects=data.projects??[];
    if(!name) return reportInput(input,"请输入项目名称");
    if(projects.some(p=>p.id!==existing?.id&&p.name.toLocaleLowerCase()===name.toLocaleLowerCase())) {
      return reportInput(input,"项目名称已存在");
    }
    const startDate=fields.startDate?.value??"", dueDate=fields.dueDate?.value??"";
    if(startDate&&dueDate&&startDate>dueDate) return reportInput(fields.dueDate,"计划完成日期应晚于或等于开始日期");
    const next={...existing,id:existing?.id??uid(),name,owner:fields.owner?.value.trim()??"",
      status:fields.status?.value??projectStatus(existing??{}),startDate,dueDate,
      aliases:fields.aliases?.value.trim()??"",summary:fields.summary?.value.trim()??""};
    if(document.body?.dataset?.workbenchSqlite==="true") {
      const submit=form.querySelector(".modal-foot .primary");
      pendingSqliteSave=true;
      submit.disabled=true;
      try {
        const {name,owner,status,startDate,dueDate,aliases,summary}=next;
        const patch={name,owner,status,startDate,dueDate,aliases,summary};
        const {project}=await workbenchSqliteRequest(existing?"/api/projects/update":"/api/projects/create",
          existing?{id:existing.id,patch}:patch);
        const active=form.isConnected&&dialog.open;
        if(active) dialog.close();
        let loaded;
        try { loaded=await refreshWorkbenchSqlite(); }
        catch { return toast("项目已保存，暂未刷新工作区。"); }
        if(loaded===false) return toast("项目已保存，暂未刷新工作区。");
        if(active) {
          setBoardFilters(project.id,existing?boardList:"*");
          if(view==="projects") navigate("project:"+project.id);
          else if(view==="board") renderPanel();
        }
        toast(existing?"已保存项目":"已新建项目");
      } catch(error) { toast(error?.message||"保存项目失败，请重试"); }
      finally { pendingSqliteSave=false;submit.disabled=false; }
      return;
    }
    const nextProjects=existing?projects.map(p=>p.id===existing.id?next:p):[...projects,next];
    const enableMatching=!existing||existing.name!==name||(existing.aliases??"")!==next.aliases||projectStatus(existing)!==next.status;
    const assignment=enableMatching?assignTasksForSavedProject(next,nextProjects):null;
    const count=assignment?.updated.size??0;
    const message=(existing?"已保存项目":"已新建项目")+(count?"，已归入 "+count+" 项任务":"");
    if(!commitOrganizer({...data,projects:nextProjects,tasks:assignment?.next??data.tasks},message)) return;
    setBoardFilters(next.id,existing?boardList:"*");
    dialog.close();
    if(view==="projects") navigate("project:"+next.id);
    else if(view==="board") renderPanel();
  };
  if(existing) $("project-delete").onclick=()=>{
    if(document.body?.dataset?.workbenchSqlite==="true") return toast("SQLite 联调暂不支持删除项目");
    unmountProjectForm();
    if(!openCatalogConfirmation("删除项目",{kind:"project-delete",name:existing.name})) modal("删除项目",'<p>「'+esc(existing.name)+'」中的任务将移至「未分配项目」。</p><div class="modal-foot">'+
      '<button class="secondary" id="project-delete-cancel">取消</button><button class="primary" id="project-delete-confirm">删除项目</button></div>');
    $("project-delete-cancel").onclick=()=>projectEditor(existing);
    $("project-delete-confirm").onclick=()=>{
      data.tasks=data.tasks.map(task=>{
        if(task.projectId!==existing.id) return task;
        const unassigned={...task,projectId:""};
        planner?.recordSave(task,unassigned);
        return unassigned;
      });
      data.projects=(data.projects??[]).filter(p=>p.id!==existing.id);
      setBoardFilters("");
      dialog.close();
      if(view.startsWith("project:")) navigate("projects");
      persist("项目已删除，任务已移至「未分配项目」");
    };
  };
}
function weekStart(day) {
  return addDays(day,-((parseDate(day).getDay()+6)%7));
}
function week() {
  const today=currentDay();
  const selected=weekDay||today;
  const first=weekStart(selected), last=addDays(first,6);
  const tasks=activeTasks().filter(t=>(t.date||t.startDate)>=first&&(t.startDate||t.date)<=last);
  const items=tasks.filter(t=>taskOnDay(t,selected)).sort(compareTasks);
  const done=items.filter(t=>t.done).length;
  const rangeDate=day=>day.slice(0,4)+" 年 "+Number(day.slice(5,7))+" 月 "+Number(day.slice(8,10))+" 日";
  const endDate=(first.slice(0,4)===last.slice(0,4)?"":last.slice(0,4)+" 年 ")+
    Number(last.slice(5,7))+" 月 "+Number(last.slice(8,10))+" 日";
  const arrows=(id,label,glyph)=>'<button type="button" class="icon-btn" id="'+id+'" aria-label="'+label+'" title="'+label+'">'+icon(glyph)+'</button>';
  const dates=Array.from({length:7},(_,i)=>{
    const day=addDays(first,i);
    const count=tasks.filter(t=>taskOnDay(t,day)).length;
    const label=dateLabel(day)+(day===today?"，今天":"")+"，"+count+" 项任务";
    return '<button type="button" class="week-date" data-week-day="'+day+'"'+attr("aria-label",label)+
      (day===today?' aria-current="date"':'')+' aria-pressed="'+(day===selected)+'">'+
      '<span class="week-weekday">周'+"一二三四五六日"[i]+'</span><time datetime="'+day+'">'+day.slice(8)+'</time>'+
      '<span class="week-date-count">'+(count?count+' 项':"")+'</span></button>';
  }).join("");
  return '<div class="week-plan">'+pageHeading("周计划",rangeDate(first)+' 至 '+endDate,
    '<div class="control-segment week-pager" role="group" aria-label="切换周次">'+arrows("week-prev","上周","left")+
    '<button type="button" id="week-current">本周</button>'+arrows("week-next","下周","right")+'</div>')+
    '<div class="week-dates" role="group" aria-label="一周日期">'+dates+'</div>'+
    '<section class="week-agenda" aria-labelledby="week-agenda-title"><header class="week-agenda-head"><div><h2 id="week-agenda-title">'+
    esc(dateLabel(selected))+(selected===today?'<span class="week-today">今天</span>':"")+'</h2>'+
    (items.length?'<p>'+items.length+' 项任务 · '+done+' 项已完成</p>':"")+'</div>'+
    '<button type="button" class="primary" data-add-day="'+selected+'">'+icon("plus")+'新建任务</button></header>'+
    (items.length?'<div class="task-group">'+items.map(taskHtml).join("")+'</div>':
      '<div class="week-empty"><span aria-hidden="true">'+icon("calendar")+'</span><p>当天暂无任务</p></div>')+'</section></div>';
}
function matrix() {
  const quadrants=[
    [true,true,"立即处理","red","bolt"],[false,true,"安排执行","blue","calendar"],
    [true,false,"尽快协调","amber","chat"],[false,false,"有空再做","green","clock"]
  ];
  const tasks=activeTasks().filter(t=>!t.done).sort(compareTasks), day=currentDay();
  return pageHeading("四象限","高优先级为重要，今天到期或逾期为紧急。")+
    '<div class="matrix-grid">'+quadrants.map(([urgent,important,label,color,glyph],i)=>{
      const items=tasks.filter(t=>Boolean(t.date&&t.date<=day)===urgent&&(t.priority==="high")===important);
      const heading="matrix-quadrant-"+(i+1);
      return '<section class="tool-tile matrix-tile" style="--matrix:var(--'+color+')" aria-labelledby="'+heading+'">'+
        '<header class="matrix-tile-head"><span class="matrix-index" aria-hidden="true">'+icon(glyph)+'</span><div><h3 id="'+heading+'">'+label+
        '</h3><p>'+(important?"重要":"不重要")+' · '+(urgent?"紧急":"不紧急")+'</p></div><span class="matrix-count">'+items.length+' 项</span></header>'+
        (items.length?'<div class="matrix-items"'+(items.length>5?' tabindex="0" role="region" aria-labelledby="'+heading+'"':"")+'>'+
          items.map(t=>'<article class="board-card">'+smallTask(t)+'</article>').join("")+'</div>':
          '<p class="matrix-empty">暂无任务</p>')+'</section>';
    }).join("")+'</div>';
}
function planningSmallTask(t,scheduleLabel="") {
  return {id:t.id,title:t.title,list:listName(t.list),tone:listColor(t.list),dueLabel:t.date?shortDate(t.date):"",
    scheduleLabel,done:t.done};
}
function planningWeekTask(t) {
  const [priorityLabel,priorityColor]=priorities[t.priority];
  const displayDay=day=>{
    if(day===today) return "今天";
    const [year,month,date]=day.split("-");
    return (year===today.slice(0,4)?"":year+"年")+Number(month)+"月"+Number(date)+"日";
  };
  const stamp=(day,hour,label)=>({datetime:day+(hour?"T"+hour:""),label});
  const moment=(day,hour)=>displayDay(day)+(hour?" "+hour:"");
  const date=t.date||t.startDate,hour=t.date?t.time:t.startTime;
  const range=t.startDate&&t.date&&(t.startDate!==t.date||t.startTime&&t.time);
  const schedule=range?[stamp(t.startDate,t.startTime,moment(t.startDate,t.startTime)),
    stamp(t.date,t.time,t.startDate===t.date?t.time:moment(t.date,t.time))]:date?[stamp(date,hour,moment(date,hour))]:[];
  const steps=t.steps??[];
  return {...planningSmallTask(t),priorityLabel:t.priority==="none"?"":priorityLabel,priorityColor,schedule,
    schedulePrefix:range?"日程":t.date?"截止":"开始",late:Boolean(!t.done&&t.date<today),
    repeated:t.repeat&&t.repeat!=="none"?repeatOptions[t.repeat]:"",
    reminded:planner?.hasReminders(t)??Boolean(t.reminder&&t.reminder!=="none"),
    statusLabel:!t.done&&stage(t)!=="todo"?stages[stage(t)]:"",
    checklistLabel:steps.length?steps.filter(s=>s.done).length+"/"+steps.length:"",
    attachmentCount:t.attachments?.length??0,tags:t.tags.split(/[，,]/).map(s=>s.trim()).filter(Boolean)};
}
function weekPlanningModel() {
  const today=currentDay(),day=weekDay||today,first=weekStart(day),last=addDays(first,6);
  const tasks=activeTasks().filter(t=>(t.date||t.startDate)>=first&&(t.startDate||t.date)<=last);
  const items=tasks.filter(t=>taskOnDay(t,day)).sort(compareTasks);
  const monthAndDay=value=>Number(value.slice(5,7))+" 月 "+Number(value.slice(8,10))+" 日";
  const summary=first.slice(0,4)+" 年 "+monthAndDay(first)+" 至 "+
    (first.slice(0,4)===last.slice(0,4)?"":last.slice(0,4)+" 年 ")+monthAndDay(last);
  const days=Array.from({length:7},(_,index)=>{
    const day=addDays(first,index), count=tasks.filter(task=>taskOnDay(task,day)).length;
    return {day,count,weekday:"周"+"一二三四五六日"[index],today:day===today,
      label:dateLabel(day)+(day===today?"，今天":"")+"，"+count+" 项任务"};
  });
  return {kind:"week",title:"周计划",summary,glyph:"calendar",tone:"planning",day,dayLabel:dateLabel(day),today:day===today,days,
    tasks:items.map(planningWeekTask),done:items.filter(t=>t.done).length};
}
function quadrantPlanningModel() {
  const tasks=activeTasks().filter(t=>!t.done).sort(compareTasks), day=currentDay();
  const groups=[
    [true,true,"立即处理","red","bolt"],[false,true,"安排执行","blue","calendar"],
    [true,false,"尽快协调","amber","chat"],[false,false,"有空再做","green","clock"]
  ].map(([urgent,important,label,color,glyph],index)=>({id:"matrix-quadrant-"+(index+1),label,color,glyph,
    detail:(important?"重要":"不重要")+" · "+(urgent?"紧急":"不紧急"),
    tasks:tasks.filter(t=>Boolean(t.date&&t.date<=day)===urgent&&(t.priority==="high")===important).map(t=>planningSmallTask(t))}));
  return {kind:"matrix",title:"四象限",summary:"高优先级为重要，今天到期或逾期为紧急。",glyph:"grid",tone:"project",groups};
}
function organizerTemplateInfo(t) {
  const info=[
    t.list&&activeLists().some(list=>list.id===t.list)&&listName(t.list),
    projectFor(t.projectId)?.name,
    t.priority&&t.priority!=="none"&&priorities[t.priority]?.[0],
    validTemplateDays(t.dueAfter)&&(t.dueAfter===0?"当天截止":"套用后 "+t.dueAfter+" 天截止")
  ].filter(Boolean);
  return info.join(" · ");
}
function templateCard(t,isCustom) {
  const info=organizerTemplateInfo(t);
  return '<article class="tool-tile template-card"><h3 class="visual-section-title">'+visualMark("layers","project")+esc(t.name)+'</h3>'+
    (info.length?'<p class="template-meta">'+esc(info)+'</p>':"")+
    (t.steps.length?'<ul>'+t.steps.slice(0,4).map(step=>'<li>'+esc(step)+'</li>').join("")+'</ul>':"")+
    (t.steps.length>4?'<p class="template-meta">还有 '+(t.steps.length-4)+' 个子任务</p>':"")+
    '<div class="tool-controls template-actions"><button type="button" class="secondary"'+attr("data-template",t.id)+'>套用模板</button>'+
    (isCustom?'<button type="button" class="secondary"'+attr("data-edit-template",t.id)+'>编辑模板</button>':"")+'</div></article>';
}
function templatePanel() {
  const saved=customTemplates();
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderTemplateOrganizer==="function") {
    const card=t=>({id:t.id,name:t.name,meta:organizerTemplateInfo(t),steps:t.steps});
    queueMicrotask(()=>{
      const root=$("template-vue-organizer");
      if(view==="templates"&&root) ui.renderTemplateOrganizer(root,{saved:saved.slice().reverse().map(card),builtins:builtinTemplates.map(card)});
    });
    return '<div id="template-vue-organizer" style="display:contents"></div>';
  }
  return '<div class="template-section"><h2>我的模板</h2>'+
    (saved.length?'<div class="template-grid">'+saved.slice().reverse().map(t=>templateCard(t,true)).join("")+'</div>':
      '<p class="empty">暂无自定义模板</p>')+'</div>'+
    '<div class="template-section"><h2>内置模板</h2><div class="template-grid">'+builtinTemplates.map(t=>templateCard(t,false)).join("")+'</div></div>';
}
const sqliteOrganizerMode=()=>typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
function templateTaskPreset(t) {
  return {...(sqliteOrganizerMode()?{organizerSource:{kind:"templates",id:t.id,expectedRevision:t.revision??0}}:{}),title:t.title||t.name,list:activeLists().some(l=>l.id===t.list)?t.list:"",
    projectId:projectFor(t.projectId)?.id??"",priority:t.priority??"none",tags:t.tags,notes:t.notes??"",
    date:validTemplateDays(t.dueAfter)?addDays(currentDay(),t.dueAfter):"",
    steps:t.steps.map(title=>({title,done:false}))};
}
function saveTaskTemplates(templates,message,undo) {
  const next={...data,taskTemplates:templates};
  try {
    if(localStorage.getItem(key)!==lastWorkspaceValue) return toast("工作台已在其他标签页更新，请刷新后再保存");
    saveWorkspace(next);
  } catch {
    return toast("浏览器未能保存模板，请重试");
  }
  data=next;
  dialog.close();
  render();
  toast(message,undo);
}
function organizerDialog(title,model,fallback) {
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderOrganizerDialog!=="function") return modal(title,fallback());
  modal(title,'<div data-vue-organizer-dialog style="display:contents"></div>');
  ui.renderOrganizerDialog(dialog.querySelector("[data-vue-organizer-dialog]"),model);
}
function editTemplate(template) {
  const t=template??{};
  organizerDialog(template?"编辑模板":"新建模板", {kind:"template",editing:Boolean(template),
    lists:listOptions(),projects:projectOptions(),priorities:Object.entries(priorities).map(([id,value])=>[id,value[0]]),
    value:{name:t.name??"",title:t.title??"",list:t.list??"",projectId:t.projectId??"",priority:t.priority??"none",
      dueAfter:t.dueAfter??null,tags:t.tags??"",notes:t.notes??"",steps:(t.steps??[]).join("\n")}}, ()=>'<form id="template-form"><div class="fields">'+
    field("模板名称",'<input name="templateName" required maxlength="60"'+attr("value",t.name)+'>',true)+
    field("默认任务名称",'<input name="taskTitle" maxlength="120" placeholder="留空时使用模板名称"'+attr("value",t.title)+'>',true)+
    field("默认清单",'<select name="list">'+options(listOptions(),t.list??"")+'</select>')+
    field("默认项目",'<select name="projectId">'+options(projectOptions(),t.projectId??"")+'</select>')+
    field("默认优先级",'<select name="priority">'+options(Object.entries(priorities).map(([id,value])=>[id,value[0]]),t.priority??"none")+'</select>')+
    field("套用后几天截止",'<input name="dueAfter" type="number" min="0" max="365" step="1" placeholder="0 表示当天，可留空"'+attr("value",t.dueAfter)+'>')+
    field("标签",'<input name="tags" maxlength="100" placeholder="多个标签用逗号分隔"'+attr("value",t.tags)+'>',true)+
    field("默认备注",'<textarea name="notes" maxlength="3000" placeholder="可填写交付物和检查要求">'+esc(t.notes)+'</textarea>',true)+
    field("子任务",'<textarea name="steps" maxlength="3630" placeholder="每行一项，最多 30 项">'+esc((t.steps??[]).join("\n"))+'</textarea>',true)+
    '</div><div class="modal-foot">'+(template?'<button type="button" class="secondary danger" id="delete-template">删除模板</button>':"")+
    '<button type="submit" class="primary">保存模板</button></div></form>');
  const form=$("template-form");
  form.elements.templateName.focus();
  form.onsubmit=event=>{
    event.preventDefault();
    const f=form.elements;
    const name=f.templateName.value.trim();
    if(!name) return reportInput(f.templateName,"请输入模板名称");
    const steps=f.steps.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(steps.length>30||steps.some(s=>s.length>120)) return reportInput(f.steps,"最多 30 项，每项最多 120 个字");
    const dueAfter=f.dueAfter.value===""?null:Number(f.dueAfter.value);
    if(dueAfter!==null&&!validTemplateDays(dueAfter)) return reportInput(f.dueAfter,"请输入 0 至 365 的整数");
    const saved=customTemplates();
    if(template&&!saved.some(item=>item.id===template.id)) return toast("模板已删除，请重新打开模板页");
    const next={id:template?.id??uid(),name,title:f.taskTitle.value.trim(),list:f.list.value,projectId:f.projectId.value,
      priority:f.priority.value,dueAfter,tags:f.tags.value.trim(),notes:f.notes.value.trim(),steps};
    if(sqliteOrganizerMode()) return runWorkbenchSqliteMutation("/api/organizer/templates/save",{
      ...(template?{id:template.id,expectedRevision:template.revision}:{}),name:next.name,title:next.title,listId:next.list||null,
      projectId:next.projectId||null,priority:next.priority,dueAfter:next.dueAfter,tags:next.tags,notes:next.notes,steps:next.steps},"已保存模板",{onSaved:()=>{if(form.isConnected)dialog.close();}});
    saveTaskTemplates(template?saved.map(item=>item.id===next.id?next:item):[...saved,next],"已保存模板");
  };
  if(template) $("delete-template").onclick=()=>{
    if(sqliteOrganizerMode())return runWorkbenchSqliteMutation("/api/organizer/templates/delete",{id:template.id,expectedRevision:template.revision},"已删除模板",{onSaved:()=>{if(form.isConnected)dialog.close();}});
    saveTaskTemplates(customTemplates().filter(item=>item.id!==template.id),"已删除模板",
      ()=>saveTaskTemplates([...customTemplates(),template],"已恢复模板"));
  };
}
const defaultNoteCategories=[["idea","方案灵感"],["need","客户需求"],["case","技术案例"],["trend","行业观察"],["memo","备忘"]];
const noteCategoryRows=(workspace=data)=>workspace.noteCategories??defaultNoteCategories;
const noteCategories=(workspace=data)=>Object.fromEntries([["uncategorized","未分类"],...noteCategoryRows(workspace)]);
const noteLabels={create:"新建记录",edit:"编辑记录",categories:"管理分类"};
let noteType="all", noteQuery="", reviewDate=currentDay(), reviewQuery="", reviewType="all", reviewSort="recent";
const reviewDrafts=new Map();

function commitOrganizer(next,message) {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {blockWorkbenchSqliteWrite();return false;}
  if(localStorage.getItem(key)!==lastWorkspaceValue) {
    toast("工作台已在其他标签页更新，请刷新后再保存");
    return false;
  }
  try {saveWorkspace(next);}
  catch {toast("本机存储写入失败，请重试");return false;}
  data=next;
  render();
  if(message) toast(message);
  return true;
}

function safeSource(value) {
  try {
    const url=new URL(value);
    return ["http:","https:"].includes(url.protocol)?url.href:"";
  } catch {return "";}
}
function libraryPanel() {
  const types=noteCategories();
  if(noteType!=="all"&&!Object.hasOwn(types,noteType)) noteType="all";
  const heading=pageHeading("灵感与资料库","记录客户需求、技术案例和行业观察，可转成任务继续跟进。",
    listButton(noteLabels.categories,"note-categories","settings")+listButton(noteLabels.create,"note-add","plus",true));
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderNoteOrganizer==="function"&&typeof ui?.renderNoteResults==="function") return '<div id="note-vue-organizer" style="display:contents"></div>';
  return heading+
    '<form class="quick" id="note-quick">'+icon("plus")+
    '<input id="note-quick-title" name="title" aria-label="快速记录" maxlength="120" required placeholder="输入记录标题，回车保存">'+
    '<button class="secondary" type="submit">快速记录</button></form>'+
    '<div class="tool-controls notes-controls"><label class="tool-control">分类 <select id="note-type">'+
    options([["all","全部"],...Object.entries(types)],noteType)+'</select></label>'+
    '<input type="search" id="note-query" aria-label="搜索记录" placeholder="搜索标题、标签或内容"'+attr("value",noteQuery)+'></div><div id="note-results"></div>';
}
function renderNotes() {
  const root=$("note-vue-organizer"),ui=globalThis.NiumaBoardUI;
  const useOrganizer=root&&typeof ui?.renderNoteOrganizer==="function"&&typeof ui?.renderNoteResults==="function";
  if(useOrganizer&&!$("note-results")) ui.renderNoteOrganizer(root,{types:[["all","全部"],...Object.entries(noteCategories())],selected:noteType,query:noteQuery,labels:noteLabels});
  if(!$("note-results")) return;
  const q=noteQuery.trim().toLocaleLowerCase();
  const types=noteCategories();
  const notes=data.notes.filter(n=>(noteType==="all"||n.type===noteType)&&
    [n.title,n.text,n.tags,n.url].some(value=>value.toLocaleLowerCase().includes(q))).sort((a,b)=>b.updated-a.updated);
  if(useOrganizer) return ui.renderNoteResults($("note-results"),{
    notes:notes.map(n=>({id:n.id,title:n.title,type:types[n.type]??"未分类",tags:n.tags,text:n.text,url:safeSource(n.url),
      taskId:data.tasks.find(t=>t.id===n.taskId)?.id})),
    empty:q||noteType!=="all"?"没有匹配的记录":"还没有记录，先记下一条客户反馈或方案灵感。"
  });
  $("note-results").innerHTML=notes.map(n=>{
    const url=safeSource(n.url);
    const task=data.tasks.find(t=>t.id===n.taskId);
    return '<article class="tool-tile note-card"><div class="note-title"><span class="tag note-category-tag">'+icon("tag")+esc(types[n.type]??"未分类")+'</span><h3>'+esc(n.title)+'</h3></div>'+
      (n.tags?'<p class="tool-empty">'+esc(n.tags)+'</p>':"")+(n.text?'<p class="note-text">'+esc(n.text)+'</p>':"")+
      '<div class="tool-controls">'+(url?'<a class="secondary" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+icon("external")+'打开来源</a>':"")+
      '<button class="secondary" data-edit-note="'+esc(n.id)+'">'+icon("edit")+noteLabels.edit+'</button>'+
      (task?'<button class="secondary" data-task="'+esc(task.id)+'">查看关联任务</button>':
      '<button class="secondary" data-note-task="'+esc(n.id)+'">转为任务</button>')+'</div></article>';
  }).join("")||'<p class="empty">'+(q||noteType!=="all"?"没有匹配的记录":"还没有记录，先记下一条客户反馈或方案灵感。")+'</p>';
}
function saveNote(next,{onSaved}={}) {
  if(sqliteOrganizerMode())return runWorkbenchSqliteMutation("/api/organizer/ideas/save",{
    ...(next.revision?{id:next.id,expectedRevision:next.revision}:{}),title:next.title,
    categoryId:next.type==="uncategorized"?null:next.type,body:next.text,tags:next.tags,url:next.url},"已保存记录",{
      onSaved:()=>{noteQuery="";onSaved?.();}
    });
  if(data.notes.some(n=>n.id===next.id)) data.notes=data.notes.map(n=>n.id===next.id?next:n);
  else data.notes.push(next);
  noteQuery="";
  persist("已保存记录");
}
function defaultNoteType() {
  return noteType==="all"?(Object.hasOwn(noteCategories(),"idea")?"idea":"uncategorized"):noteType;
}
async function addQuickNote(form) {
  const input=form.elements.title;
  const title=input.value.trim();
  if(!title) return reportInput(input,"请输入标题");
  await saveNote({id:uid(),title,type:defaultNoteType(),text:"",tags:"",url:"",updated:Date.now()});
  $("note-quick-title")?.focus();
}
function editNote(note) {
  organizerDialog(note?noteLabels.edit:noteLabels.create,{kind:"note",editing:Boolean(note),categories:Object.entries(noteCategories()),
    value:{title:note?.title??"",type:note?.type??defaultNoteType(),tags:note?.tags??"",url:note?.url??"",text:note?.text??""}},()=>'<form id="note-form"><div class="fields">'+
    field("标题",'<input name="title" maxlength="120" required'+attr("value",note?.title??"")+'>',true)+
    selectField("分类","noteType",noteCategories(),note?.type??defaultNoteType())+
    field("标签",'<input name="tags" maxlength="100"'+attr("value",note?.tags??"")+'>')+
    field("来源链接",'<input type="url" name="url" placeholder="https://…"'+attr("value",note?.url??"")+'>',true)+
    field("内容",'<textarea name="text" maxlength="4000">'+esc(note?.text??"")+'</textarea>',true)+
    '</div><div class="modal-foot">'+(note?'<button type="button" id="note-delete" class="secondary danger">删除记录</button>':"")+
    '<button class="primary">保存记录</button></div></form>');
  $("note-form").onsubmit=event=>{
    event.preventDefault();
    const f=event.currentTarget.elements;
    if(!f.title.value.trim()) return reportInput(f.title,"请输入标题");
    if(f.url.value&&!safeSource(f.url.value)) return reportInput(f.url,"请输入 HTTP 或 HTTPS 链接");
    const next={...note,id:note?.id??uid(),title:f.title.value.trim(),type:f.noteType.value,text:f.text.value.trim(),
      tags:f.tags.value.trim(),url:f.url.value.trim(),updated:Date.now()};
    if(sqliteOrganizerMode()) {
      const form=event.currentTarget;
      return saveNote(next,{onSaved:()=>{noteType=next.type;if(form.isConnected)dialog.close();}});
    }
    noteType=next.type;
    dialog.close();
    saveNote(next);
  };
  if(note) $("note-delete").onclick=()=>{
    if(sqliteOrganizerMode())return runWorkbenchSqliteMutation("/api/organizer/ideas/delete",{id:note.id,expectedRevision:note.revision},"已删除记录",{onSaved:()=>dialog.close()});
    data.notes=data.notes.filter(n=>n.id!==note.id);
    dialog.close();
    persist("已删除记录",()=>{data.notes.push(note);persist("已恢复记录");});
  };
}
function manageNoteCategories() {
  organizerDialog(noteLabels.categories,{kind:"categories",rows:noteCategoryRows().map(([id,name])=>({
    id,name,count:data.notes.filter(note=>note.type===id).length
  }))},()=>'<form id="note-category-add" class="tool-controls">'+
    field("新分类名称",'<input name="categoryName" maxlength="30" required>')+'<button class="primary">新建分类</button></form>'+
    '<div class="note-category-list">'+noteCategoryRows().map(([id,name])=>{
      const count=data.notes.filter(note=>note.type===id).length;
      return '<div class="note-category-row"><span>'+esc(name)+' <small>'+count+' 条</small></span>'+
        '<div class="tool-controls"><button class="secondary"'+attr("data-edit-note-category",id)+attr("aria-label","重命名分类 "+name)+'>重命名</button>'+
        '<button class="secondary danger"'+attr("data-delete-note-category",id)+attr("aria-label","删除分类 "+name)+'>删除</button></div></div>';
    }).join("")+'</div>');
  $("note-category-add").onsubmit=event=>{
    event.preventDefault();
    const input=event.currentTarget.elements.categoryName;
    const name=readNoteCategoryName(input);
    if(name&&sqliteOrganizerMode()) {
      const form=event.currentTarget;
      return runWorkbenchSqliteMutation("/api/organizer/categories/save",{name},"已新建分类").then(result=>{if(result&&form.isConnected&&dialog.open)manageNoteCategories();});
    }
    if(name&&commitOrganizer({...data,noteCategories:[...noteCategoryRows(),[uid(),name]]},"已新建分类")) manageNoteCategories();
  };
}
function readNoteCategoryName(input,id) {
  const name=input.value.trim();
  if(!name) return reportInput(input,"请输入分类名称");
  if(["全部","未分类"].includes(name)||noteCategoryRows().some(([key,label])=>key!==id&&label.toLowerCase()===name.toLowerCase())) {
    return reportInput(input,"分类名称已存在");
  }
  return name;
}
function editNoteCategory(id,remove) {
  const category=noteCategoryRows().find(([key])=>key===id);
  if(!category) return;
  const count=data.notes.filter(note=>note.type===id).length;
  const expectedRevision=sqliteOrganizerMode()?workbenchSqliteState.ideaCategoryRevisions?.get(id):undefined;
  organizerDialog(remove?"删除分类":"重命名分类",{kind:"category",name:category[1],count,remove},()=>'<form id="note-category-edit">'+
    (remove?'<p>删除「'+esc(category[1])+'」后，'+count+' 条记录将移到「未分类」。</p>':
      field("分类名称",'<input name="categoryName" maxlength="30" required'+attr("value",category[1])+'>'))+
    '<div class="modal-foot"><button class="secondary" type="button" id="note-category-back">返回</button>'+
    '<button class="'+(remove?"secondary danger":"primary")+'">'+(remove?"删除分类":"保存名称")+'</button></div></form>');
  $("note-category-back").onclick=manageNoteCategories;
  $("note-category-edit").onsubmit=event=>{
    event.preventDefault();
    const name=remove?"":readNoteCategoryName(event.currentTarget.elements.categoryName,id);
    if(!remove&&!name) return;
    if(sqliteOrganizerMode()) {
      const form=event.currentTarget;
      return runWorkbenchSqliteMutation("/api/organizer/categories/"+(remove?"delete":"save"),{id,expectedRevision,...(remove?{}:{name})},
        remove?"分类已删除，记录已移到未分类":"已重命名分类",{onSaved:()=>{if(remove&&noteType===id)noteType="uncategorized";}})
        .then(result=>{if(result&&form.isConnected&&dialog.open)manageNoteCategories();});
    }
    const rows=remove?noteCategoryRows().filter(([key])=>key!==id):noteCategoryRows().map(row=>row[0]===id?[id,name]:row);
    const notes=remove?data.notes.map(note=>note.type===id?{...note,type:"uncategorized"}:note):data.notes;
    const previousType=noteType;
    if(remove&&noteType===id) noteType="uncategorized";
    if(commitOrganizer({...data,notes,noteCategories:rows},remove?"分类已删除，记录已移到未分类":"已重命名分类")) manageNoteCategories();
    else noteType=previousType;
  };
}
function noteToTask(n) {
  const listByType={idea:"bid",need:"project",case:"knowledge",trend:"knowledge",memo:""};
  const list=listByType[n.type];
  taskEditor(null,{...(sqliteOrganizerMode()?{organizerSource:{kind:"ideas",id:n.id,expectedRevision:n.revision}}:{}),title:n.title,tags:n.tags,notes:[n.text,n.url].filter(Boolean).join("\n").slice(0,3000),list:listFor(list)?list:"",sourceNoteId:n.id});
}
const reviewFields=[["wins","成果与收获"],["issues","卡点与改进"],["next","下一步"]];
const reviewValues=(form,trim=false)=>Object.fromEntries(reviewFields.map(([key])=>[key,trim?form[key].value.trim():form[key].value]));
const reviewHasText=review=>reviewFields.some(([key])=>review[key]);
const reviewTaskRef=({id,title})=>({id,title});
function dailySnapshot(day) {
  return {
    completed:data.tasks.filter(task=>task.done&&task.completedDate===day).map(reviewTaskRef),
    focused:data.focusLogs.filter(f=>f.day===day).reduce((sum,f)=>sum+f.minutes,0),
    habits:data.habits.filter(h=>h.days.includes(day)).length
  };
}
function reviewEditorFields(review,readOnly=false) {
  return reviewFields.map(([key,label])=>field(label,'<textarea name="'+key+'" maxlength="5000"'+
    (readOnly?' readonly':"")+'>'+esc(review[key]??"")+'</textarea>',true)).join("");
}
const reviewPageSize=8;
let reviewPage=1, reviewPane="write";
const projectReviewPages=new Map();
function reviewHistoryMarkup(records,sort="recent",compactProject=false) {
  const ordered=[...records].sort((a,b)=>(sort==="oldest"?a.day.localeCompare(b.day):b.day.localeCompare(a.day))||
    (b.updated??0)-(a.updated??0));
  return ordered.map(record=>{
    const project=record.projectId?projectFor(record.projectId):null;
    const name=record.projectId?(project?.name??record.projectName):"每日复盘";
    const kind=record.projectId?"项目复盘":"每日记录";
    const fields=reviewFields.filter(([key])=>record[key]?.trim());
    const preview=(record.wins||record.issues||record.next||"").replace(/\s+/g," ");
    const snapshot=record.snapshot;
    const metric=record.projectId&&snapshot?"完成 "+snapshot.done+" / "+snapshot.total+" 项":
      snapshot?.completed?.length?"完成 "+snapshot.completed.length+" 项":"";
    const date='<time'+attr("datetime",record.day)+'>'+esc(record.day)+'</time>';
    const summary=compactProject
      ?'<span class="review-record-heading">'+date+(preview?'<small class="review-record-preview">'+esc(preview)+'</small>':"")+'</span>'
      :'<span class="review-record-heading"><strong>'+esc(name)+'</strong>'+date+'</span>'+
        '<span class="review-record-meta"><span>'+kind+'</span>'+(metric?'<span>'+esc(metric)+'</span>':"")+'</span>'+
        (preview?'<small class="review-record-preview">'+esc(preview)+'</small>':"");
    return '<details class="review-history-row"><summary>'+summary+'</summary>'+
      '<div class="review-record-content">'+fields.map(([key,label])=>'<section><h4>'+esc(label)+'</h4><p>'+esc(record[key])+
        '</p></section>').join("")+
      (record.projectId?(project?'<button type="button" class="secondary"'+attr("data-open-project-review",record.id)+
        '>编辑项目复盘</button>':""):'<button type="button" class="secondary"'+attr("data-open-daily-review",record.day)+
        '>打开当日复盘</button>')+'</div></details>';
  }).join("")||'<p class="tool-empty">暂无符合条件的复盘。</p>';
}
// SQLite preview reviews stay out of the original localStorage data.
const sqliteReviewMode=()=>typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
const sqliteReviewDates=new Map(),sqliteProjectReviewPages=new Map(),sqliteReviewRows=new Map();
const sqliteReviewLoads=new Set();
let sqliteReviewHistorySequence=0,sqliteReviewHistoryTimer=0,sqliteReviewSaving=false;
const sqliteReviewFromApi=row=>({
  ...reviewFieldModel(row.body??{}),
  id:row.id,projectId:row.projectId,projectName:row.projectName,day:row.occurredOn,
  snapshot:row.body?.snapshot,sqliteBody:row.body
});
const sqliteReviewRowsFromApi=result=>result.items.map(row=>{
  const record=sqliteReviewFromApi(row);
  sqliteReviewRows.set(record.id,record);
  return record;
});
function requestSqliteReviews(filters) {
  return workbenchSqliteRequest("/api/reviews?"+new URLSearchParams(filters));
}
function sqliteReviewPageModel(result,projectId="") {
  const local=reviewHistoryModel(sqliteReviewRowsFromApi(result),1,"recent",projectId);
  return {...local,total:result.total,page:result.page,pages:result.pages,
    first:(result.page-1)*reviewPageSize+1,last:Math.min(result.page*reviewPageSize,result.total)};
}
function loadSqliteReviewDay(day) {
  if(sqliteReviewDates.has(day)||sqliteReviewLoads.has(day)) return;
  sqliteReviewLoads.add(day);
  void requestSqliteReviews({kind:"daily",from:day,to:day}).then(result=>{
    const [record]=sqliteReviewRowsFromApi(result);
    sqliteReviewDates.set(day,{record});
  }).catch(error=>sqliteReviewDates.set(day,{error:error.message||"复盘读取失败"})).finally(()=>{
    sqliteReviewLoads.delete(day);
    if(view==="review"&&reviewPane==="write"&&reviewDate===day) {
      const active=document.activeElement,field=active?.form?.id==="review-form"?active.name:"";
      renderPanel();
      if(field) $("review-form")?.elements[field]?.focus();
    }
  });
}
function loadSqliteProjectReview(projectId,page) {
  const cacheKey=projectId+":"+page;
  if(sqliteProjectReviewPages.has(cacheKey)||sqliteReviewLoads.has(cacheKey)) return;
  sqliteReviewLoads.add(cacheKey);
  // Fetch today's saved row separately so editor revision is correct even on an older history page.
  const day=currentDay();
  void Promise.all([
    requestSqliteReviews({kind:"project",projectId,page:String(page)}),
    requestSqliteReviews({kind:"project",projectId,from:day,to:day})
  ]).then(([results,today])=>{
    const [record]=sqliteReviewRowsFromApi(today);
    const current=sqliteReviewPageModel(results,projectId);
    sqliteProjectReviewPages.set(cacheKey,{history:current,existingToday:Boolean(record),today:record});
  }).catch(error=>sqliteProjectReviewPages.set(cacheKey,{error:error.message||"项目复盘读取失败"})).finally(()=>{
    sqliteReviewLoads.delete(cacheKey);
    if(currentProject()?.id===projectId&&(projectReviewPages.get(projectId)??1)===page) renderPanel();
  });
}
function resetSqliteProjectReviews(projectId) {
  for(const key of sqliteProjectReviewPages.keys()) if(key.startsWith(projectId+":")) sqliteProjectReviewPages.delete(key);
}
function renderSqliteReviewHistory(host) {
  if(reviewPane!=="history") return;
  const ticket=++sqliteReviewHistorySequence,query=reviewQuery.trim(),kind=reviewType,sort=reviewSort,page=reviewPage;
  clearTimeout(sqliteReviewHistoryTimer);
  const request=new URLSearchParams({page:String(page),sort,q:query.slice(0,200)});
  if(kind!=="all") request.set("kind",kind);
  sqliteReviewHistoryTimer=setTimeout(async()=>{
    try {
      const result=await requestSqliteReviews(request);
      if(ticket!==sqliteReviewHistorySequence||!host.isConnected||reviewPane!=="history") return;
      const model=sqliteReviewPageModel(result);
      // Preserve server's requested ordering; use row identities to restore it after shaping.
      const positions=new Map(result.items.map((row,index)=>[row.id,index]));
      model.rows.sort((a,b)=>positions.get(a.id)-positions.get(b.id));
      reviewPage=model.page;$("review-history-count").textContent=model.total+" 条";
      const ui=supportsReporting("renderReviewHistoryList");
      ui?.renderReviewHistoryList(host,model);
    } catch(error) {
      if(ticket===sqliteReviewHistorySequence&&host.isConnected) $("review-history-count").textContent=error.message||"复盘读取失败";
    }
  },160);
}
async function saveSqliteReview({original,kind,projectId=null,day,values,snapshot},form) {
  if(sqliteReviewSaving) return null;
  sqliteReviewSaving=true;
  const enabled=[...form.elements].filter(control=>"disabled" in control&&!control.disabled);
  for(const control of enabled) control.disabled=true;
  try {
    const {review}=await workbenchSqliteRequest("/api/reviews/save",{
      ...(original?{id:original.id}:{}),kind,projectId,occurredOn:day,
      expectedBody:original?.sqliteBody??null,body:{...values,...(snapshot?{snapshot}:{})}
    });
    const record=sqliteReviewFromApi(review);
    sqliteReviewRows.set(record.id,record);
    return record;
  } catch(error) {
    toast((error.message||"复盘保存失败")+"。当前编辑未覆盖服务器。");
    return null;
  } finally {
    sqliteReviewSaving=false;
    for(const control of enabled) if(control.isConnected) control.disabled=false;
  }
}
function reviewHistoryModel(records,requested,sort="recent",projectId="") {
  const ordered=[...records].sort((a,b)=>(sort==="oldest"?a.day.localeCompare(b.day):b.day.localeCompare(a.day))||
    (b.updated??0)-(a.updated??0));
  const total=ordered.length,pages=Math.max(1,Math.ceil(total/reviewPageSize)),page=Math.max(1,Math.min(pages,requested));
  const first=(page-1)*reviewPageSize;
  const rows=ordered.slice(first,first+reviewPageSize).map(record=>{
    const project=record.projectId?projectFor(record.projectId):null;
    const snapshot=record.snapshot;
    return {id:record.id??record.day,day:record.day,name:record.projectId?(project?.name??record.projectName):"每日复盘",
      project:Boolean(record.projectId),editable:Boolean(project),preview:(record.wins||record.issues||record.next||"").replace(/\s+/g," "),
      metric:record.projectId&&snapshot?"完成 "+snapshot.done+" / "+snapshot.total+" 项":snapshot?.completed?.length?"完成 "+snapshot.completed.length+" 项":"",
      fields:reviewFields.filter(([key])=>record[key]?.trim()).map(([key,label])=>({key,label,text:record[key]}))};
  });
  return {rows,total,pages,page,first:first+1,last:Math.min(first+reviewPageSize,total),projectId};
}
const reviewFieldModel=review=>Object.fromEntries(reviewFields.map(([key])=>[key,review[key]??""]));
function dailyReviewModel() {
  const day=reviewDate,entry=sqliteReviewMode()?sqliteReviewDates.get(day):null;
  if(sqliteReviewMode()) loadSqliteReviewDay(day);
  const saved=sqliteReviewMode()?entry?.record:data.reviews.find(row=>row.day===day);
  const {completed}=saved?.snapshot??dailySnapshot(day);
  return {day,current:day===currentDay(),writing:reviewPane==="write",saved:Boolean(saved),snapshot:Boolean(saved?.snapshot),
    recordCount:sqliteReviewMode()?0:data.reviews.length+data.projectReviews.length,query:reviewQuery,kind:reviewType,sort:reviewSort,
    status:sqliteReviewMode()?(entry?.error||(!entry?"正在读取 SQLite 复盘…":saved?"已保存到 SQLite":"未保存")):"",
    saveDisabled:sqliteReviewMode()&&(!entry||Boolean(entry.error)),
    values:reviewFieldModel(reviewDrafts.get(day)??saved??{}),
    completed:completed.map(item=>({...item,available:data.tasks.some(task=>task.id===item.id&&!listFor(task.list)?.deletedAt)}))};
}
function projectReviewModel(project) {
  if(sqliteReviewMode()) {
    const page=projectReviewPages.get(project.id)??1,key=project.id+":"+page;
    loadSqliteProjectReview(project.id,page);
    const loaded=sqliteProjectReviewPages.get(key);
    if(loaded?.history) return loaded;
    return {history:reviewHistoryModel([],page,"recent",project.id),existingToday:false,disabled:true,
      status:loaded?.error||"正在读取 SQLite 项目复盘…"};
  }
  const records=data.projectReviews.filter(record=>record.projectId===project.id);
  const history=reviewHistoryModel(records,projectReviewPages.get(project.id)??1,"recent",project.id);
  projectReviewPages.set(project.id,history.page);
  return {history,existingToday:records.some(row=>row.day===currentDay())};
}
function reviewHistoryPage(records,requested,sort="recent",projectId="") {
  const ordered=[...records].sort((a,b)=>(sort==="oldest"?a.day.localeCompare(b.day):b.day.localeCompare(a.day))||
    (b.updated??0)-(a.updated??0));
  const total=records.length, pages=Math.max(1,Math.ceil(total/reviewPageSize)), page=Math.max(1,Math.min(pages,requested));
  const first=(page-1)*reviewPageSize;
  const items=reviewHistoryMarkup(ordered.slice(first,first+reviewPageSize),sort,Boolean(projectId));
  const button=(target,label,disabled)=>'<button type="button" class="secondary"'+attr("data-review-page",target)+
    attr("data-review-project",projectId)+(disabled?' disabled':"")+'>'+label+'</button>';
  const controls=pages>1?'<footer class="review-pagination">'+button(page-1,"上一页",page===1)+
    '<span tabindex="-1" class="review-page-label" aria-live="polite">第 '+page+' / '+pages+' 页 · '+(first+1)+'–'+
    Math.min(first+reviewPageSize,total)+' 条</span>'+button(page+1,"下一页",page===pages)+'</footer>':"";
  return {page,markup:items+controls};
}
function renderReviewHistory() {
  const host=$("review-history-results");
  if(!host) return;
  if(sqliteReviewMode()) return renderSqliteReviewHistory(host);
  const query=reviewQuery.trim().toLocaleLowerCase();
  const records=[...data.reviews,...data.projectReviews].filter(record=>
    (reviewType==="all"||reviewType===(record.projectId?"project":"daily"))&&
    [record.day,record.projectId?"项目复盘":"每日复盘",projectFor(record.projectId)?.name,record.projectName,record.wins,record.issues,record.next]
      .some(value=>value?.toLocaleLowerCase().includes(query)));
  const count=$("review-history-count");
  if(count) count.textContent=records.length+" 条";
  const renderer=supportsReporting("renderReviewHistoryList");
  if(renderer&&host.hasAttribute("data-vue-review-history")) {
    const model=reviewHistoryModel(records,reviewPage,reviewSort);
    reviewPage=model.page;
    renderer.renderReviewHistoryList(host,model);
    return;
  }
  const page=reviewHistoryPage(records,reviewPage,reviewSort);
  reviewPage=page.page;
  host.innerHTML=page.markup;
}
function resetDailyReview() {
  reviewDate=currentDay();
  reviewPane="write";
}
function reviewPanel() {
  if(supportsReporting("renderDailyReview")&&supportsReporting("renderReviewHistoryList")) return '<div data-vue-reporting="daily-review" style="display:contents"></div>';
  const day=reviewDate;
  const saved=data.reviews.find(r=>r.day===day);
  const {completed}=saved?.snapshot??dailySnapshot(day);
  const review=reviewDrafts.get(day)??saved??{};
  const writing=reviewPane==="write";
  const tab=(id,label,count="")=>'<button type="button" class="secondary"'+attr("id","review-pane-"+id)+
    attr("data-review-pane",id)+attr("aria-pressed",String(reviewPane===id))+attr("aria-controls","review-view-"+id)+'>'+
    icon(id==="write"?"edit":"review")+label+(count?'<small>'+count+'</small>':"")+'</button>';
  const previewLimit=4;
  const taskRow=item=>{
    const task=data.tasks.find(task=>task.id===item.id&&!listFor(task.list)?.deletedAt);
    return task?'<button class="tile-open" type="button"'+attr("data-task",item.id)+'><strong>'+esc(item.title)+'</strong></button>':
      '<span>'+esc(item.title)+'</span>';
  };
  const list=items=>'<ul class="review-task-list">'+items.map(item=>'<li>'+taskRow(item)+'</li>').join("")+'</ul>';
  const doneList=completed.length?list(completed.slice(0,previewLimit)):'<p class="review-task-empty">这天没有已完成的任务。</p>';
  const remaining=completed.length>previewLimit?'<details class="review-completed"><summary>其余 '+(completed.length-previewLimit)+' 项</summary>'+list(completed.slice(previewLimit))+'</details>':"";
  return '<div class="daily-review-page">'+
    pageHeading("每日复盘","")+
    '<nav class="control-segment review-pane-switch" aria-label="复盘视图">'+tab("write","写复盘")+
    tab("history","复盘记录",data.reviews.length+data.projectReviews.length)+'</nav>'+
    '<section class="tool-tile review-editor-card" id="review-view-write" aria-label="写复盘"'+(writing?"":" hidden")+'>'+
    '<div class="review-editor-header"><div class="review-editor-date"><label class="tool-control">复盘日期 <input type="date" id="review-date" required min="1900-01-01" max="9999-12-31" value="'+day+'"></label>'+
    (day!==currentDay()?'<button type="button" class="secondary" id="review-current">回到今天</button>':"")+'</div>'+
    '<small class="review-save-state" role="status">'+(saved?"已保存":"未保存")+'</small></div>'+
    '<div class="review-editor-context"'+(saved?.snapshot?' title="统计为保存时快照"':"")+'>'+
    '<h3 class="review-completed-title">'+icon("checkcircle")+'已完成任务 <strong>'+completed.length+'</strong></h3>'+doneList+remaining+'</div>'+
    '<form class="review-form review-composer" id="review-form">'+
    '<div class="review-compose-grid">'+reviewEditorFields(review)+'</div>'+
    '<div class="tool-controls review-composer-actions"><button class="primary">'+icon("check")+'保存复盘</button>'+
    '<button class="secondary" type="button" id="copy-review">'+icon("copy")+'复制复盘</button></div></form></section>'+
    '<section class="tool-tile review-history review-archive-card" id="review-view-history" aria-label="复盘记录"'+(writing?" hidden":"")+'>'+
    '<div class="review-archive-top"><h3>所有复盘</h3><small id="review-history-count" role="status"></small></div>'+
    '<div class="review-history-controls">'+
    field("搜索记录",'<input type="search" id="review-query" placeholder="日期、项目或关键词"'+attr("value",reviewQuery)+'>')+
    field("记录类型",'<select id="review-type">'+options([["all","全部记录"],["daily","每日复盘"],["project","项目复盘"]],reviewType)+'</select>')+
    field("排序",'<select id="review-sort">'+options([["recent","日期从新到旧"],["oldest","日期从旧到新"]],reviewSort)+'</select>')+
    '</div><div class="review-history-results" id="review-history-results"></div></section></div>';
}
const projectReviewAction=existing=>existing?"编辑项目复盘":"新建项目复盘";
function projectReviewSection(project) {
  if(supportsReporting("renderProjectReview")) return '<div data-vue-reporting="project-review" style="display:contents"></div>';
  const records=data.projectReviews.filter(record=>record.projectId===project.id);
  const todayReview=records.find(record=>record.day===currentDay());
  const page=reviewHistoryPage(records,projectReviewPages.get(project.id)??1,"recent",project.id);
  projectReviewPages.set(project.id,page.page);
  return '<section class="tool-tile project-section project-review-section"><div class="task-editor-section-head"><h3 class="visual-section-title">'+visualMark("review","knowledge")+'项目复盘 <small>'+records.length+'</small></h3>'+
    listButton(projectReviewAction(Boolean(todayReview)),"project-review-add",todayReview?"edit":"plus")+'</div>'+
    (records.length?'<div class="review-history-results">'+page.markup+'</div>':'<p class="tool-empty">记录阶段成果、风险和后续计划。</p>')+'</section>';
}
function editProjectReview(project,record) {
  const day=record?.day??currentDay();
  const entry=sqliteReviewMode()&&project?sqliteProjectReviewPages.get(project.id+":"+(projectReviewPages.get(project.id)??1)):null;
  if(sqliteReviewMode()&&!record&&!entry?.history) return;
  const original=record??(sqliteReviewMode()?entry?.today:data.projectReviews.find(row=>row.projectId===project.id&&row.day===day));
  const name=project?.name??original.projectName;
  const snapshot=original?.snapshot;
  const renderer=supportsReporting("renderProjectReviewEditor");
  modal(project?projectReviewAction(Boolean(original)):"查看项目复盘",renderer?'<div id="vue-reporting-editor" style="display:contents"></div>':'<form id="project-review-form" class="review-form"><p>'+esc(name)+
    (snapshot?' · 保存时已完成 '+snapshot.done+' / '+snapshot.total+' 项':"")+'</p>'+
    field("复盘日期",'<input type="date" name="day" min="1900-01-01" max="9999-12-31" required'+attr("value",day)+(original?' readonly':"")+'>')+
    reviewEditorFields(original??{},!project)+(project?'<div class="modal-foot"><button class="primary">保存项目复盘</button></div>':"")+'</form>');
  if(renderer) mountReportingEditor(renderer,"renderProjectReviewEditor",{
    name,metric:snapshot?"保存时已完成 "+snapshot.done+" / "+snapshot.total+" 项":"",day,existing:Boolean(original),
    editable:Boolean(project),values:reviewFieldModel(original??{})
  });
  if(!project) return;
  $("project-review-form").onsubmit=async event=>{
    event.preventDefault();
    const live=projectFor(project.id);
    if(!live) return toast("项目已移除");
    const fields=event.currentTarget.elements;
    const values=reviewValues(fields,true);
    if(!reviewHasText(values)) return toast("请填写至少一项复盘内容");
    const date=fields.day.value;
    if(!validDay(date)) return reportInput(fields.day,"请选择复盘日期");
    if(!sqliteReviewMode()&&!original&&data.projectReviews.some(row=>row.projectId===live.id&&row.day===date)) return reportInput(fields.day,"这个日期已有项目复盘，请打开原记录编辑");
    const tasks=activeTasks().filter(task=>task.projectId===live.id);
    const next={...values,id:original?.id??uid(),projectId:live.id,projectName:live.name,day:date,updated:Date.now(),
      snapshot:snapshot??{total:tasks.length,done:tasks.filter(task=>task.done).length}};
    if(sqliteReviewMode()) {
      const form=event.currentTarget;
      if(await saveSqliteReview({original,kind:"project",projectId:live.id,day:date,values,snapshot:next.snapshot},form)) {
        resetSqliteProjectReviews(live.id);
        if(dialog.open&&form.isConnected) dialog.close();
        if(currentProject()?.id===live.id) renderPanel();
        toast("项目复盘已保存到 SQLite");
      }
      return;
    }
    if(commitOrganizer({...data,projectReviews:[...data.projectReviews.filter(row=>row.id!==next.id),next]},"已保存项目复盘")) dialog.close();
  };
}
function reviewText(f) {
  const saved=sqliteReviewMode()?sqliteReviewDates.get(reviewDate)?.record:data.reviews.find(row=>row.day===reviewDate);
  const items=(saved?.snapshot??dailySnapshot(reviewDate)).completed;
  return [reviewDate+" 每日复盘","完成事项\n"+(items.map(t=>"- "+t.title).join("\n")||"暂无"),
    "成果与收获\n"+f.wins.value.trim(),"卡点与改进\n"+f.issues.value.trim(),"下一步\n"+f.next.value.trim()].join("\n\n");
}
async function copyReview(f) {
  const text=reviewText(f);
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制复盘");
  } catch {
    modal("复制复盘",field("选中文本后复制",'<textarea id="review-copy" readonly>'+esc(text)+'</textarea>',true));
    $("review-copy").select();
  }
}
toolsNav.push(["notes","灵感与资料库","spark"],["review","每日复盘","note"]);
const panels={lists:listManagement,projects,board,week,matrix,templates:templatePanel,notes:libraryPanel,review:reviewPanel};
let reportingPanelMount,reportingEditorMount;
function supportsReporting(method) {
  const ui=globalThis.NiumaBoardUI;
  return typeof ui?.[method]==="function"&&typeof ui.unmountReporting==="function"?ui:null;
}
function unmountReportingPanel() {
  if(!reportingPanelMount) return;
  const {ui,target}=reportingPanelMount;
  const history=target.querySelector("[data-vue-review-history]");
  if(history) ui.unmountReporting(history);
  ui.unmountReporting(target);
  reportingPanelMount=null;
}
function mountReportingPanel(panel,project) {
  const target=panel.querySelector?.("[data-vue-reporting]");
  if(!target) return;
  const methods={reports:"renderReports","daily-review":"renderDailyReview","project-review":"renderProjectReview"};
  const method=methods[target.dataset.vueReporting],ui=method&&supportsReporting(method);
  if(!ui) return;
  const model=method==="renderReports"?reportWorkspaceModel():method==="renderDailyReview"?dailyReviewModel():projectReviewModel(project);
  ui[method](target,model);
  reportingPanelMount={ui,target};
}
function unmountReportingEditor() {
  if(!reportingEditorMount) return;
  reportingEditorMount.ui.unmountReporting(reportingEditorMount.target);
  reportingEditorMount=null;
}
function mountReportingEditor(ui,method,model) {
  unmountReportingEditor();
  const target=$("vue-reporting-editor");
  if(!target) return;
  ui[method](target,model);
  reportingEditorMount={ui,target};
}
dialog.addEventListener?.("close",()=>{
  // A delayed close event must not unmount an editor reopened in the same turn.
  if(!dialog.open||!reportingEditorMount?.target.isConnected) unmountReportingEditor();
});
let mountedBoardGrid,mountedPlanningPanel,mountedOperations;
function renderPanel() {
  endBoardDrag();
  const node=$("advanced-panel");
  unmountReportingPanel();
  if(mountedOperations) {globalThis.NiumaBoardUI?.unmountOperations?.(mountedOperations);mountedOperations=undefined;}
  if(mountedBoardGrid) {
    mountedBoardGrid.ui.unmountBoardGrid(mountedBoardGrid.target);
    mountedBoardGrid=undefined;
  }
  if(mountedCatalog) {
    mountedCatalog.ui.unmountCatalog(mountedCatalog.target);
    mountedCatalog=undefined;
  }
  if(mountedPlanningPanel) {
    mountedPlanningPanel.ui.unmountWorkbenchPlanning(mountedPlanningPanel.target);
    mountedPlanningPanel=undefined;
  }
  const hearingScroll=view==="hearing"?node.querySelector(".hearing-records")?.scrollTop:0;
  if(typeof unmountIntakePanel==="function"&&!["hearing","im"].includes(view)) unmountIntakePanel(node);
  node.hidden=!isTool();
  if(node.hidden) {node.innerHTML="";return false;}
  $("metrics").hidden=true;
  if(view==="operations"&&typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
    node.replaceChildren();
    globalThis.NiumaBoardUI?.renderOperations?.(node,{localDesktop:typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch(),load:(kind,page)=>workbenchSqliteRequest("/api/operations?"+new URLSearchParams({kind,page:String(page)})),mark:async id=>{await workbenchSqliteRequest("/api/task-reminders/read",{id});void refreshWorkbenchSqlite();}});
    mountedOperations=node;return true;
  }
  if(view==="board"&&boardList&&boardList!=="*"&&(!listFor(boardList)||listState(listFor(boardList))!=="active")) boardList="*";
  if(view==="board"&&boardProject&&boardProject!=="*"&&!projectFor(boardProject)) boardProject="*";
  if(typeof mountIntakePanel==="function"&&mountIntakePanel(view,node)) {
    if(hearingScroll) {
      const records=node.querySelector(".hearing-records");
      if(records) records.scrollTop=hearingScroll;
    }
    return true;
  }
  if(typeof unmountIntakePanel==="function") unmountIntakePanel(node);
  const project=currentProject();
  const ui=globalThis.NiumaBoardUI;
  const useCatalog=hasCatalogUI(ui);
  const useGrid=view==="board"&&typeof ui?.renderBoardGrid==="function"&&typeof ui?.unmountBoardGrid==="function";
  const lanes=view==="board"?boardLanes():undefined;
  const usePlanning=!project&&typeof ui?.renderWorkbenchPlanning==="function"&&typeof ui?.unmountWorkbenchPlanning==="function";
  const planningModel=usePlanning&&(view==="week"?weekPlanningModel():view==="matrix"?quadrantPlanningModel():
    view==="filters"&&typeof filterPlanningModel==="function"?filterPlanningModel():
    (view==="month"||view==="timeline")&&typeof calendarPlanningModel==="function"?calendarPlanningModel(view):null);
  if(planningModel) {
    node.replaceChildren();
    ui.renderWorkbenchPlanning(node,planningModel);
    mountedPlanningPanel={ui,target:node};
    return true;
  }
  const catalog=useCatalog?(project?projectOverview(project,true):view==="projects"?catalogOverview():
    view==="lists"?{model:catalogListsModel()}:lanes?{model:catalogBoardModel(lanes)}:undefined):undefined;
  node.innerHTML=lanes?board(lanes,useGrid,Boolean(catalog)):catalog?catalogHost:project?projectOverview(project):panels[view]();
  if(catalog) {
    const target=node.querySelector("[data-vue-catalog]");
    ui.renderCatalog(target,catalog.model);
    mountedCatalog={ui,target};
    if(catalog.reviewProject&&!supportsReporting("renderProjectReview")) {
      target.querySelector("[data-vue-reporting='project-review']").outerHTML=projectReviewSection(catalog.reviewProject);
    }
  }
  mountReportingPanel(node,project);
  if(useGrid) {
    const target=node.querySelector("[data-vue-board-grid]");
    if(target) {
      ui.renderBoardGrid(target,boardGridModel(lanes));
      mountedBoardGrid={ui,target};
    }
  }
  if(hearingScroll) {
    const records=node.querySelector(".hearing-records");
    if(records) records.scrollTop=hearingScroll;
  }
  if(view==="notes") renderNotes();
  if(view==="review") {
    renderReviewHistory();
    $("review-form").onsubmit=async event=>{
      event.preventDefault();
      const values=reviewValues(event.currentTarget.elements,true);
      if(!reviewHasText(values)) return toast("请填写至少一项复盘内容");
      if(sqliteReviewMode()) {
        const day=reviewDate,entry=sqliteReviewDates.get(day),form=event.currentTarget;
        if(!entry||entry.error) return;
        const original=entry.record;
        const record=await saveSqliteReview({original,kind:"daily",day,values,snapshot:original?.snapshot??dailySnapshot(day)},form);
        if(record) {
          sqliteReviewDates.set(day,{record});
          if(form.isConnected) reviewDrafts.delete(day);
          if(view==="review"&&reviewDate===day) renderPanel();
          toast("每日复盘已保存到 SQLite");
        }
        return;
      }
      const previous=data.reviews.find(row=>row.day===reviewDate);
      const record={...values,day:reviewDate,updated:Date.now(),snapshot:previous?.snapshot??dailySnapshot(reviewDate)};
      if(commitOrganizer({...data,reviews:[...data.reviews.filter(row=>row.day!==reviewDate),record]},"已保存复盘")) {
        reviewDrafts.delete(reviewDate);
        renderPanel();
      }
    };
  }
  return true;
}
function validNotes(d) {
  const categories=noteCategoryRows(d);
  if(!Array.isArray(categories)||!categories.every(row=>Array.isArray(row)&&row.length===2&&
    typeof row[0]==="string"&&row[0]&&!(["uncategorized","all"].includes(row[0]))&&typeof row[1]==="string"&&row[1].trim()&&row[1].length<=30)||
    new Set(categories.map(([id])=>id)).size!==categories.length) return false;
  const validReview=r=>r&&validDay(r.day)&&reviewFields.every(([key])=>typeof r[key]==="string")&&
    (r.updated==null||Number.isFinite(r.updated));
  const noteTypes=noteCategories(d);
  const count=value=>Number.isSafeInteger(value)&&value>=0;
  return Array.isArray(d.notes??[])&&(d.notes??[]).every(n=>n&&typeof n.id==="string"&&Object.hasOwn(noteTypes,n.type)&&
    ["title","text","tags","url"].every(key=>typeof n[key]==="string")&&(!n.url||safeSource(n.url))&&
    Number.isFinite(n.updated)&&(n.taskId==null||typeof n.taskId==="string"))&&
    Array.isArray(d.reviews??[])&&(d.reviews??[]).every(r=>validReview(r)&&(r.snapshot==null||
      count(r.snapshot.focused)&&count(r.snapshot.habits)&&Array.isArray(r.snapshot.completed)&&
      r.snapshot.completed.every(task=>task&&typeof task.id==="string"&&typeof task.title==="string")))&&
    Array.isArray(d.projectReviews??[])&&(d.projectReviews??[]).every(r=>validReview(r)&&
      ["id","projectId","projectName"].every(key=>typeof r[key]==="string"&&r[key])&&
      r.snapshot&&count(r.snapshot.done)&&count(r.snapshot.total)&&r.snapshot.done<=r.snapshot.total);
}
function hydrate() {
  ensureAdvanced();
  data.notes??=[];
  data.reviews??=[];
  data.projectReviews??=[];
  reminderItems=[];
  reviewDrafts.clear();
}
advanced={
  viewTitle:()=>view==="operations"?"提醒与运行":view==="lists"?"清单管理":toolsNav.find(([id])=>id===view)?.[1],
  viewEntry:id=>id==="operations"&&typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()?["operations","提醒与运行","clock"]:toolsNav.find(([key])=>key===id),
  renderPanel,taskBadges,taskStatusFields,taskStepFields,bindTaskFields,readTaskFields,editTemplate,
  taskReminderFields:t=>planner?.reminderFields(t)??selectField("提醒","reminder",reminderOptions,t.reminder??"none"),
  boardDefaults:()=>({projectId:projectFor(boardProject)?.id??"",list:listFor(boardList)?.id??""}),
  needsDate:form=>form.elements.repeat.value!=="none"||(planner?.needsDate(form)??form.elements.reminder.value!=="none"),
  toggleTask:t=>changeStage(t,t.done?t.stage??"todo":"done"),
  renderReminderButton, validData:(d,files)=>validAdvanced(d)&&validNotes(d)&&(planner?.validData(d,files)??true),
  afterImport:hydrate,
  onTaskCreated:t=>{
    if(view==="week"&&t.date) weekDay=t.date;
    const record=data.notes.find(n=>n.id===t.sourceNoteId);
    if(record) record.taskId=t.id;
  }
};
hydrate();
$("reminder-open").onclick=()=>typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()?navigate("operations"):reminderList();
document.addEventListener("change",event=>{
  const node=event.target;
  if(node.id==="board-project") {setBoardFilters(node.value);renderPanel();$("board-project").focus();}
  if(node.id==="board-list") {setBoardFilters(boardProject,node.value);renderPanel();$("board-list").focus();}
  if(node.id==="project-filter") {
    projectFilter=node.value;changeProjectMetric("@projects",node.value);
    renderPanel();$("project-filter").focus();
  }
  if(node.id==="note-type") {noteType=node.value;renderNotes();}
  if(node.id==="review-type") {reviewType=node.value;reviewPage=1;renderReviewHistory();}
  if(node.id==="review-sort") {reviewSort=node.value;reviewPage=1;renderReviewHistory();}
  if(node.id==="review-date"&&validDay(node.value)) {reviewDate=node.value;renderPanel();$("review-date").focus();}
  if(node.dataset.taskStage&&Object.hasOwn(stages,node.value)) {
    const t=data.tasks.find(item=>item.id===node.dataset.taskStage);
    if(t&&stage(t)!==node.value) {
      if(globalThis.matchMedia?.("(max-width: 900px)").matches) boardLane=node.value;
      changeStage(t,node.value);
      [...$("advanced-panel").querySelectorAll("[data-task-stage]")].find(select=>select.dataset.taskStage===t.id)?.focus();
    }
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="note-query") {noteQuery=event.target.value;renderNotes();}
  if(event.target.id==="review-query") {reviewQuery=event.target.value;reviewPage=1;renderReviewHistory();}
  if(event.target.form?.id==="review-form") {
    const f=event.target.form.elements;
    reviewDrafts.set(reviewDate,{wins:f.wins.value,issues:f.issues.value,next:f.next.value});
  }
});
document.addEventListener("submit",event=>{
  const form=event.target;
  if(view==="notes"&&form.id==="note-quick") {
    event.preventDefault();
    addQuickNote(form);
  }
  if(view==="board"&&Object.hasOwn(stages,form.dataset.boardAdd)) {
    event.preventDefault();
    addBoardTask(form);
  }
});
document.addEventListener("toggle",event=>{
  const entry=event.target;
  if(!entry.matches?.(".list-row-actions")) return;
  entry.removeAttribute("data-up");
  if(!entry.open) return;
  const menu=entry.querySelector(".list-row-menu");
  if(!menu) return;
  const rect=menu.getBoundingClientRect();
  if(rect.bottom>globalThis.innerHeight-8&&entry.getBoundingClientRect().top>rect.height+12) entry.setAttribute("data-up","");
},true);
document.addEventListener("keydown",event=>{
  const menu=event.key==="Escape"&&event.target.closest?.(".list-row-actions[open]");
  if(!menu||view!=="lists") return;
  event.preventDefault();
  menu.open=false;
  menu.querySelector("summary")?.focus();
});
document.addEventListener("click",event=>{
  if(view==="lists") {
    const current=event.target.closest(".list-row-actions");
    for(const menu of $("advanced-panel").querySelectorAll(".list-row-actions[open]")) if(menu!==current) menu.open=false;
  }
  const b=event.target.closest("button");
  if(!b) return;
  const a=b.dataset;
  if((a.projectMetric||a.projectMetricPage!==undefined||b.id==="project-metric-close")&&b.closest("#advanced-panel")) {
    if(view!=="projects"&&!currentProject()) return;
    const scope=metricScope();
    const panel=$("advanced-panel");
    const focusMetric=key=>(panel.querySelector('[data-project-metric="'+key+'"]')??panel.querySelector(".workspace-stat"))?.focus({preventScroll:true});
    if(b.id==="project-metric-close") {
      const key=projectMetric.key;
      changeProjectMetric(scope,view==="projects"?projectFilter:"");
      renderPanel();
      focusMetric(key);
      return;
    }
    if(a.projectMetricPage!==undefined) {
      const page=Number(a.projectMetricPage);
      if(projectMetric.scope!==scope||!Number.isInteger(page)||page<1||b.disabled) return;
      const direction=page>projectMetric.page?1:-1;
      projectMetric.page=page;
      renderPanel();
      (panel.querySelector('[data-project-metric-page="'+(page+direction)+'"]:enabled')??$("project-metric-range"))?.focus({preventScroll:true});
      return;
    }
    const key=a.projectMetric;
    const wasOpen=projectMetric.scope===scope&&projectMetric.key===key;
    if(view==="projects"&&["all","active","completed","late"].includes(key)) {
      projectFilter=key==="late"?"all":key;
      changeProjectMetric(scope,wasOpen&&key==="late"?projectFilter:key);
    } else if(currentProject()&&["open","done","late","milestones","allTasks","risk"].includes(key)) {
      changeProjectMetric(scope,wasOpen?"":key);
    } else return;
    renderPanel();
    if(b.hasAttribute("data-project-summary")&&!wasOpen) $("project-metric-title")?.focus();
    else focusMetric(key);
    return;
  }
  if(view==="review"&&b.id==="review-current") {
    resetDailyReview();renderPanel();$("review-date")?.focus();return;
  }
  if(view==="review"&&["write","history"].includes(a.reviewPane)) {
    if(a.reviewPane==="write"&&reviewPane!=="write") resetDailyReview();
    else reviewPane=a.reviewPane;
    renderPanel();
    $("review-pane-"+reviewPane)?.focus();
    return;
  }
  if(a.reviewPage!==undefined) {
    const target=Number(a.reviewPage);
    if(!Number.isInteger(target)||target<1) return;
    if(a.reviewProject&&currentProject()?.id===a.reviewProject) {
      projectReviewPages.set(a.reviewProject,target);renderPanel();
      $("advanced-panel").querySelector(".project-review-section .review-page-label")?.focus();
    } else if(!a.reviewProject&&view==="review") {
      reviewPage=target;renderReviewHistory();
      $("review-history-results").querySelector(".review-page-label")?.focus();
    }
  }
  if(b.id==="manage-list-add") listEditor();
  if(view==="lists"&&["cards","list"].includes(a.listLayout)) {
    listLayout=a.listLayout;
    saveTabState(listLayoutKey,listLayout);
    renderPanel();
    $("list-layout-"+listLayout)?.focus();
    return;
  }
  if(["active","archived"].includes(a.listTab)) {
    listTab=a.listTab;
    renderPanel();
    $("advanced-panel").querySelector('[data-list-tab="'+listTab+'"]')?.focus();
  }
  if(a.listAction) {
    const menu=b.closest(".list-row-actions");
    if(menu) menu.open=false;
    const list=listFor(a.listId);
    if(list) {
      if(a.listAction==="edit") listEditor(list);
      if(["archive","restore"].includes(a.listAction)) changeListState(list,a.listAction);
      if(a.listAction==="transfer"||a.listAction==="remove") transferListTasks(list,a.listAction==="remove");
    }
  }
  if(a.openBoard!==undefined) {setBoardFilters(a.openBoard);navigate("board");}
  if(view==="board"&&b.id==="project-match-unassigned") return matchUnassignedTasks();
  if(view==="board"&&b.id==="project-ai-classify") return void classifyUnassignedTasks();
  if(view==="board"&&Object.hasOwn(stages,a.boardLane)) {
    boardLane=a.boardLane;
    renderPanel();
    $("advanced-panel").querySelector('[data-board-lane="'+boardLane+'"]')?.focus();
  }
  if(b.id==="board-project-add") projectEditor();
  if(b.id==="board-project-edit") {
    const project=currentProject()??projectFor(boardProject);
    if(project) projectEditor(project);
  }
  if(b.id==="project-task-add") {const project=currentProject();if(project)taskEditor(null,{projectId:project.id});}
  if(b.id==="template-add") editTemplate();
  if(b.id==="week-prev"||b.id==="week-next"||b.id==="week-current") {
    weekDay=b.id==="week-current"?"":addDays(weekDay||currentDay(),b.id==="week-prev"?-7:7);
    renderPanel();
    $(b.id).focus();
  }
  if(view==="week"&&a.weekDay&&validDay(a.weekDay)) {
    weekDay=a.weekDay;
    renderPanel();
    $("advanced-panel").querySelector('[data-week-day="'+weekDay+'"]')?.focus();
  }
  if(a.addDay) taskEditor(null,{date:a.addDay});
  if(a.template) {
    const t=[...customTemplates(),...builtinTemplates].find(item=>item.id===a.template);
    if(t) taskEditor(null,templateTaskPreset(t));
  }
  if(a.editTemplate) {
    const t=customTemplates().find(item=>item.id===a.editTemplate);
    if(t) editTemplate(t);
  }
  if(a.readReminder) {
    Object.defineProperty(data.reminded,a.readReminder,{value:Date.now(),configurable:true,enumerable:true,writable:true});
    persist();
    reminderList();
  }
  if(b.id==="note-add") editNote();
  if(b.id==="note-categories") manageNoteCategories();
  if(a.editNoteCategory) editNoteCategory(a.editNoteCategory,false);
  if(a.deleteNoteCategory) editNoteCategory(a.deleteNoteCategory,true);
  if(a.editNote) editNote(data.notes.find(n=>n.id===a.editNote));
  if(a.noteTask) {
    const n=data.notes.find(note=>note.id===a.noteTask);
    if(n) noteToTask(n);
  }
  if(b.id==="copy-review") copyReview($("review-form").elements);
  if(a.openDailyReview&&validDay(a.openDailyReview)) {
    reviewDate=a.openDailyReview;
    reviewPane="write";
    renderPanel();
    $("review-date")?.focus();
  }
  if(b.id==="project-review-add"&&currentProject()) editProjectReview(currentProject());
  if(a.openProjectReview) {
    const record=sqliteReviewMode()?sqliteReviewRows.get(a.openProjectReview):data.projectReviews.find(row=>row.id===a.openProjectReview);
    if(record) editProjectReview(projectFor(record.projectId),record);
  }
});
function tick() {
  const day=currentDay();
  if(day!==lastClockDate) {
    const previous=lastClockDate;
    lastClockDate=day;
    if(reviewDate===previous) reviewDate=day;
    if(view==="reports"&&typeof reportState!=="undefined"&&reportState.day===previous&&
       reportKey(reportState.type,previous)!==reportKey(reportState.type,day)) restoreReportDraft(true);
    refreshToday();
  }
  if(!tick.checked || Date.now()-tick.checked>=15000) {
    tick.checked=Date.now();
    checkReminders();
  }
}
render();
tick();
setInterval(tick,1000);

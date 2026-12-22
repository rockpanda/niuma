"use strict";

const plannerViews=[["month","日历月视图","calendar"],["timeline","日历时间轴","clock"],["filters","筛选器","filter"]];
toolsNav.splice(0,0,...plannerViews);
let plannerDay=currentDay(), plannerFilter="", filterId="";
const emptyRule={name:"",query:"",list:"all",state:"all",priority:"all",tag:"",dateMode:"all",from:"",to:"",milestone:false,attachment:false};
const dateRules={all:"所有日期",today:"今天",week:"最近 7 天",late:"已逾期",none:"无日期",range:"自定义区间"};
const stateRules={all:"全部状态",open:"未完成",...stages};
const rules=()=>data.customFilters??[];
const presetRules=new Map(globalThis.NiumaBoardUI?.presetFilters?.()??[
  ["open",{name:"待完成",state:"open"}],
  ["high",{name:"高优先级待办",state:"open",priority:"high"}],
  ["late",{name:"已逾期",dateMode:"late"}],
  ["week",{name:"未来 7 天",dateMode:"week"}],
  ["done",{name:"已完成",state:"done"}],
  ["undated",{name:"未安排日期",dateMode:"none"}]
].map(([id,rule])=>["preset:"+id,{...emptyRule,...rule}]));
const savedFilterValue=id=>"saved:"+id;
const savedRule=value=>rules().find(rule=>savedFilterValue(rule.id)===value);
const selectedRule=value=>presetRules.get(value)??savedRule(value);
function plannerFilterEntries(calendar=false) {
  const presets=[...presetRules].filter(([,rule])=>!calendar||rule.dateMode!=="none");
  return [["","全部任务"],...presets.map(([id,rule])=>[id,rule.name]),
    ...rules().map(rule=>[savedFilterValue(rule.id),rule.name])];
}
function filterOptions(value,calendar=false) {
  return options(plannerFilterEntries(calendar),value);
}
const listChoices=selected=>[["all","全部清单"],["inbox","收集箱"],...data.lists.map(l=>["list:"+l.id,l.name+(l.deletedAt?"（历史移除）":l.archivedAt?"（已归档）":"")]),
  ...(selected.startsWith("list:")&&!listFor(selected.slice(5))?[[selected,"已删除的清单"]]:[])];
const timePattern=/^([01]\d|2[0-3]):[0-5]\d$/;
const localMoment=/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const calendarMax="9999-12-31",calendarMin="1900-01-01";
const dateInBounds=day=>validDay(day)&&day>=calendarMin&&day<=calendarMax;
const minuteOf=value=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
const clockLabel=m=>String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
const plannerButton=(label,id,glyph)=>listButton(label,id,glyph);
function ruleMatches(t,rule) {
  if(!rule) return true;
  const shared=globalThis.NiumaBoardUI?.calendarRuleMatches;
  if(shared)return shared(t,rule,currentDay(),listName(t.list));
  const today=currentDay();
  const query=rule.query.trim().toLocaleLowerCase();
  const tag=rule.tag.trim().toLocaleLowerCase();
  if(query&&![t.title,t.notes,t.tags,listName(t.list),...(t.steps??[]).map(s=>s.title)].some(x=>x.toLocaleLowerCase().includes(query))) return false;
  if(tag&&!t.tags.split(/[，,]/).some(v=>v.trim().toLocaleLowerCase()===tag)) return false;
  if(rule.list==="inbox"&&t.list || rule.list.startsWith("list:")&&t.list!==rule.list.slice(5)) return false;
  if(rule.state==="open"?t.done:rule.state!=="all"&&stage(t)!==rule.state) return false;
  if(rule.priority!=="all"&&t.priority!==rule.priority) return false;
  if(rule.milestone&&!t.milestone || rule.attachment&&!(t.attachments?.length)) return false;
  if(rule.dateMode==="today") return taskOnDay(t,today);
  if(rule.dateMode==="week") return Boolean((t.date||t.startDate)>=today&&(t.startDate||t.date)<=addDays(today,6));
  if(rule.dateMode==="late") return Boolean(!t.done&&t.date&&t.date<today);
  if(rule.dateMode==="none") return !t.date&&!t.startDate;
  if(rule.dateMode==="range") return Boolean((t.date||t.startDate)&&(!rule.from||(t.date||t.startDate)>=rule.from)&&
    (!rule.to||(t.startDate||t.date)<=rule.to));
  return true;
}
function scheduleLabel(t){
  if(t.startDate&&t.date&&t.startDate!==t.date) {
    return shortDate(t.startDate)+(t.startTime?" "+t.startTime:"")+" 至 "+shortDate(t.date)+(t.time?" "+t.time:"");
  }
  if(t.startTime&&t.time) return t.startTime+"–"+t.time;
  return t.startTime||t.time||"全天";
}
function plannerTasks(day) {
  const rule=selectedRule(plannerFilter);
  return activeTasks().filter(t=>taskOnDay(t,day)&&ruleMatches(t,rule)).sort((a,b)=>
    Number(a.done)-Number(b.done)||(intervalOnDay(a,day)?.start??-1)-(intervalOnDay(b,day)?.start??-1)||compareTasks(a,b));
}
function dayControl(day) {
  return '<div class="control-segment planner-nav" role="group" aria-label="切换日期">'+plannerButton("上一"+(view==="month"?"月":"天"),"planner-prev")+
    plannerButton("今天","planner-today")+plannerButton("下一"+(view==="month"?"月":"天"),"planner-next")+
    '<input aria-label="跳转日期" id="planner-date" type="date" data-picker-align="end" required min="'+calendarMin+'" max="'+calendarMax+'" value="'+day+'"></div>';
}
function plannerControls() {
  if(plannerFilter&&!selectedRule(plannerFilter)) plannerFilter="";
  return '<div class="planner-controls"><div class="control-segment planner-tabs" role="group" aria-label="切换日历视图">'+
    '<button class="secondary" data-view="month" aria-pressed="'+(view==="month")+'">月视图</button>'+
    '<button class="secondary" data-view="timeline" aria-pressed="'+(view==="timeline")+'">时间轴</button></div>'+
    '<label class="tool-control">筛选器 <select id="planner-filter">'+filterOptions(plannerFilter,true)+'</select></label></div>';
}
function monthDays(day) {
  const d=parseDate(day), first=dateKey(new Date(d.getFullYear(),d.getMonth(),1));
  const start=weekStart(first);
  const count=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
  const lead=(parseDate(first).getDay()+6)%7;
  return Array.from({length:Math.ceil((lead+count)/7)*7},(_,i)=>addDays(start,i));
}
function plannerMonth() {
  const d=parseDate(plannerDay);
  return pageHeading("日历月视图",d.getFullYear()+" 年 "+(d.getMonth()+1)+" 月",dayControl(plannerDay))+plannerControls()+
    '<div class="month-frame"><div class="month-grid">'+[..."一二三四五六日"].map(x=>'<div class="month-weekday">周'+x+'</div>').join("")+
    monthDays(plannerDay).map(day=>{
      if(!dateInBounds(day)) return '<div class="month-cell month-out"></div>';
      const items=plannerTasks(day);
      const classes=["month-cell",day.slice(0,7)!==plannerDay.slice(0,7)?"month-out":"",day===plannerDay?"month-selected":"",day===currentDay()?"month-today":""];
      return '<div class="'+classes.join(" ")+'"><button class="month-day" data-planner-day="'+day+'" aria-pressed="'+(day===plannerDay)+'" aria-label="'+
        esc(dateLabel(day)+"，"+items.length+"项任务")+'"><span>'+Number(day.slice(8))+'</span><small>'+ (items.length||"")+'</small></button>'+
        '<div class="month-items">'+items.slice(0,3).map(t=>'<button class="month-task'+(t.done?' tile-done':'')+'" data-task="'+esc(t.id)+'"'+tone(listColor(t.list))+
          attr("title",t.title+" · "+scheduleLabel(t))+'><i></i><strong>'+esc(t.title)+'</strong></button>').join("")+
        (items.length>3?'<button class="month-more" data-planner-day="'+day+'">另有 '+(items.length-3)+' 项</button>':"")+'</div></div>';
    }).join("")+'</div></div>'+daySummary(plannerDay,plannerTasks(plannerDay));
}
function daySummary(day,items) {
  return '<section class="tool-tile planner-agenda">'+toolHead(esc(dateLabel(day)),items.length+" 项任务",
    '<button class="secondary" data-add-day="'+day+'">＋ 新建任务</button>')+
    (items.map(t=>'<div class="agenda-row"><span class="agenda-time">'+esc(scheduleLabel(t))+'</span>'+smallTask(t)+'</div>').join("")||
      '<p class="tool-empty">这个日期没有符合筛选的任务。</p>')+'</section>';
}
function intervalOnDay(t,day) {
  const shared=globalThis.NiumaBoardUI?.calendarInterval;
  if(shared)return shared(t,day);
  if((!t.time&&!t.startTime)||!taskOnDay(t,day)) return null;
  if(!t.startDate||!t.date||t.startDate===t.date&&(!t.startTime||!t.time)) {
    const start=minuteOf(t.startTime||t.time);
    return {start,end:Math.min(start+20,1440),point:true};
  }
  return {start:day===t.startDate&&t.startTime?minuteOf(t.startTime):0,
    end:day===t.date&&t.time?minuteOf(t.time):1440,point:false};
}
function placeIntervals(items,day) {
  const shared=globalThis.NiumaBoardUI?.placeCalendarIntervals;
  if(shared)return shared(items,day);
  const lanes=[];
  const events=items.flatMap(t=>{
    const interval=intervalOnDay(t,day);
    return interval?[{t,...interval}]:[];
  }).sort((a,b)=>a.start-b.start||b.end-a.end);
  for(const event of events) {
    const occupiedUntil=Math.max(event.start+25,event.end);
    const available=lanes.findIndex(end=>end<=event.start);
    event.lane=available<0?lanes.length:available;
    lanes[event.lane]=occupiedUntil;
  }
  return {events,laneCount:Math.max(1,lanes.length)};
}
function plannerTimeline() {
  const day=plannerDay, items=plannerTasks(day);
  const {events,laneCount}=placeIntervals(items,day);
  const allDay=items.filter(t=>!intervalOnDay(t,day));
  return pageHeading("日历时间轴",esc(dateLabel(day)),dayControl(day))+plannerControls()+
    '<section class="tool-tile all-day"><h3>全天</h3>'+(allDay.map(smallTask).join("")||'<p class="tool-empty">暂无全天任务</p>')+'</section>'+
    '<div class="timeline-scroll"><div class="timeline-grid" style="--timeline-width:'+Math.max(330,110*laneCount+58)+'px">'+
    Array.from({length:24},(_,h)=>'<div class="timeline-hour" style="--offset:'+(h/24*100)+'%"><button class="timeline-slot" data-planner-hour="'+h+
      '" aria-label="在 '+String(h).padStart(2,"0")+':00 新建任务">'+String(h).padStart(2,"0")+':00</button></div>').join("")+
    '<div class="timeline-events">'+events.map(e=>{
      const dateText=e.point?e.t.time:clockLabel(e.start)+"–"+clockLabel(e.end);
      return '<button class="timeline-event'+(e.t.done?' tile-done':'')+'" data-task="'+esc(e.t.id)+'"'+attr("title",e.t.title+" · "+dateText)+
        ' style="--top:'+(e.start/1440*100)+'%;--length:'+((e.end-e.start)/1440*100)+'%;--lane:'+(e.lane/laneCount*100)+'%;--lane-width:'+(100/laneCount)+'%;--tone:'+listColor(e.t.list)+'">'+
        '<strong>'+esc(e.t.title)+'</strong><small>'+dateText+'</small></button>';
    }).join("")+'</div></div></div>'+daySummary(day,items);
}
// Vue consumes data only; the existing delegated actions remain the authority.
function calendarPlanningModel(kind) {
  if(plannerFilter&&!selectedRule(plannerFilter)) plannerFilter="";
  const day=plannerDay, items=plannerTasks(day), label=dateLabel(day), date=parseDate(day);
  const common={kind,day,dayLabel:label,glyph:"calendar",tone:"planning",bounds:[calendarMin,calendarMax],
    filter:plannerFilter,filters:plannerFilterEntries(true).map(([id,label])=>({id,label})),
    tasks:items.map(t=>planningSmallTask(t,scheduleLabel(t)))};
  if(kind==="month") return {...common,title:"日历月视图",summary:date.getFullYear()+" 年 "+(date.getMonth()+1)+" 月",
    days:monthDays(day).map(current=>{
      if(!dateInBounds(current)) return {day:"",label:"",inMonth:false,today:false,tasks:[]};
      const tasks=plannerTasks(current);
      return {day:current,label:dateLabel(current)+"，"+tasks.length+"项任务",inMonth:current.slice(0,7)===day.slice(0,7),
        today:current===currentDay(),tasks:tasks.map(t=>planningSmallTask(t,scheduleLabel(t)))};
    })};
  const {events,laneCount}=placeIntervals(items,day);
  return {...common,title:"日历时间轴",summary:label,laneCount,
    allDay:items.filter(t=>!intervalOnDay(t,day)).map(t=>planningSmallTask(t,scheduleLabel(t))),
    events:events.map(({t,start,end,point,lane})=>({task:planningSmallTask(t,scheduleLabel(t)),start,end,lane,
      label:point?(t.startTime||t.time):clockLabel(start)+"–"+clockLabel(end)}))};
}
function movePlannerDay(delta) {
  if(view==="timeline") return addDays(plannerDay,delta);
  const d=parseDate(plannerDay),year=d.getFullYear(), month=d.getMonth()+delta;
  return dateKey(new Date(year,month,Math.min(d.getDate(),new Date(year,month+1,0).getDate())));
}
function selectPlannerDay(day,focus) {
  if(!dateInBounds(day)) return;
  plannerDay=day;
  renderPanel();
  if(focus==="day") $("advanced-panel").querySelector('[data-planner-day="'+day+'"]')?.focus();
  else if(focus) $(focus)?.focus();
}
function filterPanel() {
  const rule=selectedRule(filterId);
  const rows=activeTasks().filter(task=>ruleMatches(task,rule)).sort(compareTasks);
  return pageHeading("筛选器","选择常用筛选，或保存自定义条件供日历复用。",listButton("新建筛选器","new-custom-filter","plus",true))+
    '<div class="planner-controls"><label class="tool-control">任务范围 <select id="custom-filter-select">'+
    filterOptions(rule?filterId:"")+'</select></label>'+
    (savedRule(filterId)?'<button class="secondary" id="edit-custom-filter">编辑规则</button>':"")+
    '<span class="filter-result-count">'+rows.length+' 项任务</span></div>'+
    '<div class="task-group">'+(rows.map(taskHtml).join("")||'<p class="empty">没有符合条件的任务。</p>')+'</div>';
}
function filterPlanningModel() {
  const rule=selectedRule(filterId);
  return {kind:"filters",title:"筛选器",summary:"选择常用筛选，或保存自定义条件供日历复用。",
    glyph:"filter",tone:"neutral",filter:rule?filterId:"",editable:Boolean(savedRule(filterId)),
    filters:plannerFilterEntries().map(([id,label])=>({id,label})),
    tasks:activeTasks().filter(task=>ruleMatches(task,rule)).sort(compareTasks).map(planningWeekTask)};
}
function editRule(r) {
  const rule=r??(globalThis.NiumaBoardUI?.emptyFilter?.()??emptyRule);
  const title=r?"编辑筛选器":"新建筛选器",ui=globalThis.NiumaBoardUI;
  const priorityOptions={all:"所有优先级",...Object.fromEntries(Object.entries(priorities).map(([k,v])=>[k,v[0]]))};
  if(typeof ui?.renderWorkbenchFilterForm==="function"&&typeof ui?.unmountWorkbenchFilterForm==="function") {
    modal(title,'<div data-vue-filter-form style="display:contents"></div>');
    const target=dialog.querySelector("[data-vue-filter-form]");
    ui.renderWorkbenchFilterForm(target,ui.filterFormModel?.(rule,data.lists,Boolean(r))??{rule,editing:Boolean(r),selects:[
      {name:"list",label:"所属清单",options:listChoices(rule.list)},
      {name:"state",label:"状态",options:Object.entries(stateRules)},
      {name:"priority",label:"优先级",options:Object.entries(priorityOptions)},
      {name:"dateMode",label:"日期范围",options:Object.entries(dateRules)}
    ]});
    const closeFilter=()=>{
      if(dialog.open&&target.isConnected) return;
      dialog.removeEventListener("close",closeFilter);
      ui.unmountWorkbenchFilterForm(target);
    };
    dialog.addEventListener("close",closeFilter);
  } else modal(title,'<form id="custom-filter-form"><div class="fields">'+
    field("筛选器名称",'<input name="name" required maxlength="40"'+attr("value",rule.name)+'>',true)+
    field("关键词",'<input name="query" maxlength="100"'+attr("value",rule.query)+'>')+
    field("标签（精确匹配）",'<input name="tag" maxlength="100"'+attr("value",rule.tag)+'>')+
    field("所属清单",'<select name="list">'+options(listChoices(rule.list),rule.list)+'</select>')+
    selectField("状态","state",stateRules,rule.state)+selectField("优先级","priority",priorityOptions,rule.priority)+
    selectField("日期范围","dateMode",dateRules,rule.dateMode)+
    '<div class="fields full" id="custom-filter-dates"'+(rule.dateMode==="range"?"":" hidden")+'>'+
    field("区间起始日",'<input type="date" name="from" min="1900-01-01" max="9999-12-31"'+attr("value",rule.from??"")+'>')+
    field("区间结束日",'<input type="date" name="to" min="1900-01-01" max="9999-12-31"'+attr("value",rule.to??"")+'>')+'</div>'+
    '<label class="toggle-field"><input type="checkbox" name="milestone"'+(rule.milestone?' checked':'')+'>仅交付节点</label>'+
    '<label class="toggle-field"><input type="checkbox" name="attachment"'+(rule.attachment?' checked':'')+'>仅带附件</label></div>'+
    '<div class="modal-foot">'+(r?'<button type="button" class="secondary danger" id="delete-custom-filter">删除</button>':"")+
    '<button class="primary">保存筛选器</button></div></form>');
  const form=$("custom-filter-form");
  form.elements.dateMode.onchange=()=>{
    const hidden=form.elements.dateMode.value!=="range";
    $("custom-filter-dates").hidden=hidden;
    form.elements.from.disabled=form.elements.to.disabled=hidden;
  };
  form.elements.dateMode.onchange();
  form.onsubmit=event=>{
    event.preventDefault();
    const f=event.currentTarget.elements;
    if(!f.name.value.trim()) return reportInput(f.name,"请输入筛选器名称");
    if(f.dateMode.value==="range"&&f.from.value&&f.to.value&&f.from.value>f.to.value) return reportInput(f.to,"结束日期应晚于或等于起始日期");
    const next={id:r?.id??uid(),name:f.name.value.trim(),query:f.query.value.trim(),tag:f.tag.value.trim(),list:f.list.value,
      state:f.state.value,priority:f.priority.value,dateMode:f.dateMode.value,from:f.dateMode.value==="range"?f.from.value:"",to:f.dateMode.value==="range"?f.to.value:"",milestone:f.milestone.checked,attachment:f.attachment.checked};
    if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
      const {id,...fields}=next;
      return runWorkbenchSqliteMutation("/api/filters/save",globalThis.NiumaBoardUI?.filterWrite?.(fields,r)??{...fields,...(r?{id:r.id,expectedRevision:r.revision}:{})},"已保存筛选器",{
        onSaved:result=>{filterId=savedFilterValue(result.filter.id);if(form.isConnected)dialog.close();}
      });
    }
    data.customFilters=[...rules().filter(x=>x.id!==next.id),next];
    filterId=savedFilterValue(next.id);
    dialog.close();
    persist("已保存筛选器");
  };
  if(r) $("delete-custom-filter").onclick=()=>{
    if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite())return runWorkbenchSqliteMutation("/api/filters/delete",{id:r.id,expectedRevision:r.revision},"已删除筛选器",{
      onSaved:()=>{filterId="";if(plannerFilter===savedFilterValue(r.id))plannerFilter="";if(form.isConnected)dialog.close();}
    });
    data.customFilters=rules().filter(x=>x.id!==r.id);
    filterId="";
    if(plannerFilter===savedFilterValue(r.id)) plannerFilter="";
    dialog.close();
    persist("已删除筛选器",()=>{data.customFilters.push(r);persist("已恢复筛选器");});
  };
}
function rangeFields(t) {
  return field("开始日期",'<input type="date" name="startDate" min="'+calendarMin+'" max="'+calendarMax+'"'+attr("value",t.startDate??"")+'>')+
    field("开始时间",'<input type="time" name="startTime"'+attr("value",t.startTime??"")+'>');
}
function readRange(form,t) {
  const f=form.elements;
  const start=f.startTime.value;
  const day=f.startDate.value||(start?t.date:"");
  if(start&&!day) {reportInput(f.startDate,"选择开始时间时，请设置日期");return false;}
  if(day&&t.date&&day>t.date) {reportInput(f.date,"截止日期应晚于或等于开始日期");return false;}
  if(day===t.date&&start&&t.time&&start>=t.time) {reportInput(f.time,"结束时间必须晚于开始时间");return false;}
  if(day) t.startDate=day;
  else delete t.startDate;
  if(start) t.startTime=start;
  else delete t.startTime;
  return true;
}
const reminderSlots=globalThis.NiumaBoardUI?.taskReminderOptions?Object.fromEntries(globalThis.NiumaBoardUI.taskReminderOptions.map(({value,label})=>[value,label])):{start:"开始时",due:"截止时",at:"指定时间","5":"截止前 5 分钟","10":"截止前 10 分钟","30":"截止前 30 分钟","60":"截止前 1 小时","1440":"截止前 1 天","10080":"截止前 1 周"};
const taskReminders=t=>t.reminders??(t.reminder&&t.reminder!=="none"?[{id:"legacy",kind:t.reminder,at:""}]:[]);
const hasReminders=t=>Boolean(taskReminders(t).length||(t.steps??[]).some(s=>s.alert));
function reminderRow(r={id:uid(),kind:"due",at:""}) {
  return '<div class="reminder-edit"'+attr("data-reminder-row",r.id)+'><select aria-label="提醒方式" class="reminder-kind">'+
    options(Object.entries(reminderSlots),r.kind)+'</select><input type="datetime-local" aria-label="指定提醒时间" class="reminder-at"'+
    attr("value",r.at)+(r.kind==="at"?' required':' hidden disabled')+'><button type="button" class="icon-btn remove-editor-reminder" aria-label="移除提醒">'+icon("close")+'</button></div>';
}
function reminderFields(t) {
  return '<div class="field task-editor-section" role="group" aria-labelledby="task-reminder-label">'+
    '<div class="task-editor-section-head"><span id="task-reminder-label">任务提醒 <small>最多 5 条</small></span>'+
    '<button class="secondary step-add" type="button" id="editor-reminder-add">'+icon("plus")+'添加提醒</button></div>'+
    '<div id="editor-reminders">'+taskReminders(t).map(reminderRow).join("")+'</div></div>';
}
const stepReminderField=step=>'<span class="step-alert"><input type="datetime-local" class="step-alert-time" aria-label="子任务提醒"'+
  attr("value",step.alert??"")+'></span>';
const readStep=row=>({id:row.dataset.stepId||(row.dataset.stepId=uid().replaceAll(":","")),alert:row.querySelector(".step-alert-time").value});
const momentValid=s=>typeof s==="string"&&localMoment.test(s)&&dateInBounds(s.slice(0,10))&&!isNaN(new Date(s));
function taskAlerts(t) {
  if(t.done) return [];
  const end=t.date?new Date(t.date+"T"+(t.time||"09:00")).getTime():NaN;
  const start=t.startDate?new Date(t.startDate+"T"+(t.startTime||"09:00")).getTime():end;
  const idBase=encodeURIComponent(t.id);
  const alerts=taskReminders(t).map(r=>{
    const at=r.kind==="at"?new Date(r.at).getTime():r.kind==="start"?start:r.kind==="due"?end:end-Number(r.kind)*60000;
    return {id:"task:"+idBase+":"+encodeURIComponent(r.id)+":"+at,task:t,title:t.title,context:"任务提醒",at,
      legacy:r.id==="legacy"?t.id:""};
  });
  (t.steps??[]).forEach((s,i)=>{
    if(!s.done&&s.alert) {
      const at=new Date(s.alert).getTime();
      alerts.push({id:"step:"+idBase+":"+encodeURIComponent(s.id??String(i))+":"+at,task:t,title:s.title,context:t.title,at});
    }
  });
  return alerts.filter(a=>Number.isFinite(a.at));
}
let shownAlerts=new Set();
const sqliteRemindersEnabled=()=>typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
const alertSeen=a=>sqliteRemindersEnabled()?a.readAt!=null:Object.hasOwn(data.reminded,a.id)||(a.legacy&&Object.hasOwn(data.reminded,a.legacy));
const allAlerts=()=>{
  if(!sqliteRemindersEnabled())return activeTasks().flatMap(taskAlerts);
  const tasks=new Map(activeTasks().map(task=>[task.id,task]));
  return (data.sqliteReminders??[]).flatMap(row=>{const task=tasks.get(row.taskId);return task?[{...row,task,context:row.kind==="step"?task.title:"任务提醒"}]:[];});
};
function drawAlerts() {
  const n=allAlerts().filter(a=>a.at<=Date.now()&&!alertSeen(a)).length;
  const button=$("reminder-open");
  button.innerHTML=icon("bell")+(n?'<span class="reminder-count">'+n+'</span>':"");
}
function alertCenter() {
  const items=allAlerts().sort((a,b)=>a.at-b.at);
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderReminderOrganizer==="function") {
    modal("提醒中心",'<div data-vue-reminders style="display:contents"></div>');
    ui.renderReminderOrganizer(dialog.querySelector("[data-vue-reminders]"),{
      rows:items.map((a,i)=>{
        const when=new Date(a.at),status=alertSeen(a)?"已读":a.at<=Date.now()?"已到期":"待提醒";
        const time=sqliteRemindersEnabled()?when.toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}):shortDate(dateKey(when))+" "+when.toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false});
        return {id:a.id,taskId:a.task.id,title:a.title,sendIndex:sqliteRemindersEnabled()?undefined:i,readAttribute:status==="已到期"?"alert":undefined,
          detail:a.context+" · "+time+" · "+status};
      }),note:sqliteRemindersEnabled()?"按北京时间计算。仅在工作台显示，本联调版不发送微信或钉钉。":"页面打开时检查提醒。只设日期的任务默认按 09:00 计算。",empty:"暂无提醒",grouped:true
    });
  } else modal("提醒中心",'<p class="settings-note reminder-note">页面打开时检查提醒。只设日期的任务默认按 09:00 计算。</p>'+
    (items.map((a,i)=>{
      const when=new Date(a.at), status=alertSeen(a)?"已读":a.at<=Date.now()?"已到期":"待提醒";
      return '<div class="reminder-row"><button class="result" data-task="'+esc(a.task.id)+'"><strong>'+esc(a.title)+'</strong><small>'+
        esc(a.context)+" · "+shortDate(dateKey(when))+" "+when.toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false})+" · "+status+'</small></button>'+
        '<div class="reminder-row-actions"><button type="button" class="secondary" data-remind-weixin="'+i+'">发到微信</button>'+
        (status==="已到期"?'<button class="secondary" data-read-alert="'+esc(a.id)+'">标为已读</button>':"")+'</div></div>';
    }).join("")||'<p class="empty">暂无提醒</p>'));
  dialog.querySelectorAll("[data-remind-weixin]").forEach(button=>{
    button.onclick=()=>{
      const alert=items[Number(button.dataset.remindWeixin)];
      if(!alert) return;
      const when=new Date(alert.at).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false});
      openWeixinComposer("【牛马罗盘】任务提醒："+alert.title+"\n提醒时间："+when+"（北京时间）");
    };
  });
}
function scanAlerts() {
  const due=allAlerts().filter(a=>a.at<=Date.now()&&!alertSeen(a));
  const unseen=due.filter(a=>!shownAlerts.has(a.id));
  shownAlerts=new Set(due.map(a=>a.id));
  if(unseen.length) toast(unseen.length===1?"提醒："+unseen[0].title:"有 "+unseen.length+" 条提醒已到期");
  drawAlerts();
}
function bindReminders() {
  const host=$("editor-reminders"), add=$("editor-reminder-add");
  const update=()=>{add.disabled=host.children.length>=5;};
  add.onclick=()=>{host.insertAdjacentHTML("beforeend",reminderRow());update();host.lastElementChild.querySelector("select").focus();};
  host.onclick=event=>{
    const button=event.target.closest(".remove-editor-reminder");
    if(button) {button.closest(".reminder-edit").remove();update();}
  };
  host.onchange=event=>{
    if(!event.target.matches(".reminder-kind")) return;
    const input=event.target.closest(".reminder-edit").querySelector(".reminder-at");
    input.required=event.target.value==="at";
    input.disabled=input.hidden=!input.required;
  };
  update();
}
function readReminders(form,next) {
  const entries=[...form.querySelectorAll(".reminder-edit")].map(row=>{
    const kind=row.querySelector(".reminder-kind").value;
    const at=kind==="at"?row.querySelector(".reminder-at").value:"";
    if(kind==="at"&&!momentValid(at)) throw new Error("请检查指定提醒时间");
    if(kind==="start"&&!next.startDate) throw new Error("使用开始时提醒前，请先设置开始日期");
    return {id:row.dataset.reminderRow,kind,at};
  });
  if(next.steps.some(s=>s.alert&&!momentValid(s.alert))) throw new Error("请检查子任务提醒时间");
  next.reminders=entries.filter((r,i)=>entries.findIndex(other=>other.kind===r.kind&&other.at===r.at)===i);
  next.reminder="none";
}
function activityEntries(t) {
  if(t.activity?.length) return t.activity;
  if(!(t.created>0)||!Number.isFinite(new Date(t.created).getTime())) return [];
  return [{when:t.created,message:t.id.startsWith("hearing-")?"创建听记待办":"创建任务"}];
}
function record(t,message,{initial=false}={}) {
  const previous=initial?[]:activityEntries(t);
  t.activity=[{when:Date.now(),message},...previous].slice(0,100);
}
function recordSave(previous,t) {
  if(!previous) {record(t,"创建任务",{initial:true});return;}
  const labels=[];
  if(previous.title!==t.title) labels.push("名称："+previous.title+" → "+t.title);
  if(previous.list!==t.list) labels.push("清单："+listName(previous.list)+" → "+listName(t.list));
  if((previous.projectId??"")!==(t.projectId??"")) labels.push("项目："+projectName(previous.projectId)+" → "+projectName(t.projectId));
  if(previous.priority!==t.priority) labels.push("优先级："+priorities[previous.priority][0]+" → "+priorities[t.priority][0]);
  if(stage(previous)!==stage(t)) labels.push("状态："+stages[stage(previous)]+" → "+stages[stage(t)]);
  if(["date","time","startDate","startTime"].some(k=>(previous[k]??"")!==(t[k]??""))) {
    const format=row=>row.date?row.date+" "+scheduleLabel(row):"未设置";
    labels.push("安排："+format(previous)+" → "+format(t));
  }
  if(previous.notes!==t.notes) labels.push("更新备注");
  if(previous.tags!==t.tags) labels.push("更新标签");
  if(previous.milestone!==t.milestone) labels.push(t.milestone?"标记为交付节点":"取消交付节点");
  if((previous.repeat??"none")!==(t.repeat??"none")) labels.push("重复："+repeatOptions[t.repeat??"none"]);
  if(JSON.stringify(taskReminders(previous))!==JSON.stringify(taskReminders(t))) labels.push("更新任务提醒");
  const stepShape=row=>JSON.stringify((row.steps??[]).map(({title,done,alert})=>[title,done,alert??""]));
  if(stepShape(previous)!==stepShape(t)) labels.push("更新子任务");
  const before=previous.attachments??[], after=t.attachments??[];
  for(const a of after.filter(a=>!before.some(b=>b.id===a.id))) labels.push("添加附件："+a.name);
  for(const a of before.filter(a=>!after.some(b=>b.id===a.id))) labels.push("移除附件："+a.name);
  if(labels.length) record(t,labels.join("；"));
}
function repeatTask(old,next) {
  const offset=(Date.parse(next.date)-Date.parse(old.date))/86400000;
  if(old.startDate) next.startDate=addDays(old.startDate,offset);
  if(next.reminders) next.reminders=next.reminders.map(r=>r.at?{...r,at:addDays(r.at.slice(0,10),offset)+r.at.slice(10)}:r);
  next.steps=next.steps.map(s=>s.alert?{...s,alert:addDays(s.alert.slice(0,10),offset)+s.alert.slice(10)}:s);
  record(next,"由重复任务生成",{initial:true});
}
function activityFields(t) {
  const [latest,...older]=activityEntries(t);
  const row=entry=>{
    const at=new Date(entry.when);
    const timestamp=Number.isFinite(at.getTime())
      ?'<time'+attr("datetime",at.toISOString())+'>'+esc(at.toLocaleString("zh-CN",{hour12:false,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}))+'</time>'
      :"";
    return '<div class="activity-item"><span>'+esc(entry.message)+'</span>'+timestamp+'</div>';
  };
  return '<section class="task-activity full" aria-labelledby="task-activity-title"><h3 id="task-activity-title">任务动态</h3>'+
    (latest?row(latest):'<p class="tool-empty">暂无任务动态</p>')+
    (older.length?'<details class="activity-details"><summary>查看更早的 '+older.length+' 条动态</summary>'+older.map(row).join("")+'</details>':"")+'</section>';
}
const fileLimit=50*1024*1024;
let dbOpening;
function fileDb() {
  if(dbOpening) return dbOpening;
  dbOpening=new Promise((resolve,reject)=>{
    if(typeof indexedDB==="undefined") {reject(new Error("当前浏览器无法使用附件存储"));return;}
    const request=indexedDB.open("presales-compass-files",1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore("files");
      request.result.createObjectStore("daily");
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(new Error("无法打开本地附件存储"));
    request.onblocked=()=>reject(new Error("附件存储被其他页面占用"));
  }).catch(error=>{dbOpening=null;throw error;});
  return dbOpening;
}
async function writeFiles(records) {
  if(!records.length) return;
  const db=await fileDb();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(["files"],"readwrite");
    const files=transaction.objectStore("files");
    transaction.oncomplete=()=>resolve();
    transaction.onabort=()=>reject(new Error("本地附件写入失败，请检查浏览器存储空间"));
    records.forEach(({id,blob})=>files.put(blob,id));
  });
}
async function readFile(id) {
  const db=await fileDb();
  return new Promise((resolve,reject)=>{
    const request=db.transaction("files").objectStore("files").get(id);
    request.onsuccess=()=>request.result instanceof Blob?resolve(request.result):reject(new Error("本地附件缺失，请从包含附件的备份恢复"));
    request.onerror=()=>reject(new Error("读取附件失败"));
  });
}
function downloadBlob(blob,name) {
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const fileSize=size=>size>=1024*1024?(size/1048576).toFixed(1)+" MB":Math.max(1,Math.ceil(size/1024))+" KB";
const attachmentEditor=new WeakMap();
function attachmentFields() {
  return '<div class="field task-editor-section" role="group" aria-labelledby="task-file-label">'+
    '<div class="task-editor-section-head"><span id="task-file-label">附件</span>'+
    '<label class="file-picker"><input id="editor-file-add" type="file" multiple>选择附件</label></div>'+
    '<div id="editor-files"></div><small>单个文件不超过 50 MB。</small></div>';
}
function bindFiles(form,t,{readOnly=false}={}) {
  const draft={kept:[...(t.attachments??[])],original:[...(t.attachments??[])],added:[]};
  attachmentEditor.set(form,draft);
  const host=$("editor-files"), input=$("editor-file-add");
  const ui=globalThis.NiumaBoardUI;
  const draw=()=>{
    const files=[...draft.kept,...draft.added];
    if(typeof ui?.renderWorkbenchTaskAttachments==="function") {
      ui.renderWorkbenchTaskAttachments(host,files.map(({id,name,size})=>({id,name,sizeLabel:fileSize(size)})),readOnly);
      return;
    }
    host.innerHTML=files.map(a=>'<div class="attachment-row"><button class="result" type="button"'+attr("data-download-file",a.id)+
      '><strong>'+esc(a.name)+'</strong><small>'+fileSize(a.size)+'</small></button>'+
      (readOnly?"":'<button type="button" class="icon-btn"'+attr("data-remove-file",a.id)+' aria-label="移除附件">'+icon("close")+'</button>')+'</div>').join("");
  };
  input.onchange=()=>{
    if(readOnly)return;
    const selected=[...input.files];
    const eligible=selected.filter(f=>f.size<=fileLimit);
    if(eligible.length!==selected.length) toast("超过 50 MB 的文件已跳过");
    draft.added.push(...eligible.map(blob=>({id:uid(),name:blob.name,size:blob.size,type:blob.type,blob})));
    input.value="";
    draw();
  };
  host.onclick=async event=>{
    const button=event.target.closest("button");
    if(!button) return;
    const {removeFile,downloadFile}=button.dataset;
    if(removeFile&&!readOnly) {
      draft.added=draft.added.filter(a=>a.id!==removeFile);
      draft.kept=draft.kept.filter(a=>a.id!==removeFile);
      draw();
    }
    if(downloadFile) {
      const item=[...draft.kept,...draft.added].find(a=>a.id===downloadFile);
      try {if(item) downloadBlob(item.blob??(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()?await workbenchSqliteDownload(item.id):await readFile(item.id)),item.name);}
      catch(error) {toast(error.message);}
    }
  };
  draw();
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
    const hint=host.parentElement.querySelector(":scope > small");
    if(workbenchSqliteState.attachmentFiles) {
      if(hint)hint.textContent="单个文件不超过 50 MB，每次保存最多 20 个、200 MB。";
    } else {
      for(const button of host.querySelectorAll("button")) {button.disabled=true;button.title="当前预览未启用附件文件服务";}
      input.disabled=true;
      if(hint)hint.textContent="已有附件信息随数据迁移；当前预览未启用文件读写。";
    }
  }
}
async function prepareSqliteAttachments(form) {
  const draft=attachmentEditor.get(form);
  if(!draft||!workbenchSqliteState.attachmentFiles||!draft.added.length&&draft.kept.length===draft.original.length)return null;
  if(draft.added.length>20||draft.added.reduce((sum,file)=>sum+file.size,0)>200*1024*1024)throw Error("待保存附件过多，请分批保存（最多 20 个、200 MB）");
  const add=[],keep=draft.kept.map(file=>file.id);
  const controls=[form.querySelector("#editor-file-add"),...form.querySelectorAll("#editor-files button")].filter(Boolean);
  const states=controls.map(control=>control.disabled);
  controls.forEach(control=>control.disabled=true);
  const release=async()=>{
    for(const token of add)try{await workbenchSqliteRequest("/api/attachments/discard",{token});}catch{/* bounded server staging expires even if disconnected */}
    controls.forEach((control,i)=>control.disabled=states[i]);
  };
  try{
    for(const file of draft.added) {
      if(!form.isConnected||!dialog.open)throw Error("任务详情已关闭，未保存附件");
      add.push(await workbenchSqliteUpload(file));
    }
    return {edit:{keep,add},release};
  }catch(error){await release();throw error;}
}
async function saveEditor(form,next) {
  readReminders(form,next);
  const draft=attachmentEditor.get(form);
  const pending=[...draft.added];
  next.attachments=[...draft.kept,...pending.map(({id,name,size,type})=>({id,name,size,type}))];
  await writeFiles(pending);
}
function blobToBase64(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(",",2)[1]);
    reader.onerror=()=>reject(new Error("编码附件失败"));
    reader.readAsDataURL(blob);
  });
}
const attachedFiles=state=>new Map(state.tasks.flatMap(t=>(t.attachments??[]).map(a=>[a.id,a])));
async function exportBackup(state) {
  const snapshot=JSON.parse(JSON.stringify(state));
  const files=[];
  for(const [id] of attachedFiles(snapshot)) files.push({id,body:await blobToBase64(await readFile(id))});
  return files.length?{...snapshot,attachmentFiles:files}:snapshot;
}
async function restoreAttachments(state) {
  const expected=attachedFiles(state);
  const records=[];
  try {
    for(const row of state.attachmentFiles??[]) {
      const meta=expected.get(row.id);
      const bytes=Uint8Array.from(atob(row.body),ch=>ch.charCodeAt(0));
      if(bytes.length!==meta.size) throw new Error();
      records.push({id:row.id,blob:new Blob([bytes],{type:meta.type})});
    }
  } catch {throw new Error("备份中的附件内容不完整");}
  await writeFiles(records);
  delete state.attachmentFiles;
}
function validPlannerData(state,syncedFiles) {
  const filters=state.customFilters??[];
  if(!Array.isArray(filters)||!filters.every(r=>r&&["id","name","query","list","tag"].every(k=>typeof r[k]==="string")&&
    (["all","inbox"].includes(r.list)||r.list.startsWith("list:")))) return false;
  if(!filters.every(r=>Object.hasOwn(stateRules,r.state)&&(r.priority==="all"||Object.hasOwn(priorities,r.priority))&&
    Object.hasOwn(dateRules,r.dateMode)&&[r.from,r.to].every(d=>!d||dateInBounds(d))&&(!r.from||!r.to||r.from<=r.to)&&typeof r.milestone==="boolean"&&typeof r.attachment==="boolean")) return false;
  if(!state.tasks.every(t=>{
    if(t.startDate&&!dateInBounds(t.startDate)||t.startTime&&(!t.startDate||!timePattern.test(t.startTime))||
      t.startDate&&t.date&&t.startDate>t.date||
      t.startDate===t.date&&t.startTime&&t.time&&t.startTime>=t.time) return false;
    const rem=t.reminders??[];
    if(!Array.isArray(rem)||rem.length>5||!rem.every(r=>r&&typeof r.id==="string"&&Object.hasOwn(reminderSlots,r.kind)&&
      (r.kind==="at"?momentValid(r.at):r.at===""))) return false;
    if(!(t.steps??[]).every(s=>(s.id==null||typeof s.id==="string")&&(!s.alert||momentValid(s.alert)))) return false;
    if(!Array.isArray(t.activity??[])||!(t.activity??[]).every(a=>a&&Number.isFinite(a.when)&&typeof a.message==="string")) return false;
    return Array.isArray(t.attachments??[])&&(t.attachments??[]).every(a=>a&&typeof a.id==="string"&&typeof a.name==="string"&&
      typeof a.type==="string"&&Number.isInteger(a.size)&&a.size>=0&&a.size<=fileLimit);
  })) return false;
  const expected=attachedFiles(state), files=state.attachmentFiles??[];
  if(syncedFiles) return syncedFiles.size===expected.size&&[...expected.keys()].every(id=>syncedFiles.has(id));
  return Array.isArray(files)&&files.length===expected.size&&new Set(files.map(f=>f?.id)).size===files.length&&
    files.every(f=>f&&expected.has(f.id)&&typeof f.body==="string"&&f.body.length===4*Math.ceil(expected.get(f.id).size/3));
}
panels.month=plannerMonth;
panels.timeline=plannerTimeline;
panels.filters=filterPanel;
planner={
  wide:()=>view==="month"||view==="timeline",
  taskDefaults:()=>{
    if(view!=="month"&&view!=="timeline") return;
    const list=selectedRule(plannerFilter)?.list?.slice(5);
    return {date:plannerDay,list:activeLists().some(l=>l.id===list)?list:""};
  },
  scheduleLabel,
  attachmentBadge:t=>t.attachments?.length?'<span class="tag">附件 '+t.attachments.length+'</span>':"",
  rangeFields,readRange,reminderFields,readStep,stepReminderField,hasReminders,record,recordSave,repeatTask,prepareSqliteAttachments,
  attachmentFields,activityFields,
  bindTaskFields:(form,t,options={})=>{if(!options.readOnly)bindReminders();bindFiles(form,t,options);},
  readReminders,saveEditor,exportBackup,restoreAttachments,validData:validPlannerData,
  syncFiles:attachedFiles,syncReadFile:readFile,syncWriteFiles:writeFiles,
  needsDate:form=>[...form.querySelectorAll(".reminder-kind")].some(x=>!["at","start"].includes(x.value)),
  renderReminderButton:drawAlerts,reminderList:alertCenter,checkReminders:scanAlerts
};
document.addEventListener("change",event=>{
  const el=event.target;
  if(el.id==="planner-date") selectPlannerDay(el.value,el.id);
  if(el.id==="planner-filter") {plannerFilter=el.value;renderPanel();$(el.id).focus();}
  if(el.id==="custom-filter-select") {filterId=el.value;renderPanel();$(el.id).focus();}
});
document.addEventListener("click",event=>{
  const b=event.target.closest("button");
  if(!b) return;
  const a=b.dataset;
  if(b.id==="planner-prev"||b.id==="planner-next"||b.id==="planner-today") {
    selectPlannerDay(b.id==="planner-today"?currentDay():movePlannerDay(b.id==="planner-prev"?-1:1),b.id);
  }
  if(a.plannerDay) selectPlannerDay(a.plannerDay,"day");
  if(a.plannerHour!=null) {
    const h=Number(a.plannerHour);
    const startTime=String(h).padStart(2,"0")+":00";
    const date=h===23?addDays(plannerDay,1):plannerDay;
    if(dateInBounds(date)) taskEditor(null,{startDate:plannerDay,startTime,date,time:String((h+1)%24).padStart(2,"0")+":00"});
  }
  if(b.id==="new-custom-filter") editRule();
  if(b.id==="edit-custom-filter") editRule(savedRule(filterId));
  if(a.readAlert) {
    if(sqliteRemindersEnabled()) {
      void runWorkbenchSqliteMutation("/api/task-reminders/read",{id:a.readAlert},"已标为已读").then(ok=>{if(ok&&dialog.open&&dialog.querySelector("[data-vue-reminders]"))alertCenter();});
      return;
    }
    data.reminded[a.readAlert]=Date.now();
    persist();
    alertCenter();
  }
});
render();
scanAlerts();

// Keep the original form controls as the source of truth for values and validation.
function setupSharedControls() {
  // The formal Vue bundle owns visible controls; native elements retain form
  // identity and events until their page is moved to the typed application.
  if(typeof globalThis.NiumaBoardUI?.installVueNativePickers==="function") {
    globalThis.NiumaBoardUI.installVueNativePickers(toast);
    return;
  }
  // Standalone legacy/test fallback only when the Vue bundle is unavailable.
  const fields='select:not([multiple]):not([size]):not([data-vue-control]),input[type="date"],input[type="time"],input[type="datetime-local"]';
  const controls=new WeakMap();
  let active;
  let nextId=0;
  const formattedDate=value=>value.replaceAll("-","/");
  const supportedDate=(source,date)=>dateInBounds(date)&&
    (!source.min||date>=source.min.slice(0,10))&&(!source.max||date<=source.max.slice(0,10));
  const monthOf=date=>date.slice(0,7)+"-01";
  const adjacentMonth=(month,offset)=>{
    const date=parseDate(month);
    return dateKey(new Date(date.getFullYear(),date.getMonth()+offset,1));
  };

  function sync({source,wrapper,button,caption}) {
    const calendar=source.type==="date"||source.type==="datetime-local";
    const time=source.type==="time";
    const value=source.type==="select-one"?source.selectedOptions[0]?.textContent:
      calendar?formattedDate(source.value.replace("T"," ")):source.value;
    const stepReminder=source.classList.contains("step-alert-time");
    const placeholder=stepReminder?"提醒":calendar?"选择日期":time?"未设置":"请选择";
    const labelText=[...source.labels?.[0]?.childNodes??[]].filter(node=>node!==wrapper).map(node=>node.textContent).join("").trim();
    const label=source.getAttribute("aria-label")||labelText||placeholder;
    const compactValue=stepReminder&&source.value.startsWith(currentDay().slice(0,4)+"-")?value.slice(5):value;
    caption.textContent=compactValue||placeholder;
    button.setAttribute("aria-label",value&&value!==label?label+" "+value:label);
    if(stepReminder) {
      button.title=value?label+" · "+value:label;
      button.toggleAttribute("data-scheduled",Boolean(value));
    }
    button.disabled=source.matches(":disabled");
    wrapper.hidden=source.hidden;
  }
  function enhance(source) {
    if(controls.has(source)) return sync(controls.get(source));
    if(!source.parentElement) return;
    const wasFocused=document.activeElement===source;
    const wrapper=document.createElement("span");
    const button=document.createElement("button");
    wrapper.className="ui-control";
    button.type="button";
    button.className="secondary ui-control-trigger";
    button.setAttribute("aria-expanded","false");
    button.setAttribute("aria-haspopup",source.type==="select-one"?"listbox":"dialog");
    const kind=source.type==="select-one"?"down":source.type==="time"?"clock":source.classList.contains("step-alert-time")?"bell":"calendar";
    const lead=kind==="down"?["filter","sort","inbox","clock","note","checkcircle"].find(glyph=>glyph===source.dataset.controlIcon):kind;
    button.innerHTML=(lead?icon(lead):"")+'<span></span>'+icon("down");
    source.before(wrapper);
    wrapper.append(source,button);
    source.classList.add("ui-control-native");
    source.tabIndex=-1;
    source.setAttribute("aria-hidden","true");
    const control={source,wrapper,button,caption:button.querySelector("span")};
    controls.set(source,control);
    sync(control);
    button.addEventListener("click",()=>active?.source===source?close(true):open(control));
    button.addEventListener("keydown",event=>{
      if(event.key==="ArrowDown"||event.key==="ArrowUp") {
        event.preventDefault();
        if(active?.source!==source) open(control);
      }
    });
    if(wasFocused) button.focus({preventScroll:true});
  }
  function close(restore=false) {
    if(!active) return;
    const {button,panel}=active;
    active=null;
    button.setAttribute("aria-expanded","false");
    button.removeAttribute("aria-controls");
    panel.remove();
    if(restore&&button.isConnected) button.focus({preventScroll:true});
  }
  function commit(state,value) {
    const {source}=state;
    const changed=source.value!==value;
    source.value=value;
    sync(state);
    close(true);
    if(changed) {
      source.dispatchEvent(new Event("input",{bubbles:true}));
      source.dispatchEvent(new Event("change",{bubbles:true}));
    }
  }
  function place(state) {
    const {panel,button,source}=state;
    if(!button.isConnected) return;
    const placePicker=globalThis.NiumaBoardUI?.placeWorkspacePicker;
    if(typeof placePicker==="function") {
      const select=source.type==="select-one";
      if(!placePicker(button,panel,{minWidth:select?168:310,maxHeight:select?290:480,alignEnd:source.dataset.pickerAlign==="end"}))close();
      return;
    }
    const anchor=button.getBoundingClientRect();
    const viewport=window.visualViewport;
    const viewportLeft=viewport?.offsetLeft??0, viewportTop=viewport?.offsetTop??0;
    const viewportRight=viewportLeft+(viewport?.width??window.innerWidth);
    const viewportBottom=viewportTop+(viewport?.height??window.innerHeight);
    if(anchor.bottom<=viewportTop||anchor.top>=viewportBottom||anchor.right<=viewportLeft||anchor.left>=viewportRight) {
      close();
      return;
    }
    const gap=5, inset=8;
    const modal=button.closest("dialog")?.getBoundingClientRect();
    const leftLimit=Math.max(viewportLeft,modal?.left??viewportLeft)+inset;
    const rightLimit=Math.min(viewportRight,modal?.right??viewportRight)-inset;
    const topLimit=viewportTop+inset, bottomLimit=viewportBottom-inset;
    const select=source.type==="select-one";
    const width=Math.min(Math.max(0,rightLimit-leftLimit),Math.max(anchor.width,select?168:310));
    panel.style.width=width+"px";
    panel.style.maxHeight=Math.max(0,Math.min(bottomLimit-topLimit,select?290:480))+"px";
    const preferredHeight=Math.min(panel.scrollHeight+2,select?290:480);
    const below=Math.max(0,bottomLimit-anchor.bottom-gap), above=Math.max(0,anchor.top-gap-topLimit);
    const upward=below<preferredHeight&&above>below;
    const space=upward?above:below;
    const insideViewport=space<120;
    panel.style.maxHeight=Math.max(0,Math.min(preferredHeight,insideViewport?bottomLimit-topLimit:space))+"px";
    const maxLeft=rightLimit-width;
    let left=anchor.left;
    // The planner's trailing date trigger anchors the wider popup on the right edge.
    if(source.dataset.pickerAlign==="end") {
      const end=anchor.right-width;
      const fits=x=>x>=leftLimit&&x<=maxLeft;
      left=fits(end)||!fits(left)?end:left;
    }
    panel.style.left=Math.max(leftLimit,Math.min(left,maxLeft))+"px";
    const top=insideViewport?Math.min(anchor.bottom+gap,bottomLimit-panel.offsetHeight):
      upward?anchor.top-gap-panel.offsetHeight:anchor.bottom+gap;
    panel.style.top=Math.max(topLimit,top)+"px";
  }
  function renderOptions(state) {
    state.panel.innerHTML=Array.from(state.source.options,(option,index)=>'<button type="button" class="ui-option" role="option" tabindex="-1"'+
      attr("aria-selected",String(option.selected))+attr("data-option",index)+
      (option.disabled||option.parentElement?.disabled?" disabled":"")+(option.hidden?" hidden":"")+'>'+
      '<span>'+esc(option.textContent)+'</span>'+(option.selected?icon("check"):"")+'</button>').join("")||
      '<p class="ui-picker-message">暂无可选项</p>';
  }
  const timeSelection=({hour,minute})=>hour||minute?(hour||"--")+":"+(minute||"--"):"未设置";
  function timeChoices(state) {
    const column=(part,label,limit)=>'<div class="ui-clock-part"><span>'+label+'</span>'+
      '<div class="ui-clock-grid" role="listbox"'+attr("aria-label",label)+attr("data-clock-part",part)+'>'+
      Array.from({length:limit},(_,i)=>{
        const value=String(i).padStart(2,"0"), selected=state[part]===value;
        return '<button type="button" role="option"'+attr("data-clock-option",value)+
          attr("aria-selected",String(selected))+attr("tabindex",selected||!state[part]&&i===0?"0":"-1")+'>'+value+'</button>';
      }).join("")+'</div></div>';
    return '<div class="ui-time-picker"><div class="ui-clock-summary"><span>时间</span>'+
      '<output class="ui-clock-value">'+timeSelection(state)+'</output></div>'+
      '<div class="ui-time-parts">'+column("hour","小时",24)+column("minute","分钟",60)+'</div>'+
      '<small class="ui-clock-error" role="status"></small></div>';
  }
  function renderCalendar(state) {
    const {source,panel,month,day}=state;
    const date=parseDate(month);
    const label=date.getFullYear()+" 年 "+(date.getMonth()+1)+" 月";
    const dateTime=source.type==="datetime-local";
    const timeOnly=source.type==="time";
    const minMonth=monthOf(source.min?.slice(0,10)||calendarMin);
    const maxMonth=monthOf(source.max?.slice(0,10)||calendarMax);
    const shift=(value,glyph,text)=>{
      const next=adjacentMonth(month,value);
      return '<button class="secondary" type="button"'+attr("data-calendar-shift",value)+attr("aria-label",text)+
        (!validDay(next)||next<minMonth||next>maxMonth?" disabled":"")+'>'+icon(glyph)+'</button>';
    };
    panel.innerHTML=(timeOnly?"":'<div class="ui-calendar-head"><strong aria-live="polite">'+label+'</strong><div class="control-segment">'+
      shift(-1,"left","上个月")+shift(1,"right","下个月")+'</div></div>'+
      '<div class="ui-calendar-grid">'+[..."一二三四五六日"].map(d=>'<span>周'+d+'</span>').join("")+
      monthDays(month).map(value=>'<button type="button" class="ui-calendar-day"'+attr("data-calendar-day",value)+
        attr("aria-label",value)+attr("aria-pressed",String(day===value))+
        (value.slice(0,7)!==month.slice(0,7)?' data-outside="true"':"")+
        (value===currentDay()?' aria-current="date"':"")+
        (reportRangeContains(source,value)?' data-in-period="true"':"")+
        (!supportedDate(source,value)?" disabled":"")+'>'+Number(value.slice(8))+'</button>').join("")+'</div>')+
      (timeOnly?"":'<div class="ui-picker-fields"><label class="field">日期<input class="ui-picker-date-text" type="text" placeholder="YYYY-MM-DD" maxlength="10"'+attr("value",day)+'></label></div>')+
      (timeOnly||dateTime?timeChoices(state):"")+'<div class="ui-picker-actions">'+
      (!source.required?'<button type="button" class="secondary" data-calendar-clear>清除</button>':"")+
      (!timeOnly&&supportedDate(source,currentDay())?'<button type="button" class="secondary" data-calendar-today>'+esc(source.dataset.todayLabel||"今天")+'</button>':"")+
      '<button type="button" class="secondary" data-picker-close>取消</button>'+
      '<button type="button" class="primary" data-calendar-apply>'+(timeOnly||dateTime?"应用":"跳转")+'</button></div>';
    for(const grid of panel.querySelectorAll(".ui-clock-grid")) {
      const selected=grid.querySelector('[aria-selected="true"]');
      if(selected) grid.scrollTop=selected.offsetTop-(grid.clientHeight-selected.offsetHeight)/2;
    }
  }
  function reportRangeContains(source,day) {
    return Boolean(source.dataset.rangeStart&&day>=source.dataset.rangeStart&&day<=source.dataset.rangeEnd);
  }
  function applyTyped(state) {
    const date=state.panel.querySelector(".ui-picker-date-text");
    const day=date?.value.trim().replaceAll("/","-");
    if(date&&!supportedDate(state.source,day)) return reportInput(date,"请输入范围内的有效日期");
    if(state.source.type==="date") return commit(state,day);
    if(!date&&!state.hour&&!state.minute&&!state.source.required) return commit(state,"");
    if(!state.hour||!state.minute) {
      const part=state.hour?"minute":"hour";
      state.panel.querySelector(".ui-clock-error").textContent=part==="hour"?"请选择小时":"请选择分钟";
      state.panel.querySelector('[data-clock-part="'+part+'"] [tabindex="0"]').focus();
      return;
    }
    commit(state,(date?day+"T":"")+timeSelection(state));
  }
  function open(control) {
    close();
    if(control.button.disabled) return;
    const {source,button}=control;
    const panel=document.createElement("div");
    const select=source.type==="select-one";
    panel.id="ui-picker-"+(++nextId);
    panel.className="ui-picker ui-picker-floating "+(select?"ui-picker-options":"ui-picker-calendar");
    panel.setAttribute("role",select?"listbox":"dialog");
    panel.setAttribute("aria-label",select?"选项":source.type==="time"?"选择时间":source.type==="datetime-local"?"选择日期和时间":"选择日期");
    panel.tabIndex=-1;
    const value=source.value||"";
    const day=source.type==="time"?"":value.slice(0,10);
    const [hour="",minute=""]=(source.type==="time"?value:value.slice(11,16)).split(":");
    const state={...control,panel,day,hour,minute,month:monthOf(day||currentDay())};
    active=state;
    button.setAttribute("aria-expanded","true");
    button.setAttribute("aria-controls",panel.id);
    (source.closest("dialog")??document.body).append(panel);
    if(panel.showPopover) {
      panel.popover="manual";
      panel.showPopover();
    }
    if(select) renderOptions(state);
    else renderCalendar(state);
    place(state);
    const selected=select?panel.querySelector('[aria-selected="true"]:enabled:not([hidden])')??panel.querySelector('[role="option"]:enabled:not([hidden])'):
      panel.querySelector('[aria-pressed="true"]')??panel.querySelector('[aria-current="date"]:enabled')??
      panel.querySelector('[data-clock-option][tabindex="0"]')??panel.querySelector(".ui-calendar-day:enabled");
    (selected??panel).focus({preventScroll:true});
    panel.addEventListener("click",event=>{
      const target=event.target.closest("button");
      if(!target||target.disabled) return;
      const data=target.dataset;
      if(data.option!==undefined) return commit(state,source.options[Number(data.option)].value);
      if(data.clockOption!==undefined) {
        const grid=target.closest("[data-clock-part]");
        state[grid.dataset.clockPart]=data.clockOption;
        for(const option of grid.children) {
          option.tabIndex=option===target?0:-1;
          option.setAttribute("aria-selected",String(option===target));
        }
        panel.querySelector(".ui-clock-value").textContent=timeSelection(state);
        panel.querySelector(".ui-clock-error").textContent="";
        return;
      }
      if(data.pickerClose!==undefined) return close(true);
      if(data.calendarClear!==undefined) return commit(state,"");
      if(data.calendarApply!==undefined) return applyTyped(state);
      if(data.calendarShift) {
        state.month=adjacentMonth(state.month,Number(data.calendarShift));
        renderCalendar(state);
        (panel.querySelector('[data-calendar-shift="'+data.calendarShift+'"]:enabled')??panel).focus({preventScroll:true});
      }
      const picked=data.calendarDay??(data.calendarToday!==undefined?currentDay():"");
      if(picked&&source.type==="date") return commit(state,picked);
      if(picked) {
        state.day=picked;
        state.month=monthOf(picked);
        renderCalendar(state);
        place(state);
        panel.querySelector('[data-clock-option][tabindex="0"]').focus();
        return;
      }
      place(state);
    });
    panel.addEventListener("keydown",event=>{
      if(event.key==="Escape") {
        event.preventDefault();
        event.stopPropagation();
        return close(true);
      }
      if(event.key==="Enter"&&event.target.matches("input")) {
        event.preventDefault();
        return applyTyped(state);
      }
      if(event.key==="Tab"&&select) return close(true);
      const clockOption=event.target.closest("[data-clock-option]");
      const clockOffset=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4})[event.key];
      if(clockOption&&(clockOffset||event.key==="Home"||event.key==="End")) {
        event.preventDefault();
        const choices=clockOption.parentElement.children;
        const index=event.key==="Home"?0:event.key==="End"?choices.length-1:
          Math.min(choices.length-1,Math.max(0,Number(clockOption.dataset.clockOption)+clockOffset));
        clockOption.tabIndex=-1;
        choices[index].tabIndex=0;
        choices[index].focus();
        return;
      }
      const offset=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7})[event.key];
      if(event.target.dataset.calendarDay&&offset) {
        event.preventDefault();
        const target=addDays(event.target.dataset.calendarDay,offset);
        if(!supportedDate(source,target)) return;
        const month=monthOf(target);
        if(month!==state.month) {
          state.month=month;
          renderCalendar(state);
          place(state);
        }
        panel.querySelector('[data-calendar-day="'+target+'"]')?.focus({preventScroll:true});
        return;
      }
      if(!select||!["ArrowDown","ArrowUp","Home","End"].includes(event.key)) return;
      event.preventDefault();
      const items=[...panel.querySelectorAll('[role="option"]:enabled:not([hidden])')];
      const at=items.indexOf(document.activeElement);
      const index=event.key==="Home"?0:event.key==="End"?items.length-1:
        Math.min(items.length-1,Math.max(0,at+(event.key==="ArrowDown"?1:-1)));
      items[index]?.focus();
    });
  }

  const observer=new MutationObserver(records=>{
    const pending=new Set();
    const scan=node=>{
      if(node.nodeType!==1) return;
      if(node.matches(fields)) pending.add(node);
      node.querySelectorAll(fields).forEach(field=>pending.add(field));
    };
    for(const record of records) {
      if(record.type==="attributes") {
        const source=record.target.matches("option,optgroup")?record.target.closest("select"):record.target;
        if(source?.matches(fields)) pending.add(source);
      } else {
        if(record.target.matches?.("select,optgroup")) pending.add(record.target.closest("select"));
        record.addedNodes.forEach(scan);
      }
    }
    if(active&&!active.button.isConnected) close();
    for(const field of pending) if(field?.isConnected) enhance(field);
  });
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,
    attributeFilter:["disabled","hidden","required","value","selected","label"]});
  document.querySelectorAll(fields).forEach(enhance);
  document.addEventListener("click",event=>{
    const target=event.target;
    // An associated label otherwise forwards clicks to the hidden native picker.
    // Keep labels functional while giving mouse and keyboard users the same visible control.
    const source=target.closest?.("label")?.control;
    const direct=controls.get(target);
    if(direct) {event.preventDefault();return;}
    const control=controls.get(source);
    if(!control||target.closest?.("button,input,select,textarea,a")||control.button.disabled) return;
    event.preventDefault();
    control.button.click();
  },true);
  document.addEventListener("change",event=>{
    const control=controls.get(event.target);
    if(control) sync(control);
  },true);
  document.addEventListener("invalid",event=>{
    const control=controls.get(event.target);
    if(!control) return;
    event.preventDefault();
    toast(control.source.validationMessage);
    control.button.focus();
  },true);
  document.addEventListener("focusin",event=>{
    const control=controls.get(event.target);
    if(control) control.button.focus({preventScroll:true});
    else if(active&&!active.wrapper.contains(event.target)&&!active.panel.contains(event.target)) close();
  });
  document.addEventListener("pointerdown",event=>{
    if(active&&!active.wrapper.contains(event.target)&&!active.panel.contains(event.target)) close();
  },true);
  const reposition=()=>{if(active) place(active);};
  window.addEventListener("resize",reposition);
  window.visualViewport?.addEventListener("resize",reposition);
  window.visualViewport?.addEventListener("scroll",reposition);
  document.addEventListener("scroll",event=>{
    if(active&&!active.panel.contains(event.target)) place(active);
  },{capture:true,passive:true});
}
if(typeof MutationObserver!=="undefined"&&document.body) setupSharedControls();

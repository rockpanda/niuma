const rules=new Set(['none','daily','weekdays','weekly','monthly']);
const slots=new Set(['start','due','at','5','10','30','60','1440','10080']);
const dayMs=86400000;
const dateMs=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&value>='1900-01-01'?Date.parse(value+'T00:00:00Z'):NaN;
const fromMs=value=>Number.isFinite(value)&&value>=Date.UTC(1900,0,1)&&value<=Date.UTC(9999,11,31)?new Date(value).toISOString().slice(0,10):'';
export const validMoment=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)&&fromMs(dateMs(value.slice(0,10)))===value.slice(0,10);
const validId=id=>typeof id==='string'&&id.length<=240&&Boolean(id.trim())&&!id.includes('\0');
export function taskSchedule(meta) {
  const repeat=rules.has(meta.repeat)?meta.repeat:'none';
  const repeatAnchor=Number.isInteger(meta.repeatAnchor)&&meta.repeatAnchor>=1&&meta.repeatAnchor<=31?meta.repeatAnchor:null;
  const records=Array.isArray(meta.reminders)?meta.reminders:slots.has(meta.reminder)&&meta.reminder!=='at'?[{id:'legacy',kind:meta.reminder}]:[];
  const seen=new Set();
  const reminders=records.filter(r=>{
    if(!r||!validId(r.id)||seen.has(r.id)||!slots.has(r.kind)||(r.kind==='at'&&!validMoment(r.at)))return false;
    seen.add(r.id);
    return true;
  }).slice(0,5).map(r=>({id:r.id,kind:r.kind,at:r.kind==='at'?r.at:''}));
  return {repeat,repeatAnchor,reminders};
}
export function editSchedule(input,task,previous,meta,invalid) {
  const prior=taskSchedule(meta);
  if(input.repeat!==undefined&&!rules.has(input.repeat))throw invalid('无效的任务重复规则');
  const repeat=input.repeat??prior.repeat;
  if(repeat!=='none'&&!task.dueDate&&(input.repeat!==undefined||previous?.dueDate!==task.dueDate))throw invalid('设置重复前，请先填写截止日期');
  if(input.repeat!==undefined||previous?.dueDate!==task.dueDate&&repeat==='monthly') {
    meta.repeat=repeat;
    const preferred=previous?.dueDate===task.dueDate?prior.repeatAnchor:null;
    meta.repeatAnchor=repeat==='monthly'?(preferred??Number(task.dueDate?.slice(-2))):null;
  }
  if(input.reminders!==undefined) {
    if(!Array.isArray(input.reminders)||input.reminders.length>5)throw invalid('每个任务最多设置 5 条提醒');
    const ids=new Set(),times=new Set();
    meta.reminders=input.reminders.flatMap(r=>{
      if(!r||!validId(r.id)||ids.has(r.id)||!slots.has(r.kind)||r.kind==='at'&&!validMoment(r.at))throw invalid('无效的任务提醒');
      ids.add(r.id);
      const at=r.kind==='at'?r.at:'', key=r.kind+'|'+at;
      if(times.has(key))return [];
      times.add(key);
      return [{id:r.id,kind:r.kind,at}];
    });
  }
  if(input.reminders!==undefined||previous?.dueDate!==task.dueDate||previous?.startDate!==task.startDate) {
    for(const r of taskSchedule(meta).reminders) {
      if(r.kind==='start'&&!task.startDate)throw invalid('使用开始时提醒前，请先设置开始日期');
      if(!['at','start'].includes(r.kind)&&!task.dueDate)throw invalid('使用截止提醒前，请先设置截止日期');
    }
  }
  return meta;
}
export function nextTaskSchedule(task,completedDate) {
  if(task.repeat==='none'||!task.dueDate)return null;
  const due=dateMs(task.dueDate), done=dateMs(completedDate);
  if(!Number.isFinite(due)||!Number.isFinite(done))return null;
  let next;
  if(task.repeat==='daily')next=Math.max(due,done)+dayMs;
  else if(task.repeat==='weekly')next=due+Math.max(1,Math.floor((done-due)/(dayMs*7))+1)*dayMs*7;
  else if(task.repeat==='weekdays') {
    next=Math.max(due,done)+dayMs;
    while([0,6].includes(new Date(next).getUTCDay()))next+=dayMs;
  } else {
    const a=new Date(due),b=new Date(done),anchor=task.repeatAnchor??a.getUTCDate();
    let month=Math.max(a.getUTCFullYear()*12+a.getUTCMonth()+1,b.getUTCFullYear()*12+b.getUTCMonth());
    const monthAt=m=>{
      const y=Math.floor(m/12),n=m%12;
      return Date.UTC(y,n,Math.min(anchor,new Date(Date.UTC(y,n+1,0)).getUTCDate()));
    };
    next=monthAt(month);
    if(next<=done)next=monthAt(month+1);
  }
  const dueDate=fromMs(next);
  if(!dueDate)return null;
  const shift=value=>{
    if(!validMoment(value))return '';
    const day=fromMs(dateMs(value.slice(0,10))+next-due);
    return day?day+value.slice(10):'';
  };
  const startDate=task.startDate?fromMs(dateMs(task.startDate)+next-due)||null:null;
  return {dueDate,dueTime:task.dueTime,startDate,startTime:startDate?task.startTime:null,repeat:task.repeat,
    reminders:task.reminders.map(r=>r.kind==='at'?{...r,at:shift(r.at)}:r).filter(r=>r.kind!=='at'||r.at),
    steps:task.steps.map(s=>{const alert=shift(s.alert);const {alert:old,...step}=s;return {...step,done:false,...(alert?{alert}:{})};})};
}

// Reminder instants are always interpreted in Beijing time; no sender runs here.
export function scheduledTaskAlerts(task) {
  if(!['todo','doing','waiting'].includes(task.status)||task.deletedAt!=null)return [];
  const instant=value=>validMoment(value)?Date.parse(value+':00+08:00'):NaN;
  const end=instant(task.dueDate+'T'+(task.dueTime||'09:00'));
  const start=instant(task.startDate+'T'+(task.startTime||'09:00'));
  const entry=(kind,id,title,at)=>({id:kind+':'+encodeURIComponent(task.id)+':'+encodeURIComponent(id)+':'+at,
    kind,taskId:task.id,number:task.number,title,at});
  return [...(task.snoozeUntil?[entry('task','snooze',task.title,instant(task.snoozeUntil))]:[]),
    ...task.reminders.map(r=>entry('task',r.id,task.title,r.kind==='at'?instant(r.at):
    r.kind==='start'?start:r.kind==='due'?end:end-Number(r.kind)*60000)),
    ...task.steps.filter(s=>!s.done&&s.alert).map(s=>entry('step',s.id,s.title,instant(s.alert)))].filter(row=>Number.isFinite(row.at));
}

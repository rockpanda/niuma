import intakeRules from './dist/intake-rules.js';

const emptyContext={revision:0,lists:[],projects:[]};
const hour=3600000;
const chinaDay=time=>new Date(time+8*hour).toISOString().slice(0,10);
const ownTaskId=/^(?:hearing|im)-[a-f0-9-]{36}$/i;
const clean=value=>value.replace(/[\r\n\p{Cc}]/gu,' ').trim();

// Append-only registry: removed tasks keep their numbers and no client can pick a number.
export function ensureTaskNumbers(store,ids) {
  const previous=store.read().taskNumberRegistry??{last:0,entries:{}};
  const pending=[...new Set(ids)].filter(id=>!Object.hasOwn(previous.entries,id));
  const current=pending.length?store.write(state=>{
    const {last,entries}=state.taskNumberRegistry??{last:0,entries:{}};
    const next=new Map(Object.entries(entries));
    pending.forEach((id,i)=>next.set(id,last+i+1));
    state.taskNumberRegistry={last:last+pending.length,entries:Object.fromEntries(next)};
    return state.taskNumberRegistry;
  }):previous;
  return Object.fromEntries(ids.map(id=>[id,current.entries[id]]));
}

export function saveIntakeContext(store,{device,lists,projects}) {
  const invalid=()=>{throw Object.assign(Error('项目和清单同步格式无效'),{status:400});};
  if(typeof device!=='string'||!/^[a-z0-9-]{16,100}$/i.test(device)||
    !Array.isArray(lists)||!Array.isArray(projects)||lists.length>2000||projects.length>2000) invalid();
  const state=store.read();
  const previous=state.intakeContext;
  const receiver=state.imDevice??state.wechatReminder?.device??previous?.device;
  if(receiver&&receiver!==device) return {active:false};
  const parse=(rows,withProjectFields)=>{
    const ids=new Set();
    return rows.map(row=>{
      if(!row||typeof row.id!=='string'||!row.id||row.id.length>240||ids.has(row.id)||
        typeof row.name!=='string'||!clean(row.name)||row.name.length>240) invalid();
      ids.add(row.id);
      const item={id:row.id,name:clean(row.name)};
      if(!withProjectFields) return item;
      if(!['planned','active'].includes(row.status)||typeof row.aliases!=='string'||row.aliases.length>180) invalid();
      return {...item,status:row.status,aliases:row.aliases};
    });
  };
  const catalog={device,lists:parse(lists,false),projects:parse(projects,true)};
  if(JSON.stringify(catalog)!==JSON.stringify(previous&&{device:previous.device,lists:previous.lists,projects:previous.projects})) {
    store.write(next=>{next.intakeContext={...catalog,revision:(previous?.revision??0)+1};});
  }
  return {active:true};
}

export function captureBackgroundTasks(state) {
  const {lists,projects,revision}=state.intakeContext??emptyContext;
  const removed=new Set((state.hearingRecords??[]).filter(record=>record.deletedAt).map(record=>record.id));
  const tasks=[
    ...(state.hearing??[]).filter(row=>row.status==='pending'&&!removed.has(row.recordId)).map(row=>({row,hearing:true})),
    ...(state.imIntake??[]).filter(row=>row.status==='ready'&&row.draft?.title).map(row=>({row,hearing:false}))
  ].filter(({row})=>row.intakeTask?.revision!==revision);
  if(!tasks.length) return false;
  const index=intakeRules.projectAssignmentIndex(projects);
  for(const {row,hearing} of tasks) {
    const assignment=hearing?intakeRules.hearingAssignment(row,lists,index):intakeRules.imAssignment(row,lists,index);
    const title=hearing?row.title:row.draft.title;
    const projectName=projects.find(project=>project.id===assignment.projectId)?.name??'';
    const personal=intakeRules.isPrivateWorkspaceTask({title,...assignment},lists);
    row.intakeTask={id:(hearing?'hearing-':'im-')+row.id,title,created:row.created,
      date:hearing?row.dueDate??'':row.draft.date??'',time:hearing?'':row.draft.time??'',
      remindAt:hearing?'':row.draft.remindAt??'',completed:hearing?'':row.draft.completedDate??'',
      ...assignment,projectName,personal,revision};
  }
  return true;
}

function intakeTasks(state) {
  const removed=new Set((state.hearingRecords??[]).filter(record=>record.deletedAt).map(record=>record.id));
  return [
    ...(state.hearing??[]).filter(row=>['pending','imported'].includes(row.status)&&!removed.has(row.recordId)),
    ...(state.imIntake??[]).filter(row=>['ready','imported'].includes(row.status))
  ].flatMap(row=>row.intakeTask&&ownTaskId.test(row.intakeTask.id)?[row.intakeTask]:[]);
}

export function backgroundReminderRows(state,snapshot,date) {
  const known=new Set([...(snapshot.taskIds??[]),...snapshot.rows.map(row=>row.id)]);
  return intakeTasks(state).filter(task=>!known.has(task.id)).map(task=>{
    const created=Date.parse(task.created);
    const start=Number.isFinite(created)?chinaDay(created):'';
    return {id:task.id,title:task.title,date:task.date,start,completed:task.completed??'',time:task.time,done:Boolean(task.completed),
      work:!task.personal&&Boolean(task.list||task.projectId),touched:start===date};
  });
}

export function reportWithBackgroundTasks(state,snapshot,report,type,end) {
  const start=type==='week'?chinaDay(Date.parse(end+'T00:00:00+08:00')-6*24*hour):end;
  const ids=new Set(report?.taskIds??snapshot?.rows.map(row=>row.id));
  const tasks=intakeTasks(state).filter(task=>{
    const created=Date.parse(task.created);
    const day=Number.isFinite(created)?chinaDay(created):'';
    return !task.personal&&!ids.has(task.id)&&(task.completed?task.completed>=start&&task.completed<=end:
      Boolean(day)&&day<=end&&(day>=start||task.date>=start&&task.date<=end));
  });
  if(!tasks.length||report?.tooLong) return report;
  const additions=tasks.map(task=>
    '- '+clean(task.title)+'（'+(task.completed?'已完成 · 完成于 '+task.completed:'待处理')+(task.projectName?' · '+clean(task.projectName):'')+
    (task.date&&!task.completed?' · 截止 '+task.date+(task.time?' '+task.time:''):'')+'）');
  const added='## 新收工作待办\n'+additions.join('\n');
  const projectNames=[...new Set([...(report?.projectNames??[]),...tasks.map(task=>task.projectName).filter(name=>name&&name.length<=100)])].slice(0,200);
  const text=report?.text?.trim();
  const source=[report?.source,added].filter(Boolean).join('\n\n');
  const taskRefs=type==='day'?intakeRules.reportTaskRefs([...(report?.taskRefs??[]),...tasks]).slice(0,500):[];
  return {end,text:text||added,source:text?source:'',projectNames,...(taskRefs.length?{taskRefs}:{}),tooLong:!text&&added.length>20000||Boolean(text&&source.length>80000)};
}

import { randomUUID } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';
import { editSchedule, nextTaskSchedule, taskSchedule, validMoment } from './task-schedule.mjs';
import { checklistMetadata, taskChecklist } from './task-checklist.mjs';

const open = new Set(['todo', 'doing', 'waiting']);
const kinds = new Set(['web', 'weixin', 'dingtalk', 'feishu', 'hearing', 'harness', 'mcp', 'legacy']);
const fields = Object.freeze({ title:'title', notes:'notes', status:'status', listId:'list_id', projectId:'project_id',
  priority:'priority', startDate:'start_date', startTime:'start_time', dueDate:'due_date', dueTime:'due_time',
  completedDate:'completed_date', closedAt:'closed_at', deletedAt:'deleted_at', createdAt:'created_at',
  updatedAt:'updated_at', revision:'revision' });
const writable = Object.keys(fields).slice(0,10);
const select = 'SELECT t.id,n.number,' + Object.entries(fields).map(([js,sql])=>'t.'+sql+' AS '+js).join(',') +
  `,t.legacy_json AS checklistSource,
  CASE WHEN substr(t.title,1,1) IN ('{','[') THEN EXISTS(
    SELECT 1 FROM task_sources s WHERE s.task_id=t.id AND s.source_kind='hearing'
  ) END AS hearingRichText FROM tasks t JOIN task_numbers n ON n.task_id=t.id`;

// Decode only the hearing provider's rich-text runs. Keep ordinary JSON and user text intact.
export function hearingTaskTitle(title) {
  if(typeof title!=='string'||!['{','['].includes(title.trimStart()[0]))return title;
  let parsed;
  try{parsed=JSON.parse(title);}catch{return title;}
  const runs=Array.isArray(parsed)?parsed:[parsed];
  if(!runs.every(run=>run&&Array.isArray(run.mark)&&typeof run.value==='string'&&Object.keys(run).length===2))return title;
  return runs.map(run=>run.value).join('').trim()||title;
}
const makeError = (code,status,message) => Object.assign(new Error(message),{code,status});
const invalid = m => makeError('INVALID_INPUT',400,m);
const conflict = m => makeError('CONFLICT',409,m);
const missing = () => makeError('NOT_FOUND',404,'Task not found');
function text(value, label, max, required=false) {
  if (typeof value !== 'string' || value.length>max || value.includes('\0') || (required&&!value.trim())) throw invalid('Invalid '+label);
  return required?value.trim():value;
}
function object(value,label) {
  if (!value || typeof value!=='object'||Array.isArray(value)) throw invalid('Invalid '+label);
  return value;
}
function date(value,label) {
  if (value==null || value==='') return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid('Invalid '+label);
  const ms=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value) throw invalid('Invalid '+label);
  return value;
}
function time(value,label) {
  if(value==null||value==='') return null;
  if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw invalid('Invalid '+label);
  return value;
}
const optionalId=(value,label)=>value==null||value===''?null:text(value,label,240,true);
const dayInBeijing=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
const asObject=row=>row?{...row}:null;
function asTask(row) {
  if (!row) return null;
  const {checklistSource, hearingRichText, ...task} = row;
  if(hearingRichText)task.title=hearingTaskTitle(task.title);
  const metadata=checklistMetadata(checklistSource);
  return {...task, ...taskSchedule(metadata),
    ...(metadata.starred===true?{starred:true}:{}),
    ...(validMoment(metadata.snoozeUntil)?{snoozeUntil:metadata.snoozeUntil}:{}), milestone:metadata.milestone===true,tags:typeof metadata.tags==="string"?metadata.tags:"",steps:taskChecklist(metadata)};
}

// Scoped to the open SQLite handle. Enqueue in the same transaction as creation.
const creationHandlers=new WeakMap();
export function onTaskCreated(db,handler){
  creationHandlers.set(db,handler);
  return ()=>{if(creationHandlers.get(db)===handler)creationHandlers.delete(db);};
}

export function createTaskService(db,{clock=Date.now,id=randomUUID}={}) {
  const byId=db.prepare(select+' WHERE t.id=?');
  const byNumber=db.prepare(select+' WHERE n.number=?');
  const sourceRead=db.prepare('SELECT task_id FROM task_sources WHERE source_kind=? AND source_scope=? AND source_id=? AND item_key=?');
  const sourceWrite=db.prepare('INSERT INTO task_sources(source_kind,source_scope,source_id,item_key,task_id) VALUES(?,?,?,?,?)');
  const activityWrite=db.prepare('INSERT INTO task_activities(id,task_id,kind,actor,detail,occurred_at,recorded_at) VALUES(?,?,?,?,?,?,?)');
  const listRead=db.prepare('SELECT deleted_at,archived_at FROM lists WHERE id=?');
  const projectRead=db.prepare('SELECT deleted_at FROM projects WHERE id=?');
  const reserve=db.prepare('INSERT INTO task_numbers(task_id,number) VALUES(?,?)');
  const numberForId=db.prepare('SELECT number FROM task_numbers WHERE task_id=?');
  const sequence=db.prepare('SELECT high_water FROM task_number_sequence WHERE id=1');
  const insertColumns=['id',...Object.values(fields)];
  const insert=db.prepare('INSERT INTO tasks('+insertColumns.join(',')+') VALUES('+insertColumns.map(()=>'?').join(',')+')');
  const save=db.prepare('UPDATE tasks SET '+Object.values(fields).map(c=>c+'=?').join(',')+' WHERE id=? AND revision=?');
  const readMetadata=db.prepare('SELECT legacy_json FROM tasks WHERE id=?');
  const saveMetadata=db.prepare('UPDATE tasks SET legacy_json=? WHERE id=?');
  const activitiesRead=db.prepare('SELECT id,kind,actor,detail,occurred_at AS occurredAt,recorded_at AS recordedAt FROM task_activities WHERE task_id=? ORDER BY recorded_at,rowid');
  const get=taskId=>asTask(byId.get(text(taskId,'task id',240,true)));
  function getByNumber(value) {
    if(typeof value==='string'&&/^#?[1-9]\d*$/.test(value)) value=Number(value.replace(/^#/,''));
    if(!Number.isSafeInteger(value)||value<=0) throw invalid('Invalid task number');
    return asTask(byNumber.get(value));
  }
  function list(options={}) {
    const {includeClosed=false,includeDeleted=false,projectId,listId}=object(options,'list options');
    if(typeof includeClosed!=='boolean'||typeof includeDeleted!=='boolean') throw invalid('Invalid list filter');
    const predicates=[],bindings=[];
    if(!includeClosed) predicates.push("t.status<>'closed'");
    if(!includeDeleted) predicates.push('t.deleted_at IS NULL');
    for(const [key,value] of [['project_id',projectId],['list_id',listId]]) if(value!==undefined) {
      const ref=optionalId(value,key);
      if(ref===null) predicates.push('t.'+key+' IS NULL');
      else {predicates.push('t.'+key+'=?');bindings.push(ref);}
    }
    return db.prepare(select+(predicates.length?' WHERE '+predicates.join(' AND '):'')+' ORDER BY n.number').all(...bindings).map(asTask);
  }
  function currentTime() {
    const now=clock();
    if(!Number.isSafeInteger(now)||now<0||now>8640000000000000-8*3600000) throw invalid('Invalid current time');
    return now;
  }
  const newId=()=>text(id(),'generated id',240,true);
  function scopes(input) {
    if (input==null) return null;
    object(input,'source');
    if(!kinds.has(input.kind)) throw invalid('Invalid source kind');
    return [input.kind,text(input.scope,'source scope',240,true),text(input.id,'source id',240,true),text(input.itemKey,'source item key',240,true)];
  }
  function taskFields(value,previous={}) {
    const result={...previous};
    for(const key of writable) if(Object.hasOwn(value,key)) result[key]=value[key];
    result.title=text(result.title,'title',240,true);
    result.notes=text(result.notes??'','notes',40000);
    result.priority=text(result.priority??'','priority',40);
    result.listId=optionalId(result.listId,'list id');
    result.projectId=optionalId(result.projectId,'project id');
    for(const prefix of ['start','due']) {
      const d=prefix+'Date', h=prefix+'Time';
      result[d]=date(result[d],d); result[h]=time(result[h],h);
      if(result[h]&&!result[d]) throw invalid('Time requires date');
    }
    if(result.startDate&&result.dueDate&&(result.startDate>result.dueDate||
        result.startDate===result.dueDate&&result.startTime&&result.dueTime&&result.startTime>=result.dueTime)) throw invalid('Invalid task date range');
    return result;
  }
  function verifyRefs(value,previous={}) {
    for(const [key,stmt] of [['listId',listRead],['projectId',projectRead]]) if(value[key]&&value[key]!==previous[key]) {
      const row=stmt.get(value[key]);
      if(!row||row.deleted_at!=null||row.archived_at!=null) throw invalid('Unavailable '+key);
    }
  }
  function event(taskId,kind,options,now,detail='') {
    const actor=text(options.actor??'','actor',240);
    const when=date(options.occurredOn,'occurredOn');
    activityWrite.run(newId(),taskId,kind,actor,detail,when?Date.parse(when+'T00:00:00+08:00'):now,now);
  }
  function editorMetadata(input,metadata) {
    if(input.tags!==undefined) metadata.tags=text(input.tags,'tags',100);
    if(input.steps!==undefined) {
      if(!Array.isArray(input.steps)||input.steps.length>100) throw invalid('Invalid checklist');
      const used=new Set();
      metadata.checklist=input.steps.map(step=>{
        object(step,'checklist item');
        const id=text(step.id,'checklist id',240,true);
        if(used.has(id)||typeof step.done!=='boolean') throw invalid('Invalid checklist item');
        used.add(id);
        if(step.alert!=null&&step.alert!==''&&!validMoment(step.alert))throw invalid('无效的子任务提醒时间');
        return {id,title:text(step.title,'checklist title',120,true),done:step.done,...(step.alert?{alert:step.alert}:{})};
      });
    }
    return metadata;
  }
  function create(input) {
    object(input,'task');
    if(input.milestone!==undefined&&typeof input.milestone!=='boolean') throw invalid('Invalid milestone flag');
    const src=scopes(input.source);
    return inTransaction(db,()=>{
      if(src) {
        const existing=sourceRead.get(...src);
        if(existing) return get(existing.task_id);
      }
      const now=currentTime();
      const task=taskFields(input);
      task.status??='todo';
      if(!open.has(task.status)&&task.status!=='done') throw invalid('Invalid initial task status');
      task.completedDate=date(input.completedDate,'completedDate');
      if((task.status==='done')!==Boolean(task.completedDate)) throw invalid('Completed task requires a completed date');
      verifyRefs(task);
      task.id=input.id===undefined?newId():text(input.id,'task id',240,true);
      if(numberForId.get(task.id)) throw conflict('Task ID already allocated');
      task.createdAt=task.updatedAt=now; task.revision=1;
      task.closedAt=task.deletedAt=null;
      const high=sequence.get().high_water;
      if(!Number.isSafeInteger(high)||high>=Number.MAX_SAFE_INTEGER) throw conflict('No available task number');
      reserve.run(task.id,high+1);
      insert.run(...insertColumns.map((_,i)=>i===0?task.id:task[Object.keys(fields)[i-1]]));
      const metadata=editSchedule(input,task,null,editorMetadata(input,{}),invalid);
      if(input.milestone===true)metadata.milestone=true;
      if(input.manualProjectChoice===true&&task.projectId===null)metadata.projectAssignmentManual=true;
      if(Object.keys(metadata).length)saveMetadata.run(JSON.stringify(metadata),task.id);
      if(src) sourceWrite.run(...src,task.id);
      event(task.id,'created',task.status==='done'?{...input,occurredOn:task.completedDate}:input,now);
      const saved=get(task.id);
      creationHandlers.get(db)?.(saved);
      return saved;
    });
  }
  function mutate(taskId,options,apply) {
    object(options,'operation options');
    if(!Number.isSafeInteger(options.expectedRevision)||options.expectedRevision<1) throw invalid('Expected revision is required');
    return inTransaction(db,()=>{
      const task=get(taskId);
      if(!task) throw missing();
      if(task.revision!==options.expectedRevision) throw conflict('Task revision changed');
      const now=Math.max(currentTime(),task.updatedAt);
      const {next,kind,detail,metadata}=apply(task,now);
      if(!next) return task;
      const updated={...next,updatedAt:now,revision:task.revision+1};
      if(save.run(...Object.keys(fields).map(key=>updated[key]),task.id,task.revision).changes!==1) throw conflict('Task revision changed');
      if(task.snoozeUntil && !open.has(updated.status)) {
        const cleaned=metadata??checklistMetadata(readMetadata.get(task.id)?.legacy_json);
        delete cleaned.snoozeUntil;
        saveMetadata.run(JSON.stringify(cleaned),task.id);
      } else if(metadata) saveMetadata.run(JSON.stringify(metadata),task.id);
      event(task.id,kind,options,now,detail);
      if(kind==='complete'&&task.status!=='done') repeatOnce(task,next.completedDate);
      return get(task.id);
    });
  }
  function repeatOnce(task,completedDate) {
    const metadata=checklistMetadata(readMetadata.get(task.id)?.legacy_json);
    const source={kind:'legacy',scope:'task-recurrence',id:task.id,itemKey:'next'};
    if((typeof metadata.nextId==='string'&&numberForId.get(metadata.nextId))||sourceRead.get(...scopes(source)))return;
    const schedule=nextTaskSchedule(task,completedDate);
    if(!schedule)return;
    const list=task.listId?listRead.get(task.listId):null;
    const project=task.projectId?projectRead.get(task.projectId):null;
    const next=create({...schedule,title:task.title,notes:task.notes,tags:task.tags,priority:task.priority,milestone:task.milestone,
      listId:list&&list.deleted_at==null&&list.archived_at==null?task.listId:null,
      projectId:project&&project.deleted_at==null?task.projectId:null,source,actor:'repeat'});
    if(schedule.repeat==='monthly'&&task.repeatAnchor) {
      const nextMeta=checklistMetadata(readMetadata.get(next.id)?.legacy_json);
      nextMeta.repeatAnchor=task.repeatAnchor;
      saveMetadata.run(JSON.stringify(nextMeta),next.id);
    }
  }
  function update(taskId,patch,options={}) {
    object(patch,'task patch');
    if(Object.keys(patch).some(k=>!writable.includes(k)&&!['milestone','tags','steps','repeat','reminders'].includes(k))) throw invalid('Unsupported task field');
    if(patch.milestone!==undefined&&typeof patch.milestone!=='boolean') throw invalid('Invalid milestone flag');
    return mutate(taskId,options,task=>{
      if(task.deletedAt!==null||!open.has(task.status)) throw conflict('Task is not open');
      const next=taskFields(patch,task);
      if(!open.has(next.status)) throw invalid('Use a transition to complete or close');
      verifyRefs(next,task);
      const changed=writable.filter(k=>task[k]!==next[k]);
      const milestoneChange=patch.milestone!==undefined&&patch.milestone!==task.milestone;
      const manualUnassign=task.projectId!==null&&next.projectId===null&&options.actor!=='board-rule';
      const editorChange=patch.tags!==undefined||patch.steps!==undefined;
      const scheduleChange=patch.repeat!==undefined||patch.reminders!==undefined||['startDate','dueDate'].some(k=>task[k]!==next[k]);
      if(milestoneChange||manualUnassign||editorChange||scheduleChange){
        const metadata=editSchedule(patch,next,task,editorMetadata(patch,checklistMetadata(readMetadata.get(task.id)?.legacy_json)),invalid);
        const schedule=taskSchedule(metadata);
        if(schedule.repeat!==task.repeat||schedule.repeatAnchor!==task.repeatAnchor)changed.push('repeat');
        if(JSON.stringify(schedule.reminders)!==JSON.stringify(task.reminders))changed.push('reminders');
        if(milestoneChange){metadata.milestone=patch.milestone;changed.push('milestone');}
        if(manualUnassign)metadata.projectAssignmentManual=true;
        if(patch.tags!==undefined&&patch.tags!==task.tags)changed.push('tags');
        if(patch.steps!==undefined&&JSON.stringify(metadata.checklist)!==JSON.stringify(task.steps))changed.push('steps');
        if(!changed.length&&!manualUnassign) return {};
        return {next,kind:'updated',detail:changed.join(','),metadata};
      }
      return changed.length?{next,kind:'updated',detail:changed.join(',')}:{};
    });
  }
  // All revisions are checked under the same write transaction, including recurring completions.
  function batch(items) {
    if(!Array.isArray(items)||!items.length||items.length>500)throw invalid('每次请选择 1 至 500 项任务');
    return inTransaction(db,()=>{
      const seen=new Set();
      for(const item of items){
        const {id,expectedRevision,action,patch}=object(item,'batch item');
        if(seen.has(id))throw invalid('请勿重复选择任务');
        seen.add(id);
        const options={expectedRevision,actor:'web'};
        const current=get(id);
        if(!current||current.deletedAt!==null||!open.has(current.status))throw conflict('任务状态已变更，请刷新');
        if(action!==undefined&&action!=='complete')throw invalid('无效的批量操作');
        if(action==='complete'){
          if(patch!==undefined)throw invalid('完成任务不能同时修改字段');
          transition(id,'complete',options);
          continue;
        }
        const keys=Object.keys(object(patch,'batch patch'));
        if(keys.length!==1)throw invalid('请选择一项操作');
        const key=keys[0],value=patch[key];
        if(['starred','snoozeUntil'].includes(key)){
          mutate(id,options,(task,now)=>{
            if(key==='starred'&&typeof value!=='boolean')throw invalid('无效的星标状态');
            if(key==='snoozeUntil'&&value!==null&&(!validMoment(value)||Date.parse(value+':00+08:00')<=now))
              throw invalid('请选择未来的提醒时间');
            if((task[key]??(key==='starred'?false:null))===value)return {};
            const metadata=checklistMetadata(readMetadata.get(id)?.legacy_json);
            if(value)metadata[key]=value;
            else delete metadata[key];
            return {next:task,metadata,kind:'updated',detail:key};
          });
        }else{
          if(!['tags','projectId','listId','priority','dueDate','status'].includes(key))throw invalid('不支持该批量操作');
          if(key==='priority'&&!['high','medium','low','none'].includes(value))throw invalid('无效的优先级');
          update(id,patch,options);
        }
      }
      return {count:items.length};
    });
  }
  function transition(taskId,action,options={}) {
    if(!['complete','close','reopen','delete','restore'].includes(action)) throw invalid('Invalid transition');
    return mutate(taskId,options,(current,now)=>{
      const detail=text(options.result??'','result',40000);
      const task={...current};
      if(action==='restore') {
        if(task.deletedAt===null) return {};
        task.deletedAt=null;
      } else {
        if(task.deletedAt!==null) {
          if(action==='delete') return {};
          throw conflict('Task is deleted');
        }
        if(action==='delete') task.deletedAt=now;
        if(action==='close') {
          if(task.status==='closed'&&!detail) return {};
          if(task.status==='done') throw conflict('Reopen a completed task before closing it');
          task.closedAt??=now; task.completedDate=null; task.status='closed';
        }
        if(action==='complete') {
          if(task.status==='done'&&!detail&&options.occurredOn===undefined) return {};
          task.completedDate=date(options.occurredOn,'occurredOn')??task.completedDate??dayInBeijing(now);
          task.closedAt=null; task.status='done';
        }
        if(action==='reopen') {
          if(open.has(task.status)) return {};
          task.closedAt=task.completedDate=null; task.status='todo';
        }
      }
      return {next:task,kind:action,detail};
    });
  }
  function moveBoardStage(taskId,target,options={}) {
    if(!open.has(target)&&target!=='done') throw invalid('Invalid board stage');
    return mutate(taskId,options,(task,now)=>{
      if(task.deletedAt!==null||task.status==='closed') throw conflict('Task is not on the board');
      if(task.status===target)return {};
      const next={...task,status:target,closedAt:null,completedDate:target==='done'?dayInBeijing(now):null};
      return {next,kind:target==='done'?'complete':task.status==='done'?'reopen':'updated',detail:'board:'+target};
    });
  }
  function recordProgress(taskId,progress,options={}) {
    const detail=text(progress,'progress',40000,true);
    return mutate(taskId,options,task=>{
      if(task.deletedAt!==null||!open.has(task.status)) throw conflict('Task is not open');
      return {next:{...task,status:task.status==='todo'&&options.advance!==false?'doing':task.status},kind:'progress',detail};
    });
  }
  function setStep(taskId,stepId,done,options={}) {
    text(stepId,'step id',240,true);
    if(typeof done!=='boolean') throw invalid('Invalid step completion');
    return mutate(taskId,options,task=>{
      if(task.deletedAt!==null||!open.has(task.status)) throw conflict('Task is not open');
      const step=task.steps.find(item=>item.id===stepId);
      if(!step) throw makeError('NOT_FOUND',404,'Checklist item not found');
      if(step.done===done) return {};
      const metadata=checklistMetadata(readMetadata.get(task.id)?.legacy_json);
      metadata.checklist=task.steps.map(item=>item.id===stepId?{...item,done}:item);
      return {next:task,kind:'checklist',detail:(done?'勾选：':'取消勾选：')+step.title,metadata};
    });
  }
  function recordAttachmentChange(taskId,{added,removed},options={}) {
    if(![added,removed].every(value=>Number.isSafeInteger(value)&&value>=0)||added+removed===0)throw invalid('Invalid attachment change');
    return mutate(taskId,options,task=>{
      if(task.deletedAt!==null||!open.has(task.status))throw conflict('Task is not open');
      return {next:task,kind:'attachments',detail:[added?'新增 '+added+' 个附件':'',removed?'移除 '+removed+' 个附件':''].filter(Boolean).join('，')};
    });
  }
  const activities=taskId=>activitiesRead.all(text(taskId,'task id',240,true)).map(asObject);
  return {create,get,getByNumber,list,update,batch,transition,moveBoardStage,recordProgress,setStep,recordAttachmentChange,activities};
}

import type { TaskAction, TaskInput, TaskStatus, TaskStep } from './types'

/** A command is only a typed transport envelope. The service owns identity,
 * task state, history, recurrence, assignment and revision conflict decisions. */
export type TaskRef = {id:string;revision:number}
export type BoardStatus = Exclude<TaskStatus,'closed'>
export type AttachmentEdit = {keep:string[];add:string[]}
export type TaskCommand = {path:string;body:object}
type OrganizerSource = {kind:'ideas'|'templates';id:string;expectedRevision:number}
type CreateSource =
  | {kind:'meeting';id:string}
  | {kind:'message';id:string;expectedRevision:string}
  | {kind:'organizer';source:OrganizerSource;requestKey:string}
  | {kind:'workspace';id?:string}

const envelope=(path:string,body:object):TaskCommand=>({path:'/api/'+path,body})
const refFields=(task:TaskRef)=>({id:task.id,expectedRevision:task.revision})
const files=(edit?:AttachmentEdit)=>edit?{attachments:edit}:{}

export const taskCommands = {
  create(draft:TaskInput,source:CreateSource={kind:'workspace'},edit?:AttachmentEdit):TaskCommand {
    if(source.kind==='message')return envelope('messages/convert',{id:source.id,expectedRevision:source.expectedRevision,draft,...files(edit)})
    if(source.kind==='meeting')return envelope('meetings/task',{id:source.id,draft,...files(edit)})
    if(source.kind==='organizer')return envelope('organizer/'+source.source.kind+'/task',{
      id:source.source.id,expectedRevision:source.source.expectedRevision,requestKey:source.requestKey,draft,...files(edit)})
    return envelope('tasks/create',{...draft,...(source.id?{id:source.id}:{}),...files(edit)})
  },
  update(task:TaskRef,patch:TaskInput,edit?:AttachmentEdit):TaskCommand {
    return envelope('tasks/update',{...refFields(task),patch,...files(edit)})
  },
  transition(task:TaskRef,action:TaskAction,result?:string):TaskCommand {
    return envelope('tasks/transition',{...refFields(task),action,...(result===undefined?{}:{result})})
  },
  progress(task:TaskRef,text:string):TaskCommand {
    return envelope('tasks/progress',{...refFields(task),text})
  },
  checklist(task:TaskRef,stepId:string,done:boolean):TaskCommand {
    return envelope('tasks/checklist',{...refFields(task),stepId,done})
  },
  boardCreate(draft:Pick<TaskInput,'title'|'status'|'projectId'|'listId'>):TaskCommand {
    return envelope('board/tasks',draft)
  },
  boardMove(task:TaskRef,status:BoardStatus):TaskCommand {
    return envelope('board/stage',{...refFields(task),status})
  }
}

/** Explicit compatibility boundary: undefined classification means automatic
 * assignment, null means a deliberate empty project/list. Never collapse them. */
export interface ClassicTaskDraft {
  id:string
  sqliteRevision?:number
  title:string
  notes?:string
  list?:string
  projectId?:string
  priority?:string
  startDate?:string
  startTime?:string
  date?:string
  time?:string
  stage?:string
  milestone?:boolean
  tags?:string
  steps?: (Omit<TaskStep,'id'>&{id?:string})[]
  repeat?:string
  reminders?: {id:string;kind:string;at:string}[]
  hearingRecordId?:string
  organizerSource?:OrganizerSource
}
type DraftOptions={automaticList?:boolean;automaticProject?:boolean;makeId:()=>string}

export function classicTaskRef(task:{id:string;sqliteRevision:number}):TaskRef {
  return {id:task.id,revision:task.sqliteRevision}
}

export function classicTaskInput(row:ClassicTaskDraft,options:DraftOptions):TaskInput {
  return {
    title:row.title,notes:row.notes??'',priority:row.priority??'none',
    ...(!options.automaticList?{listId:row.list||null}:{}),
    ...(!options.automaticProject?{projectId:row.projectId||null}:{}),
    startDate:row.startDate||null,startTime:row.startTime||null,dueDate:row.date||null,dueTime:row.time||null,
    status:row.stage==='doing'||row.stage==='waiting'?row.stage:'todo',
    milestone:Boolean(row.milestone),tags:row.tags??'',
    steps:(row.steps??[]).map(step=>({id:step.id||options.makeId(),title:step.title,done:Boolean(step.done),alert:step.alert??''})),
    repeat:row.repeat??'none',reminders:row.reminders??[]
  }
}

export function classicTaskSave(row:ClassicTaskDraft,draft:TaskInput,existing:boolean,edit?:AttachmentEdit):TaskCommand {
  if(existing) {
    if(!Number.isSafeInteger(row.sqliteRevision)||!row.sqliteRevision||row.sqliteRevision<1)throw Error('任务版本缺失，请重新打开详情')
    return taskCommands.update({id:row.id,revision:row.sqliteRevision},draft,edit)
  }
  if(row.hearingRecordId)return taskCommands.create(draft,{kind:'meeting',id:row.hearingRecordId},edit)
  if(row.organizerSource)return taskCommands.create(draft,{kind:'organizer',source:row.organizerSource,requestKey:row.id},edit)
  return taskCommands.create(draft,{kind:'workspace',id:row.id},edit)
}

import type { ProofEdit, CatalogKind, ReportKind, Task, TaskAction, TaskInput, Workspace, MeetingPage, MeetingDetail, MessagePage, MessageDetail, OperationsPage, MessageGroup, Page, Review } from './types'
import type { CatalogEntry, ProjectInput, SavedFilter } from './types'

import { filterWrite, type FilterFields } from '../workbench/planning/filter-model'
import { withAttachmentDraft, type AttachmentDraft } from './attachment-commands'
import { requestWorkspaceJson } from './transport'
import { reportCommands, type ReportContext, type ReportWriteMode, type ReportBodyResult, type ReportGenerationPlan, type ReportAssistPlan } from './report-commands'
import { taskCommands, type TaskCommand, type BoardStatus } from './task-commands'
export { ApiError } from './transport'

function request<T>(path: string, body?: object): Promise<T> {
  return requestWorkspaceJson<T>('/api/' + path, body)
}

const sendTaskCommand=<T= {task:Task}>(command:TaskCommand)=>requestWorkspaceJson<T>(command.path,command.body)

export const api = {
  meetings: (query:{q:string;month:string;page:string;focus?:string}) => request<MeetingPage>('meetings?'+new URLSearchParams(query)),
  meeting: (id:string) => request<MeetingDetail>('meetings/detail?'+new URLSearchParams({id})),
  updateMeeting: (meeting:MeetingDetail,title:string,summary:string) => request('meetings/update',{id:meeting.id,expectedRevision:meeting.revision,title,summary}),
  deleteMeeting: (meeting:MeetingDetail) => request('meetings/delete',{id:meeting.id,expectedRevision:meeting.revision}),
  createMeetingTask: (id:string,draft:TaskInput,attachments?:AttachmentDraft) => withAttachmentDraft(attachments,edit=>sendTaskCommand(taskCommands.create(draft,{kind:'meeting',id},edit))),
  messages: (query:{q:string;channel:string;group:MessageGroup;page:string;month?:string}) => request<MessagePage>('messages?'+new URLSearchParams({...query,month:query.month??''})),
  message: (id:string) => request<MessageDetail>('messages/detail?'+new URLSearchParams({id})),
  convertMessage: (message:MessageDetail,draft:TaskInput,attachments?:AttachmentDraft) => withAttachmentDraft(attachments,edit=>sendTaskCommand(taskCommands.create(draft,{kind:'message',id:message.id,expectedRevision:message.revision},edit))),
  archiveMessage: (message:MessageDetail,restore=false) => request('messages/archive',{id:message.id,expectedRevision:message.revision,restore}),
  deleteArchivedMessage: (message:MessageDetail) => request('messages/delete',{id:message.id,expectedRevision:message.revision,confirmed:true}),
  reviews: (query:Record<string,string>) => request<Page<Review>>('reviews?'+new URLSearchParams(query)),
  createReview: (input:{id?:string;kind:'daily'|'project';projectId:string|null;occurredOn:string;body:Record<string,unknown>}) => request<{review:Review}>('reviews/save',input),
  operations: (kind:'notifications'|'jobs',page:string) => request<OperationsPage>('operations?'+new URLSearchParams({kind,page})),
  login: (key: string) => request('session', { key }),
  workspace: (kind: ReportKind, day: string) =>
    request<Workspace>('workspace?' + new URLSearchParams({ kind, day })),
  createBoardTask: (input: Pick<TaskInput,'title'|'status'|'projectId'|'listId'>) => sendTaskCommand(taskCommands.boardCreate(input)),
  moveBoardTask: (task:Task,status:BoardStatus) => sendTaskCommand(taskCommands.boardMove(task,status)),
  assignBoardTasks: (target?:string) => request<{assigned:number;remaining:number;batchId:string|null}>('board/assign-unassigned',target?{target}:{}),
  undoBoardAssignment: (batchId:string) => request<{undone:number;skipped:number}>('board/undo-assignment',{batchId}),
  createTask: (input: TaskInput,attachments?:AttachmentDraft) => withAttachmentDraft(attachments,edit=>sendTaskCommand(taskCommands.create(input,undefined,edit))),
  batchTasks: (items:{id:string;expectedRevision:number;action?:'complete';patch?:Partial<Pick<Task,'starred'|'tags'|'priority'|'projectId'|'listId'|'dueDate'|'status'>> & {snoozeUntil?:string|null}}[]) =>
    request<{count:number}>('tasks/batch',{items}),
  updateTask: (task: Task, patch: TaskInput,attachments?:AttachmentDraft) => withAttachmentDraft(attachments,edit=>sendTaskCommand(taskCommands.update(task,patch,edit))),
  setTaskStep: (task: Task, stepId: string, done: boolean) => sendTaskCommand(taskCommands.checklist(task,stepId,done)),
  progress: (task: Task, text: string) => sendTaskCommand(taskCommands.progress(task,text)),
  transition: (task: Task, action: TaskAction, result = '') => sendTaskCommand(taskCommands.transition(task,action,result)),
  saveList: (name:string,color:string,id?:string) => id?request<{list:CatalogEntry}>('lists/update',{id,patch:{name,color}}):request<{list:CatalogEntry}>('lists/create',{name,color}),
  markReminder: (id:string) => request('task-reminders/read',{id}),
  archiveList: (id:string,restore=false) => request<{list:CatalogEntry}>('lists/'+(restore?'restore':'archive'),{id}),
  createCatalog: (kind: CatalogKind, name: string) => request(kind + '/create', { name }),
  createProject: (input: ProjectInput) => request<{ project: CatalogEntry; assigned?: number }>('projects/create', input),
  updateProject: (id: string, patch: ProjectInput) => request<{ project: CatalogEntry; assigned?: number }>('projects/update', { id, patch }),
  saveFilter: (fields:FilterFields, previous?:SavedFilter) => request<{filter:SavedFilter}>('filters/save',filterWrite(fields,previous)),
  deleteFilter: (filter:SavedFilter) => request<{ok:boolean}>('filters/delete',{id:filter.id,expectedRevision:filter.revision}),
  updateReportBody:(context:ReportContext,action:'refresh'|'undo')=>{const c=reportCommands.body(context,action);return requestWorkspaceJson<ReportBodyResult>(c.path,c.body)},
  prepareReport:(context:ReportContext)=>{const c=reportCommands.prepare(context);return requestWorkspaceJson<ReportGenerationPlan>(c.path,c.body)},
  prepareReportAssist:(context:ReportContext,mode:ReportWriteMode,start:number,end:number)=>{const c=reportCommands.assist(context,mode,start,end);return requestWorkspaceJson<ReportAssistPlan>(c.path,c.body)},
  generateReport:(token:string)=>{const c=reportCommands.generate(token);return requestWorkspaceJson<{text:string}>(c.path,c.body)},
  applyReport:(token:string)=>{const c=reportCommands.apply(token);return requestWorkspaceJson<ReportBodyResult>(c.path,c.body)},
  saveProof: (context:ReportContext,edit:ProofEdit)=> request('reports/proof',{...context,edit}),
  saveReport: (kind: ReportKind, day: string, body: string, expectedRevision: number) =>
    request('reports/save', { kind, day, body, expectedRevision }),
}

import type { CatalogKind, ReportKind, Task, TaskAction, TaskInput, Workspace, MeetingPage, MeetingDetail, MessagePage, MessageDetail, OperationsPage, MessageGroup, Page, Review } from './types'
import type { CatalogEntry, ProjectInput } from './types'

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api/' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...(body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    const message = typeof data?.error === 'string' ? data.error : '本机服务暂时不可用'
    throw new ApiError(response.status, message)
  }
  return data as T
}

export const api = {
  meetings: (query:{q:string;month:string;page:string}) => request<MeetingPage>('meetings?'+new URLSearchParams(query)),
  meeting: (id:string) => request<MeetingDetail>('meetings/detail?'+new URLSearchParams({id})),
  updateMeeting: (meeting:MeetingDetail,title:string,summary:string) => request('meetings/update',{id:meeting.id,expectedRevision:meeting.revision,title,summary}),
  deleteMeeting: (meeting:MeetingDetail) => request('meetings/delete',{id:meeting.id,expectedRevision:meeting.revision}),
  createMeetingTask: (id:string,draft:TaskInput) => request('meetings/task',{id,draft}),
  messages: (query:{q:string;channel:string;group:MessageGroup;page:string}) => request<MessagePage>('messages?'+new URLSearchParams(query)),
  message: (id:string) => request<MessageDetail>('messages/detail?'+new URLSearchParams({id})),
  convertMessage: (message:MessageDetail,draft:TaskInput) => request('messages/convert',{id:message.id,expectedRevision:message.revision,draft}),
  archiveMessage: (message:MessageDetail,restore=false) => request('messages/archive',{id:message.id,expectedRevision:message.revision,restore}),
  reviews: (query:Record<string,string>) => request<Page<Review>>('reviews?'+new URLSearchParams(query)),
  createReview: (input:{id?:string;kind:'daily'|'project';projectId:string|null;occurredOn:string;body:Record<string,unknown>}) => request<{review:Review}>('reviews/save',input),
  operations: (kind:'notifications'|'jobs',page:string) => request<OperationsPage>('operations?'+new URLSearchParams({kind,page})),
  login: (key: string) => request('session', { key }),
  workspace: (kind: ReportKind, day: string) =>
    request<Workspace>('workspace?' + new URLSearchParams({ kind, day })),
  createBoardTask: (input: Pick<TaskInput,'title'|'status'|'projectId'|'listId'>) => request<{task:Task}>('board/tasks',input),
  moveBoardTask: (task:Task,status:Task['status']) => request<{task:Task}>('board/stage',{id:task.id,expectedRevision:task.revision,status}),
  assignBoardTasks: () => request<{assigned:number;remaining:number;batchId:string|null}>('board/assign-unassigned',{}),
  undoBoardAssignment: (batchId:string) => request<{undone:number;skipped:number}>('board/undo-assignment',{batchId}),
  createTask: (input: TaskInput) => request<{ task: Task }>('tasks/create', input),
  updateTask: (task: Task, patch: TaskInput) => request('tasks/update', {
    id: task.id, expectedRevision: task.revision, patch,
  }),
  setTaskStep: (task: Task, stepId: string, done: boolean) => request<{ task: Task }>('tasks/checklist', {
    id: task.id, expectedRevision: task.revision, stepId, done,
  }),
  progress: (task: Task, text: string) => request('tasks/progress', {
    id: task.id, expectedRevision: task.revision, text,
  }),
  transition: (task: Task, action: TaskAction, result = '') => request('tasks/transition', {
    id: task.id, expectedRevision: task.revision, action, result,
  }),
  createCatalog: (kind: CatalogKind, name: string) => request(kind + '/create', { name }),
  createProject: (input: ProjectInput) => request<{ project: CatalogEntry; assigned?: number }>('projects/create', input),
  updateProject: (id: string, patch: ProjectInput) => request<{ project: CatalogEntry; assigned?: number }>('projects/update', { id, patch }),
  saveReport: (kind: ReportKind, day: string, body: string, expectedRevision: number) =>
    request('reports/save', { kind, day, body, expectedRevision }),
}

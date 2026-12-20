export type TaskStatus = 'todo' | 'doing' | 'waiting' | 'done' | 'closed'
export type ReportKind = 'daily' | 'weekly'
export type TaskAction = 'complete' | 'close' | 'reopen'
export type CatalogKind = 'projects' | 'lists'
export type ProjectStatus = 'planned' | 'active' | 'paused' | 'completed'
export interface ProjectInput {
  name: string
  owner: string
  status: ProjectStatus
  startDate: string
  dueDate: string
  aliases: string[]
  summary: string
}

export interface CatalogEntry {
  id: string
  name: string
  status?: string
  color?: string
  aliases?: string[]
  owner?: string
  startDate?: string
  dueDate?: string
  summary?: string
  archivedAt?: number | null
  deletedAt?: number | null
}

export interface TaskStep {
  id: string
  title: string
  done: boolean
}

export interface Task {
  id: string
  number: number
  title: string
  notes: string
  status: TaskStatus
  projectId: string | null
  listId: string | null
  priority: string
  steps: TaskStep[]
  milestone?: boolean
  startDate: string | null
  startTime: string | null
  dueDate: string | null
  dueTime: string | null
  completedDate: string | null
  closedAt: number | null
  deletedAt: number | null
  createdAt?: number
  revision: number
}

export interface TaskInput {
  milestone?: boolean
  priority?: string
  title: string
  notes: string
  projectId?: string | null
  listId?: string | null
  startDate: string | null
  startTime: string | null
  dueDate: string | null
  dueTime: string | null
  status?: TaskStatus
}

export interface ReportItem {
  itemKey: string
  taskId: string
  number: number
  title: string
  notes: string
  status: TaskStatus
  projectId: string | null
  projectName: string | null
  listId: string | null
  listName: string | null
  occurredOn: string
  activities: { id: string; kind: string; detail: string; occurredOn: string }[]
}

export interface ReportDraft {
  id: string
  revision: number
  body: string
}

export interface Review {
  id: string
  kind: 'daily' | 'project'
  projectId: string | null
  projectName: string | null
  occurredOn: string
  body: unknown
}

export interface LegacyLayout {
  workspaceName?:string
  showStats?:boolean
  showSidebar?:boolean
  sort?:'priority'|'date'|'newest'
}
export interface Workspace {
  legacyLayout?: LegacyLayout | null
  tasks: Task[]
  projects: CatalogEntry[]
  lists: CatalogEntry[]
  kind: ReportKind
  day: string
  report: {
    draft: ReportDraft | null
    materials: { items: ReportItem[]; periodStart: string; periodEnd: string }
  }
  reviews: Review[]
}

export interface Page<T> {
  page:number
  pages:number
  total:number
  items:T[]
}
export interface SourceTask {
  id:string
  number:number
  title:string
  status:TaskStatus
  projectId:string|null
  listId:string|null
  dueDate:string|null
  deletedAt:number|null
}
export interface MeetingRow {
  id:string
  title:string
  recordedAt:string|null
  excerpt:string|null
  pending:number
  completed:number
}
export interface MeetingDetail {
  id:string
  title:string
  recordedAt:string|null
  summary:string
  sourceUrl:string|null
  revision:string
  tasks:SourceTask[]
}
export interface MeetingPage extends Page<MeetingRow> {
  months:{month:string;count:number}[]
}
export type MessageGroup='pending'|'task'|'archived'|'reconcile'
export interface MessageRow {
  id:string
  channel:string
  receivedAt:number
  excerpt:string|null
  group:MessageGroup
  tasks:SourceTask[]
}
export interface MessageDetail {
  id:string
  channel:string
  receivedAt:number
  body:string
  group:MessageGroup
  revision:string
  canArchive:boolean
  canRestore:boolean
  tasks:SourceTask[]
}
export interface MessagePage extends Page<MessageRow> {
  counts:Record<MessageGroup,number>
  channels:string[]
}
export interface OperationRow {
  id:string
  channel?:string
  kind?:string
  state:string
  attempt:number
  attemptedAt?:number|null
  runAfter?:number
  leaseUntil?:number|null
  failureCode:string|null
}
export type ScheduledReminder={id:string;taskId:string;number:number;title:string;kind:"task"|"step";at:number;readAt:number|null}
export type OperationsPage=Page<OperationRow>&{reminders?:ScheduledReminder[];schedulerMode?:"off"|"simulation"|"local";notificationPlan?:{enabled:boolean;deadline:boolean;first:number;second:number;brief:boolean;clock:string};livePush?:{enabled:boolean;bound:boolean;ready:boolean;channel:"weixin";state:"off"|"waiting"|"live"|"unavailable"};kind:'notifications'|'jobs';counts:Record<string,number>;legacyWechat?:{commands:Record<string,number>;outbound:Record<string,number>}}

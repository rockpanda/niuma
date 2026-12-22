export type TaskStatus = 'todo' | 'doing' | 'waiting' | 'done' | 'closed'
export type ReportKind = 'daily' | 'weekly'
export type TaskAction = 'complete' | 'close' | 'reopen' | 'delete' | 'restore'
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
  alert?: string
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
  starred?: boolean
  snoozeUntil?: string
  updatedAt?: number
  tags?: string
  attachments?: unknown[]
  repeat?: string
  repeatAnchor?: number | null
  reminders?: {id:string;kind:string;at:string}[]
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
  tags?: string
  steps?: TaskStep[]
  repeat?: string
  reminders?: {id:string;kind:string;at:string}[]
}

export interface ProofEdit {
  id:string; text:string; category:string; mergeInto:string; excluded:boolean; weekly:boolean
}
export interface ProofRow extends Partial<ProofEdit> {
  id:string; text:string; category:string; date:string; original?:string; source?:string
  projectId?:string|null; listId?:string|null; project?:string|null; list?:string|null; status?:TaskStatus; number?:number; evidence?:string[]
}
export interface ReportProof {
  rows:ProofRow[]
  sections:{id:string;label:string;glyph:string}[]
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
export interface SavedFilter {id:string;revision:number;name:string;query:string;tag:string;list:string;state:string;priority:string;dateMode:string;from:string;to:string;milestone:boolean;attachment:boolean}
export interface TaskAttachment {taskId:string;id:string;name:string;type:string;size:number}
export interface TaskActivity {taskId:string;kind:string;detail?:string;whenAt:number}
export interface Workspace {
  savedFilters?: SavedFilter[]
  projectAi?: {target:string;label:string;host:string}|null
  backup?: {maxBytes:number}
  attachmentFiles?: boolean
  taskAttachments?: TaskAttachment[]
  messageOrigins?: {taskId:string;messageId:string;channel:string;inboxGroup:'task'|'archived';page:number}[]
  taskOrigins?: {taskId:string;hearingRecordId:string;hearingRecordTitle:string}[]
  taskActivities?: TaskActivity[]
  legacyLayout?: LegacyLayout | null
  tasks: Task[]
  projects: CatalogEntry[]
  lists: CatalogEntry[]
  kind: ReportKind
  day: string
  report: {
    draft: ReportDraft | null
    canUndo?: boolean
    manualAi?: boolean
    proof: ReportProof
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
  aiSummary?:{label:string;host:string;target:string}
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
  reviewReason?:string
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
  months?:string[]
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
export interface ReportSchedulePlan {enabled:boolean;ready:boolean;connected:boolean;reason:string|null;plans:{kind:'daily'|'weekly';configured:boolean;clock:string;weekday:number|null;nextAt:number|null;last:{at:number;periodEnd:string;state:string;code:string|null}|null}[]}
export interface ModelRun {feature:string;model:string;state:string;startedAt:number;elapsedMs:number;inputTokens:number|null;outputTokens:number|null}
export type OperationsPage=Page<OperationRow>&{modelRuns?:ModelRun[];workerFailures?:{name:string;lastAt:number}[];assignments?:{batchId:string;at:number;count:number}[];reportPlan?:ReportSchedulePlan;briefSuppressed?:boolean;reminders?:ScheduledReminder[];schedulerMode?:"off"|"simulation"|"local";notificationPlan?:{enabled:boolean;deadline:boolean;first:number;second:number;brief:boolean;clock:string};livePush?:{enabled:boolean;bound:boolean;ready:boolean;channel:"weixin";state:"off"|"waiting"|"live"|"unavailable"};kind:'notifications'|'jobs';counts:Record<string,number>;legacyWechat?:{commands:Record<string,number>;outbound:Record<string,number>}}

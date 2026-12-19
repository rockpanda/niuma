export type TaskStatus = 'todo' | 'doing' | 'waiting' | 'done' | 'closed'
export type ReportKind = 'daily' | 'weekly'
export type TaskAction = 'complete' | 'close' | 'reopen'
export type CatalogKind = 'projects' | 'lists'

export interface CatalogEntry {
  id: string
  name: string
  status?: string
  aliases?: string[]
  archivedAt?: number | null
  deletedAt?: number | null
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
  startDate: string | null
  startTime: string | null
  dueDate: string | null
  dueTime: string | null
  completedDate: string | null
  closedAt: number | null
  deletedAt: number | null
  revision: number
}

export interface TaskInput {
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

export interface Workspace {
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

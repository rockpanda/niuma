import type { CatalogKind, ReportKind, Task, TaskAction, TaskInput, Workspace } from './types'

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
  login: (key: string) => request('session', { key }),
  workspace: (kind: ReportKind, day: string) =>
    request<Workspace>('workspace?' + new URLSearchParams({ kind, day })),
  createTask: (input: TaskInput) => request<{ task: Task }>('tasks/create', input),
  updateTask: (task: Task, patch: TaskInput) => request('tasks/update', {
    id: task.id, expectedRevision: task.revision, patch,
  }),
  progress: (task: Task, text: string) => request('tasks/progress', {
    id: task.id, expectedRevision: task.revision, text,
  }),
  transition: (task: Task, action: TaskAction, result = '') => request('tasks/transition', {
    id: task.id, expectedRevision: task.revision, action, result,
  }),
  createCatalog: (kind: CatalogKind, name: string) => request(kind + '/create', { name }),
  saveReport: (kind: ReportKind, day: string, body: string, expectedRevision: number) =>
    request('reports/save', { kind, day, body, expectedRevision }),
}

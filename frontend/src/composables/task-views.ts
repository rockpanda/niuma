import type { Task } from '../api/types'

export type TaskView = 'today' | 'inbox' | 'quadrants' | 'upcoming'
export const taskIsOpen = (task: Task) => task.status !== 'done' && task.status !== 'closed'

export function scopeTask(task: Task, scope: TaskView | undefined, day: string, through = day) {
  if (task.deletedAt !== null) return false
  if (scope === 'inbox') return task.listId === null
  if (scope === 'quadrants') return taskIsOpen(task)
  if (scope === 'upcoming') {
    if (task.status === 'closed') return false
    const first=task.startDate ?? task.dueDate, last=task.dueDate ?? task.startDate
    return Boolean(first && last && first <= through && last >= day)
  }
  if (scope !== 'today') return true
  if (task.status === 'closed') return false
  if (!taskIsOpen(task)) return task.completedDate === day
  return Boolean((task.dueDate && task.dueDate <= day) || task.startDate === day ||
    (task.startDate && task.dueDate && task.startDate <= day && task.dueDate >= day))
}

export function quadrantForTask(task: Task, day: string) {
  const urgent = Boolean(task.dueDate && task.dueDate <= day)
  const important = task.priority === 'high'
  return important ? (urgent ? 'urgent-important' : 'important') : (urgent ? 'urgent' : 'later')
}

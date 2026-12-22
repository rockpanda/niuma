import type { Task } from '../api/types'
import { taskInWorkspaceScope, type ScopeList } from './task-scope.ts'

export type TaskView = 'today' | 'inbox' | 'quadrants' | 'upcoming'
export const taskIsOpen = (task: Task) => task.status !== 'done' && task.status !== 'closed'

/** Convert only display fields; the original entity is still used for writes. */
export function taskViewFields(task:Task) {
  return {id:task.id,title:task.title,stage:task.status,milestone:task.milestone,priority:task.priority,notes:task.notes,tags:task.tags,steps:task.steps,startTime:task.startTime,attachments:task.attachments,list:task.listId,projectId:task.projectId,done:task.status==='done',
    closedAt:task.status==='closed'?task.closedAt||1:null,deletedAt:task.deletedAt,startDate:task.startDate,
    date:task.dueDate,time:task.dueTime,completedDate:task.completedDate,created:task.createdAt}
}
export function scopeTask(task: Task, scope: string | undefined, day: string, through = day, list?:ScopeList, selectedDate?:string) {
  return taskInWorkspaceScope(taskViewFields(task),list,{view:scope??'all',today:day,through,selectedDate})
}
export function quadrantForTask(task: Task, day: string) {
  const urgent = Boolean(task.dueDate && task.dueDate <= day)
  const important = task.priority === 'high'
  return important ? (urgent ? 'urgent-important' : 'important') : (urgent ? 'urgent' : 'later')
}

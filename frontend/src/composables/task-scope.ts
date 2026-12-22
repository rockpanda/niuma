/** Display-only task scope contract, shared by the classic projection and Vue
 * route. Data changes and authorization remain the responsibility of the API. */
export interface ScopedTask {
  list?: string | null
  done: boolean
  closedAt?: number | null
  deletedAt?: number | null
  startDate?: string | null
  date?: string | null
  time?: string | null
  completedDate?: string | null
}
export interface TaskViewRecord extends ScopedTask {
  id:string
  title:string
  projectId?:string|null
  created?:number
}
export interface ScopeList { id: string; archivedAt?: number | null; deletedAt?: number | null }
export interface ScopeContext { view: string; today: string; through: string; selectedDate?: string }
// A day-only snapshot compares calendar dates. At minute precision, a task
// remains on time throughout its due minute, or the entire day if untimed.
export function pastDeadline(date:string|null|undefined,time:string|null|undefined,asOf:string) {
  return !!date && date+'T'+(time||'23:59') < asOf
}
export function taskOnCalendarDay(task: ScopedTask, day: string) {
  const first=task.startDate||task.date, last=task.date||task.startDate
  // A scheduled interval ending at midnight does not occupy the next day.
  // A single-day midnight task is still visible on its own day.
  return Boolean(first&&last&&day>=first&&(day<last||day===last&&(day===first||task.time!=='00:00')))
}
export function taskInUpcoming(task: ScopedTask, today:string, through:string) {
  const first=task.startDate||task.date, last=task.date||task.startDate
  return Boolean(first&&last&&last>=today&&first<=through)
}
export function taskInToday(task: ScopedTask, today:string) {
  return task.done ? task.completedDate===today : taskOnCalendarDay(task,today)||Boolean(task.date&&task.date<today)
}
export function completedInTaskScope(task: ScopedTask, list?:ScopeList) {
  return !task.deletedAt&&!task.closedAt&&task.done&&!list?.deletedAt
}
export function taskInWorkspaceScope(task:ScopedTask, list:ScopeList|undefined, context:ScopeContext) {
  const {view,today,through,selectedDate}=context
  if(task.deletedAt||list?.deletedAt)return false
  const listView=view.startsWith('list:')
  if(task.closedAt)return view==='all'||listView&&task.list===view.slice(5)
  if(listView)return task.list===view.slice(5)
  if(view==='done')return completedInTaskScope(task,list)
  if(list?.archivedAt)return false
  if(view==='today')return taskInToday(task,today)
  if(view==='upcoming')return taskInUpcoming(task,today,through)
  if(view==='inbox')return !task.list
  if(view==='date')return Boolean(selectedDate&&taskOnCalendarDay(task,selectedDate))
  if(view==='quadrants'||view==='matrix')return !task.done
  return true
}

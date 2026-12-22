/** Canonical task-list selection for the compatibility shell. The scope
 * (today, list, inbox, etc.) is resolved before reaching this module. */
export interface ListTask {
  id: string
  done: boolean
  closedAt?: number | null
  date?: string | null
  time?: string | null
  completedDate?: string | null
  priority: string
  milestone?: boolean
  overdue?: boolean
  created?: number
}

export type GroupId = 'overdue' | 'open' | 'done' | 'closed'
export type ListContext = {view: string; today: string; filter: string; sort: string; priorityOrder: string[]}
export type TaskGroup<T> = [GroupId, string, T[]]

export function taskListOverdue(task: ListTask, today: string) {
  return task.overdue ?? Boolean(!task.closedAt && !task.done && task.date && task.date < today)
}

export function taskListMatches(task: ListTask, context: Pick<ListContext, 'view'|'today'|'filter'>) {
  const {view,today,filter}=context
  if(task.closedAt)return ['any','closed'].includes(filter)
  if(filter==='closed')return false
  if(filter==='scheduled'&&view==='today')return !task.done&&!taskListOverdue(task,today)
  if(filter==='overdue'&&view==='today')return taskListOverdue(task,today)
  if(filter==='open')return !task.done
  if(filter==='high')return !task.done&&task.priority==='high'
  if(filter==='completed')return task.done&&(view!=='today'||task.completedDate===today)
  if(filter==='milestone')return !task.done&&Boolean(task.milestone)
  return true
}

export function buildTaskListGroups<T extends ListTask>(rows:readonly T[],context:ListContext):TaskGroup<T>[] {
  const groups:TaskGroup<T>[]=[
    ['overdue','已逾期',[]],
    ['open',context.view==='today'?'今日安排':'待完成',[]],
    ['done','已完成',[]],
    ['closed','已关闭',[]]
  ]
  const byDate=(a:T,b:T)=>(a.date||'9999').localeCompare(b.date||'9999')||(a.time||'99:99').localeCompare(b.time||'99:99')
  const byCreated=(a:T,b:T)=>(b.created??0)-(a.created??0)
  const compare=(a:T,b:T)=>{
    if(context.sort==='newest')return byCreated(a,b)
    if(context.sort==='date')return byDate(a,b)||byCreated(a,b)
    return context.priorityOrder.indexOf(a.priority)-context.priorityOrder.indexOf(b.priority)||byDate(a,b)||byCreated(a,b)
  }
  for(const task of rows.filter(row=>taskListMatches(row,context)).sort(compare)) {
    const group=task.closedAt?3:task.done?2:taskListOverdue(task,context.today)?0:1
    groups[group][2].push(task)
  }
  groups[3][2].sort((a,b)=>(b.closedAt??0)-(a.closedAt??0))
  return groups
}

/** Pagination preserves the exact group counts and never drops closed tasks. */
export function taskListPage<T extends ListTask>(groups:TaskGroup<T>[],collapsed:ReadonlySet<string>,limits:ReadonlyMap<string,number>,pageSize:number) {
  return groups.filter(([, ,items])=>items.length).map(([id,title,items])=>{
    const show=Math.min(items.length,limits.get(id)??pageSize), folded=collapsed.has(id)
    return {id,title,collapsed:folded,count:items.length,show,more:Math.max(0,Math.min(items.length-show,pageSize)),
      rows:folded?[]:items.slice(0,show)}
  })
}

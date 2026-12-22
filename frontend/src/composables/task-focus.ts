import type {Task} from '../api/types'
import {pastDeadline} from './task-scope'
import {taskIsOpen} from './task-views'

export const beijing=(ms=Date.now())=>new Date(ms+28800000).toISOString().slice(0,16)
export const paused=(task:Task,now:string)=>!!task.snoozeUntil && task.snoozeUntil>now && taskIsOpen(task)
export const overdueAt=(t:Task,now:string)=>taskIsOpen(t) && pastDeadline(t.dueDate,t.dueTime,now)
export function inToday(t:Task,scheduled:boolean,now:string){
  if(!taskIsOpen(t))return scheduled
  if(!t.snoozeUntil)return scheduled||overdueAt(t,now)
  if(paused(t,now))return overdueAt(t,now)
  return scheduled||overdueAt(t,now)||t.snoozeUntil.slice(0,10)===now.slice(0,10)
}
export const tagsOf=(t:Task)=>[...new Set((t.tags||'').split(/[,，]/).map(x=>x.trim()).filter(Boolean))]

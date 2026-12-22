import { pastDeadline, taskInWorkspaceScope, type ScopedTask, type ScopeList } from '../../composables/task-scope.ts'
export interface ProjectTask extends ScopedTask {id:string;projectId?:string|null;stage?:string;milestone?:boolean}
export interface ProjectEntry {id:string;status?:string}
export function catalogTasks<T extends ProjectTask>(rows:readonly T[],lists:readonly ScopeList[]){
  const byId=new Map(lists.map(list=>[list.id,list]))
  return rows.filter(t=>!t.closedAt&&taskInWorkspaceScope(t,byId.get(t.list||''),{view:'all',today:'',through:''}))
}
export function taskStage(t:ProjectTask){return t.done?'done':t.stage||'todo'}
export function projectProgress(tasks:readonly ProjectTask[]){const done=tasks.filter(t=>t.done).length;return {done,total:tasks.length,percent:tasks.length?Math.round(done/tasks.length*100):0}}
const dueOrder=(a:ProjectTask,b:ProjectTask)=>(a.date||'').localeCompare(b.date||'')||(a.time||'23:59').localeCompare(b.time||'23:59')
export const projectTaskOverdue=(t:ProjectTask,asOf:string)=>!t.done&&!t.closedAt&&!t.deletedAt&&pastDeadline(t.date,t.time,asOf)
export function projectTaskSlices<T extends ProjectTask>(tasks:readonly T[],asOf:string,compare:(a:T,b:T)=>number){
  const open=tasks.filter(t=>!t.done).sort(compare),done=tasks.filter(t=>t.done).sort((a,b)=>(b.completedDate||'').localeCompare(a.completedDate||'')),late=tasks.filter(t=>projectTaskOverdue(t,asOf)).sort(dueOrder)
  const waiting=open.filter(t=>!projectTaskOverdue(t,asOf)&&taskStage(t)==='waiting')
  const milestones=tasks.filter(t=>t.milestone).sort((a,b)=>Number(a.done)-Number(b.done)||dueOrder(a,b))
  const next=milestones.filter(t=>!t.done&&t.date&&!projectTaskOverdue(t,asOf)).sort(dueOrder)[0]
  return {progress:projectProgress(tasks),open,done,late,waiting,milestones,risk:[...late,...waiting],allTasks:[...tasks].sort(compare),next}
}
export function catalogOverviewModel<P extends ProjectEntry,T extends ProjectTask>(projects:readonly P[],tasks:readonly T[],asOf:string,filter='all'){
  const groups=new Map<string,T[]>(),ids=new Set(projects.map(p=>p.id));let unassigned=0
  for(const task of tasks){if(!task.projectId){unassigned++;continue}if(!ids.has(task.projectId))continue;const bucket=groups.get(task.projectId)||[];bucket.push(task);groups.set(task.projectId,bucket)}
  const lateTasks=tasks.filter(t=>!!t.projectId&&ids.has(t.projectId)&&projectTaskOverdue(t,asOf)).sort(dueOrder)
  const status=(p:P)=>p.status||'active'
  return {unassigned,lateTasks,metrics:{all:projects.length,active:projects.filter(p=>status(p)==='active').length,completed:projects.filter(p=>status(p)==='completed').length,late:lateTasks.length},rows:projects.filter(p=>filter==='all'||status(p)===filter).map(project=>{const related=groups.get(project.id)||[];const slices=projectTaskSlices(related,asOf,()=>0);return {project,progress:slices.progress,late:slices.late.length,next:slices.next}})}
}
export function boardTaskScope<T extends ProjectTask>(tasks:readonly T[],project:string,list:string,compare:(a:T,b:T)=>number){return tasks.filter(t=>(project==='*'||(t.projectId||'')===project)&&(list==='*'||(t.list||'')===list)).sort(compare)}
export function groupBoardTasks<T extends ProjectTask>(tasks:readonly T[]){const lanes={todo:[] as T[],doing:[] as T[],waiting:[] as T[],done:[] as T[]};for(const task of tasks){const stage=taskStage(task);if(Object.hasOwn(lanes,stage))lanes[stage as keyof typeof lanes].push(task)}return lanes}

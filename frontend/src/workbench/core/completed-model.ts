import { parseDay, shiftDay, validDay } from '../../composables/dates.ts'
import { completedInTaskScope, type TaskViewRecord, type ScopeList } from '../../composables/task-scope.ts'
import type { CompletedModel } from './types'

type ArchiveProject={id:string;name:string}
type ArchiveList=ScopeList&{name:string}
export type ArchiveState={mode:string;period:string;group:string|null;page:number}
export const completedPageSize=12
export function completedWindow(day:string,period:string):[string,string]|null {
  if(period==='month')return [day.slice(0,7)+'-01',day]
  if(period==='week')return [shiftDay(day,-((parseDay(day).getUTCDay()+6)%7)),day]
  return null
}
export function summarizeCompleted<T extends TaskViewRecord>(tasks:readonly T[],lists:readonly ArchiveList[],projects:readonly ArchiveProject[],mode:string,period:string,day:string) {
  const listIndex=new Map(lists.map(item=>[item.id,item]))
  const projectIndex=new Map(projects.map(item=>[item.id,item]))
  const window=completedWindow(day,period)
  const listFor=(task:T)=>listIndex.get(task.list??'')
  const projectFor=(task:T)=>projectIndex.get(task.projectId??'')
  const completionDay=(task:T)=>validDay(task.completedDate)?task.completedDate:''
  const rows=tasks.filter(task=>{
    const date=completionDay(task)
    return completedInTaskScope(task,listFor(task))&&(!window||Boolean(date&&date>=window[0]&&date<=window[1]))
  }).sort((a,b)=>completionDay(b).localeCompare(completionDay(a))||(b.created??0)-(a.created??0))
  const grouping=new Map<string,{id:string;name:string;rows:T[]}>()
  for(const task of rows) {
    const entry=mode==='project'?projectFor(task):listFor(task)
    const id=entry?.id??''
    const group=grouping.get(id)??{id,name:entry?.name??(mode==='project'?'未分配项目':'收集箱'),rows:[]}
    group.rows.push(task);grouping.set(id,group)
  }
  return {rows,groups:[...grouping.values()].sort((a,b)=>b.rows.length-a.rows.length||a.name.localeCompare(b.name,'zh-CN')),
    projects:new Set(rows.map(task=>projectFor(task)?.id).filter(Boolean)).size,
    lists:new Set(rows.map(task=>listFor(task)?.id).filter(Boolean)).size}
}
export function buildCompletedArchive<T extends TaskViewRecord>(tasks:readonly T[],lists:readonly ArchiveList[],projects:readonly ArchiveProject[],state:ArchiveState,day:string) {
  const mode=state.mode==='list'?'list':'project'
  const period=['week','month'].includes(state.period)?state.period:'all'
  const {rows,groups}=summarizeCompleted(tasks,lists,projects,mode,period,day)
  const selected=groups.find(group=>group.id===state.group)
  const chosen=selected?.rows??rows
  const pages=Math.max(1,Math.ceil(chosen.length/completedPageSize))
  // Reset a vanished selection rather than keeping a page selected in an unrelated group.
  const wanted=state.group!==null&&!selected?1:Number.isFinite(state.page)?Math.trunc(state.page):1
  const page=Math.max(1,Math.min(pages,wanted))
  const days=new Map<string,T[]>()
  for(const task of chosen.slice((page-1)*completedPageSize,page*completedPageSize)) {
    const key=validDay(task.completedDate)?task.completedDate:''
    const items=days.get(key)??[];items.push(task);days.set(key,items)
  }
  const listIndex=new Map(lists.map(item=>[item.id,item.name]))
  const projectIndex=new Map(projects.map(item=>[item.id,item.name]))
  const groupModels=rows.length?[{id:'*',label:'全部完成',count:rows.length,pressed:!selected,glyph:'checkcircle',tone:'success'},
    ...groups.map(group=>({id:'g:'+group.id,label:group.name,count:group.rows.length,pressed:selected?.id===group.id,
      glyph:group.id?(mode==='project'?'folder':'layers'):'inbox',tone:group.id?(mode==='project'?'project':'planning'):'neutral'}))]:[]
  const dateLabel=(value:string)=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(parseDay(value))
  const model:CompletedModel={mode,period,page,pages,count:rows.length,range:{all:'全部时间',week:'本周',month:'本月'}[period]!,groupCount:groups.length,
    title:selected?.name??'完成明细',totalChosen:chosen.length,groups:groupModels.map(group=>({...group,share:100*group.count/rows.length})),
    days:[...days].map(([key,items])=>({day:key,label:key?dateLabel(key)+(key.slice(0,4)!==day.slice(0,4)?' · '+key.slice(0,4):''):'',
      rows:items.map(task=>{
        const project=projectIndex.get(task.projectId??'')??'未分配项目',list=listIndex.get(task.list??'')??'收集箱'
        return {id:task.id,title:task.title,context:selected?(mode==='project'?list:project):[...new Set([project,list])].join(' · ')}
      })}))}
  return {model,group:selected?.id??null,days,groups,rows}
}

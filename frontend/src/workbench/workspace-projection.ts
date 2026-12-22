import { activityMessage } from './core/task-activity-model.ts'
import type { CatalogEntry, LegacyLayout, Task } from '../api/types'

type Origin = {taskId:string;hearingRecordId:string;hearingRecordTitle:string}
type File = {id:string;name:string;type:string;size:number}
type Activity = {taskId:string;kind:string;detail?:string;whenAt:number}
type ClassicSnapshot = {
  lists:CatalogEntry[]
  projects:(Omit<CatalogEntry,'aliases'>&{aliases?:string[]|string})[]
  tasks:Task[]
  taskOrigins?:Origin[]
  taskAttachments?:(File&{taskId:string})[]
  taskActivities?:Activity[]
}
/** Lossless view adapter for the classic task editor and navigation. It
 * never persists data or changes task identity, revision or business state. */
export function projectClassicWorkspace(snapshot:ClassicSnapshot,colors:readonly string[],priorities:readonly string[]) {
  const refs=new Map<string,Origin>()
  for(const row of snapshot.taskOrigins??[])if(!refs.has(row.taskId))refs.set(row.taskId,row)
  const attachments=new Map<string,File[]>()
  for(const {taskId,...file} of snapshot.taskAttachments??[]) {
    const items=attachments.get(taskId)??[];items.push(file);attachments.set(taskId,items)
  }
  const activities=new Map<string,{when:number;message:string}[]>()
  for(const row of snapshot.taskActivities??[]) {
    const items=activities.get(row.taskId)??[]
    items.push({when:row.whenAt,message:activityMessage(row)})
    activities.set(row.taskId,items)
  }
  return {
    lists:snapshot.lists.map((row,index)=>({...row,color:row.color??colors[index%colors.length]})),
    projects:snapshot.projects.map(row=>({...row,aliases:Array.isArray(row.aliases)?row.aliases.join('，'):row.aliases??''})),
    tasks:snapshot.tasks.map(row=>{
      const origin=refs.get(row.id)
      return {id:row.id,number:row.number,sqliteRevision:row.revision,title:row.title,notes:row.notes??'',list:row.listId??'',
        projectId:row.projectId??'',priority:priorities.includes(row.priority)?row.priority:'none',date:row.dueDate??'',
        time:row.dueTime??'',startDate:row.startDate??'',startTime:row.startTime??'',done:row.status==='done',
        stage:['todo','doing','waiting'].includes(row.status)?row.status:'todo',
        closedAt:row.status==='closed'?row.closedAt||1:undefined,completedDate:row.completedDate??'',created:row.createdAt,
        tags:row.tags??'',milestone:Boolean(row.milestone),repeat:row.repeat??'none',repeatAnchor:row.repeatAnchor,
        reminders:row.reminders??[],steps:row.steps??[],attachments:attachments.get(row.id)??[],activity:activities.get(row.id)??[],sample:false,
        hearingRecordId:origin?.hearingRecordId,hearingRecordTitle:origin?.hearingRecordTitle}
    })
  }
}

/** The imported layout uses canonical names; local UI choices still win. */
export function classicLegacyPreferences(layout:LegacyLayout|null|undefined) {
  return {
    ...(typeof layout?.workspaceName==='string'?{name:layout.workspaceName}:{}),
    ...(typeof layout?.showStats==='boolean'?{showMetrics:layout.showStats}:{}),
    ...(typeof layout?.showSidebar==='boolean'?{showSidebar:layout.showSidebar}:{}),
    ...(layout?.sort?{sort:layout.sort}:{})
  }
}

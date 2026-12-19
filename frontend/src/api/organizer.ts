import { ApiError } from './client'
import type { Task } from './types'
export interface TaskTemplate {
  id: string; name: string; title: string; listId: string | null; projectId: string | null;
  priority: string; dueAfter: number | null; tags: string; notes: string; steps: string[]; revision: number
}
export interface Idea {
  id: string; title: string; categoryId: string | null; body: string; tags: string; url: string; revision: number; updatedAt: number
}
export interface Category { id: string; name: string; revision: number }
export type OrganizerKind = 'templates' | 'ideas' | 'categories'
interface OrganizerData { templates: TaskTemplate[]; ideas: Idea[]; categories: Category[] }
async function request<T>(suffix: string, body?: object): Promise<T> {
  const result = await fetch('/api/organizer'+suffix, { cache: 'no-store', ...(body ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  } : {}) })
  const data=await result.json().catch(()=>null)
  if (!result.ok || !data) throw new ApiError(result.status,data?.error ?? '本机服务暂时不可用')
  return data as T
}
export const organizerApi = {
  list:()=>request<OrganizerData>(''),
  save:(kind:OrganizerKind,body:object)=>request('/'+kind+'/save',body),
  remove:(kind:OrganizerKind,row:{id:string;revision:number})=>request('/'+kind+'/delete',{id:row.id,expectedRevision:row.revision}),
  task:(kind:'templates'|'ideas',row:{id:string;revision:number},title:string,requestKey:string)=>
    request<{task:Task}>('/'+kind+'/task',{id:row.id,expectedRevision:row.revision,title,requestKey}),
}

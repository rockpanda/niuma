export interface MaterialGroup<T>{id:string;rows:readonly T[]}
/** Shared material pager. A disappearing group resets the page instead of
 * showing an empty list for a populated period. Page indexes are zero based. */
export function materialPage<T,G extends MaterialGroup<T>>(groups:readonly G[],selected:string,page:number,pageSize:number,preferred=''){
  const current=groups.find(group=>group.id===selected)??groups.find(group=>group.id===preferred)??groups[0]
  if(!current)return {current:undefined,page:0,pages:0,first:0,rows:[] as T[]}
  const size=Math.max(1,Math.trunc(pageSize)||1),pages=Math.ceil(current.rows.length/size)
  const index=current.id===selected?Math.max(0,Math.min(Math.trunc(page)||0,pages-1)):0
  return {current,page:index,pages,first:index*size,rows:current.rows.slice(index*size,(index+1)*size)}
}
export function groupProjectMaterials<T extends {projectId:string|null;projectName:string|null;listId:string|null;listName:string|null}>(items:readonly T[]){
  const groups=new Map<string,{id:string;name:string;rows:T[]}>()
  for(const item of items){const id=item.projectId?'project:'+item.projectId:item.listId?'list:'+item.listId:'unassigned';const group=groups.get(id)||{id,name:item.projectName||item.listName||'未分配',rows:[]};group.rows.push(item);groups.set(id,group)}
  return [...groups.values()]
}

import type {Task} from '../api/types'

export const normalizeSearch=(value?:string|null)=>(value??'').normalize('NFKC').trim().toLowerCase()

export function matchesTaskSearch(task:Task,query:string,project?:string,list?:string){
  if(!query)return true
  if(/^#\d+$/.test(query))return '#'+task.number===query
  const matches=(value?:string|null)=>normalizeSearch(value).includes(query)
  return matches('#'+task.number)||matches(task.title)||matches(task.notes)||
    matches(project)||matches(list)||!!task.steps?.some(step=>matches(step.title))
}

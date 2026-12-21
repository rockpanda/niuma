import type { CatalogEntry, SavedFilter } from '../../api/types'
import type { FilterFormModel } from './model'

export type FilterFields = Omit<SavedFilter,'id'|'revision'>
export const emptyFilter = (): FilterFields => ({name:'',query:'',tag:'',list:'all',state:'all',priority:'all',dateMode:'all',from:'',to:'',milestone:false,attachment:false})
const presetFields: [string,Partial<FilterFields>][] = [
  ['open',{name:'待完成',state:'open'}], ['high',{name:'高优先级待办',state:'open',priority:'high'}],
  ['late',{name:'已逾期',dateMode:'late'}], ['week',{name:'未来 7 天',dateMode:'week'}],
  ['done',{name:'已完成',state:'done'}], ['undated',{name:'未安排日期',dateMode:'none'}],
]
export const presetFilters = () => presetFields.map(([id,rule])=>['preset:'+id,{...emptyFilter(),...rule}] as const)
export const savedFilterId=(id:string)=>'saved:'+id
export function filterEntries(saved:readonly SavedFilter[],calendar=false,allValue='') {
  return [{value:allValue,label:'全部任务'},...presetFilters().filter(([,rule])=>!calendar||rule.dateMode!=='none').map(([value,rule])=>({value,label:rule.name})),...saved.map(rule=>({value:savedFilterId(rule.id),label:rule.name}))]
}
export function resolveFilter(saved:readonly SavedFilter[],value:string) {
  if(value.startsWith('saved:'))return saved.find(rule=>savedFilterId(rule.id)===value)
  return presetFilters().find(([id])=>id===value||id==='preset:'+value)?.[1]
}
export function filterFormModel(rule:FilterFields,lists:readonly CatalogEntry[],editing=false):FilterFormModel {
  const listChoices:[string,string][]=[['all','全部清单'],['inbox','收集箱'],...lists.map(l=>['list:'+l.id,l.name+(l.deletedAt?'（历史移除）':l.archivedAt?'（已归档）':'')] as [string,string])]
  if(rule.list.startsWith('list:')&&!listChoices.some(([id])=>id===rule.list))listChoices.push([rule.list,'已删除的清单'])
  return {rule,editing,selects:[
    {name:'list',label:'所属清单',options:listChoices},
    {name:'state',label:'状态',options:[['all','全部状态'],['open','未完成'],['todo','待处理'],['doing','进行中'],['waiting','等反馈'],['done','已完成']]},
    {name:'priority',label:'优先级',options:[['all','所有优先级'],['high','高优先级'],['medium','中优先级'],['low','低优先级'],['none','无优先级']]},
    {name:'dateMode',label:'日期范围',options:[['all','所有日期'],['today','今天'],['week','最近 7 天'],['late','已逾期'],['none','无日期'],['range','自定义区间']]},
  ]}
}
export function filterWrite(fields:FilterFields,previous?:SavedFilter) {
  const {name,query,tag,list,state,priority,dateMode,milestone,attachment}=fields
  return {name:name.trim(),query:query.trim(),tag:tag.trim(),list,state,priority,dateMode,milestone,attachment,from:fields.dateMode==='range'?fields.from:'',to:fields.dateMode==='range'?fields.to:'',...(previous?{id:previous.id,expectedRevision:previous.revision}:{})}
}

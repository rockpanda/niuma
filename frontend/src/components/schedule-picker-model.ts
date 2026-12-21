import { validDay } from '../composables/dates.ts'
export type ScheduleKind = 'date' | 'time' | 'datetime-local'
export interface ScheduleLimits { min?: string; max?: string; required?: boolean }
export const scheduleMin = '1900-01-01'
export const scheduleMax = '9999-12-31'
export function scheduleDayAllowed(day: string, {min,max}: ScheduleLimits = {}) {
  return validDay(day) && day >= scheduleMin && day <= scheduleMax && (!min || day >= min.slice(0,10)) && (!max || day <= max.slice(0,10))
}
export const clockValues = (count: number) => Array.from({length:count},(_,i)=>String(i).padStart(2,'0'))
export function scheduleParts(kind: ScheduleKind,value: string) {
  const [hour='',minute=''] = (kind==='time'?value:value.slice(11)).split(':')
  return {day:kind==='time'?'':value.slice(0,10),hour,minute:minute.slice(0,2)}
}
export function scheduleValue(kind:ScheduleKind,day:string,hour:string,minute:string,limits:ScheduleLimits={}) {
  const normalized=day.trim().replaceAll('/','-')
  if(kind!=='time'&&!scheduleDayAllowed(normalized,limits))return {error:'请输入范围内的有效日期',field:'date'} as const
  if(kind==='date')return {value:normalized} as const
  if(kind==='time'&&!hour&&!minute&&!limits.required)return {value:''} as const
  if(!/^([01]\d|2[0-3])$/.test(hour))return {error:'请选择小时',field:'hour'} as const
  if(!/^[0-5]\d$/.test(minute))return {error:'请选择分钟',field:'minute'} as const
  const value=(kind==='time'?'':normalized+'T')+hour+':'+minute
  if((limits.min&&value<limits.min)||(limits.max&&value>limits.max))return {error:'请选择范围内的时间',field:'hour'} as const
  return {value} as const
}

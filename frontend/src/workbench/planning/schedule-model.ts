import { pastDeadline, taskOnCalendarDay, taskInUpcoming, type ScopedTask } from '../../composables/task-scope.ts'
import { shiftDay } from '../../composables/dates.ts'
export interface CalendarTask extends ScopedTask {startTime?:string|null; title?:string;notes?:string;tags?:string;steps?:readonly {title:string}[];priority?:string;milestone?:boolean;stage?:string;attachments?:readonly unknown[]}
export interface CalendarRule {name?:string;query?:string;tag?:string;list?:string;state?:string;priority?:string;dateMode?:string;from?:string;to?:string;milestone?:boolean;attachment?:boolean}
const minuteOf=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5))
export function calendarInterval(t:CalendarTask,day:string){
  if((!t.time&&!t.startTime)||!taskOnCalendarDay(t,day))return null
  if(!t.startDate||!t.date||t.startDate===t.date&&(!t.startTime||!t.time)){
    const start=minuteOf(t.startTime||t.time!);return {start,end:Math.min(start+20,1440),point:true}
  }
  return {start:day===t.startDate&&t.startTime?minuteOf(t.startTime):0,end:day===t.date&&t.time?minuteOf(t.time):1440,point:false}
}
export function placeCalendarIntervals<T extends CalendarTask>(items:readonly T[],day:string){
  const lanes:number[]=[];const events=items.flatMap(t=>{const span=calendarInterval(t,day);return span?[{t,...span,lane:0}]:[]}).sort((a,b)=>a.start-b.start||b.end-a.end)
  for(const e of events){const available=lanes.findIndex(end=>end<=e.start);e.lane=available<0?lanes.length:available;lanes[e.lane]=Math.max(e.start+25,e.end)}
  return {events,laneCount:Math.max(1,lanes.length)}
}
export function calendarRuleMatches(t:CalendarTask,rule:CalendarRule|null|undefined,asOf:string,listName=''){
  const today=asOf.slice(0,10)
  if(!rule)return true
  const query=(rule.query||'').trim().toLocaleLowerCase(),tag=(rule.tag||'').trim().toLocaleLowerCase()
  if(query&&![t.title,t.notes,t.tags,listName,...(t.steps||[]).map(s=>s.title)].some(s=>(s||'').toLocaleLowerCase().includes(query)))return false
  if(tag&&!(t.tags||'').split(/[，,]/).some(v=>v.trim().toLocaleLowerCase()===tag))return false
  if(rule.list==='inbox'&&t.list||rule.list?.startsWith('list:')&&t.list!==rule.list.slice(5))return false
  if(rule.state==='open'?t.done:rule.state&&rule.state!=='all'&&(t.done?'done':t.stage||'todo')!==rule.state)return false
  if(rule.priority&&rule.priority!=='all'&&t.priority!==rule.priority)return false
  if(rule.milestone&&!t.milestone||rule.attachment&&!t.attachments?.length)return false
  if(rule.dateMode==='today')return taskOnCalendarDay(t,today)
  if(rule.dateMode==='week')return taskInUpcoming(t,today,shiftDay(today,6))
  if(rule.dateMode==='late')return !t.done&&!t.closedAt&&!t.deletedAt&&pastDeadline(t.date,t.time,asOf)
  if(rule.dateMode==='none')return !t.date&&!t.startDate
  if(rule.dateMode==='range'){const first=t.startDate||t.date,last=t.date||t.startDate;return Boolean(first&&last&&(!rule.from||last>=rule.from)&&(!rule.to||first<=rule.to))}
  return true
}

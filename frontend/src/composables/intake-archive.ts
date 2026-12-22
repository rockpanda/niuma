const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'})
const monthFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long'})
export function intakeDay(stamp:string|number|null|undefined){if(stamp===null||stamp===undefined||stamp==='')return 'unknown';const d=new Date(stamp);return Number.isFinite(d.getTime())?dayFormat.format(d):'unknown'}
export function intakeMonth(stamp:string|number|null|undefined){const day=intakeDay(stamp);return day==='unknown'?day:day.slice(0,7)}
export function archiveMonthLabel(value:string){return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)?monthFormat.format(new Date(value+'-01T12:00:00Z')):'日期待核对'}
export function archiveMonths(known:readonly string[],loaded:readonly (string|number|null|undefined)[]){return [...new Set([...known,...loaded.map(intakeMonth)].filter(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)))].sort().reverse()}
export function groupIntakeRows<T>(rows:readonly T[],stamp:(row:T)=>string|number|null|undefined,unit:'day'|'month'){
  const groups=new Map<string,T[]>();for(const row of rows){const key=(unit==='day'?intakeDay:intakeMonth)(stamp(row)),bucket=groups.get(key)||[];bucket.push(row);groups.set(key,bucket)}
  return [...groups].map(([key,rows])=>({key,label:key==='unknown'?'日期待核对':unit==='month'?archiveMonthLabel(key):key,rows}))
}

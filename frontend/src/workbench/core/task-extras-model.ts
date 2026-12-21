import type {Task,TaskInput} from '../../api/types'
export const taskRepeatOptions=[{value:'none',label:'不重复'},{value:'daily',label:'每天'},{value:'weekdays',label:'工作日'},{value:'weekly',label:'每周'},{value:'monthly',label:'每月'}]
export const taskReminderOptions=[{value:'start',label:'开始时'},{value:'due',label:'截止时'},{value:'at',label:'指定时间'},{value:'5',label:'截止前 5 分钟'},{value:'10',label:'截止前 10 分钟'},{value:'30',label:'截止前 30 分钟'},{value:'60',label:'截止前 1 小时'},{value:'1440',label:'截止前 1 天'},{value:'10080',label:'截止前 1 周'}]
type MomentFields={date:string;time:string}
type EditorStep=MomentFields&{id:string;title:string;done:boolean}
type EditorReminder=MomentFields&{id:string;kind:string}
export interface TaskExtras {tags:string;repeat:string;steps:EditorStep[];reminders:EditorReminder[]}
const momentFields=(value?:string):MomentFields=>({date:value?.slice(0,10)??'',time:value?.slice(11,16)??''})
export function taskExtras(task?:Task,initial?:Partial<TaskInput>):TaskExtras {
  const source=task??initial
  return {tags:source?.tags??'',repeat:source?.repeat??'none',steps:(source?.steps??[]).map(step=>({id:step.id,title:step.title,done:step.done,...momentFields(step.alert)})),reminders:(source?.reminders??[]).map(reminder=>({id:reminder.id,kind:reminder.kind,...momentFields(reminder.at)}))}
}
export function taskExtrasPayload(extras:TaskExtras,startDate:string,dueDate:string){
  if(extras.repeat!=='none'&&!dueDate)throw Error('设置重复前，请先选择截止日期。')
  if(extras.steps.some(s=>!s.title.trim()))throw Error('请输入子任务名称，或移除空白子任务。')
  if(extras.steps.some(s=>s.date&&!s.time))throw Error('子任务提醒需选择日期与时间，或清除提醒日期。')
  if(extras.reminders.some(r=>r.kind==='at'&&(!r.date||!r.time)))throw Error('指定提醒需要日期和时间。')
  if(extras.reminders.some(r=>r.kind==='start'&&!startDate))throw Error('使用开始时提醒前，请先选择开始日期。')
  if(extras.reminders.some(r=>r.kind!=='start'&&r.kind!=='at'&&!dueDate))throw Error('使用截止提醒前，请先选择截止日期。')
  return {tags:extras.tags.trim(),repeat:extras.repeat,
    steps:extras.steps.map(s=>({id:s.id,title:s.title.trim(),done:s.done,...(s.date?{alert:s.date+'T'+s.time}:{})})),
    reminders:extras.reminders.map(r=>({id:r.id,kind:r.kind,at:r.kind==='at'?r.date+'T'+r.time:''}))}
}

import type {TaskActivity} from '../../api/types'

const labels:Record<string,string>={created:'创建任务',updated:'更新任务',progress:'记录进展',checklist:'更新子任务',attachments:'附件变更',
  complete:'完成任务',reopen:'重新打开任务',close:'关闭任务',restore:'恢复任务',delete:'删除任务'}
const fields:Record<string,string>={title:'任务名称',notes:'备注',priority:'优先级',listId:'清单',projectId:'项目',status:'状态',startDate:'开始日期',startTime:'开始时间',dueDate:'截止日期',dueTime:'截止时间',milestone:'交付节点',tags:'标签',steps:'子任务',repeat:'重复',reminders:'提醒'}
const board:Record<string,string>={todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成'}

export function activityMessage(row:Pick<TaskActivity,'kind'|'detail'>) {
  const label=labels[row.kind]??'任务动态'
  let detail=typeof row.detail==='string'?row.detail.trim():''
  if(row.kind==='updated') {
    detail=detail.startsWith('board:')?'状态 → '+(board[detail.slice(6)]??detail.slice(6)):
      detail.split(',').map(field=>fields[field]??field).join('、')
  }
  return row.kind==='legacy'&&detail?detail:detail?label+'：'+detail:label
}

export function activityTime(whenAt:number){
  if(!Number.isFinite(whenAt))return '时间未记录'
  return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(whenAt))
}

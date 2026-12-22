import {inTransaction} from './sqlite.mjs';
import {scheduledTaskAlerts} from './task-schedule.mjs';

export function createTaskReminderService(db,tasks,{clock=Date.now}={}) {
  const read=db.prepare("SELECT entity_id AS alertId,occurred_at AS readAt FROM audit_logs WHERE operation='task_reminder_read'");
  const write=db.prepare("INSERT INTO audit_logs(id,operation,entity_type,entity_id,occurred_at,detail_json) VALUES(?,'task_reminder_read','task',?,?,'{}') ON CONFLICT(id) DO NOTHING");
  const archived=db.prepare('SELECT id FROM lists WHERE archived_at IS NOT NULL OR deleted_at IS NOT NULL');
  function list(taskRows=tasks.list()) {
    const excluded=new Set(archived.all().map(row=>row.id));
    const acknowledged=new Map(read.all().map(r=>[r.alertId,r.readAt]));
    return taskRows.filter(task=>!excluded.has(task.listId)).flatMap(scheduledTaskAlerts)
      .map(row=>({...row,readAt:acknowledged.get(row.id)??null}))
      .sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
  }
  function mark({id}={}) {
    if(typeof id!=='string'||id.length>6000||!id)throw Object.assign(Error('无效的提醒编号'),{status:400});
    return inTransaction(db,()=>{
      const row=list().find(item=>item.id===id);
      const now=clock();
      if(!row||row.at>now)throw Object.assign(Error('提醒不存在或尚未到期'),{status:409});
      if(row.readAt===null)write.run('reminder-read:'+id,id,now);
      return {id,readAt:row.readAt??now};
    });
  }
  return {list,mark};
}

import { getLegacyWechatHistory } from './legacy-wechat-sync.mjs';
const fail=message=>{throw Object.assign(Error(message),{status:400});};

export function getPreviewOperations(db,{kind='notifications',page=1,includeLegacyWechat=true}={}) {
  if(!['notifications','jobs'].includes(kind)) fail('运行记录类型无效');
  const requested=Number(page);
  if(!Number.isSafeInteger(requested)||requested<1||requested>100000) fail('页码无效');
  const table=kind==='notifications'?'notifications':'automation_jobs';
  const size=20,total=db.prepare('SELECT count(*) AS count FROM '+table).get().count;
  const pages=Math.max(1,Math.ceil(total/size)),actual=Math.min(requested,pages);
  const counts=Object.fromEntries(db.prepare('SELECT state,count(*) AS count FROM '+table+' GROUP BY state').all().map(row=>[row.state,row.count]));
  // Binding references, provider receipts and idempotency keys are internal.
  const items=kind==='notifications'?
    db.prepare(`SELECT id,channel,CASE WHEN schedule_key LIKE 'weekly:%' THEN 'weekly-report' WHEN schedule_key LIKE 'daily:%' THEN 'daily-report' WHEN schedule_key LIKE 'brief:%' THEN 'daily-brief' WHEN schedule_key LIKE 'command:%' THEN 'command-receipt' ELSE 'task-reminder' END AS kind,state,attempt,attempted_at AS attemptedAt,failure_code AS failureCode FROM notifications ORDER BY coalesce(attempted_at,0) DESC,id LIMIT ? OFFSET ?`).all(size,(actual-1)*size):
    db.prepare('SELECT id,kind,state,attempt,run_after AS runAfter,lease_until AS leaseUntil,last_error_code AS failureCode FROM automation_jobs ORDER BY run_after DESC,id LIMIT ? OFFSET ?').all(size,(actual-1)*size);
  return {kind,page:actual,pages,total,counts,items,...(includeLegacyWechat?{legacyWechat:getLegacyWechatHistory(db)}:{})};
}

import { inTransaction } from './sqlite.mjs';
import { planLegacyWechatCommands } from './legacy-wechat-commands.mjs';
import { reconcileLegacyWechatOutbound } from './legacy-wechat-outbound.mjs';

function ensureSameWorkspace(db,browser,server) {
  const registry=server?.taskNumberRegistry?.entries;
  if(!Array.isArray(browser?.tasks)||!registry||typeof registry!=='object'||Array.isArray(registry)) {
    throw Error('需要同一旧工作区导出的任务和服务端编号，以核对快照归属');
  }
  const number=db.prepare('SELECT number FROM task_numbers WHERE task_id=?');
  let matched=0;
  for(const task of browser.tasks) {
    if(typeof task?.id!=='string'||!Object.hasOwn(registry,task.id)) continue;
    const expected=registry[task.id], local=number.get(task.id)?.number;
    if(local===undefined) continue;
    if(!Number.isSafeInteger(expected)||expected<1||expected!==local) throw Error('编号不一致，未同步历史');
    matched++;
  }
  if(!matched) throw Error('未匹配到同一工作区的历史编号，未同步');
}

export function applyLegacyWechatHistory(db,{browser={},server={},verifyWorkspace=false}={}) {
  return inTransaction(db,()=>{
    if(verifyWorkspace) ensureSameWorkspace(db,browser,server);
    const tasks=db.prepare('SELECT id,status,deleted_at AS deletedAt FROM tasks').all();
    const activity=db.prepare(`SELECT kind,detail FROM task_activities WHERE task_id=? AND recorded_at>?
      AND (kind IN ('complete','close') OR (kind='legacy' AND (detail LIKE '状态：% → 已完成' OR detail='已通过微信关闭任务')))`);
    const laterStatusEvidence=(id,after,next)=>activity.all(id,after).some(row=>next==='done'?
      row.kind==='complete'||row.kind==='legacy'&&/^状态：[^→]+ → 已完成$/u.test(row.detail):
      row.kind==='close'||row.kind==='legacy'&&row.detail==='已通过微信关闭任务');
    const commands=planLegacyWechatCommands({queue:server.weixinTaskUpdates,receipts:browser.wechatTaskUpdateReceipts,tasks,laterStatusEvidence});
    // An explicit later transition can resolve a prior conflict, but still never replays a command.
    const insert=db.prepare(`INSERT INTO audit_logs VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET detail_json=excluded.detail_json
      WHERE audit_logs.operation=excluded.operation AND json_extract(audit_logs.detail_json,'$.state')='conflict'
        AND json_extract(excluded.detail_json,'$.state')='superseded'`);
    for(const row of commands.rows) insert.run(...row);
    const outbound=reconcileLegacyWechatOutbound(db,server);
    const current=getLegacyWechatHistory(db);
    return {...current,unindexedCommands:Math.max(0,commands.counts.unsupported-commands.rows.filter(row=>JSON.parse(row[5]).state==='unsupported').length),skippedOutbound:outbound.skipped};
  });
}
export function getLegacyWechatHistory(db) {
  const group=(operation,column,where='')=>{
    const rows=db.prepare('SELECT '+column+' AS category,count(*) AS n FROM audit_logs WHERE operation=? '+where+' GROUP BY category').all(operation);
    return Object.fromEntries(rows.filter(row=>typeof row.category==='string').map(row=>[row.category,row.n]));
  };
  return {
    commands:group('legacy_weixin_command',"json_extract(detail_json,'$.state')"),
    outbound:group('legacy_wechat_outbound',"json_extract(detail_json,'$.state')","AND entity_type IN ('schedule','send')"),
  };
}

// Provider callbacks are injected by a future, independently authorized host.
// No environment/credential reads, HTTP route, timers, remote calls or live setup.
import {createHash} from 'node:crypto';
import {createIntakeAutomation} from './intake-automation.mjs';
import {createJobService} from './job-service.mjs';
import {inTransaction} from './sqlite.mjs';

const digest=values=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
const id=value=>typeof value==='string'&&value.length>0&&value.length<=180&&!/[\s\p{C}]/u.test(value);
const reject=(status,message)=>{throw Object.assign(Error(message),{status});};

export function createChannelRehearsal(db,{isolated,channel,trial,account,bot,approvedAt,expiresAt,clock=Date.now,
  send,deadlineMs=10000}={}) {
  if(isolated!==true||!['weixin','dingtalk'].includes(channel)||typeof trial!=='string'||!/^trial-[a-z0-9-]{12,64}$/.test(trial)||
    !id(account)||!id(bot)||account===bot||!Number.isSafeInteger(approvedAt)||!Number.isSafeInteger(expiresAt)||
    expiresAt<=approvedAt||expiresAt-approvedAt>15*60000||
    !(send===undefined||typeof send==='function'&&channel==='weixin')||
    !Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>15000)reject(400,'测试需指定独立单聊、唯一试验编号与最多 15 分钟的窗口');
  const scope='channel-rehearsal:'+digest([channel,trial,account,bot]);
  const scopeKey='channel-rehearsal:'+trial;
  const stamp=()=>{const now=clock();if(now<approvedAt||now>=expiresAt)reject(409,'测试窗口尚未开始或已经结束');return now;};
  const row=db.prepare('SELECT detail_json FROM audit_logs WHERE id=?');
  const insert=db.prepare('INSERT INTO audit_logs(id,operation,entity_type,entity_id,occurred_at,detail_json) VALUES(?,?,?,?,?,?)');
  function binding(now) {
    const original=row.get(scopeKey);
    const own={scope,approvedAt,expiresAt};
    if(!original){insert.run(scopeKey,'channel_rehearsal','message',scope,now,JSON.stringify(own));return;}
    const saved=JSON.parse(original.detail_json);
    if(saved.scope!==scope||saved.approvedAt!==approvedAt||saved.expiresAt!==expiresAt)
      reject(409,'该测试编号已绑定另一身份或授权窗口');
  }
  const intake=createIntakeAutomation(db,{clock});
  const jobs=createJobService(db,{clock,maxAttempts:1});
  const incoming='请整理'+trial+'验收资料';
  const outgoing='【牛马罗盘验收】已接收本次独立测试消息。';
  const evidence=db.prepare("SELECT 1 FROM messages WHERE channel=? AND source_scope=? AND deleted_at IS NULL");
  const received=rowKey=>db.prepare("SELECT source_id FROM messages WHERE channel=? AND source_scope=? AND deleted_at IS NULL LIMIT 1").get(channel,rowKey);
  let receiving=false;
  // Only the transport's verified and normalized event may be accepted. No
  // incoming receipt triggers a network send or forwards content to a model.
  async function receiveVerified(event) {
    const now=stamp();
    if(event?.channel!==channel||event.account!==account||event.bot!==bot||
      event.direct!==true||!id(event.id)||event.text!==incoming||!Number.isSafeInteger(event.at)||
      event.at<approvedAt||event.at>now||event.at>=expiresAt)return {state:'ignored'};
    inTransaction(db,()=>binding(now));
    const sourceId='rehearsal:'+digest([channel,event.id]);
    const prior=received(scope);
    if(receiving||prior&&prior.source_id!==sourceId)return {state:'ignored'};
    receiving=true;
    try {
      const result=await intake.receive({kind:channel,scope,id:sourceId,body:incoming});
      return {state:result.state,taskNumbers:(result.tasks??(result.task?[result.task]:[])).map(task=>task.number)};
    } finally {receiving=false;}
  }
  async function sendOnce({confirmed=false}={}) {
    const now=stamp();
    if(confirmed!==true||!send)reject(403,'必须单独确认本人微信测试发送');
    const [receipt,reserved]=inTransaction(db,()=>{
      binding(now);
      if(!evidence.get(channel,scope))reject(409,'未见该测试身份的合格单聊消息');
      const prior=jobs.queueNotification({channel:'simulation',bindingRef:scope,scheduleKey:'channel-rehearsal:'+trial});
      return [prior,jobs.reserveNotification(prior.id)];
    });
    const summary=r=>({id:r.id,status:{sent:'accepted',unknown:'unknown',failed:'rejected'}[r.state]??r.state,attempt:r.attempt});
    if(!reserved)return summary(receipt);
    const controller=new AbortController();
    let result,timer;
    try {
      result=await Promise.race([Promise.resolve().then(()=>send({recipient:account,bot,id:reserved.id,text:outgoing},controller.signal)),
        new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},deadlineMs);})]);
    }catch{}finally {clearTimeout(timer);}
    const status=result?.status;
    const outcome=status==='accepted'?'sent':['rejected','expired'].includes(status)?'failed':'unknown';
    return summary(jobs.settleNotification({id:reserved.id,attempt:reserved.attempt,outcome,code:'REHEARSAL_REJECTED'}));
  }
  return {receiveVerified,sendOnce,incoming};
}

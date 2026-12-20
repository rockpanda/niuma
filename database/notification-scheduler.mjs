import {createHash} from 'node:crypto';
import {createJobService} from './job-service.mjs';
import {legacyWechatScheduleKey} from './legacy-wechat-outbound.mjs';
import {createTaskService} from './task-service.mjs';
import {createTaskReminderService} from './task-reminder-service.mjs';
import {createReportService} from './report-service.mjs';
import {inTransaction} from './sqlite.mjs';

const minute=60000, day=1440*minute, zone=480*minute;
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const localDay=ms=>new Date(ms+zone).toISOString().slice(0,10);
const moment=(date,time)=>Date.parse(date+'T'+time+':00+08:00');
const isTime=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const labels={todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成'};
const beijing=ms=>new Date(ms+zone).toISOString().slice(0,16).replace('T',' ');
const title=value=>String(value).replace(/\s+/g,' ').trim().slice(0,110);
function policyValues(policy) {
  const {leadHours=[24,2],dailyBriefTime='22:00',weekly=null,graceMinutes=30}=policy??{};
  if(!Array.isArray(leadHours)||leadHours.length>8||leadHours.some(x=>!Number.isFinite(x)||x<0||x>168||!Number.isInteger(x*60))||
     dailyBriefTime!==null&&!isTime(dailyBriefTime)||weekly!==null&&(!Number.isInteger(weekly?.weekday)||weekly.weekday<0||weekly.weekday>6||!isTime(weekly.time))||
     !Number.isInteger(graceMinutes)||graceMinutes<1||graceMinutes>120)throw new TypeError('无效的通知时间设置');
  return {leadHours:[...new Set(leadHours)],dailyBriefTime,weekly:weekly&&{...weekly},grace:graceMinutes*minute};
}
function capLines(lines) {
  const kept=[];let length=0;
  for(const line of lines) {
    if(length+line.length+1>1770){kept.push('其余任务请在牛马罗盘中查看。');break;}
    kept.push(line);length+=line.length+1;
  }
  return kept.join('\n');
}

// A verified single-recipient transport must be injected explicitly. This module
// never accesses live credentials, performs HTTP, or chooses a recipient itself.
export function createNotificationScheduler(db,{binding,send,clock=Date.now,policy,
  retryMs=30000,leaseMs=60000,readPolicy,deliveryTimeoutMs=10000,maxAttempts=3,batchSize=12}={}) {
  if(!binding||!['weixin','dingtalk','simulation'].includes(binding.channel)||typeof binding.ref!=='string'||
    !binding.ref.trim()||binding.ref.length>160||typeof send!=='function')throw new TypeError('需要固定的已验证通知绑定与发送器');
  if(!Number.isInteger(batchSize)||batchSize<1||batchSize>50||!Number.isSafeInteger(deliveryTimeoutMs)||
    deliveryTimeoutMs<=0||deliveryTimeoutMs>=leaseMs||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3||retryMs<1)throw new TypeError('无效的通知工作器限制');
  const {channel,ref}=binding, defaultOptions=policyValues(policy);
  const tasks=createTaskService(db,{clock}), reminders=createTaskReminderService(db,tasks,{clock});
  const reports=createReportService(db,{clock});
  const jobs=createJobService(db,{clock,retryMs,leaseMs,maxAttempts});
  const scope=sha([channel,ref])+':', kind='notification-dispatch';
  const waiting=db.prepare("SELECT id,idempotency_key AS key FROM automation_jobs WHERE kind=? AND substr(idempotency_key,1,?)=? AND (state='queued' OR (state='running' AND lease_until<=?))");
  const archived=db.prepare('SELECT id FROM lists WHERE archived_at IS NOT NULL OR deleted_at IS NOT NULL');
  const personal=db.prepare("SELECT id FROM lists WHERE name='个人事务'");
  let ticking=false;

  function plans(now) {
    const setting=readPolicy?.();
    const plan=new Map();
    if(setting?.enabled===false)return plan;
    const policyIdentity=setting?JSON.stringify(setting):null;
    const options=setting?policyValues(setting):defaultOptions;
    const excluded=new Set(archived.all().map(x=>x.id));
    const visible=tasks.list().filter(x=>!excluded.has(x.listId));
    const open=new Map(visible.filter(x=>x.status!=='done').map(x=>[x.id,x]));
    const add=(scheduleKey,at,body,type,alternate)=>{
      const since=Math.max(setting?.enabledSince??0,type==='deadline'?setting?.deadlineSince??0:type==='brief'?setting?.briefSince??0:0);
      if(!Number.isSafeInteger(at)||at>now||at<now-options.grace||(since&&at<=since))return false;
      const key=scope+sha(scheduleKey);
      if(!plan.has(key))plan.set(key,{key,scheduleKey,at,type,body,alternate,policyIdentity});
      return true;
    };
    const taskReminderKey=(id,at)=>'reminder:'+sha(['task',id,null,at]);
    const deadlineKey=(task,deadline,offset)=>legacyWechatScheduleKey({kind:'due',taskId:task.id,deadline,offset});
    const deadlinePlan=(task,deadline,offset)=>{
      if(now>=deadline&&offset>0)return false;
      const at=deadline-offset*60*minute;
      return add(deadlineKey(task,deadline,offset),at,
        ()=>capLines(['【牛马罗盘】任务截止提醒','#'+task.number+' '+title(task.title),'截止 '+beijing(deadline)+'（北京时间）']), 'deadline',taskReminderKey(task.id,at));
    };
    for(const task of open.values()) {
      if(!task.dueDate||!task.dueTime)continue;
      const deadline=moment(task.dueDate,task.dueTime);
      for(const offset of options.leadHours) deadlinePlan(task,deadline,offset);
    }
    for(const row of reminders.list(visible)) {
      if(row.readAt!==null)continue;
      const task=open.get(row.taskId);
      if(!task)continue;
      const deadline=task.dueDate&&task.dueTime?moment(task.dueDate,task.dueTime):NaN;
      const offset=(deadline-row.at)/(60*minute);
      if(row.kind==='task'&&options.leadHours.includes(offset)&&deadlinePlan(task,deadline,offset))continue;
      const alternate=row.kind==='task'&&Number.isFinite(offset)&&offset>=0&&offset<=168?deadlineKey(task,deadline,offset):undefined;
      add('reminder:'+sha([row.kind,row.taskId,row.kind==='step'?row.id:null,row.at]),row.at,
        ()=>capLines(['【牛马罗盘】'+(row.kind==='step'?'子任务提醒':'任务提醒'),'#'+row.number+' '+title(row.title),
          '提醒时间 '+beijing(row.at)+'（北京时间）']), 'reminder',alternate);
    }
    function digest(type,date) {
      const material=reports.getMaterials(type==='weekly'?'weekly':'daily',date);
      const privateLists=new Set(personal.all().map(row=>row.id));
      const rows=material.items.filter(r=>r.status!=='closed'&&!excluded.has(r.listId)&&!privateLists.has(r.listId));
      const lines=['【牛马罗盘】'+date+(type==='weekly'?' 周报汇总（未润色）':' 每日简报')];
      const line=r=>'#'+r.number+' '+title(r.title)+'｜'+(labels[r.status]??'待处理');
      if(type==='weekly')return capLines([...lines,material.periodStart+' 至 '+material.periodEnd,...(rows.length?rows.map(line):['本周暂无记录'])]);
      const finished=rows.filter(r=>r.completedInPeriod);
      const active=rows.filter(r=>r.status!=='done');
      const tomorrow=localDay(moment(date,'00:00')+day);
      const planned=[...open.values()].filter(r=>!privateLists.has(r.listId)&&((r.startDate&&r.startDate<=tomorrow&&(r.dueDate??r.startDate)>=tomorrow)||r.dueDate===tomorrow));
      return capLines([...lines,'今日完成 '+finished.length+' 项',...finished.map(line),
        '今日未完成 '+active.length+' 项',...active.map(line),'明日安排 '+planned.length+' 项',...planned.map(line)]);
    }
    for(const date of [localDay(now-day),localDay(now)]) {
      if(options.dailyBriefTime)add('brief:'+date,moment(date,options.dailyBriefTime),()=>digest('brief',date),'brief');
      if(channel==='simulation'&&options.weekly&&new Date(moment(date,'12:00')+zone).getUTCDay()===options.weekly.weekday) {
        const periodEnd=reports.getMaterials('weekly',date).periodEnd;
        add('weekly:'+periodEnd,moment(date,options.weekly.time),()=>digest('weekly',date),'weekly');
      }
    }
    return plan;
  }

  function reserve(plan) {
    return inTransaction(db,()=>{
      if(readPolicy&&JSON.stringify(readPolicy())!==plan.policyIdentity)return null;
      const job=jobs.enqueue({kind,key:plan.key,runAfter:plan.at});
      if(!['running','queued'].includes(job.state))return null;
      const lease=jobs.claim({kind,key:plan.key});
      if(!lease)return null;
      const receipt=jobs.queueNotification({channel,bindingRef:ref,scheduleKey:plan.scheduleKey,alternate:plan.alternate});
      if(!receipt.id||receipt.state==='sent'){jobs.cancel(lease.id,receipt.id?'ALREADY_ACCEPTED':'HISTORICAL_RECEIPT');return null;}
      if(receipt.state==='unknown'){jobs.fail({...lease,code:'DELIVERY_UNKNOWN',retryable:false});return null;}
      const reserved=jobs.reserveNotification(receipt.id);
      if(!reserved){jobs.fail({...lease,code:'RETRY_NOT_READY',retryable:receipt.attempt<maxAttempts});return null;}
      return {lease,receipt:reserved};
    });
  }
  async function perform(plan,body,{lease,receipt}) {
    const controller=new AbortController();
    let timer,result;
    try {
      result=await Promise.race([
        Promise.resolve().then(()=>send({id:receipt.id,attempt:receipt.attempt,type:plan.type,text:body},controller.signal)),
        new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({outcome:'unknown'});},deliveryTimeoutMs);})
      ]);
    } catch {result={outcome:'unknown'};}
    finally {clearTimeout(timer);}
    const outcome=result?.outcome;
    const code=typeof result?.code==='string'&&/^[A-Z0-9_]{1,48}$/.test(result.code)?result.code:'SEND_FAILED';
    const providerReceipt=typeof result?.receipt==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(result.receipt)?result.receipt:null;
    inTransaction(db,()=>{
      if(outcome==='sent') {
        jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome,receipt:providerReceipt});
        jobs.complete(lease);
      } else if(outcome==='failed') {
        jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome,code});
        jobs.fail({...lease,code,retryable:result.retryable===true});
      } else {
        jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome:'unknown',code:'DELIVERY_UNKNOWN'});
        jobs.fail({...lease,code:'DELIVERY_UNKNOWN',retryable:false});
      }
    });
  }
  async function tick() {
    if(ticking)return {busy:true,sentAttempts:0};
    ticking=true;let attempts=0;
    try {
      const due=plans(clock());
      for(const row of waiting.all(kind,scope.length,scope,clock()))if(!due.has(row.key))jobs.cancel(row.id,'STALE_SCHEDULE');
      for(const plan of due.values()) {
        if(attempts>=batchSize)break;
        const latest=attempts?plans(clock()).get(plan.key):plan;
        if(!latest)continue;
        const body=latest.body(), reserved=reserve(latest);
        if(!reserved)continue;
        attempts++;
        await perform(latest,body,reserved);
      }
      return {busy:false,sentAttempts:attempts};
    } finally {ticking=false;}
  }
  return {tick};
}

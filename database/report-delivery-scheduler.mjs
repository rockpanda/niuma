import {createHash} from 'node:crypto';
import {createJobService} from './job-service.mjs';
import {performNotificationDelivery} from './notification-delivery.mjs';
import {createReportService} from './report-service.mjs';
import {legacyWechatScheduleKey,checkLegacyWechatOutbound} from './legacy-wechat-outbound.mjs';
import {inTransaction} from './sqlite.mjs';

const minute=60000,zone=480*minute;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isTime=time=>typeof time==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
const codes={discarded:'CANDIDATE_DISCARDED','model-unverified':'MODEL_UNVERIFIED',stale:'MATERIAL_CHANGED',
  'draft-changed':'DRAFT_CHANGED','invalid-body':'OUTPUT_INVALID'};
const resultCodes={failed:'GENERATION_FAILED',cancelled:'GENERATION_CANCELLED','too-large':'MATERIAL_TOO_LARGE'};
function validatePolicy(policy) {
  const {enabled=false,dailyTime=null,weeklyTime=null,weeklyDay=0,enabledSince=0,dailySince=0,weeklySince=0,graceMinutes=10}=policy??{};
  if(typeof enabled!=='boolean'||[dailyTime,weeklyTime].some(t=>t!==null&&!isTime(t))||
    !Number.isInteger(weeklyDay)||weeklyDay<0||weeklyDay>6||
    [enabledSince,dailySince,weeklySince].some(value=>!Number.isSafeInteger(value)||value<0)||!Number.isInteger(graceMinutes)||graceMinutes<1||graceMinutes>30)
    throw Error('无效的报告发送计划');
  return {enabled,dailyTime,weeklyTime,weeklyDay,enabledSince,dailySince,weeklySince,graceMinutes};
}

// An authorized binding and a verified-model candidate worker must be provided
// by the runtime. The preview only injects synthetic transport; no real credentials here.
export function createReportDeliveryScheduler(db,{worker,binding,send,readPolicy,clock=Date.now,
  retryMs=30000,leaseMs=60000,deliveryTimeoutMs=10000,maxAttempts=3,onStatus=()=>{}}={}) {
  if(typeof worker?.generate!=='function'||typeof worker?.deliveryPayload!=='function'||typeof readPolicy!=='function'||
    !binding||!['weixin','dingtalk','simulation'].includes(binding.channel)||typeof binding.ref!=='string'||
    !binding.ref.trim()||binding.ref.length>160||typeof send!=='function'||!Number.isSafeInteger(deliveryTimeoutMs)||
    deliveryTimeoutMs<1||deliveryTimeoutMs>=leaseMs||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3)
    throw Error('报告发送需要固定绑定、模型候选工作器及有效计划');
  const {channel,ref}=binding,kind='report-delivery',scope=digest([channel,ref])+':';
  const jobs=createJobService(db,{clock,retryMs,leaseMs,maxAttempts}),reports=createReportService(db,{clock});
  const existing=db.prepare('SELECT state FROM notifications WHERE channel=? AND binding_ref=? AND schedule_key=?');
  const pending=db.prepare("SELECT id,idempotency_key AS key FROM automation_jobs WHERE kind=? AND substr(idempotency_key,1,?)=? AND (state='queued' OR (state='running' AND lease_until<=?))");
  let ticking=false;
  function plans() {
    const policy=validatePolicy(readPolicy()),now=clock(),local=new Date(now+zone),day=local.toISOString().slice(0,10),rows=[];
    if(!policy.enabled)return rows;
    for(const [type,time] of [['daily',policy.dailyTime],['weekly',policy.weeklyTime]]) {
      if(!time||type==='weekly'&&local.getUTCDay()!==policy.weeklyDay)continue;
      const at=Date.parse(day+'T'+time+':00+08:00');
      if(at>now||now>=at+policy.graceMinutes*minute||at<=Math.max(policy.enabledSince,policy[type+'Since']))continue;
      const periodEnd=reports.getMaterials(type,day).periodEnd,scheduleKey=type+':'+periodEnd;
      rows.push({type,day,at,periodEnd,scheduleKey,key:scope+digest(scheduleKey),identity:JSON.stringify(policy)});
    }
    return rows;
  }
  function alreadyHandled(plan) {
    const prior=existing.get(channel,ref,plan.scheduleKey);
    if(prior?.state==='sent'||prior?.state==='unknown')return true;
    return channel==='weixin'&&checkLegacyWechatOutbound(db,{scheduleKey:legacyWechatScheduleKey({kind:plan.type,date:plan.periodEnd})}).blocked;
  }
  function runAfterGeneration(plan,result) {
    return inTransaction(db,()=>{
      const latest=plans().find(row=>row.key===plan.key&&row.identity===plan.identity);
      if(!latest||alreadyHandled(latest))return null;
      const candidate=result.candidate;
      // A model job still running/queued, or an empty period receiving new
      // materials, is not terminal. Leave it to the candidate worker.
      if(!candidate&&!resultCodes[result.state]){onStatus(plan,result.state,result.errorCode??null);return null;}
      const job=jobs.enqueue({kind,key:plan.key,runAfter:plan.at});
      if(!['queued','running'].includes(job.state))return null;
      if(!candidate){jobs.cancel(job.id,resultCodes[result.state]);onStatus(plan,result.state,result.errorCode??resultCodes[result.state]);return null;}
      const payload=worker.deliveryPayload({id:candidate.id});
      if(payload.state!=='ready'){const code=codes[payload.state]??'CANDIDATE_UNAVAILABLE';jobs.cancel(job.id,code);onStatus(plan,'cancelled',code);return null;}
      const lease=jobs.claim({kind,key:plan.key});
      if(!lease)return null;
      const row=jobs.queueNotification({channel,bindingRef:ref,scheduleKey:plan.scheduleKey});
      if(!row.id||row.state==='sent'||row.state==='unknown'){
        jobs.cancel(lease.id,row.id?'ALREADY_HANDLED':'HISTORICAL_RECEIPT');return null;
      }
      const receipt=jobs.reserveNotification(row.id);
      if(!receipt){jobs.fail({...lease,code:'RETRY_NOT_READY',retryable:row.attempt<maxAttempts});return null;}
      const adopted=worker.deliveryPayload({id:candidate.id,adopt:true});
      if(adopted.state!=='ready')throw Error('报告候选在预留事务中变化');
      return {lease,receipt,body:adopted.body};
    });
  }
  async function tick() {
    if(ticking)return {busy:true,sentAttempts:0};
    ticking=true;let attempts=0;
    try {
      const due=plans(),keys=new Set(due.map(plan=>plan.key));
      for(const row of pending.all(kind,scope.length,scope,clock()))if(!keys.has(row.key))jobs.cancel(row.id,'STALE_SCHEDULE');
      for(const plan of due) {
        const current=db.prepare('SELECT id,state,lease_until FROM automation_jobs WHERE kind=? AND idempotency_key=?').get(kind,plan.key);
        if(alreadyHandled(plan)){
          if(current&&(current.state==='queued'||current.state==='running'&&current.lease_until<=clock()))
            jobs.cancel(current.id,'ALREADY_HANDLED');
          continue;
        }
        if(current&&!['queued','running'].includes(current.state))continue;
        onStatus(plan,'generating');
        const result=await worker.generate({kind:plan.type,day:plan.day,refreshStale:true});
        if(!result.candidate&&['failed','cancelled','queued'].includes(result.state)&&worker.inspect){
          const detail=worker.inspect({kind:plan.type,day:plan.day});result.errorCode=detail.errorCode??null;
        }
        const reserved=runAfterGeneration(plan,result);
        if(!reserved)continue;
        attempts++;
        const outcome=await performNotificationDelivery(db,{jobs,send,type:plan.type,...reserved,deliveryTimeoutMs});
        const receipt=db.prepare('SELECT failure_code FROM notifications WHERE id=?').get(reserved.receipt.id);
        onStatus(plan,outcome,receipt?.failure_code??null);
      }
      return {busy:false,sentAttempts:attempts};
    }finally{ticking=false;}
  }
  return {tick};
}

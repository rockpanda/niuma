import { randomUUID } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';
import { checkLegacyWechatOutbound, legacyWechatScheduleKey } from './legacy-wechat-outbound.mjs';

const required = (value, name) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 240) throw new TypeError('Invalid '+name);
  return value;
};
const integer = (value, name, min=0) => {
  if (!Number.isSafeInteger(value) || value<min) throw new TypeError('Invalid '+name);
  return value;
};
const shape = row => row ? Object.fromEntries(Object.entries(row).map(([k,v])=>[k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),v])) : null;

export function createJobService(db,{clock=Date.now,id=randomUUID,maxAttempts=3,leaseMs=60_000,retryMs=30_000}={}) {
  integer(maxAttempts,'maxAttempts',1);
  integer(leaseMs,'leaseMs',1);
  integer(retryMs,'retryMs');
  const sql=(s,...args)=>db.prepare(s).run(...args);
  const one=(s,...args)=>shape(db.prepare(s).get(...args));
  const time=()=>integer(clock(),'clock');
  const get=id=>one('SELECT * FROM automation_jobs WHERE id=?',id);
  const getNotification=id=>one('SELECT * FROM notifications WHERE id=?',id);
  const transaction=fn=>inTransaction(db,fn);
  function enqueue({kind,key,runAfter=time()}) {
    required(kind,'kind'); required(key,'key'); integer(runAfter,'runAfter');
    return transaction(()=>{
      sql("INSERT INTO automation_jobs(id,kind,idempotency_key,state,run_after) VALUES(?,?,?,'queued',?) ON CONFLICT(kind,idempotency_key) DO NOTHING",id(),kind,key,runAfter);
      return one('SELECT * FROM automation_jobs WHERE kind=? AND idempotency_key=?',kind,key);
    });
  }
  function claim({kind,key}={}) {
    if (kind!==undefined) required(kind,'kind');
    if (key!==undefined) required(key,'key');
    return transaction(()=>{
      const now=time();
      sql("UPDATE automation_jobs SET state='failed',lease_until=NULL,last_error_code='LEASE_EXPIRED' WHERE state='running' AND lease_until<=? AND attempt>=? AND (? IS NULL OR kind=?) AND (? IS NULL OR idempotency_key=?)",now,maxAttempts,kind??null,kind??null,key??null,key??null);
      const row=one(`SELECT * FROM automation_jobs WHERE attempt<? AND
        ((state='queued' AND run_after<=?) OR (state='running' AND lease_until<=?))
        AND (? IS NULL OR kind=?) AND (? IS NULL OR idempotency_key=?) ORDER BY CASE state WHEN 'running' THEN lease_until ELSE run_after END,id LIMIT 1`,maxAttempts,now,now,kind??null,kind??null,key??null,key??null);
      if (!row) return null;
      sql("UPDATE automation_jobs SET state='running',attempt=attempt+1,lease_until=? WHERE id=?",integer(now+leaseMs,'leaseUntil'),row.id);
      return get(row.id);
    });
  }
  function finish({id,attempt,leaseUntil},code,retryable=false) {
    required(id,'id'); integer(attempt,'attempt',1); integer(leaseUntil,'leaseUntil',1);
    return transaction(()=>{
      const now=time(), retry=code!==null && retryable===true && attempt<maxAttempts;
      const state=code===null?'succeeded':retry?'queued':'failed';
      const result=sql(`UPDATE automation_jobs SET state=?, lease_until=NULL, last_error_code=?,
        run_after=CASE WHEN ? THEN ? ELSE run_after END
        WHERE id=? AND state='running' AND attempt=? AND lease_until=? AND lease_until>?`,
        state,code,Number(retry),retry?integer(now+retryMs,'retry time'):now,id,attempt,leaseUntil,now);
      return result.changes ? get(id) : null;
    });
  }
  function cancel(id,code=null) {
    required(id,'id');
    if(code!==null) required(code,'cancellation code');
    return transaction(()=>sql("UPDATE automation_jobs SET state='cancelled',lease_until=NULL,last_error_code=? WHERE id=? AND state IN ('queued','running')",code,id).changes ? get(id):null);
  }
  function historicalGate(channel,scheduleKey) {
    if (channel!=='weixin') return null;
    const legacy=/^[a-f0-9]{64}$/.test(scheduleKey)?scheduleKey:null;
    const semantic=/^(brief|daily|weekly):(\d{4}-\d{2}-\d{2})$/.exec(scheduleKey);
    let key=legacy;
    if(semantic) {
      try {key=legacyWechatScheduleKey({kind:semantic[1],date:semantic[2]});}
      catch {return null;}
    }
    if(!key) return null;
    const prior=checkLegacyWechatOutbound(db,{scheduleKey:key});
    return prior.blocked?prior:null;
  }
  function queueNotification({channel,bindingRef,scheduleKey,alternate}) {
    required(channel,'channel'); required(bindingRef,'bindingRef'); required(scheduleKey,'scheduleKey');
    return transaction(()=>{
      const historical=historicalGate(channel,scheduleKey)||(alternate&&historicalGate(channel,alternate));
      if(historical) return {id:null,...historical};
      if(alternate) {
        const prior=one("SELECT * FROM notifications WHERE channel=? AND binding_ref=? AND schedule_key=? AND state IN ('sent','unknown')",channel,bindingRef,alternate);
        if(prior)return prior;
      }
      sql("INSERT INTO notifications(id,channel,binding_ref,schedule_key,state) VALUES(?,?,?,?,'queued') ON CONFLICT(channel,binding_ref,schedule_key) DO NOTHING",id(),channel,bindingRef,scheduleKey);
      return one('SELECT * FROM notifications WHERE channel=? AND binding_ref=? AND schedule_key=?',channel,bindingRef,scheduleKey);
    });
  }
  function reserveNotification(id) {
    if(id===null) return null; // already blocked during queueing
    required(id,'id');
    return transaction(()=>{
      const current=getNotification(id);
      if(!current||historicalGate(current.channel,current.scheduleKey)) return null;
      const now=time();
      // Record unknown first. A crash around delivery cannot cause a duplicate send.
      const r=sql(`UPDATE notifications SET state='unknown',attempt=attempt+1,attempted_at=?,failure_code=NULL
        WHERE id=? AND attempt<? AND (state='queued' OR (state='failed' AND attempted_at<=?))`,now,id,maxAttempts,now-retryMs);
      return r.changes ? getNotification(id):null;
    });
  }
  function settleNotification({id,attempt,outcome,receipt=null,code=null}) {
    required(id,'id'); integer(attempt,'attempt',1);
    if (!['sent','unknown','failed'].includes(outcome)) throw new TypeError('Invalid notification outcome');
    if (outcome==='failed') required(code,'definite rejection code');
    if (receipt!==null) required(receipt,'receipt');
    return transaction(()=>{
      const r=sql("UPDATE notifications SET state=?, provider_receipt=?,failure_code=? WHERE id=? AND state='unknown' AND attempt=?",outcome,receipt,outcome==='failed'?code:null,id,attempt);
      return r.changes ? getNotification(id):null;
    });
  }
  return {enqueue,claim,get,complete:lease=>finish(lease,null),fail:lease=>finish(lease,required(lease.code,'code'),lease.retryable),
    cancel,queueNotification,reserveNotification,settleNotification,getNotification};
}

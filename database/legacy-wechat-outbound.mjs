import { createHash } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const receiptKey=/^[a-f0-9]{64}$/;
const sendKey=/^[a-z0-9-]{16,100}$/i;
const clock=/^\d{4}-\d{2}-\d{2}$/;
const validDay=s=>typeof s==='string'&&clock.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const integer=(v,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const states=new Map([['accepted','accepted'],['sent','accepted'],['unknown','unknown'],['sending','unknown'],['rejected','failed'],['expired','failed'],['failed','failed']]);
const preparation=new Set(['awaiting-sync','too-long','empty','model-unconfigured','model-failed']);
const priorities={failed:1,unknown:2,accepted:3};
const tagged=(kind,value)=>sha(JSON.stringify(['legacy-wechat-outbound',kind,value]));

export function legacyWechatScheduleKey({kind,date,taskId,deadline,offset}={}) {
  if(['brief','daily','weekly'].includes(kind)&&validDay(date)) return sha(kind+':'+date);
  if(kind==='due'&&typeof taskId==='string'&&taskId.length>=1&&taskId.length<=240&&integer(deadline)!==null&&
     Number.isFinite(offset)&&offset>=0&&offset<=168) return sha(JSON.stringify(['due',taskId,deadline,offset]));
  throw new TypeError('Invalid historical schedule identity');
}

export function reconcileLegacyWechatOutbound(db,legacy={}) {
  const pending=new Map();
  let skipped=0;
  const remember=(kind,key,metadata,rank=0)=>{
    const id=tagged(kind,key), old=pending.get(id);
    if(!old||rank>old.rank||rank===old.rank&&(metadata.at??0)>=(old.metadata.at??0)) pending.set(id,{id,kind,metadata,rank});
  };
  const delivery=(kind,key,row,attempts)=>{
    const state=states.get(row.status);
    if(!state) {skipped++;return;}
    remember(kind,key,{state,at:integer(row.at),attempts:integer(attempts,1000)},priorities[state]);
  };
  if(object(legacy.wechatReminderReceipts)) for(const [key,row] of Object.entries(legacy.wechatReminderReceipts)) {
    if(!receiptKey.test(key)||!object(row)){skipped++;continue;}
    delivery('schedule',key,row,row.attempts);
  }
  for(const [kind,row] of [['daily',legacy.wechatDailyLast],['weekly',legacy.wechatWeeklyLast]]) {
    if(row==null) continue;
    if(!object(row)||!validDay(row.end)){skipped++;continue;}
    if(preparation.has(row.status)) {
      remember('report-preparation',kind+':'+row.end,{kind,state:row.status,at:integer(row.at),attempts:integer(row.attempts,1000)});
    } else {
      delivery('schedule',legacyWechatScheduleKey({kind,date:row.end}),row,row.sendAttempts??row.attempts);
    }
  }
  if(Array.isArray(legacy.weixinSends)) for(const row of legacy.weixinSends) {
    if(!object(row)||typeof row.id!=='string'||!sendKey.test(row.id)){skipped++;continue;}
    delivery('send',row.id,row,null);
  }
  const snapshot=legacy.wechatReminderSnapshot;
  if(object(snapshot)&&validDay(snapshot.day)) remember('snapshot',snapshot.day,{day:snapshot.day,at:integer(snapshot.at)});
  return inTransaction(db,()=>{
    const find=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='legacy_wechat_outbound'");
    const put=db.prepare("INSERT INTO audit_logs VALUES(?,'legacy_wechat_outbound',?,?,?,?) ON CONFLICT(id) DO UPDATE SET occurred_at=excluded.occurred_at,detail_json=excluded.detail_json WHERE audit_logs.operation=excluded.operation");
    const summary={schedule:0,send:0,'report-preparation':0,snapshot:0,skipped};
    for(const {id,kind,metadata,rank} of pending.values()) {
      const old=find.get(id);
      const prior=old&&JSON.parse(old.detail_json);
      if(prior&&((priorities[prior.state]??0)>rank||((priorities[prior.state]??0)===rank&&(prior.at??0)>(metadata.at??0)))) continue;
      put.run(id,kind,id,metadata.at??0,JSON.stringify(metadata));
      summary[kind]++;
    }
    return summary;
  });
}

export function checkLegacyWechatOutbound(db,{scheduleKey,sendId}={}) {
  const schedule=scheduleKey!==undefined;
  if(schedule===(sendId!==undefined)||!(schedule?typeof scheduleKey==='string'&&receiptKey.test(scheduleKey):typeof sendId==='string'&&sendKey.test(sendId))) {
    throw new TypeError('Check exactly one valid historical identity');
  }
  const row=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='legacy_wechat_outbound'")
    .get(tagged(schedule?'schedule':'send',schedule?scheduleKey:sendId));
  return row?{...JSON.parse(row.detail_json),blocked:true,auditOnly:JSON.parse(row.detail_json).state==='failed'}:{blocked:false,state:null};
}

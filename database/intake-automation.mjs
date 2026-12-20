// Trusted receiver entry: run deterministic admission first, then bounded,
// evidence-checked model assistance. No credentials or external transport here.
import {createHash} from 'node:crypto';
import {aiCandidate,classifyMessage,datedWorkLog,verifyAutomaticImSuggestion} from '../im-intake.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {createIntakeService} from './intake-service.mjs';
import {createJobService} from './job-service.mjs';
import {inTransaction} from './sqlite.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const invalid=()=>Object.assign(Error('消息自动处理来源无效'),{status:400});

export function createIntakeAutomation(db,{clock=Date.now,assist,enabled=()=>true,timeoutMs=10000,leaseMs=60000,retryMs=30000}={}){
  if(assist!==undefined&&typeof assist!=='function'||typeof enabled!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<=0||timeoutMs>=leaseMs)throw invalid();
  const adapters=createWorkspaceAdapters(db,{clock}),intake=createIntakeService(db,{clock});
  const jobs=createJobService(db,{clock,leaseMs,retryMs,maxAttempts:2}),jobKind='im-assist';
  const source=db.prepare('SELECT * FROM messages WHERE channel=? AND source_scope=? AND source_id=?');
  const get=(event)=>source.get(event.kind,event.scope,event.id);
  function createParts(event,parts){
    return inTransaction(db,()=>{
      const results=parts.map(({draft,itemKey})=>adapters.acceptDraft({...event,draft,itemKey}));
      return {state:results.some(r=>r.state==='created')?'created':results[0]?.state??'review',
        tasks:results.map(r=>r.task).filter(Boolean)};
    });
  }
  async function receive(event){
    if(!['weixin','dingtalk','feishu'].includes(event?.kind)||typeof event.scope!=='string'||event.scope==='legacy-v1.2.3'||
      typeof event.id!=='string'||typeof event.body!=='string'||!event.body.trim()||event.body.length>4000||
      event.forwarded!==undefined&&typeof event.forwarded!=='boolean')throw invalid();
    const {kind,scope,id,body,forwarded=false}=event;
    const ref={kind,scope,id,body};
    if(kind==='weixin'&&!forwarded){
      const command=adapters.applyWechatCommand({scope,id,body,receivedAt:new Date(clock()).toISOString()});
      if(command)return {state:'command',command};
    }
    const initial=adapters.acceptDraft(ref);
    if(initial.state!=='review')return initial;
    const row=get(ref);
    if(!row||row.body!==body||row.deleted_at!==null||row.state!=='review'||forwarded||!enabled())return {state:'review'};
    const current=intake.getMessage(row.id);
    if(current.group!=='pending')return {state:current.group};
    const reference=new Date(row.received_at);
    // Dated compound work logs use the stable parser; all items must pass.
    const compound=datedWorkLog(body,reference);
    if(compound?.length)return createParts(ref,compound.map(({draft,index})=>({draft,itemKey:index===0?'original':'worklog:'+index})));
    const rule=classifyMessage(body,{reference});
    if(rule.eligible)return createParts(ref,[{draft:rule.draft,itemKey:'original'}]);
    if(!assist||!aiCandidate(body))return {state:'review'};
    const key=hash([kind,scope,id]);
    const job=inTransaction(db,()=>{
      const value=jobs.enqueue({kind:jobKind,key});
      db.prepare("INSERT OR IGNORE INTO audit_logs VALUES(?,'im_assist_source','message',?,?,?)")
        .run('im-assist-source:'+value.id,row.id,clock(),JSON.stringify({jobId:value.id}));
      return value;
    });
    if(job.state==='running'&&job.leaseUntil<=clock()){
      jobs.cancel(job.id,'GENERATION_UNCONFIRMED');return {state:'review'};
    }
    const lease=jobs.claim({kind:jobKind,key});
    if(!lease)return {state:'review'};
    let timer,output;
    const controller=new AbortController();
    try{
      output=await Promise.race([Promise.resolve().then(()=>assist({text:body,receivedAt:reference.toISOString(),automatic:true},controller.signal)),
        new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({state:'unknown'});},timeoutMs);})]);
    }catch{output={state:'unknown'};}finally{clearTimeout(timer);}
    return inTransaction(db,()=>{
      if(output?.state==='retryable'){
        jobs.fail({...lease,code:'PROVIDER_RETRYABLE',retryable:true});return {state:'review'};
      }
      if(output?.state==='unknown'||output?.state==='rejected'){
        jobs.fail({...lease,code:'MODEL_UNAVAILABLE',retryable:false});return {state:'review'};
      }
      const draft=verifyAutomaticImSuggestion(body,reference.toISOString(),output);
      let latest;
      try{latest=intake.getMessage(row.id);}catch(error){if(error.status!==404)throw error;}
      if(!enabled()||latest?.group!=='pending'||latest.revision!==current.revision){
        jobs.cancel(lease.id,'SOURCE_CHANGED');return {state:'review'};
      }
      if(!draft){jobs.cancel(lease.id,'EVIDENCE_INSUFFICIENT');return {state:'review'};}
      if(!jobs.complete(lease))return {state:'review'};
      return createParts(ref,[{draft,itemKey:'original'}]);
    });
  }
  // Restart-safe retry of only previously admitted, persisted model jobs. No
  // scan of unregistered historical messages or implicit reprocessing.
  async function tick(){
    if(!assist||!enabled())return;
    const due=db.prepare(`SELECT j.id AS jobId,m.* FROM automation_jobs j JOIN audit_logs a
      ON a.id='im-assist-source:'||j.id AND a.operation='im_assist_source'
      JOIN messages m ON m.id=a.entity_id WHERE j.kind='im-assist'
      AND ((j.state='queued' AND j.run_after<=?) OR (j.state='running' AND j.lease_until<=?))
      ORDER BY j.run_after LIMIT 8`).all(clock(),clock());
    for(const row of due){
      if(row.deleted_at!==null||row.state!=='review'){jobs.cancel(row.jobId,'SOURCE_CHANGED');continue;}
      await receive({kind:row.channel,scope:row.source_scope,id:row.source_id,body:row.body});
    }
  }
  return {receive,tick};
}

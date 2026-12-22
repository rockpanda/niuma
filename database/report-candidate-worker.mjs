import {isEvidence} from './report-proof.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {createJobService} from './job-service.mjs';
import {createReportService} from './report-service.mjs';
import {inTransaction} from './sqlite.mjs';

const kindOfJob='report-candidate';
const lines={todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成',closed:'已关闭'};
const singleLine=(value,max)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
const cleanBody=value=>typeof value==='string'&&value.trim().length!==0&&value.length<=30000&&!/[\x00-\x08\x0b-\x1f\x7f]/.test(value);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const error=(status,message)=>Object.assign(Error(message),{status});
const sourceStatus=row=>row.completedInPeriod?'本期完成':row.closedInPeriod?'本期关闭':row.status==='done'?'此前完成':lines[row.status];

// Only current-period activities and completed/created/planned tasks enter
// this candidate. Do not send raw transcript/source IDs, task descriptions or prior drafts to the model.
export function reportMaterialFrame(material) {
  return {kind:material.kind,start:material.periodStart,end:material.periodEnd,
    ...(material.notes?{reviews:material.notes}:{}),
    items:material.items.map(row=>({number:row.number,title:singleLine(row.title,row.section?Infinity:160),
      project:singleLine(row.projectName,80)||'未分配项目',status:sourceStatus(row),when:row.occurredOn,
      evidence:row.activities.filter(isEvidence).slice(-3)
        .map(a=>({when:a.occurredOn,note:singleLine(a.detail,240)})).filter(a=>a.note)}))};
}
export function renderReportCandidate(data) {
  const text=[(data.kind==='weekly'?'周报':'日报')+'｜'+data.start+(data.end===data.start?'':' 至 '+data.end)];
  const projects=new Map();
  for(const row of data.items) {
    if(!projects.has(row.project))projects.set(row.project,[]);
    projects.get(row.project).push(row);
  }
  for(const [project,rows] of projects) {
    text.push('',project);
    for(const row of rows) {
      text.push('- #'+row.number+' '+row.title+'｜'+row.status+'｜'+row.when);
      for(const item of row.evidence)text.push('  '+item.when+' '+item.note);
    }
  }
  for(const note of data.reviews??[])text.push('- '+note.text);
  return text.join('\n');
}

export function createReportCandidateWorker(db,{clock=Date.now,polish,templateFor,materialFor,candidateScopeFor,timeoutMs=10000,leaseMs=60000,retryMs=30000}={}) {
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>=leaseMs||polish!==undefined&&typeof polish!=='function')throw Error('无效的报告候选工作器配置');
  const reports=createReportService(db,{clock}),jobs=createJobService(db,{clock,leaseMs,retryMs,maxAttempts:2});
  const get=db.prepare('SELECT * FROM report_candidates WHERE kind=? AND period_start=?');
  const getById=db.prepare('SELECT * FROM report_candidates WHERE id=?');
  const modelVerified=id=>Boolean(db.prepare("SELECT 1 FROM audit_logs WHERE id=? AND operation='report_candidate_model_validated' AND entity_id=?").get('report-candidate-model:'+id,id));
  const inputs=(kind,day)=>{
    const data=materialFor?materialFor(kind,day):reportMaterialFrame(reports.getMaterials(kind,day));
    const template=templateFor?.(data.kind);
    const scope=candidateScopeFor?.(data.kind);
    return {data,template,scope,key:data.kind+':'+data.start,materialKey:digest(scope===undefined?(template===undefined?data:[data,template]):[data,template,scope]),revision:reports.getReport(data.kind,data.start)?.revision??0};
  };
  const hasMaterials=data=>Boolean(data.items.length||data.reviews?.length||data.dailyNotes?.length);
  const asCandidate=(row,current)=>row?{id:row.id,kind:row.kind,periodStart:row.period_start,periodEnd:row.period_end,
    baseRevision:row.base_revision,state:row.state,body:row.body,createdAt:row.created_at,
    stale:row.state==='ready'&&(row.material_key!==current.materialKey||row.base_revision!==current.revision)}:null;

  async function generate({kind,day,refreshStale=false}={}) {
    // A single automatic candidate per period, regardless of repeated timer ticks.
    const start=inTransaction(db,()=>{
      const current=inputs(kind,day);
      const row=get.get(current.data.kind,current.data.start);
      const previous=reports.getReport(current.data.kind,current.data.start);
      const refresh=Boolean(row&&refreshStale&&polish&&row.state==='ready'&&
        (row.material_key!==current.materialKey||!modelVerified(row.id))&&row.base_revision===current.revision&&!previous?.body.trim());
      // A single additional scheduled refresh is allowed for a ready candidate
      // whose evidence changed; adopted/discarded/manual drafts cannot be replaced.
      if(row&&!refresh)return {state:row.state,candidate:asCandidate(row,current)};
      if(!hasMaterials(current.data))return {state:'empty',candidate:null};
      if(current.data.items.length>200||JSON.stringify(current.data).length>40000)return {state:'too-large',candidate:null};
      const key=current.key+(refresh?':delivery-refresh':'');
      const job=jobs.enqueue({kind:kindOfJob,key});
      // A remote polish may have been accepted before a crashed worker saved
      // the result. Never call it again after an expired unconfirmed lease.
      if(polish&&job.state==='running'&&job.leaseUntil<=clock()) {
        jobs.cancel(job.id,'GENERATION_UNCONFIRMED');
        return {state:'cancelled',candidate:null};
      }
      const lease=jobs.claim({kind:kindOfJob,key});
      if(!lease)return {state:jobs.get(job.id)?.state??job.state,candidate:null};
      return {current,lease,replaces:refresh?row.id:null};
    });
    const {current,lease,replaces}=start;
    if(!lease)return start;
    let timer,response;
    try {
      if(polish) {
        const controller=new AbortController();
        response=await Promise.race([
          Promise.resolve().then(()=>polish(structuredClone(current.data),controller.signal,current.template,current.scope)),
          new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({state:'unknown'});},timeoutMs);})
        ]);
      } else response={state:'ok',body:renderReportCandidate(current.data)};
    }catch{response={state:'unknown'};}
    finally{clearTimeout(timer);}
    return inTransaction(db,()=>{
      if(response?.state==='retryable') {
        const record=jobs.fail({...lease,code:'PROVIDER_RETRYABLE',retryable:true});
        return {state:record?.state??'lease-changed',candidate:null};
      }
      if(response?.state!=='ok'||!cleanBody(response.body)) {
        const code=response?.state==='ok'?'OUTPUT_INVALID':response?.state==='rejected'?'PROVIDER_REJECTED':'GENERATION_UNCONFIRMED';
        const record=jobs.fail({...lease,code,retryable:false});
        return {state:record?.state??'lease-changed',candidate:null};
      }
      if(!jobs.complete(lease))return {state:'lease-changed',candidate:null};
      const now=inputs(current.data.kind,current.data.start);
      if(replaces){
        const old=getById.get(replaces);
        if(!old||old.state!=='ready'||now.materialKey!==current.materialKey||now.revision!==current.revision)
          return {state:'cancelled',candidate:null};
        db.prepare('DELETE FROM report_candidates WHERE id=?').run(replaces);
      }
      const id=randomUUID();
      db.prepare('INSERT INTO report_candidates VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(id,current.data.kind,current.data.start,current.data.end,current.materialKey,current.revision,'ready',response.body.trim(),lease.id,clock());
      if(polish)db.prepare("INSERT INTO audit_logs VALUES(?, 'report_candidate_model_validated', 'report_candidate', ?, ?, NULL)")
        .run('report-candidate-model:'+id,id,clock());
      return {state:'ready',candidate:asCandidate(getById.get(id),now)};
    });
  }
  function read({kind,day}={}) {
    const current=inputs(kind,day);
    return asCandidate(get.get(current.data.kind,current.data.start),current);
  }
  function inspect({kind,day}={}) {
    const current=inputs(kind,day);
    const candidate=asCandidate(get.get(current.data.kind,current.data.start),current);
    if(candidate)return {state:candidate.state,candidate};
    const job=db.prepare('SELECT state,last_error_code FROM automation_jobs WHERE kind=? AND idempotency_key=?').get(kindOfJob,current.key);
    if(job)return {state:job.state,candidate:null,errorCode:job.last_error_code??null};
    return {state:!hasMaterials(current.data)?'empty':current.data.items.length>200||JSON.stringify(current.data).length>40000?'too-large':'idle',candidate:null};
  }
  function decide({id,action,expectedRevision}={}) {
    if(typeof id!=='string'||id.length>240||!['adopt','discard'].includes(action))throw error(400,'无效的报告候选操作');
    return inTransaction(db,()=>{
      const row=getById.get(id);
      if(!row)throw error(404,'报告候选不存在');
      const current=inputs(row.kind,row.period_start);
      if(row.state!=='ready')throw error(409,'报告候选已经处理');
      if(action==='adopt') {
        if(!Number.isSafeInteger(expectedRevision)||expectedRevision!==current.revision||
           row.base_revision!==current.revision||row.material_key!==current.materialKey){
          throw error(409,'素材或草稿已更新，未覆盖正文。');
        }
        const previous=reports.getReport(row.kind,row.period_start);
        if(previous?.body.trim())throw error(409,'已有人工正文，不能用候选覆盖；请手动合并。');
        reports.saveReport({kind:row.kind,day:row.period_start,body:row.body,expectedRevision});
      }
      db.prepare('UPDATE report_candidates SET state=? WHERE id=?').run(action==='adopt'?'adopted':'discarded',id);
      return asCandidate(getById.get(id),inputs(row.kind,row.period_start));
    });
  }
  // Delivery is distinct from preview/adoption. Verify the exact same material
  // and revision even if the candidate was already adopted. Never send a local
  // fallback or overwrite a manual draft.
  function deliveryPayload({id,adopt=false}={}) {
    return inTransaction(db,()=>{
      const row=getById.get(id);
      if(!row||row.state==='discarded')return {state:'discarded'};
      if(!modelVerified(id))
        return {state:'model-unverified'};
      const current=inputs(row.kind,row.period_start);
      if(current.materialKey!==row.material_key)return {state:'stale'};
      if(!cleanBody(row.body)||row.body.length>1970)return {state:'invalid-body'};
      const previous=reports.getReport(row.kind,row.period_start);
      if(row.state==='adopted'){
        if(previous?.revision!==row.base_revision+1||previous.body!==row.body)return {state:'draft-changed'};
      }else{
        if(current.revision!==row.base_revision||previous?.body.trim())return {state:'draft-changed'};
        if(adopt)decide({id,action:'adopt',expectedRevision:current.revision});
      }
      return {state:'ready',body:row.body};
    });
  }
  return {generate,read,inspect,decide,deliveryPayload};
}

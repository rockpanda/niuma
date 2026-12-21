import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {lstatSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {createJobService} from './job-service.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
import {pruneModelRuns} from './model-runs.mjs';
import {onTaskCreated} from './task-service.mjs';

const fail=message=>{throw Object.assign(Error(message),{status:409});};
const kinds=['im','project'];
// Consent is local to this installation. No permission is imported with a backup.
export function createWorkspaceAi(db,{workspace,models,board,clock=Date.now}){
  const path=join(workspace,'automatic-ai.json');
  let grants={},stopped=false,nextCleanup=0;
  try{
    const stat=lstatSync(path);
    if(stat.isFile()&&(!process.getuid||stat.uid===process.getuid())&&stat.nlink===1&&!(stat.mode&0o077)&&stat.size<4096){
      const saved=JSON.parse(readFileSync(path,'utf8'));
      if(saved?.version===1)for(const kind of kinds){
        const entry=saved[kind];
        if(/^[0-9a-f-]{36}$/.test(entry?.id)&&/^[a-f0-9]{64}$/.test(entry?.target))grants[kind]=entry;
      }
    }
  }catch{/* Missing or unreadable consent never enables inference. */}
  const jobs=createJobService(db,{clock,leaseMs:90000,maxAttempts:1});
  const controllers=new Map();
  function grant(kind){
    const entry=grants[kind];
    if(stopped||!entry)return null;
    try{return models.automationTarget(kind)?.target===entry.target?entry:null;}catch{return null;}
  }
  function view(){
    return kinds.map(kind=>{
      const route=models.reportTarget(kind);
      return {kind,enabled:!!grant(kind),...(route??{})};
    });
  }
  function save(next){
    const tmp=path+'.'+randomUUID();
    try{
      writeFileSync(tmp,JSON.stringify({...next,version:1}),{mode:0o600,flag:'wx'});
      renameSync(tmp,path);
    }finally{rmSync(tmp,{force:true});}
    grants=next;
    for(const [controller,entry] of controllers)if(!kinds.some(kind=>grant(kind)===entry))controller.abort();
    for(const kind of kinds)if(!grant(kind))
      db.prepare("UPDATE automation_jobs SET state='cancelled',lease_until=NULL,last_error_code='AUTHORIZATION_CHANGED' WHERE kind=? AND state IN ('queued','running')").run(kind==='im'?'im-assist':'project-assist');
  }
  function change({kind,enabled,target,confirmed}={}){
    if(!kinds.includes(kind)||typeof enabled!=='boolean'||confirmed!==true)fail('请明确确认自动处理范围');
    const next={...grants};
    if(enabled){
      const selected=models.automationTarget(kind);
      if(!selected||!target||target!==models.reportTarget(kind)?.target)fail('模型已变更，请重新确认');
      if(grant(kind))return view();
      next[kind]={id:randomUUID(),target:selected.target};
    }else delete next[kind];
    save(next);
    return view();
  }
  async function infer(kind,entry,input,signal){
    if(!entry||grant(kind)!==entry)return null;
    if(kind==='im'&&models.busy())return {state:'retryable'};
    const controller=new AbortController();
    controllers.set(controller,entry);
    try{
      const method=kind==='im'?'assistMessage':'assistProject';
      const value=await models[method](models.reportTarget(kind).target,65432,input,AbortSignal.any([signal,controller.signal]));
      return grant(kind)===entry?value:null;
    }finally{controllers.delete(controller);}
  }
  const intake=createIntakeAutomation(db,{clock,timeoutMs:28000,authorization:()=>grant('im')?.id,
    assist:(input,signal)=>infer('im',grant('im'),input,signal)});
  const detach=onTaskCreated(db,task=>{
    const permission=grant('project');
    if(permission&&!task.projectId&&!task.deletedAt&&['todo','doing','waiting'].includes(task.status)){
      jobs.enqueue({kind:'project-assist',key:permission.id+':'+task.number});
    }
  });
  async function classify(){
    const permission=grant('project');
    if(!permission||models.busy())return;
    const lease=jobs.claim({kind:'project-assist'});
    if(!lease)return;
    const [grantId,number]=lease.idempotencyKey.split(':');
    const task=db.prepare('SELECT t.id,t.revision FROM tasks t JOIN task_numbers n ON n.task_id=t.id WHERE n.number=?').get(Number(number));
    if(grantId!==permission.id||task?.revision!==1)return jobs.cancel(lease.id,'SOURCE_CHANGED');
    try{
      const result=await board.assignUnassignedWithModel((frame,signal)=>infer('project',permission,frame,signal),
        {only:task.id,timeoutMs:68000,allowed:()=>grant('project')===permission&&clock()<lease.leaseUntil});
      if(!result.assigned){
        const latest=db.prepare('SELECT revision FROM tasks WHERE id=?').get(task.id);
        jobs.cancel(lease.id,!result.remaining||latest?.revision!==task.revision?'SOURCE_CHANGED':'EVIDENCE_INSUFFICIENT');
      }
      else jobs.complete(lease);
    }catch{jobs.fail({...lease,code:'MODEL_UNAVAILABLE'});}
  }
  const active=new Set();
  function receive(event){
    if(stopped)return Promise.resolve({state:'ignored'});
    const work=intake.receive(event);
    active.add(work);
    return work.finally(()=>active.delete(work));
  }
  function stop(){
    stopped=true;detach();
    for(const controller of controllers.keys())controller.abort();
    return Promise.allSettled(active);
  }
  return {view,change,reset:()=>save({}),receive,stop,async tick(){
    if(stopped)return;
    if(clock()>=nextCleanup){
      pruneModelRuns(db,clock());
      nextCleanup=clock()+3600000;
    }
    if(grant('im')&&!models.busy())await intake.tick();
    if(!stopped)await classify();
  }};
}

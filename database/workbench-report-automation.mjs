import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createReportCandidateWorker} from './report-candidate-worker.mjs';
import {createReportDeliveryScheduler} from './report-delivery-scheduler.mjs';
import {makeManualReportMaterial,manualDailyNotes} from './manual-report-material.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fingerprint=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const getStat=path=>{try{return lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
const secure=s=>s&&!(s.mode&0o077)&&(!process.getuid||s.uid===process.getuid());
const kindNames=['daily','weekly'];

// Independent, opt-in scheduler assembly. No UI or live runtime registers it
// yet. Grant and application policy are separate from any manual model approval.
export function createWorkbenchReportAutomation(db,{workspace,settings,models,wechat,reports,send,clock=Date.now}){
  const file=join(workspace,'report-delivery-consent.json');
  if(!secure(getStat(workspace))||!getStat(workspace).isDirectory())fail(409,'报告授权只能在独立本地工作区保存');
  function read(){
    const fs=getStat(file);
    if(!fs)return null;
    if(!secure(fs)||!fs.isFile()||fs.nlink!==1||fs.size>4096)fail(409,'报告授权文件不安全');
    let config;
    try{config=JSON.parse(readFileSync(file,'utf8'));}catch{}
    if(config?.version!==1||!fingerprint(config.signature)||!Number.isSafeInteger(config.since)||config.since<=0)
      fail(409,'报告授权文件无法读取');
    return config;
  }
  function proposal(){
    const value=settings.read(), recipient=wechat.deliveryBinding();
    if(!recipient||!fingerprint(recipient.ref))return {ready:false,reason:'WECHAT_UNCONFIGURED'};
    const selected=kindNames.filter(kind=>value[kind]).map(kind=>{
      const target=models.automaticReportTarget(kind);
      return {kind,time:value[kind+'Clock'],weekday:kind==='weekly'?value.weeklyDay:null,
        template:value[kind+'Template'],target};
    });
    if(!selected.length)return {ready:false,reason:'SCHEDULE_DISABLED'};
    if(selected.some(row=>!fingerprint(row.target?.target)))return {ready:false,reason:'MODEL_UNCONFIGURED'};
    const signature=digest({recipient:recipient.ref,selected:selected.map(r=>[r.kind,r.time,r.weekday,r.template,r.target.target])});
    return {ready:true,signature,recipient:recipient.ref,selected,connected:recipient.ready===true};
  }
  function describe(){
    const option=proposal(), consent=read();
    if(!option.ready)return {...option,enabled:false};
    const enabled=consent?.signature===option.signature;
    return {ready:true,enabled,signature:option.signature,connected:option.connected,channel:'weixin',
      reports:option.selected.map(({kind,time,weekday,target})=>({kind,time,weekday,destination:target.label,host:target.host}))};
  }
  let running=false,ticking=false,runner=null,runnerKey=null;
  function revoke(){
    if(read())rmSync(file); // filesystem authorization never comes from a restored workspace snapshot
    runner=null;runnerKey=null;
  }
  function authorize({signature,confirmed}={}){
    const option=proposal();
    if(confirmed!==true||!option.ready||!fingerprint(signature)||signature!==option.signature)
      fail(409,'报告时间、模板、模型或收件人已变化，请重新核对后授权。');
    if(read()?.signature===signature)return describe();
    const temp=file+'.'+randomUUID()+'.tmp';
    try{
      writeFileSync(temp,JSON.stringify({version:1,signature,since:clock()}),{flag:'wx',mode:0o600});
      renameSync(temp,file);
    }finally{rmSync(temp,{force:true});}
    runner=null;runnerKey=null;return describe();
  }
  function permission(){
    if(!running)return null;
    const latest=proposal(),granted=read();
    return latest.ready&&latest.connected&&granted?.signature===latest.signature?{...latest,since:granted.since}:null;
  }
  const basis=(kind,day)=>makeManualReportMaterial(reports,kind,day,settings.templateFor(kind),p=>manualDailyNotes(db,reports,p));
  async function tick(){
    const current=permission();
    if(!current||ticking)return;
    if(runnerKey!==current.signature){
      const {signature,recipient}=current;
      const allowed=()=>{const value=permission();return value?.signature===signature?value:null;};
      const worker=createReportCandidateWorker(db,{clock,templateFor:settings.templateFor,materialFor:basis,
        candidateScopeFor:()=>signature,timeoutMs:50_000,
        async polish(data,signal,template,scope){
          const latest=allowed();
          const selected=latest?.selected.find(r=>r.kind===data.kind);
          if(!selected||signature!==scope||selected.template!==template||signal.aborted)return {state:'rejected'};
          const {start,end}=data,projectNames=[...new Set(data.items.map(row=>row.project).filter(Boolean))];
          const response=await models.writeAutomaticReport(data.kind,selected.target.target,signal,{
            start,end,type:data.kind==='daily'?'day':'week',template,projectNames,
            text:JSON.stringify({items:data.items,reviews:data.reviews,dailyNotes:data.dailyNotes})
          });
          if(!allowed()||signal.aborted)return {state:'rejected'};
          if(typeof response?.text!=='string'||!response.text.trim()||response.text.length>1750)return {state:'rejected'};
          return {state:'ok',body:(data.kind==='daily'?'日报':'周报')+'｜'+start+(end===start?'':' 至 '+end)+'\n\n'+response.text.trim()};
        }});
      runner=createReportDeliveryScheduler(db,{worker,binding:{channel:'weixin',ref:recipient},clock,
        readPolicy:()=>{
          const active=allowed(),policy=settings.schedulerPolicy();
          return {enabled:Boolean(active),dailyTime:policy.dailyTime,weeklyTime:policy.weeklyTime,
            weeklyDay:policy.weeklyDay,enabledSince:active?.since??0,dailySince:policy.dailySince,weeklySince:policy.weeklySince};
        },send:(event,signal)=>allowed()&&!signal.aborted?send(event,recipient,signal):{outcome:'failed',code:'REPORT_CONSENT_REVOKED'}});
      runnerKey=signature;
    }
    ticking=true;
    try{return await runner.tick();}finally{ticking=false;}
  }
  return {describe,authorize,revoke,tick,start(){running=true;},stop(){running=false;}};
}

import {randomBytes} from 'node:crypto';
import {reportHeadings,materialSignature} from './manual-report-material.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const lifetime=5*60_000;
export function createWorkbenchManualReport({reports,body,material,models,templates,clock=Date.now}){
  const requests=new Map();
  function inputs({kind,day,expectedRevision}){
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)fail(400,'报告版本无效');
    const snapshot=material(kind,day);
    const previous=reports.getReport(snapshot.kind,day);
    if((previous?.revision??0)!==expectedRevision)fail(409,'其他页面已修改正文，请刷新后重试。');
    const signature=materialSignature(snapshot);
    const target=models.reportTarget(snapshot.kind);
    const requestText=JSON.stringify({items:snapshot.items,reviews:snapshot.reviews,dailyNotes:snapshot.dailyNotes},null,2);
    const revision=templates.read().revision;
    return {kind:snapshot.kind,day,expectedRevision,snapshot,signature,target,requestText,templateRevision:revision};
  }
  function prune(){
    for(const [session,r] of requests)if(r.expires<=clock()&&!r.running)requests.delete(session);
    while(requests.size>=16){const stale=[...requests].find(([,r])=>!r.running);if(!stale)fail(429,'正在生成的报告较多，请稍后再试。');requests.delete(stale[0]);}
  }
  async function execute(session,payload,port){
    const {action,token}=payload;
    if(action==='prepare'){
      if(requests.get(session)?.running)fail(409,'正在生成，请稍候。');
      const pack=inputs(payload), id=randomBytes(24).toString('base64url');
      prune();
      requests.set(session,{...pack,id,expires:clock()+lifetime,phase:'initial'});
      const ai=Boolean(pack.target&&pack.requestText.length<=40_000&&reportHeadings(pack.snapshot.template).length&&
        (pack.snapshot.items.length||pack.snapshot.reviews.length||pack.snapshot.dailyNotes.length));
      return {token:id,template:pack.snapshot.template,templateRevision:pack.templateRevision,ai,
        material:ai?pack.requestText:'',destination:ai?{label:pack.target.label,host:pack.target.host}:null,
        count:pack.snapshot.items.length+pack.snapshot.reviews.length+pack.snapshot.dailyNotes.length};
    }
    if(!['generate','apply'].includes(action))fail(400,'无效的报告生成操作');
    const pack=requests.get(session);
    if(!pack||pack.id!==token||pack.expires<=clock())fail(422,'生成确认已失效，请重新打开。');
    const current=inputs(pack);
    if(current.signature!==pack.signature)fail(422,'模板或素材已变化，请重新打开；原正文未改动。');
    if(action==='apply'){
      if(pack.phase!=='ready')fail(422,'请先生成并核对 AI 草稿。');
      requests.delete(session);
      return body.update({...pack,action:'refresh'},{body:pack.output,signature:pack.signature});
    }
    if(pack.phase!=='initial'||pack.running)fail(422,'这次授权已使用；请重新打开。');
    if(!pack.target||pack.target.target!==current.target?.target||pack.requestText.length>40_000||
       !reportHeadings(pack.snapshot.template).length||!(pack.snapshot.items.length||pack.snapshot.reviews.length||pack.snapshot.dailyNotes.length))
      fail(422,'模型或素材已变化，未发送。请重新打开确认。');
    pack.phase='used';pack.running=true;
    try{
      const projectNames=[...new Set(pack.snapshot.items.map(r=>r.project).filter(Boolean))];
      const value=await models.writeManualReport(pack.kind,pack.target.target,port,{
        type:pack.kind==='daily'?'day':'week',start:pack.snapshot.start,end:pack.snapshot.end,
        template:pack.snapshot.template,projectNames,text:pack.requestText
      });
      if(typeof value?.text!=='string'||!value.text.trim()||value.text.length>30000||
        /【本期工作汇总】|【工作汇总结束】|[\x00-\x08\x0b-\x1f\x7f]/u.test(value.text))fail(502,'模型未返回可用的草稿，原正文未改动。');
      if(inputs(pack).signature!==pack.signature)fail(422,'生成期间素材或模板变化，未修改原正文。');
      pack.output=value.text.trim();pack.phase='ready';pack.expires=clock()+lifetime;
      return {text:pack.output};
    }finally{pack.running=false;}
  }
  return {execute};
}

import {randomBytes} from 'node:crypto';
import {reportHeadings,materialSignature,reportModelInput} from './manual-report-material.mjs';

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
    const requestText=reportModelInput(snapshot).text;
    const revision=templates.read().revision;
    return {kind:snapshot.kind,day,expectedRevision,snapshot,signature,target,requestText,templateRevision:revision};
  }
  function prune(){
    for(const [session,r] of requests)if(r.expires<=clock()&&!r.running)requests.delete(session);
    while(requests.size>=16){const stale=[...requests].find(([,r])=>!r.running);if(!stale)fail(429,'正在生成的报告较多，请稍后再试。');requests.delete(stale[0]);}
  }
  async function execute(session,payload,port,signal){
    const {action,token}=payload;
    if(action==='prepare'||action==='prepare-assist'){
      if(requests.get(session)?.running)fail(409,'正在生成，请稍候。');
      const pack=inputs(payload), id=randomBytes(24).toString('base64url');
      prune();
      if(action==='prepare-assist'){
        const {mode,start,end}=payload,prior=reports.getReport(pack.kind,pack.day),text=prior?.body??'';
        if(!['polish','rewrite','expand'].includes(mode)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>text.length||end-start>20000||!text.slice(start,end).trim())fail(400,'请选择有效正文或段落（最多 20000 字）。');
        if(!pack.target)fail(422,'请先在个人设置配置写作模型。');
        const source=mode==='expand'?pack.requestText:'';
        if(source.length>80000)fail(422,'本期素材过长，暂不可扩写。');
        const assist={mode,start,end,text:text.slice(start,end),source};
        if(/【本期工作汇总】|【工作汇总结束】/u.test(assist.text))fail(400,'请选中汇总区内的正文，或使用「更新正文」按模板重新生成。');
        requests.set(session,{...pack,assist,id,expires:clock()+lifetime,phase:'initial'});
        return {token:id,text:assist.text,material:source,destination:{label:pack.target.label,host:pack.target.host}};
      }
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
      if(pack.assist){
        const {start,end,text}=pack.assist,prior=reports.getReport(pack.kind,pack.day);
        if(!prior||prior.body.slice(start,end)!==text)fail(409,'正文已经修改，请重新生成。');
        const report=reports.saveReport({kind:pack.kind,day:pack.day,expectedRevision:pack.expectedRevision,body:prior.body.slice(0,start)+pack.output+prior.body.slice(end)});
        return {report,canUndo:body.canUndo(report),state:'edited'};
      }
      return body.update({...pack,action:'refresh'},{body:pack.output,signature:pack.signature});
    }
    if(pack.phase!=='initial'||pack.running)fail(422,'这次授权已使用；请重新打开。');
    if(!pack.target||pack.target.target!==current.target?.target||(!pack.assist&&(pack.requestText.length>40_000||
       !reportHeadings(pack.snapshot.template).length||!(pack.snapshot.items.length||pack.snapshot.reviews.length||pack.snapshot.dailyNotes.length))))
      fail(422,'模型或素材已变化，未发送。请重新打开确认。');
    pack.phase='used';pack.running=true;
    try{
      const value=pack.assist?await models.assistManualReport(pack.kind,pack.target.target,port,{
        action:pack.assist.mode,type:pack.kind==='daily'?'day':'week',start:pack.snapshot.start,end:pack.snapshot.end,
        text:pack.assist.text,source:pack.assist.source
      },signal):await models.writeManualReport(pack.kind,pack.target.target,port,reportModelInput(pack.snapshot),signal);
      if(signal?.aborted)fail(409,'请求已取消，原正文未改动。');
      if(typeof value?.text!=='string'||!value.text.trim()||value.text.length>30000||
        /【本期工作汇总】|【工作汇总结束】|[\x00-\x08\x0b-\x1f\x7f]/u.test(value.text))fail(502,'模型未返回可用的草稿，原正文未改动。');
      if(inputs(pack).signature!==pack.signature)fail(422,'生成期间素材或模板变化，未修改原正文。');
      if(pack.assist&&value.text.trim()===pack.assist.text.trim())fail(422,'模型没有给出不同的正文建议，原稿未改动。');
      pack.output=value.text.trim();pack.phase='ready';pack.expires=clock()+lifetime;
      return {text:pack.output};
    }finally{pack.running=false;}
  }
  return {execute};
}

import {createIntakeService} from './intake-service.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const labels=['关键结论','待办','待确认'];
const clean=value=>typeof value==='string'?value.normalize('NFKC').replace(/\s+/g,' ').trim():'';

export function createHearingSummaryService(db,{assist,clock=Date.now,timeoutMs=10000}={}){
  if(typeof assist!=='function')throw Error('需要指定听记提炼模型');
  const intake=createIntakeService(db,{clock}),active=new Set();
  async function summarize({id,revision,target}={}){
    if(target!=='fixture-hearing')fail(409,'模型配置已变更，请刷新');
    const row=intake.getMeeting(id);
    if(row.revision!==revision)fail(409,'纪要已更新，请刷新');
    if(!row.summary.trim()||row.summary.length>12000)fail(400,'纪要为空或超过模型提炼长度');
    if(active.has(id)||active.size>=2)fail(429,'已有纪要正在提炼');
    active.add(id);
    const controller=new AbortController();let timer,result;
    try{
      result=await Promise.race([Promise.resolve().then(()=>assist({title:row.title,summary:row.summary},controller.signal)),
        new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},timeoutMs);})]);
    }catch{result=null;}finally{clearTimeout(timer);active.delete(id);}
    if(intake.getMeeting(id).revision!==revision)fail(409,'纪要已更新，已忽略旧提炼结果');
    if(!Array.isArray(result?.items)||!result.items.length||result.items.length>9)fail(502,'未返回有依据的提炼结果');
    const original=clean(row.summary),groups=new Map(labels.map(label=>[label,[]])),seen=new Set();
    for(const item of result.items){
      const text=clean(item?.excerpt),group=groups.get(item?.category);
      if(!group||text.length<4||text.length>300||!original.includes(text)||group.length>=3)fail(502,'模型提炼含无依据内容，未采用');
      if(seen.has(text))continue;
      group.push(text);seen.add(text);
    }
    const text=[...groups].filter(([,rows])=>rows.length).map(([label,rows])=>label+'\n'+rows.map(value=>'• '+value).join('\n')).join('\n\n');
    if(!text)fail(502,'模型未返回有效纪要摘要');
    return {text};
  }
  return {summarize};
}

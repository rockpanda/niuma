// Explicit synthetic model transport. No access to actual settings or secrets.
import {modelRequest} from '../ai/model-protocol.mjs';
import {validateModelSettings,resolveModelRoute} from '../ai/model-settings.mjs';
import {dailyTemplate,effectiveWeeklyTemplate,buildWorkReportRequest,formatWorkReportResponse} from '../ai/report-template.mjs';

const maxReplyBytes=64*1024;
function fixtureEndpoint(base,format,excludedPort) {
  const match=typeof base==='string'&&/^http:\/\/127\.0\.0\.1:(\d{4,5})\/v1\/?$/.exec(base);
  const port=Number(match?.[1]);
  if(!match||port<1024||port>65535||[4177,64034,64035,64142,64144,excludedPort].includes(port)||
    !['openai','anthropic'].includes(format))throw Error('报告模型联调仅允许独立端口的本机模拟地址');
  return 'http://127.0.0.1:'+port+'/v1/'+(format==='anthropic'?'messages':'chat/completions');
}
async function boundedJson(response) {
  if(!response.body||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')) {
    await response.body?.cancel();return null;
  }
  const chunks=[];let bytes=0;
  const reader=response.body.getReader();
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>maxReplyBytes){await reader.cancel();return null;}
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,bytes)));
  }catch{return null;}
  finally{reader.releaseLock();}
}

export function createFixtureReportRouter(config,{excludedPort,fetcher=fetch}={}) {
  // Deliberately require a synthetic marker, and reject credentials BEFORE normalizing.
  // A normal report-ai.json file cannot activate this path.
  if(config?.fixture!==true||config.version!==2||!Array.isArray(config.providers)||
    config.providers.some(p=>p?.noKey!==true||p.apiKey!=='')||typeof fetcher!=='function')
    throw Error('模型联调需要无真实密钥的显式合成配置');
  for(const p of config.providers)fixtureEndpoint(p.baseUrl,p.format??'openai',excludedPort);
  const settings=validateModelSettings(config,[],true);
  const templates=config.templates??{};
  if(!templates||typeof templates!=='object'||Array.isArray(templates)||Object.entries(templates).some(([key,value])=>
    !['daily','weekly'].includes(key)||typeof value!=='string'||!value.trim()||value.length>4000))
    throw Error('报告模板配置无效');
  const modelFor=kind=>resolveModelRoute(settings,kind);
  if(['daily','weekly'].some(kind=>!modelFor(kind)))throw Error('请为日报和周报分配有效的模拟模型');
  const selectedTemplates={daily:templates.daily??dailyTemplate,weekly:effectiveWeeklyTemplate(templates.weekly)};

  return async (frame,signal)=>{
    const selected=modelFor(frame?.kind);
    if(!selected||!['daily','weekly'].includes(frame.kind))return {state:'rejected'};
    const {provider,route}=selected;
    const anthropic=provider.format==='anthropic';
    const url=fixtureEndpoint(provider.baseUrl,provider.format,excludedPort);
    let request;
    try {
      const projectNames=[...new Set(frame.items.map(row=>row.project).filter(project=>project&&project!=='未分配项目'))];
      request=buildWorkReportRequest({type:frame.kind==='weekly'?'week':'day',start:frame.start,end:frame.end,
        template:selectedTemplates[frame.kind],projectNames,text:JSON.stringify(frame)});
    }catch{return {state:'rejected'};}
    const wire=modelRequest({format:provider.format,model:route.model,system:request.system,
      content:JSON.stringify(request.input),maxTokens:2500,stream:false});
    let raw;
    try {
      const response=await fetcher(url,{method:'POST',redirect:'error',signal,
        headers:{'content-type':'application/json',...wire.auth},
        body:JSON.stringify(wire.body)});
      if(!response.ok){
        await response.body?.cancel();
        if(response.status===429)return {state:'retryable'};
        return {state:response.status>=400&&response.status<500&&response.status!==408?'rejected':'unknown'};
      }
      const value=await boundedJson(response);
      if(anthropic) {
        if(value?.stop_reason!=='end_turn'||!Array.isArray(value.content)||!value.content.length||
          value.content.some(part=>part?.type!=='text'||typeof part.text!=='string'))return {state:'rejected'};
        raw=value.content.map(part=>part.text).join('');
      }else{
        const choice=value?.choices?.[0];
        if(choice?.finish_reason!=='stop'||typeof choice.message?.content!=='string'||choice.message.refusal||
          choice.message.tool_calls?.length)return {state:'rejected'};
        raw=choice.message.content;
      }
    }catch{return {state:'unknown'};}
    try {
      const text=formatWorkReportResponse(raw,request);
      const body=request.label+'｜'+frame.start+(frame.start===frame.end?'':' 至 '+frame.end)+'\n\n'+text;
      if(!text.trim()||body.length>1970)return {state:'rejected'};
      return {state:'ok',body};
    }catch{return {state:'rejected'};}
  };
}

// Backwards-compatible CLI convenience form: both report types use one fixture.
export function createFixtureReportPolisher(base,{format='openai',excludedPort,fetcher=fetch}={}) {
  const provider={id:'fixture',name:'模拟接口',format,baseUrl:base,apiKey:'',noKey:true,models:['niuma-report-fixture']};
  return createFixtureReportRouter({fixture:true,version:2,providers:[provider],
    defaultRoute:{providerId:provider.id,model:provider.models[0]},routes:{}},{excludedPort,fetcher});
}

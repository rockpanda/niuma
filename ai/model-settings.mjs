import {createHash,randomUUID} from 'node:crypto';
import {existsSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {aiModelEndpoint,defaultAiBase} from './model-protocol.mjs';
import {integrations} from '../integrations.mjs';
const digest=value=>createHash('sha256').update(value).digest('hex');
const okString=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=n;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};

// The legacy settings format and routing contract are also the migration contract.
export const aiModelFeatures=['im','project','daily','weekly','hearing'];
const dict=value=>value&&typeof value==='object'&&!Array.isArray(value);
const single=(value,max)=>okString(value,max)&&!/[\r\n\u0000]/.test(value);
function address(input,format="openai") {
  if(!single(input,2048)) fail(400,'请填写有效的接口地址，支持 HTTPS 和本机模型地址');
  const suffix=format==='anthropic'?'/messages':'/chat/completions';
  try {
    const endpoint=aiModelEndpoint(input.trim(),format).href;
    return format==='anthropic'&&!endpoint.endsWith('/v1/messages')?endpoint:endpoint.slice(0,-suffix.length);
  }
  catch {fail(400,'接口地址与所选协议不匹配，或不是 HTTPS / 本机地址');}
}
const isLocal=url=>['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname);
const modelList=models=>{
  if(!Array.isArray(models)||!models.length||models.length>30||models.some(v=>!single(v,160))) fail(400,'每个接口请至少填写一个模型（最多 30 个）');
  return [...new Set(models.map(v=>v.trim()))];
};
const oldNames=(names={})=>{
  if(!dict(names)||Object.entries(names).some(([k,v])=>!aiModelFeatures.includes(k)||
    typeof v!=='string'||(v.trim()&&!single(v,160)))) fail(400,'请检查各功能的模型名称');
  return Object.fromEntries(Object.entries(names).map(([k,v])=>[k,v.trim()]).filter(([,v])=>v));
};
const configFromOld=({model='',baseUrl,apiKey='',models={}})=>{
  models=oldNames(models);
  if(!model) return {providers:[],defaultRoute:null,routes:{}};
  if(!single(model,160)||!single(apiKey,4096)) fail(400,'旧模型配置不完整');
  model=model.trim();
  return {providers:[{id:'legacy',name:'原有接口',format:'openai',baseUrl:address(baseUrl||defaultAiBase),apiKey:apiKey.trim(),noKey:false,
    models:modelList([model,...Object.values(models)])}],defaultRoute:{providerId:'legacy',model},
    routes:Object.fromEntries(Object.entries(models).map(([k,v])=>[k,{providerId:'legacy',model:v}]))};
};
export function validateModelSettings(payload,previous=[],fromDisk=false) {
  if(!Array.isArray(payload.providers)||payload.providers.length>12||!dict(payload.routes)||
    Object.keys(payload.routes).some(k=>!aiModelFeatures.includes(k))) fail(400,'模型分配设置无效');
  const ids=new Set(),names=new Set();
  const providers=payload.providers.map(row=>{
    if(!dict(row)||typeof row.id!=='string'||!(/^[a-z0-9-]{1,64}$/.test(row.id))||ids.has(row.id)||
      !single(row.name,60)||typeof row.apiKey!=='string'||row.apiKey.length>4096||
      /[\r\n\u0000]/.test(row.apiKey)||typeof row.noKey!=='boolean') fail(400,'请检查接口名称或密钥');
    const name=row.name.trim(), normalized=name.toLowerCase();
    if(names.has(normalized)) fail(400,'接口名称不能重复');
    ids.add(row.id);names.add(normalized);
    const format=row.format??'openai';
    if(!['openai','anthropic'].includes(format)) fail(400,'请选择有效的接口协议');
    const baseUrl=address(row.baseUrl,format),old=previous.find(x=>x.id===row.id);
    const apiKey=row.noKey?'':row.apiKey.trim()||(!fromDisk&&old?.baseUrl===baseUrl&&old.format===format&&!old.noKey?old.apiKey:'');
    if(row.noKey&&!isLocal(baseUrl)) fail(400,'只有本机模型可以不使用 API Key');
    if(!row.noKey&&!apiKey) fail(400,'请为「'+name+'」填写该地址的 API Key');
    return {id:row.id,name,format,baseUrl,apiKey,noKey:row.noKey,models:modelList(row.models)};
  });
  function pick(value) {
    if(value===null) return null;
    if(!dict(value)||!providers.some(p=>p.id===value.providerId&&p.models.includes(value.model))) {
      fail(400,'默认或专用模型已被移除，请先重新分配');
    }
    return {providerId:value.providerId,model:value.model};
  }
  return {providers,defaultRoute:pick(payload.defaultRoute),routes:Object.fromEntries(Object.entries(payload.routes)
    .map(([key,value])=>[key,pick(value)]).filter(([,value])=>value))};
}
// Feature-specific route wins; the default is used only when no explicit route exists.
// Never fall back to another provider after a request fails.
export function resolveModelRoute(settings,feature,useDefault=true) {
  const route=Object.hasOwn(settings.routes,feature)?settings.routes[feature]:(useDefault?settings.defaultRoute:null);
  if(!route)return null;
  const provider=settings.providers.find(p=>p.id===route.providerId&&p.models.includes(route.model));
  return provider?{route,provider}:null;
}

export function createModelSettings({dir,env,fetcher,base}) {
  const path=join(dir,'report-ai.json');
  const serviceFor=(route,settings)=> {
    const provider=settings.providers.find(p=>p.id===route?.providerId);
    return integrations({fetcher,base,env:provider?{
      NIUMA_AI_MODEL:route.model, NIUMA_AI_API_KEY:provider.apiKey,NIUMA_AI_BASE_URL:provider.baseUrl,
      NIUMA_AI_FORMAT:provider.format,NIUMA_AI_NO_KEY:provider.noKey?'1':''
    }:{}});
  };
  let config={providers:[],defaultRoute:null,routes:{}},readError=false;
  try {if(env.NIUMA_AI_MODEL&&env.NIUMA_AI_API_KEY) config=configFromOld({
    model:env.NIUMA_AI_MODEL,apiKey:env.NIUMA_AI_API_KEY,baseUrl:env.NIUMA_AI_BASE_URL
  });} catch {readError=true;}
  if(existsSync(path)) {
    try {
      const saved=JSON.parse(readFileSync(path,'utf8'));
      config=saved.version===2?validateModelSettings(saved,[],true):configFromOld(saved);
      readError=false;
    } catch {readError=true;config={providers:[],defaultRoute:null,routes:{}};}
  }
  const service=feature=>serviceFor(resolveModelRoute(config,feature)?.route,config);
  function status(v2=false) {
    const route=config.defaultRoute;
    const provider=config.providers.find(p=>p.id===route?.providerId);
    const common={configured:service().ai,readError};
    if(v2) return {...common,providers:config.providers.map(({apiKey,...p})=>({...p,hasKey:Boolean(apiKey)})),
      defaultRoute:route,routes:config.routes};
    const names=Object.fromEntries(Object.entries(config.routes).map(([feature,r])=>[feature,r.model]));
    return {...common,model:route?.model??'',baseUrl:provider?.baseUrl??defaultAiBase,hasKey:Boolean(provider?.apiKey),
      ...(Object.keys(names).length?{models:names}:{})};
  }
  return {
    status,service,
    explicit(feature,useDefault=false) {
      const resolved=resolveModelRoute(config,feature,useDefault);
      if(!resolved) return null;
      const {route:selection,provider:p}=resolved;
      return {label:p.name+' · '+selection.model,host:new URL(p.baseUrl).host,
        target:digest(JSON.stringify([p.id,p.format,p.baseUrl,selection.model]))};
    },
    automaticTarget(feature) {
      const resolved=resolveModelRoute(config,feature);
      if(!resolved)return null;
      const {route,provider}=resolved;
      // A credential change is also a new authorization boundary. No credential is exposed.
      return {label:provider.name+' · '+route.model,host:new URL(provider.baseUrl).host,
        target:digest(JSON.stringify([provider.id,provider.format,provider.baseUrl,route.model,provider.apiKey]))};
    },
    async test(input) {
      const {providerId,model,draft}=input;
      const settings=draft===undefined?config:validateModelSettings({providers:[draft],defaultRoute:{providerId,model},routes:{}},config.providers);
      if(!settings.providers.some(p=>p.id===providerId&&p.models.includes(model))) fail(400,'请先选择接口和测试模型');
      await serviceFor({providerId,model},settings).checkModel();
      return {ok:true};
    },
    save(payload,v2=false) {
      let next;
      if(v2) next=validateModelSettings(payload,config.providers);
      else {
        if(!single(payload.model,160)||typeof payload.apiKey!=='string'||typeof payload.baseUrl!=='string') fail(400,'请检查模型配置');
        if(config.providers.length>1||config.providers.some(p=>p.id!=='legacy'||p.format!=='openai')) fail(409,'请刷新页面后使用新版模型设置');
        const endpoint=address(payload.baseUrl.trim()||defaultAiBase);
        const existing=config.providers[0];
        const key=payload.apiKey.trim()||(existing?.baseUrl===endpoint?existing.apiKey:'');
        if(!key) fail(400,'请为该接口地址填写 API Key');
        next=configFromOld({...payload,baseUrl:endpoint,apiKey:key,models:payload.models??status().models});
      }
      const temp=path+'.'+randomUUID()+'.tmp';
      try {
        if(existsSync(path)&&readError) {
          // Do not silently overwrite unreadable credentials.
          fail(409,'旧配置无法读取，请先从本机备份恢复该配置文件');
        }
        writeFileSync(temp,JSON.stringify({version:2,...next}),{mode:0o600,flag:'wx'});
        renameSync(temp,path);
      } catch(e) {
        try {rmSync(temp,{force:true});} catch { /* The original settings remain in use. */ }
        if(e.status===409) throw e;
        fail(500,'模型设置保存失败，请检查本机工作区的数据目录权限');
      }
      config=next;readError=false;
      return status(v2);
    }
  };
}

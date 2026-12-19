import {harnessEnvironment} from "./harness-token-files.mjs";
import {createHarnessGateway} from './harness-gateway.mjs';
import {normalizeArchiveSearch,archiveSearchTerms,matchArchiveFields} from './archive-search.mjs';
import {createServer} from 'node:http';
import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {privateStorage, readBytes} from './private-sync.mjs';
import {aiModelEndpoint, defaultAiBase, integrations} from './integrations.mjs';
import {createImIntake,verifyImSuggestion,wechatTaskBinding,recoverWorkLogs} from './im-intake.mjs';
import {createWeixin} from './weixin.mjs';
import {createWechatReminders} from './wechat-reminders.mjs';
import {captureBackgroundTasks,saveIntakeContext,ensureTaskNumbers} from './background-intake.mjs';

const releaseVersion = '1.2.3';
const day = 86400000;
const digest = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const same = (a,b) => timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));
const okString = (x,n) => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= n;
const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const now = () => new Date().toISOString();
const relative = file => fileURLToPath(new URL(file,import.meta.url));

function storage(dir,capture) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  const path=join(dir,'collab.json');
  let current=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{members:[],invites:[],requests:[],sessions:[]};
  return {
    read:()=>current,
    write(fn) {
      const next=structuredClone(current);
      const value=fn(next);
      capture?.(next);
      writeFileSync(path+'.tmp',JSON.stringify(next),{mode:0o600});
      renameSync(path+'.tmp',path);
      current=next;
      return value;
    }
  };
}
const aiModelFeatures=['im','project','daily','weekly','hearing'];
function reportModelStore({dir,env,fetcher,base}) {
  const path=join(dir,'report-ai.json');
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
  function validate(payload,previous,fromDisk=false) {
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
      config=saved.version===2?validate(saved,[],true):configFromOld(saved);
      readError=false;
    } catch {readError=true;config={providers:[],defaultRoute:null,routes:{}};}
  }
  const service=feature=>serviceFor(config.routes[feature]??config.defaultRoute,config);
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
      const selection=config.routes[feature]??(useDefault?config.defaultRoute:null);
      if(!selection) return null;
      const p=config.providers.find(x=>x.id===selection.providerId);
      if(!p) return null;
      return {label:p.name+' · '+selection.model,host:new URL(p.baseUrl).host,
        target:digest(JSON.stringify([p.id,p.format,p.baseUrl,selection.model]))};
    },
    async test(input) {
      const {providerId,model,draft}=input;
      const settings=draft===undefined?config:validate({providers:[draft],defaultRoute:{providerId,model},routes:{}},config.providers);
      if(!settings.providers.some(p=>p.id===providerId&&p.models.includes(model))) fail(400,'请先选择接口和测试模型');
      await serviceFor({providerId,model},settings).checkModel();
      return {ok:true};
    },
    save(payload,v2=false) {
      let next;
      if(v2) next=validate(payload,config.providers);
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
async function jsonBody(req,limit=30000) {
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) fail(415,'请提交 JSON');
  const bytes=await readBytes(req,limit);
  try {
    const body=JSON.parse(bytes);
    if(!body||Array.isArray(body)||typeof body!=='object') throw Error();
    return body;
  } catch { fail(400,'请求内容无效'); }
}
function acceptMember(body) {
  if(!okString(body.name,80)||!okString(body.project,80)||!okString(body.role,80)) fail(400,'请填写姓名、项目和角色');
  return {id:randomUUID(),name:body.name.trim(),project:body.project.trim(),role:body.role.trim(),active:false};
}
function addInvite(state,scope,subject) {
  const token=secret(), proof=randomBytes(12).toString('hex');
  state.invites=state.invites.filter(i=>i.expires>Date.now()&&(i.scope!==scope||i.subject!==subject));
  state.invites.push({key:digest(token),proof:digest(proof),scope,subject,expires:Date.now()+3*day});
  return {path:'/collaborate.html#'+token,proof};
}
const scopeOf = {owner:'niuma_owner', member:'niuma_member', guest:'niuma_guest', sync:'niuma_sync'};
function issueSession(state,scope,subject,res,secure) {
  const token=secret(), age=scope==='owner'?1:scope==='guest'?7:30;
  state.sessions=state.sessions.filter(s=>s.expires>Date.now());
  state.sessions.push({key:digest(token),scope,subject,expires:Date.now()+age*day});
  const path=scope==='sync'?'/api/collab/private':'/api/collab';
  res.setHeader('Set-Cookie',scopeOf[scope]+'='+token+'; Path='+path+'; HttpOnly; SameSite=Strict; Max-Age='+age*86400+(secure?'; Secure':''));
  return state.sessions.at(-1).expires;
}
const cookie=(req,name)=>(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.split('=')[1];
function getSession(req,state,scope) {
  const raw=cookie(req,scopeOf[scope]);
  if(!raw) return;
  return state.sessions.find(s=>s.expires>Date.now()&&s.scope===scope&&s.key===digest(raw));
}
const canRead=(request,sessions)=>sessions.some(s=>s&&(s.scope==='guest'?request.id===s.subject:request.memberId===s.subject));
function recordReply(record,text,source) {
  record.reply={text:text.trim(),at:now(),source};
  record.status='replied';
}
const replyView=r=>({id:r.id,title:r.title,detail:r.detail,created:r.created,status:r.status,reply:r.reply??null});
const validHearingKey=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{8,120}$/.test(value);
const validHearingDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const hearingRecordView=({id,title,recordedAt})=>({id,title,recordedAt});
function matchHearingRecord(record,tasks,terms) {
  return matchArchiveFields([['',record.title],['纪要',record.summary],...tasks.flatMap(task=>[
    ['待办',task.title],['待办',task.notes],['负责人',task.assignee]
  ])],terms,{stripMarkdown:true});
}
const hearingTaskIdentity=value=>(value??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const hearingReceipt=({id,status,updated,intakeTask})=>({id,status,updated,...(intakeTask?{taskCreated:true}:{})});
const hearingSourceIdentity=value=>value&&URL.canParse(value)?new URL(value).href:'';

function readHearingRecord(body) {
  const {idempotencyKey,title,recordedAt,summary,sourceUrl=''}=body;
  if(!validHearingKey(idempotencyKey)||!okString(title,120)||!okString(summary,12000)||
    typeof recordedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(recordedAt)||
    !validHearingDate(recordedAt.slice(0,10))||!Number.isFinite(Date.parse(recordedAt))||
    typeof sourceUrl!=='string'||sourceUrl.length>2048) fail(400,'请提供有效的听记录入键、标题、记录时间和纪要');
  const source=sourceUrl.trim();
  if(source) {
    if(!URL.canParse(source)) fail(400,'原始听记须使用有效的网页链接');
    const url=new URL(source);
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password) fail(400,'原始听记须使用有效的网页链接');
  }
  return {title:title.trim(),recordedAt:new Date(recordedAt).toISOString(),summary:summary.trim(),sourceUrl:source};
}

const assets = {
  '/':['index.html','text/html'], '/style.css':['style.css','text/css'],
  '/app.js':['app.js','text/javascript'], '/intake-rules.js':['intake-rules.js','text/javascript'], '/advanced.js':['advanced.js','text/javascript'],
  '/workbench-board.js':['workbench-board.js','text/javascript'],
  '/planner.js':['planner.js','text/javascript'], '/reports.js':['reports.js','text/javascript'],
  '/offline.js':['offline.js','text/javascript'], '/private.js':['private.js','text/javascript'], '/collab.js':['collab.js','text/javascript'], '/harness.js':['harness.js','text/javascript'], '/guest.js':['guest.js','text/javascript'],
  '/collaborate.html':['collaborate.html','text/html'], '/hearing.js':['hearing.js','text/javascript']
};

export function createCollabServer({dir,ownerKey,origin,env={},fetcher=fetch,imSocket,loopbackReview=false}) {
  const base=new URL(origin);
  if(loopbackReview&&(base.protocol!=="http:"||base.hostname!=="127.0.0.1"||env.NIUMA_BIND!=="127.0.0.1"))
    throw Error("前端验收只能绑定本机回环地址");
  if(typeof ownerKey!=='string'||(loopbackReview?!/^[A-Za-z0-9_-]{12}$/.test(ownerKey):ownerKey.length<24))
    throw Error(loopbackReview?"前端验收口令必须为 12 个字符":"NIUMA_OWNER_KEY 至少需要 24 个字符");
  if(base.protocol!=='https:'&&(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname))) {
    throw Error('远程协作入口需要 HTTPS');
  }
  // The automation credential has no owner, member or guest privileges.
  const hearingKey=env.NIUMA_HEARING_TOKEN??'';
  const hearingEnabled=typeof hearingKey==='string'&&hearingKey.length>=32;
  const desktopPersonal=env.NIUMA_DESKTOP_PERSONAL==='1'&&base.protocol!=='https:'&&['127.0.0.1','::1','localhost'].includes(base.hostname)&&
    ['127.0.0.1','::1','localhost'].includes(env.NIUMA_BIND??'127.0.0.1');
  const localHearing=desktopPersonal||hearingEnabled&&base.protocol!=='https:'&&/^[a-f0-9-]{36}$/.test(env.NIUMA_HEARING_CLEAR_PILOT??'');
  const store=storage(dir,localHearing?captureBackgroundTasks:undefined);
  if(localHearing) {
    const previous=structuredClone(store.read());
    if(recoverWorkLogs(previous)||captureBackgroundTasks(previous)) store.write(next=>{recoverWorkLogs(next);});
  }

  const imSettingNames=['clientId','clientSecret','corpId','userId'];
  const imEnvNames=['NIUMA_DING_CLIENT_ID','NIUMA_DING_CLIENT_SECRET','NIUMA_DING_CORP_ID','NIUMA_DING_OWNER_USER_ID'];
  const readImSettings=()=>store.read().imSettings??Object.fromEntries(imSettingNames.map((name,i)=>[name,env[imEnvNames[i]]??'']));
  function openImIntake() {
    const settings=readImSettings();
    const dingEnv=Object.fromEntries(imEnvNames.map((name,i)=>[name,settings[imSettingNames[i]]]));
    return createImIntake({store,env:dingEnv,fetcher,Socket:imSocket,
      aiService:()=>reportModels?.service('im')??external,autoAiByDefault:env.NIUMA_IM_AUTO_AI==='1'});
  }
  let imIntake=openImIntake();
  const weixin=createWeixin({store,fetcher,receive:(state,messages)=>imIntake.receiveWeixin(state,messages)});
  const handlePrivate=privateStorage(env.NIUMA_PRIVATE_DIR||join(dir,'private'));
  const external=integrations({env,fetcher,base});
  const oauthChallenges=new Map();
  const notifying=new Set();
  const loginAttempts=new Map();
  const secure=base.protocol==='https:';
  const remoteInput=env.NIUMA_SYNC_REMOTE_ORIGIN??'';
  const syncRemote=remoteInput?new URL(remoteInput):null;
  const syncLogin=String(env.NIUMA_SYNC_TAILSCALE_LOGIN??'').trim().toLowerCase();
  if(syncRemote&&(syncRemote.protocol!=='https:'||!syncRemote.hostname.endsWith('.ts.net')||
    syncRemote.username||syncRemote.password||syncRemote.pathname!=='/'||syncRemote.search||syncRemote.hash||!syncLogin||syncLogin.length>254)) {
    throw Error('外出同步必须设置实际的私网 HTTPS 地址和本人 Tailscale 登录名');
  }
  const remoteAssetNames=new Set(['/','/style.css','/intake-rules.js','/app.js','/advanced.js','/workbench-board.js','/planner.js','/reports.js','/collab.js','/harness.js','/hearing.js','/private.js','/offline.js']);
  const remoteApiNames=new Set(['/private/access','/private/head','/private/history','/private/revision','/private/pair/redeem','/private/missing','/private/commit']);
  const isLoopback=address=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address);

  const reportModels=localHearing?reportModelStore({dir,env,fetcher,base}):null;
  const writingModel=type=>reportModels?.service(type==='day'?'daily':'weekly')??external;
  function reportPreviewSettings(type) {
    const feature=type==='day'?'daily':'weekly';
    const template=wechatReminders.status()[feature+'Template'];
    let model=reportModels?.explicit(feature,true);
    if(!reportModels&&writingModel(type).ai) {
      const endpoint=aiModelEndpoint(env.NIUMA_AI_BASE_URL,env.NIUMA_AI_FORMAT);
      model={label:env.NIUMA_AI_MODEL,host:endpoint.host,target:digest(JSON.stringify([endpoint.href,env.NIUMA_AI_MODEL]))};
    }
    return {template,model:model?{...model,target:digest(JSON.stringify([type,model.target,template]))}:null};
  }
  const wechatReminders=createWechatReminders({store,weixin,backgroundIntake:localHearing,
    weeklyReady:()=>writingModel('week').ai,
    polishWeekly:input=>writingModel('week').writeWorkReport({...input,type:'week'}),
    dailyReady:()=>writingModel('day').ai,
    polishDaily:input=>writingModel('day').writeWorkReport({...input,type:'day'})
  });
  const harness=createHarnessGateway({env,store,ownerKey,hearingKey,reminderStatus:device=>wechatReminders.status(device)});
  const hearingView=({id,title,dueDate,assignee,notes,sourceRef,recordId,projectName,listName,status,created,updated,intakeTask})=>({id,title,dueDate,assignee,notes,sourceRef,recordId,projectName,listName,status,created,updated,...(intakeTask?{taskCreated:true}:{})});
  const optionalHearing=(v,n)=>v===undefined||(typeof v==='string'&&v.length<=n);
  function authorizeHearing(req,feature) {
    if(!hearingEnabled) fail(404,feature+'接入未启用');
    const token=req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
    if(!token||token.length>512||!same(token,hearingKey)) fail(401,feature+'授权无效');
    if(req.method==='POST'&&req.headers.origin) fail(403,'请使用服务端接入');
  }
  function isLocalHearingRequest(req) {
    const {headers,socket}=req;
    return localHearing&&['127.0.0.1','::1','localhost'].includes(env.NIUMA_BIND??'127.0.0.1')&&
      ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(socket.remoteAddress)&&headers.host===base.host&&
      (!headers.origin||headers.origin===base.origin)&&
      (!headers['sec-fetch-site']||['same-origin','none'].includes(headers['sec-fetch-site']))&&
      !['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'].some(name=>headers[name]);
  }
  function allowedLogin(req) {
    const key=req.socket.remoteAddress;
    const stamp=Date.now();
    for(const [address,limit] of loginAttempts) if(limit.until<=stamp) loginAttempts.delete(address);
    const limit=loginAttempts.get(key)??{count:0,until:stamp+60000};
    limit.count++;
    loginAttempts.set(key,limit);
    if(limit.count>15) fail(429,'尝试过多，请一分钟后重试');
  }
  async function serve(req,res,syncOnly=false) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    const respond=(status,value)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(value));
    };
    try {
      const {pathname:path,searchParams:query}=new URL(req.url,base);
      const routeOrigin=syncOnly?syncRemote?.origin:base.origin;
      if(syncOnly) {
        const user=req.headers['tailscale-user-login'];
        const allowedHost=syncRemote&&(req.headers.host===syncRemote.host||req.headers['x-forwarded-host']===syncRemote.host);
        if(!syncRemote||!isLoopback(req.socket.remoteAddress)||!allowedHost||
          typeof user!=='string'||user.trim().toLowerCase()!==syncLogin) fail(403,'仅允许已授权的私网账户');
        const relative=path.slice('/api/collab'.length);
        const blob=relative.match(/^\/private\/blob\/[a-f0-9]{64}$/);
        if(!remoteAssetNames.has(path)&&!(path.startsWith('/api/collab/')&&(remoteApiNames.has(relative)||blob))) {
          fail(404,'此外出入口只提供私有同步');
        }
        if(req.method!=='GET'&&req.headers.origin!==routeOrigin) fail(403,'请求来源不匹配');
      }
      if(!path.startsWith('/api/collab/')) {
        if(localHearing&&['/collaborate.html','/guest.js'].includes(path)) fail(404,'本机听记工作区暂不开放对外协作');
        const hearingAssets=localHearing?{
          '/hearing-workbench':assets['/'],'/hearing-app-v2.js':assets['/app.js'],'/hearing-collab-v2.js':assets['/collab.js'],
          '/hearing-app-v3.js':assets['/app.js'],'/hearing-collab-v3.js':assets['/collab.js'],
          '/hearing-app-v4.js':assets['/app.js'],'/hearing-collab-v4.js':assets['/collab.js'],'/hearing-view-v4.js':assets['/hearing.js'],
          '/hearing-app-v5.js':assets['/app.js'],'/hearing-collab-v5.js':assets['/collab.js'],'/hearing-view-v5.js':assets['/hearing.js']
        }:{};
        const asset=Object.hasOwn(hearingAssets,path)?hearingAssets[path]:Object.hasOwn(assets,path)?assets[path]:null;
        if(!asset||req.method!=='GET') fail(404,'页面不存在');
        const [file,mime]=asset;
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});
        if(syncOnly&&file==='index.html') {
          return res.end(readFileSync(relative('./dist/'+file),'utf8')
            .replace('<title>牛马罗盘</title>','<title>牛马罗盘 · 私网同步</title>')
            .replace('<body>','<body data-private-remote="true">'));
        }
        if(localHearing&&file==='index.html') {
          const html=readFileSync(relative('./dist/'+file),'utf8')
            .replace('<title>牛马罗盘</title>',desktopPersonal?'<title>牛马罗盘</title>':'<title>牛马罗盘 · 本机听记工作区</title>')
            .replace('<body>',loopbackReview?'<body data-hearing-personal="true" data-workbench-review="true">':
              desktopPersonal?'<body data-hearing-personal="true" data-niuma-desktop="true">':'<body data-hearing-personal="true">');
          return res.end(html);
        }
        return res.end(readFileSync(relative('./dist/'+file)));
      }
      const route=path.slice('/api/collab'.length);
      if(req.method==='GET'&&route==='/version') return respond(200,{version:releaseVersion});
      if(route.startsWith('/harness/')) {
        return respond(200,await harness.handle({route:route.slice('/harness'.length),req,query,
          isLocal:()=>isLocalHearingRequest(req),origin:base.origin,body:limit=>jsonBody(req,limit)}));
      }
      if(req.method==='POST'&&route==='/workspace/task-numbers') {
        if(!isLocalHearingRequest(req)||req.headers.origin!==base.origin) fail(403,'仅本机工作区可领取任务编号');
        const {tasks}=await jsonBody(req,2*1024*1024);
        if(!Array.isArray(tasks)||tasks.length>20000||tasks.some(row=>!row||!okString(row.id,240)||
          !Number.isSafeInteger(row.created)||row.created<0)) fail(400,'任务编号格式无效');
        tasks.sort((a,b)=>a.created-b.created||(a.id<b.id?-1:a.id>b.id?1:0));
        return respond(200,{numbers:ensureTaskNumbers(store,tasks.map(task=>task.id))});
      }
      if(req.method==='POST'&&route==='/workspace/intake-context') {
        if(!isLocalHearingRequest(req)||req.headers.origin!==base.origin) fail(403,'仅本机工作区可同步项目和清单');
        return respond(200,saveIntakeContext(store,await jsonBody(req,768*1024)));
      }
      // Pause collaboration in the loopback personal workspace only.
      if(localHearing&&(/^\/(members|requests|feishu)(\/|$)/.test(route)||['/activate','/inbox','/reply','/assist'].includes(route))) {
        fail(404,'本机听记工作区暂不开放对外协作');
      }
      if(req.method==='POST'&&route==='/feishu/events') {
        const event=external.event(await readBytes(req,128000),req.headers);
        if(event.challenge) return respond(200,{challenge:event.challenge});
        const {message,sender}=event.event??{};
        if(event.header?.event_type!=='im.message.receive_v1'||message?.chat_type!=='p2p'||
           message.message_type!=='text'||sender?.sender_type!=='user') return respond(200,{});
        let content;
        try { content=JSON.parse(message.content).text; } catch { return respond(200,{}); }
        if(typeof content!=='string') return respond(200,{});
        const explicit=content.match(/^反馈\s+([a-f0-9-]{36})\s+([\s\S]+)$/i);
        const sourceId=message.parent_id||message.root_id;
        const state=store.read();
        const person=state.members.find(m=>m.active&&m.feishuAppId===external.appId&&m.feishuOpenId===sender.sender_id?.open_id);
        if(!person) return respond(200,{});
        const request=state.requests.find(r=>r.memberId===person.id&&
          (explicit?r.id===explicit[1]:sourceId&&r.feishu?.messageId===sourceId));
        const text=explicit?.[2]??content;
        if(request?.status==='sent'&&okString(text,1600)) {
          store.write(next=>recordReply(next.requests.find(r=>r.id===request.id),text,'feishu'));
        }
        return respond(200,{});
      }
      if(route==='/hearing/tasks') {
        authorizeHearing(req,'听记待办');
        if(req.method==='GET') {
          const id=query.get('id');
          if(!id) fail(400,'请提供待办编号');
          const row=(store.read().hearing??[]).find(t=>t.id===id);
          if(!row) fail(404,'听记待办不存在');
          return respond(200,hearingReceipt(row));
        }
        if(req.method!=='POST') fail(405,'请求方式不支持');
        const body=await jsonBody(req,16000);
        const dueDate=body.dueDate??'';
        const state=store.read();
        const records=state.hearingRecords??[];
        const record=records.find(r=>r.id===body.recordId);
        if(body.confirmed!==true||!validHearingKey(body.idempotencyKey)||
          !okString(body.title,120)||!optionalHearing(body.assignee,80)||!optionalHearing(body.notes,1800)||
          !optionalHearing(body.sourceRef,240)||!optionalHearing(body.projectName,80)||!optionalHearing(body.listName,80)||
          !optionalHearing(body.recordId,36)||(body.recordId&&!record)||(dueDate!==''&&!validHearingDate(dueDate))) fail(400,'仅接受已确认且内容有效的听记待办');
        if(record?.deletedAt) fail(410,'会议纪要已删除，停止同步');
        const input={title:body.title.trim(),assignee:body.assignee?.trim()??'',notes:body.notes?.trim()??'',sourceRef:body.sourceRef?.trim()??'',dueDate};
        for(const field of ['recordId','projectName','listName']) if(body[field]?.trim()) input[field]=body[field].trim();
        const tasks=state.hearing??[];
        const existing=tasks.find(t=>t.key===body.idempotencyKey||Object.hasOwn(t.replayKeys??{},body.idempotencyKey));
        const hash=digest(JSON.stringify(input));
        if(existing) {
          if(records.some(r=>r.id===existing.recordId&&r.deletedAt)) fail(410,'会议纪要已删除，停止同步');
          const recordedHash=existing.key===body.idempotencyKey?existing.hash:existing.replayKeys[body.idempotencyKey];
          if(recordedHash!==hash) fail(409,'同一待办键已用于不同内容');
          return respond(200,hearingReceipt(existing));
        }
        const title=hearingTaskIdentity(input.title), assignee=hearingTaskIdentity(input.assignee);
        const finished=record&&tasks.find(t=>t.recordId===record.id&&['completed','cancelled'].includes(t.status)&&
          hearingTaskIdentity(t.title)===title&&(!assignee||!t.assignee||hearingTaskIdentity(t.assignee)===assignee));
        if(finished) {
          store.write(next=>{
            const task=next.hearing.find(t=>t.id===finished.id);
            task.replayKeys={...task.replayKeys,[body.idempotencyKey]:hash};
          });
          return respond(200,hearingReceipt(finished));
        }
        const created=now(),id=randomUUID();
        const row={id,key:body.idempotencyKey,hash,...input,status:'pending',created,updated:created};
        store.write(next=>(next.hearing??=[]).push(row));
        return respond(201,hearingReceipt(row));
      }
      if(req.method==='POST'&&route==='/hearing/records') {
        authorizeHearing(req,'会议听记');
        const body=await jsonBody(req,80000);
        const input=readHearingRecord(body);
        const hash=digest(JSON.stringify(input));
        const records=store.read().hearingRecords??[];
        const existing=records.find(record=>record.key===body.idempotencyKey);
        const source=hearingSourceIdentity(input.sourceUrl);
        if(existing?.deletedAt||source&&records.some(r=>r.deletedAt&&hearingSourceIdentity(r.sourceUrl)===source)) {
          fail(410,'会议纪要已删除，停止同步');
        }
        if(existing) {
          if(existing.hash!==hash) fail(409,'同一听记录入键已用于不同内容');
          return respond(200,{id:existing.id});
        }
        const id=randomUUID();
        store.write(next=>(next.hearingRecords??=[]).push({id,key:body.idempotencyKey,hash,...input}));
        return respond(201,{id});
      }
      const privateRoute=route.startsWith('/private/');
      if(!['GET','POST'].includes(req.method)&&!(req.method==='PUT'&&route.startsWith('/private/blob/'))) fail(405,'请求方式不支持');
      if(req.method!=='GET'&&req.headers.origin!==routeOrigin) fail(403,'请求来源不匹配');
      if(privateRoute) {
        const state=store.read(),owner=syncOnly?null:getSession(req,state,'owner');
        const paired=getSession(req,state,'sync');
        const device=paired&&(state.syncDevices??[]).find(item=>item.id===paired.subject&&item.expires>Date.now());
        if(req.method==='GET'&&route==='/private/access') {
          return respond(200,{role:owner?'owner':device?'device':'none',
            device:device?{id:device.id,name:device.name,expires:device.expires}:null});
        }
        if(req.method==='POST'&&route==='/private/pair/redeem') {
          const input=await jsonBody(req,2048);
          allowedLogin(req);
          const code=typeof input.code==='string'?input.code.trim():'';
          if(!/^[A-Za-z0-9_-]{24}$/.test(code)||!okString(input.name,80)) fail(400,'请填写完整配对码和设备名称');
          return respond(200,store.write(next=>{
            const invite=next.syncPair;
            if(!invite||invite.expires<=Date.now()||!same(digest(code),invite.hash)) fail(403,'配对码无效、已使用或已过期');
            delete next.syncPair;
            // Only one active sync grant for the current browser.
            next.syncDevices=(next.syncDevices??[]).filter(item=>item.expires>Date.now()&&item.id!==device?.id);
            if(device) next.sessions=next.sessions.filter(item=>item.scope!=='sync'||item.subject!==device.id);
            const id=randomUUID(),name=input.name.trim(),created=Date.now();
            const expires=issueSession(next,'sync',id,res,secure||syncOnly);
            next.syncDevices.push({id,name,created,expires});
            return {device:{id,name,expires}};
          }));
        }
        if(req.method==='GET'&&route==='/private/devices') {
          if(!owner) fail(403,'只有所有者可以管理设备');
          return respond(200,{devices:(state.syncDevices??[]).filter(item=>item.expires>Date.now()).map(({id,name,created,expires})=>({id,name,created,expires}))});
        }
        if(req.method==='POST'&&route==='/private/pair/create') {
          if(!owner) fail(403,'只有所有者可以生成配对码');
          const code=randomBytes(18).toString('base64url'),expires=Date.now()+10*60000;
          store.write(next=>{next.syncPair={hash:digest(code),expires};});
          return respond(201,{code,expires});
        }
        if(req.method==='POST'&&route==='/private/device/revoke') {
          if(!owner) fail(403,'只有所有者可以撤销设备');
          const {id}=await jsonBody(req,2048);
          if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id)) fail(400,'设备编号无效');
          store.write(next=>{
            next.syncDevices=(next.syncDevices??[]).filter(item=>item.id!==id);
            next.sessions=next.sessions.filter(item=>item.scope!=='sync'||item.subject!==id);
          });
          return respond(200,{ok:true});
        }
        if(!owner&&!device) fail(401,'请连接所有者账户或配对设备');
        const body=req.method==='POST'?await jsonBody(req,4*1024*1024):null;
        // A paired device has access to sync only. Check its grant again after reading the body.
        const authorized=()=>{
          const latest=store.read();
          return Boolean(owner?getSession(req,latest,'owner'):getSession(req,latest,'sync')&&
            (latest.syncDevices??[]).some(item=>item.id===device.id&&item.expires>Date.now()));
        };
        if(!authorized()) fail(401,'同步授权已失效');
        return await handlePrivate({req,res,route,query,respond,body,authorized});
      }
      if(route==='/reports/ai/settings'&&['GET','POST'].includes(req.method)||
          route==='/reports/ai/settings/test'&&req.method==='POST') {
        if(!reportModels) fail(404,'当前工作台由管理员配置 AI 模型');
        if(!isLocalHearingRequest(req)) fail(403,'请在本机听记工作区设置 AI 模型');
        if(route.endsWith('/test')) return respond(200,await reportModels.test(await jsonBody(req,24000)));
        const modern=query.get('schema')==='2';
        return respond(200,req.method==='GET'?reportModels.status(modern):reportModels.save(await jsonBody(req,160*1024),modern));
      }
      if(req.method==='GET'&&route==='/reports/ai/status'||req.method==='POST'&&['/reports/ai','/projects/ai-classify'].includes(route)) {
        if(localHearing) {
          if(!isLocalHearingRequest(req)) fail(403,'请在本机听记工作区使用 AI 写作');
        } else if(!getSession(req,store.read(),'owner')) fail(401,'请先验证工作台所有者身份');
        if(req.method==='GET') {
          const feature=query.get('type')==='week'?'weekly':query.get('type')==='day'?'daily':undefined;
          return respond(200,{configured:(reportModels?.service(feature)??external).ai});
        }
        const body=await jsonBody(req,512*1024);
        const feature=route==='/projects/ai-classify'?'project':body.type==='week'?'weekly':'daily';
        const reportService=reportModels?.service(feature)??external;
        if(route==='/projects/ai-classify') {
          if(!Array.isArray(body.projects)||!body.projects.length||body.projects.length>200||
            !Array.isArray(body.tasks)||!body.tasks.length||body.tasks.length>15||
            !body.projects.every(project=>okString(project?.id,160)&&okString(project.name,60))||
            !body.tasks.every(task=>okString(task?.id,160)&&okString(task.title,120))) fail(400,'项目或待归类任务超出本批次范围');
          const text=(value,limit)=>typeof value==='string'?value.slice(0,limit):'';
          const projects=body.projects.map(({id,name,aliases,summary})=>({id,name,aliases:text(aliases,180),summary:text(summary,650)}));
          const state=store.read();
          const linked=new Map((state.hearing??[]).map(task=>['hearing-'+task.id,task.recordId]));
          const visible=new Map((state.hearingRecords??[]).filter(record=>!record.deletedAt).map(record=>[record.id,record]));
          const tasks=body.tasks.map(({id,title,notes,tags})=>({id,title,notes:text(notes,1500),tags:text(tags,100),
            meetingId:visible.has(linked.get(id))?linked.get(id):undefined}));
          const meetings=[...new Set(tasks.map(task=>task.meetingId).filter(Boolean))].map(id=>{
            const {title,summary}=visible.get(id);
            return {id,title,summary:text(summary,3000)};
          });
          return respond(200,await reportService.classifyProjects({projects,tasks,meetings}));
        }
        return respond(200,await reportService.reportAssist(body));
      }
      if(req.method==='POST'&&route==='/hearing/model-summary') {
        if(!reportModels||!isLocalHearingRequest(req)) fail(403,'请在本机听记工作区使用模型提炼');
        const input=await jsonBody(req,4000);
        if(!okString(input.id,100)||!Number.isSafeInteger(input.revision)||input.revision<0) fail(400,'请选择要提炼的纪要');
        const row=(store.read().hearingRecords??[]).find(item=>item.id===input.id&&!item.deletedAt);
        if(!row) fail(404,'听记不存在');
        const chosen=reportModels.explicit('hearing');
        if(!chosen||input.target!==chosen.target||(row.revision??0)!==input.revision) fail(409,'纪要或模型设置有变化，请刷新后再试');
        return respond(200,await reportModels.service('hearing').hearingSummarize(row.title,row.summary));
      }
      const remindersRoute=['/im/weixin/reminders','/im/weixin/reminders/sync','/im/weixin/weekly-preview','/im/weixin/daily-preview'].includes(route);
      const body=req.method==='POST'?await jsonBody(req,remindersRoute?4*1024*1024:route==='/hearing/records/update'?80000:30000):null;
      const state=store.read();
      const owner=getSession(req,state,'owner');
      const member=getSession(req,state,'member');
      const guest=getSession(req,state,'guest');

      if(route.startsWith('/im/')) {
        const local=isLocalHearingRequest(req);
        if(!owner&&!local) fail(401,'请先连接工作台');
        if(req.method==='GET'&&route==='/im/weixin/reminders') return respond(200,wechatReminders.status(query.get('device')));
        if(req.method==='POST'&&route==='/im/weixin/reminders') return respond(200,wechatReminders.configure(body));
        if(req.method==='POST'&&route==='/im/weixin/reminders/sync') return respond(200,wechatReminders.sync(body));
        if(route==='/im/weixin/weekly-preview'||route==='/im/weixin/daily-preview') {
          const type=route.endsWith('daily-preview')?'day':'week';
          const settings=reportPreviewSettings(type);
          if(req.method==='GET') {
            return respond(200,{...settings,draft:wechatReminders.reportDraft(type,query.get('end'))});
          }
          if(req.method==='POST') {
            if(!settings.model) fail(503,'请先配置报告写作模型');
            if(body.target!==settings.model.target) fail(409,'报告模板或模型已更新，请重新打开生成窗口');
            return respond(200,await wechatReminders.previewReport(type,body.report??body.week,settings.template,{save:body.saveDraft===true}));
          }
        }
        if(req.method==='GET'&&route==='/im/weixin/outbound') return respond(200,weixin.status());
        if(req.method==='POST'&&route==='/im/weixin/send') return respond(200,await weixin.sendToSelf(body));
        if(req.method==='POST'&&route==='/im/weixin/bind') return respond(200,await weixin.begin());
        if(req.method==='POST'&&route==='/im/weixin/poll') return respond(200,await weixin.poll(body));
        if(req.method==='POST'&&route==='/im/weixin/cancel') {
          weixin.cancel(body.id);
          return respond(200,{ok:true});
        }
        if(req.method==='POST'&&route==='/im/weixin/disconnect') return respond(200,weixin.disconnect());
        const device=query.get('device')??body?.device;
        const validDevice=typeof device==='string'&&/^[a-zA-Z0-9-]{16,100}$/.test(device);
        const canImport=validDevice&&(state.imDevice?device===state.imDevice:local);
        if(route==='/im/weixin/task-updates') {
          const account=wechatTaskBinding(state);
          const receiver=state.imDevice??state.wechatReminder?.device??state.intakeContext?.device;
          if(!local||!validDevice||!receiver||device!==receiver) fail(403,'仅接收设备可同步微信任务更新');
          const queue=state.weixinTaskUpdates??[];
          const needsNewClient=row=>['query-all','close'].includes(row.action);
          if(req.method==='GET') {
            return respond(200,{items:account?queue.filter(row=>row.account===account&&!row.result&&(row.action!=="finish"||query.get("protocol")==="4")&&(!row.closeNote||["3","4"].includes(query.get("protocol")))&&(["2","3","4"].includes(query.get("protocol"))||!needsNewClient(row))).slice(0,30)
              .map(({id,created,taskId,number,error,progress,notes,stage,action,page,copiedTitle,closeNote,finishNote})=>({id,created,taskId,number,error,progress,notes,stage,action,page,copiedTitle,closeNote,finishNote})):[]});
          }
          if(req.method==='POST') {
            const row=account&&queue.find(item=>item.id===body.id&&item.account===account);
            if(!row) fail(404,'微信更新不存在');
            if(row.action==="finish"&&body.protocol!==4||row.closeNote&&![3,4].includes(body.protocol)||needsNewClient(row)&&![2,3,4].includes(body.protocol)) fail(409,'请刷新牛马罗盘后重试');
            if(row.result) return respond(200,{ok:true,delivery:row.delivery??'unknown'});
            const good={query:'queried','query-all':'listed',close:'closed',finish:'finished'}[row.action]??'applied';
            const success=body.result===good;
            if(!(success||['missing','invalid','already-closed','numbers-pending','title-mismatch'].includes(body.result))||
              success&&(row.error||row.action!=='query-all'&&(!row.taskId||!okString(body.title,260)))||
              ['queried','listed'].includes(body.result)&&!okString(body.summary,1930)||
              success&&['delete-request','delete-confirm'].includes(row.action)) fail(400,'无效更新回执');
            const label=row.number?' #'+row.number:'';
            const what=[row.stage?'状态已更新':body.result==='applied'&&body.autoAdvanced===true&&row.progress?'已转为进行中':'',row.notes?'已修改描述':'',row.progress?'已追加进展':''].filter(Boolean).join('、');
            let receipt;
            if(body.result==='queried') receipt=label.trim()+'｜'+body.title+'\n'+body.summary;
            else if(body.result==='listed') receipt=body.summary;
            else if(body.result==='finished') receipt='已完成'+label+'｜'+body.title+(body.resultRecorded===true?'｜已记录完成结果':'');
            else if(body.result==='closed') receipt='已关闭'+label+'｜'+body.title+(body.resultRecorded===true&&row.closeNote?'｜已记录处理结果':'');
            else if(body.result==='title-mismatch') receipt='复制的任务名称与编号'+label+'不一致，未执行。请核对后只发送编号。';
            else if(body.result==='already-closed') receipt='任务'+label+'已关闭，未修改。';
            else if(body.result==='numbers-pending') receipt='部分任务尚未同步编号，请稍后重新发送「查询」。';
            else if(success) receipt='已更新'+label+'｜'+body.title+'｜'+what;
            else if(['delete-request','delete-confirm'].includes(row.action)) receipt='微信不再提供删除，请改用「关闭'+label+'」。';
            else receipt=row.error??'没有找到任务'+label+'，未创建新任务，也没有修改任何任务。';
            store.write(next=>{
              const target=next.weixinTaskUpdates.find(item=>item.id===row.id);
              target.result=body.result;target.delivery='unknown';
              if(body.result==='closed'&&next.wechatReminderSnapshot) {
                next.wechatReminderSnapshot.rows=next.wechatReminderSnapshot.rows.filter(task=>task.id!==row.taskId);
              }
              // Keep identity for deduplication but drop copied command content once processed.
              delete target.progress;delete target.notes;delete target.closeNote;delete target.finishNote;
            });
            let delivery='unknown';
            try {
              if(wechatTaskBinding(store.read())===account) {
                delivery=(await weixin.sendToSelf({id:'task-update-'+row.id.slice(7),text:'【牛马罗盘】'+receipt})).status;
              }
            } catch { /* Do not retry or reverse a persisted task edit on receipt failure. */ }
            store.write(next=>{
              const target=next.weixinTaskUpdates.find(item=>item.id===row.id);
              target.delivery=delivery;
            });
            return respond(200,{ok:true,delivery});
          }
        }
        if(req.method==='GET'&&route==='/im/inbox') {
          const pending=query.get('pending')==='1';
          if(!pending&&query.has('group')) {
            const page=Number(query.get('page')??1);
            return respond(200,{...imIntake.status(),weixin:weixin.status(),canImport,canDeleteArchive:true,canArchiveImported:true,canSyncCompleted:true,canRecoverTasks:true,imAiConfigured:(reportModels?.service('im')??external).ai,
              autoAi:state.imAutoAi??(env.NIUMA_IM_AUTO_AI==='1'),autoCreate:state.imAutoCreate!==false,
              ...imIntake.inbox(query.get('group'),page,{source:query.get('source')??'',search:query.get('q')??'',month:query.get('month')??''})});
          }
          return respond(200,{...imIntake.status(),canImport,canSyncCompleted:true,items:pending&&!canImport?[]:imIntake.list(pending)});
        }
        if(req.method==='POST'&&route==='/im/ai-prepare') {
          if(!okString(body.id,160)) fail(400,'请先选择一条待确认消息');
          const row=(state.imIntake??[]).find(item=>item.id===body.id);
          if(!row||row.status!=='review') fail(409,'这条消息已不在待确认，请刷新后重试');
          const modelService=reportModels?.service('im')??external;
          const output=await modelService.imTaskAssist({text:row.text,receivedAt:row.created});
          const latest=(store.read().imIntake??[]).find(item=>item.id===row.id);
          if(!latest||latest.status!=='review') fail(409,'消息状态已变化，未使用此次建议');
          return respond(200,{draft:verifyImSuggestion(row.text,row.created,output)});
        }
        if(req.method==='POST'&&route==='/im/auto-ai') {
          if(typeof body.enabled!=='boolean') fail(400,'请选择是否启用 AI 补判');
          store.write(next=>{next.imAutoAi=body.enabled;});
          return respond(200,{autoAi:body.enabled});
        }
        if(req.method==='POST'&&route==='/im/auto-create') {
          if(typeof body.enabled!=='boolean') fail(400,'请选择是否自动建任务');
          store.write(next=>{next.imAutoCreate=body.enabled;});
          return respond(200,{autoCreate:body.enabled});
        }
        if(route==='/im/settings') {
          let settings=readImSettings();
          if(req.method==='POST') {
            const {clientId,clientSecret,corpId,userId}=body;
            if(![clientId,corpId,userId].every(value=>okString(value,200))||
              typeof clientSecret!=='string'||clientSecret.length>1024) fail(400,'请核对钉钉应用和接收人信息');
            const keepSecret=clientId.trim()===settings.clientId&&corpId.trim()===settings.corpId;
            const savedSecret=clientSecret.trim()||(keepSecret?settings.clientSecret:'');
            if(!savedSecret) fail(400,'请填写 Client Secret');
            settings={clientId:clientId.trim(),clientSecret:savedSecret,corpId:corpId.trim(),userId:userId.trim()};
            store.write(next=>{next.imSettings=settings;});
            imIntake.stop();
            imIntake=openImIntake();
            void imIntake.start();
          }
          return respond(200,{clientId:settings.clientId,corpId:settings.corpId,userId:settings.userId,
            hasSecret:Boolean(settings.clientSecret),...imIntake.status()});
        }
        if(req.method==='POST'&&route==='/im/device') {
          if(!validDevice) fail(400,'设备标识无效');
          store.write(next=>{next.imDevice=device;});
          return respond(200,{canImport:true});
        }
        if(req.method==='POST'&&route==='/im/paste') {
          const result=imIntake.paste(body);
          return respond(result.created?201:200,result.row);
        }
        if(req.method==='POST'&&route==='/im/confirm') return respond(200,imIntake.confirm(body));
        if(req.method==='POST'&&route==='/im/archive') return respond(200,imIntake.archive(body));
        if(req.method==='POST'&&route==='/im/restore') return respond(200,imIntake.restore(body));
        if(req.method==='POST'&&route==='/im/delete') return respond(200,imIntake.removeArchived(body.id));
        if(req.method==='POST'&&route==='/im/task-states') {
          if(!canImport) fail(403,'只有任务接收工作区可同步完成状态');
          return respond(200,imIntake.syncCompleted(body.items));
        }
        if(req.method==='GET'&&route==='/im/task-source') {
          if(!canImport) fail(403,'只有任务接收工作区可补建任务');
          return respond(200,imIntake.taskSource(query.get('id')));
        }
        if(req.method==='POST'&&route==='/im/ack') {
          if(!canImport) fail(403,'此设备未设置为任务接收设备');
          return respond(200,imIntake.acknowledge(body));
        }
        fail(404,'IM 收件接口不存在');
      }

      if(req.method==='GET'&&route==='/feishu/status') {
        const person=state.members.find(m=>m.id===member?.subject&&m.active);
        return respond(200,{available:external.feishu,member:Boolean(person),
          linked:Boolean(person?.feishuAppId===external.appId&&person?.feishuOpenId)});
      }
      if(req.method==='POST'&&route==='/feishu/start') {
        allowedLogin(req);
        const binding=body.bind===true;
        if(binding&&!state.members.some(m=>m.id===member?.subject&&m.active)) fail(401,'请先验证成员邀请');
        const id=secret(), verifier=secret(), browser=secret();
        const url=external.authorize(id,verifier);
        for(const [key,value] of oauthChallenges) if(value.expires<=Date.now()) oauthChallenges.delete(key);
        const request=typeof body.request==='string'&&/^[a-f0-9-]{36}$/.test(body.request)?body.request:null;
        oauthChallenges.set(id,{verifier,browser:digest(browser),member:binding?member:null,request,expires:Date.now()+300000});
        res.setHeader('Set-Cookie','niuma_oauth='+browser+'; Path=/api/collab/feishu/callback; HttpOnly; SameSite=Lax; Max-Age=300; Secure');
        return respond(200,{url});
      }
      if(req.method==='GET'&&route==='/feishu/callback') {
        const id=query.get('state'), code=query.get('code');
        const challenge=oauthChallenges.get(id);
        const finish=(result,request)=>{
          const target=new URLSearchParams({feishu:result});
          if(request) target.set('request',request);
          res.writeHead(303,{Location:'/collaborate.html?'+target});
          res.end();
        };
        const browser=cookie(req,'niuma_oauth');
        if(!challenge||challenge.expires<=Date.now()||!browser||!same(digest(browser),challenge.browser)) return finish('invalid');
        oauthChallenges.delete(id);
        if(!okString(code,1024)) return finish('invalid');
        try {
          const openId=await external.identity(code,challenge.verifier);
          store.write(next=>{
            const linked=next.members.find(m=>m.active&&m.feishuAppId===external.appId&&m.feishuOpenId===openId);
            if(challenge.member) {
              const person=next.members.find(m=>m.id===challenge.member.subject&&m.active);
              const sessionActive=next.sessions.some(s=>s.key===challenge.member.key&&s.expires>Date.now());
              if(!sessionActive||!person||(linked&&person.id!==linked.id)||
                  (person.feishuAppId===external.appId&&person.feishuOpenId&&person.feishuOpenId!==openId)) fail(409,'身份绑定冲突');
              Object.assign(person,{feishuAppId:external.appId,feishuOpenId:openId});
              issueSession(next,'member',person.id,res,secure);
            } else {
              if(!linked) fail(403,'该飞书账号未绑定成员');
              issueSession(next,'member',linked.id,res,secure);
            }
          });
          return finish('ok',challenge.request);
        } catch {return finish('failed');}
      }

      if(req.method==='POST'&&route==='/owner/login') {
        allowedLogin(req);
        if(!okString(body.key,2048)||!same(body.key,ownerKey)) fail(401,'所有者口令有误');
        store.write(next=>issueSession(next,'owner','owner',res,secure));
        return respond(200,{ok:true});
      }
      if(req.method==='POST'&&route==='/activate') {
        allowedLogin(req);
        if(!okString(body.token,100)||!okString(body.proof,80)) fail(400,'请输入邀请和校验码');
        store.write(next=>{
          const i=next.invites.find(x=>x.key===digest(body.token));
          if(!i||i.expires<=Date.now()||!same(digest(body.proof.trim()),i.proof)) fail(403,'邀请已使用、过期或校验码不正确');
          if(i.scope==='member') next.members.find(m=>m.id===i.subject).active=true;
          next.invites=next.invites.filter(x=>x.key!==i.key);
          issueSession(next,i.scope,i.subject,res,secure);
        });
        return respond(200,{ok:true});
      }
      if(req.method==='GET'&&route==='/inbox') {
        if(!member&&!guest) fail(401,'请先验证邀请，或在已验证的浏览器打开收件箱');
        return respond(200,{requests:state.requests.filter(r=>canRead(r,[member,guest])).map(replyView)});
      }
      if(req.method==='POST'&&route==='/reply') {
        if(!member&&!guest) fail(401,'请先验证邀请');
        if(!okString(body.text,1600)) fail(400,'请填写 1 至 1600 字的结果');
        const r=state.requests.find(x=>x.id===body.id&&canRead(x,[member,guest]));
        if(!r) fail(404,'协作请求不存在');
        if(r.status!=='sent') fail(409,'已提交结果，请刷新查看');
        store.write(next=>{
          const row=next.requests.find(x=>x.id===r.id);
          recordReply(row,body.text,'web');
        });
        return respond(200,{ok:true});
      }
      const hearingRoute=req.method==='GET'&&['/hearing/records','/hearing/inbox'].includes(route)||
        req.method==='POST'&&['/hearing/status','/hearing/records/update','/hearing/records/delete'].includes(route);
      const localHearingAccess=hearingRoute&&isLocalHearingRequest(req);
      if(!owner&&!localHearingAccess) fail(401,'请先验证工作台所有者身份');
      if(req.method==='GET'&&route==='/hearing/records') {
        const records=state.hearingRecords??[];
        if(query.has('id')) {
          const row=records.find(record=>record.id===query.get('id'));
          if(!row) fail(404,'听记不存在');
          if(row.deletedAt) fail(410,'会议纪要已删除');
          const aiSummary=isLocalHearingRequest(req)?reportModels?.explicit('hearing'):null;
          return respond(200,{...hearingRecordView(row),summary:row.summary,sourceUrl:row.sourceUrl,revision:row.revision??0,
            ...(aiSummary?{aiSummary}:{}),tasks:(state.hearing??[]).filter(t=>t.recordId===row.id).map(hearingView)});
        }
        const ordered=[...records].sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt)||b.id.localeCompare(a.id));
        const before=query.get('before');
        const index=before===null?-1:ordered.findIndex(record=>record.id===before);
        if(before!==null&&index===-1) fail(400,'听记分页位置无效');
        const list=ordered.slice(index+1).filter(record=>!record.deletedAt);
        const q=normalizeArchiveSearch(query.get('q')??'');
        const terms=archiveSearchTerms(q);
        const from=query.get('from'), until=query.get('until');
        const lower=Date.parse(from), upper=Date.parse(until);
        if(q.length>120||(from!==null||until!==null)&&(!from||!until||
          !Number.isFinite(lower)||!Number.isFinite(upper)||lower>=upper)) fail(400,'搜索词或月份范围无效');
        const tasksByMeeting=new Map();
        if(terms.length) for(const task of state.hearing??[]) {
          if(!task.recordId||task.status==='cancelled') continue;
          if(!tasksByMeeting.has(task.recordId)) tasksByMeeting.set(task.recordId,[]);
          tasksByMeeting.get(task.recordId).push(task);
        }
        const visible=[];
        for(const record of list) {
          const time=Date.parse(record.recordedAt);
          if(from&&(time<lower||time>=upper)) continue;
          const found=terms.length?matchHearingRecord(record,tasksByMeeting.get(record.id)??[],terms):{};
          if(found) visible.push({...hearingRecordView(record),...found});
          if(visible.length>30) break;
        }
        const items=visible.slice(0,30);
        if(query.get('taskIds')==='1') {
          const tasksByRecord=new Map(items.map(item=>[item.id,[]]));
          for(const task of state.hearing??[]) tasksByRecord.get(task.recordId)?.push(task.id);
          for(const item of items) item.taskIds=tasksByRecord.get(item.id);
        }
        let months;
        if(query.has('months')) {
          const tz=query.get('tz')||'UTC';
          let formatter;
          try {formatter=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit'});}
          catch {fail(400,'时区无效');}
          months=[...new Set(ordered.filter(record=>!record.deletedAt).map(record=>{
            const parts=formatter.formatToParts(new Date(record.recordedAt));
            return parts.find(part=>part.type==='year').value+'-'+parts.find(part=>part.type==='month').value;
          }))].sort().reverse();
        }
        return respond(200,{items,next:visible.length>30?items.at(-1).id:null,
          ...(query.has('q')||from?{archiveSearch:true}:{}),...(months?{months}:{})});
      }
      if(req.method==='POST'&&route==='/hearing/records/delete') {
        const record=(state.hearingRecords??[]).find(item=>item.id===body.id);
        if(!record) fail(404,'听记不存在');
        if(!record.deletedAt) {
          const source=hearingSourceIdentity(record.sourceUrl);
          const deletedAt=now();
          store.write(next=>{
            for(const row of next.hearingRecords) {
              if(row.id===record.id||source&&hearingSourceIdentity(row.sourceUrl)===source) row.deletedAt??=deletedAt;
            }
          });
        }
        return respond(200,{id:record.id,deleted:true});
      }
      if(req.method==='POST'&&route==='/hearing/records/update') {
        const {id,revision}=body;
        if(typeof id!=='string'||!Number.isSafeInteger(revision)||revision<0||
           !okString(body.title,120)||!okString(body.summary,12000)) fail(400,'请提供有效的纪要标题与正文');
        const record=(state.hearingRecords??[]).find(item=>item.id===id);
        if(!record) fail(404,'听记不存在');
        if(record.deletedAt) fail(410,'会议纪要已删除');
        const title=body.title.trim(), summary=body.summary.trim(), currentRevision=record.revision??0;
        if(record.title===title&&record.summary===summary) return respond(200,{id,title,summary,revision:currentRevision});
        if(revision!==currentRevision) fail(409,'纪要已更新，请复制当前修改，刷新后再核对');
        store.write(next=>{
          Object.assign(next.hearingRecords.find(item=>item.id===id),{title,summary,revision:currentRevision+1});
        });
        return respond(200,{id,title,summary,revision:currentRevision+1});
      }
      if(req.method==='GET'&&route==='/hearing/inbox') {
        if(!hearingEnabled&&desktopPersonal) return respond(200,{items:[]});
        if(!hearingEnabled) fail(404,'听记待办接入未启用');
        const records=new Map((state.hearingRecords??[]).map(record=>[record.id,record]));
        const items=(state.hearing??[]).filter(t=>t.status==='pending'&&!records.get(t.recordId)?.deletedAt).slice(0,100).map(task=>{
          const record=records.get(task.recordId);
          return {...hearingView(task),...(record?{recordTitle:record.title,recordSummary:record.summary.slice(0,3000)}:{})};
        });
        return respond(200,{items,...(localHearingAccess?{clearHearingPilot:env.NIUMA_HEARING_CLEAR_PILOT}:{})});
      }
      if(req.method==='POST'&&route==='/hearing/status') {
        if(!hearingEnabled) fail(404,'听记待办接入未启用');
        if(typeof body.id!=='string'||!['imported','completed','cancelled'].includes(body.status)) fail(400,'待办状态无效');
        const row=(state.hearing??[]).find(t=>t.id===body.id);
        if(!row) fail(404,'听记待办不存在');
        // A delayed import acknowledgement must not reopen a finished task.
        const stale=body.reopen!==true&&(row.status==='completed'&&body.status==='imported'||
          row.status==='cancelled'&&body.status!=='cancelled');
        if(stale) return respond(200,{id:row.id,status:row.status});
        if(row.status!==body.status) store.write(next=>{
          const item=next.hearing.find(t=>t.id===body.id);
          item.status=body.status;item.updated=now();
        });
        return respond(200,{id:body.id,status:body.status});
      }
      if(req.method==='GET'&&route==='/overview') {
        const members=state.members.map(({feishuAppId,feishuOpenId,...m})=>({...m,feishuLinked:Boolean(feishuAppId===external.appId&&feishuOpenId)}));
        return respond(200,{members:localHearing?[]:members,requests:localHearing?[]:state.requests,features:{ai:external.ai,feishu:!localHearing&&external.feishu,hearing:hearingEnabled,hearingPersonal:localHearing,clearHearingPilot:env.NIUMA_HEARING_CLEAR_PILOT??''}});
      }
      if(req.method==='POST'&&route==='/assist') {
        const r=body.kind==='summary'?state.requests.find(r=>r.id===body.id&&r.reply):null;
        if(body.kind==='summary'&&!r) fail(404,'找不到待归纳的协作回复');
        const input=r?{kind:'summary',mode:body.mode,title:r.title,source:r.reply.text}:body;
        return respond(200,await external.assist(input));
      }
      if(req.method==='POST'&&route==='/requests/notify') {
        const r=state.requests.find(x=>x.id===body.id);
        if(!r) fail(404,'协作请求不存在');
        if(r.feishu?.messageId) return respond(200,r.feishu);
        if(r.status!=='sent') fail(409,'该请求已经回复');
        const person=state.members.find(m=>m.id===r.memberId&&m.active&&m.feishuAppId===external.appId&&m.feishuOpenId);
        if(!person) fail(409,'请先让接收人在成员收件箱绑定飞书');
        if(notifying.has(r.id)) fail(409,'飞书通知正在发送，请稍后刷新');
        notifying.add(r.id);
        try {
          const messageId=await external.send(external.notification(r.id,person.feishuOpenId));
          const receipt={messageId,at:now()};
          store.write(next=>{next.requests.find(x=>x.id===r.id).feishu=receipt;});
          return respond(200,receipt);
        } finally {notifying.delete(r.id);}
      }
      if(req.method==='POST'&&route==='/members/revoke') {
        const person=state.members.find(m=>m.id===body.id);
        if(!person) fail(404,'联系人不存在');
        store.write(next=>{
          const record=next.members.find(m=>m.id===person.id);
          record.active=false;
          delete record.feishuAppId;
          delete record.feishuOpenId;
          next.sessions=next.sessions.filter(s=>s.scope!=='member'||s.subject!==person.id);
          next.invites=next.invites.filter(i=>i.scope!=='member'||i.subject!==person.id);
        });
        return respond(200,{ok:true});
      }
      if(req.method==='POST'&&route==='/members') {
        const record=acceptMember(body);
        const invite=store.write(next=>{next.members.push(record);return addInvite(next,'member',record.id);});
        return respond(201,invite);
      }
      if(req.method==='POST'&&route==='/members/invite') {
        const m=state.members.find(x=>x.id===body.id);
        if(!m) fail(404,'联系人不存在');
        return respond(201,store.write(next=>addInvite(next,'member',m.id)));
      }
      if(req.method==='POST'&&route==='/requests') {
        if(!okString(body.title,160)||!okString(body.detail,3000)||!okString(body.taskId,120)||!okString(body.clientId,80)) fail(400,'请填写有效的任务和共享正文');
        const duplicate=state.requests.find(r=>r.clientId===body.clientId);
        if(duplicate) return respond(200,{id:duplicate.id});
        const m=state.members.find(x=>x.id===body.memberId&&x.active);
        if(!m&&!okString(body.guestName,80)) fail(400,'请选择已加入的联系人，或填写临时参与者');
        const record={id:randomUUID(),clientId:body.clientId,taskId:body.taskId.trim(),title:body.title.trim(),detail:body.detail.trim(),
          memberId:m?.id??null,recipient:m?.name??body.guestName.trim(),status:'sent',created:now()};
        const result=store.write(next=>{
          next.requests.unshift(record);
          return {id:record.id,...(m?{path:'/collaborate.html'}:addInvite(next,'guest',record.id))};
        });
        return respond(201,result);
      }
      if(req.method==='POST'&&route==='/requests/invite') {
        const r=state.requests.find(x=>x.id===body.id);
        if(!r||r.memberId||r.status!=='sent') fail(404,'找不到待回复的临时协作请求');
        return respond(201,store.write(next=>addInvite(next,'guest',r.id)));
      }
      if(req.method==='POST'&&route==='/requests/review') {
        const row=state.requests.find(x=>x.id===body.id);
        if(!row?.reply) fail(404,'回复不存在');
        if(row.status!=='reviewed') store.write(next=>{next.requests.find(x=>x.id===body.id).status='reviewed';});
        return respond(200,{ok:true});
      }
      fail(404,'接口不存在');
    } catch(error) {
      if(res.headersSent) return res.destroy();
      respond(error.status??500,{error:error.status?error.message:'协作服务暂时不可用'});
    }
  }
  const server=createServer(serve);
  // Intended only for the dedicated loopback Serve listener, never the LAN listener.
  server.syncIngress=syncRemote?(req,res)=>serve(req,res,true):null;
  server.once('listening',()=>{void imIntake.start();weixin.start();wechatReminders.start();});
  server.once('close',()=>{imIntake.stop();weixin.stop();wechatReminders.stop();});
  return server;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port=Number(process.env.NIUMA_PORT||4177);
  const origin=process.env.NIUMA_ORIGIN||'http://127.0.0.1:'+port;
  const dir=process.env.NIUMA_DATA_DIR||relative("./data");
  const server=createCollabServer({ownerKey:process.env.NIUMA_OWNER_KEY,dir,origin,env:harnessEnvironment(process.env,dir)});
  server.listen(port,process.env.NIUMA_BIND||'127.0.0.1',()=>{console.log('牛马罗盘 '+origin);});
  if(server.syncIngress) {
    const ingressPort=Number(process.env.NIUMA_SYNC_LOCAL_PORT||64035);
    if(!Number.isInteger(ingressPort)||ingressPort<1024||ingressPort>65535||port===ingressPort) throw Error('外出同步需独立的本地端口');
    const ingress=createServer(server.syncIngress);
    ingress.on('error',error=>console.error('外出同步入口未启动：'+(error.code??'listener')));
    ingress.listen(ingressPort,'127.0.0.1',()=>console.log('私网同步代理已在本机等待连接'));
    server.once('close',()=>ingress.close());
  }
}

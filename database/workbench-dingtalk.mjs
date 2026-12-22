import {createChannelOwner} from './channel-owner.mjs';
import {lstatSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createImIntake} from '../im-intake.mjs';
import {createTrustedChannelIntake} from './trusted-channel-intake.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const stat=p=>{try{return lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
const bounded=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\s\p{C}]/u.test(s);
export function createWorkbenchDingtalk(db,{workspace,receiver,fetcher=fetch,Socket=globalThis.WebSocket,clock=Date.now}={}) {
  const folder=join(workspace,'bound-channel'),file=join(folder,'dingtalk.json');
  let current=null, active=null;
  const safe=create=>{
    const base=stat(workspace);if(!base?.isDirectory()||base.isSymbolicLink()||base.mode&0o077)fail(409,'钉钉仅支持权限受限的独立工作区');
    let d=stat(folder);
    if(!d&&create){mkdirSync(folder,{mode:0o700});d=stat(folder);}
    if(d&&(!d.isDirectory()||d.isSymbolicLink()||d.mode&0o077))fail(409,'独立渠道目录不安全');
    const f=stat(file);
    if(f&&(!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.mode&0o077||f.size>16384))fail(409,'钉钉独立配置文件不安全');
    return f;
  };
  function valid(v) {
    return v&&['clientId','corpId','userId'].every(k=>bounded(v[k],200))&&bounded(v.clientSecret,1024)&&
      Number.isSafeInteger(v.enabledFrom)&&v.enabledFrom>0&&
      (v.receiveEnabled===undefined||typeof v.receiveEnabled==='boolean');
  }
  if(safe(false)) {
    try {current=JSON.parse(readFileSync(file,'utf8'));}catch{}
    if(!valid(current))fail(409,'无法读取钉钉独立配置，未启动接收');
  }
  const owner=createChannelOwner();
  const intake=receiver??createIntakeAutomation(db,{clock});
  const status=()=>({...Object.fromEntries(['clientId','corpId','userId'].map(k=>[k,current?.[k]??''])),
    ...(owner.issue()?{issue:owner.issue()}:{}),hasSecret:Boolean(current?.clientSecret),dingtalk:active?.status().dingtalk??(current?'paused':'unconfigured')});
  function persist(next){
    safe(true);
    const temporary=file+'.'+randomUUID()+'.tmp';
    try{writeFileSync(temporary,JSON.stringify(next),{mode:0o600,flag:'wx'});renameSync(temporary,file);}
    finally{rmSync(temporary,{force:true});}
    current=next;
  }
  function stop(){const prior=active;active=null;prior?.stop();owner.release();return status();}
  function pause(){
    if(current&&current.receiveEnabled!==false)persist({...current,receiveEnabled:false});
    return stop();
  }
  function start(config,save=false){
    const binding={channel:'dingtalk',account:config.userId,corp:config.corpId,bot:config.clientId};
    const intakeOne=createTrustedChannelIntake({binding,
      enabledFrom:config.enabledFrom,clock,receive:event=>owner.receive(intake.receive,event)});
    const transport=createImIntake({env:{NIUMA_DING_CLIENT_ID:config.clientId,NIUMA_DING_CLIENT_SECRET:config.clientSecret,
      NIUMA_DING_CORP_ID:config.corpId,NIUMA_DING_OWNER_USER_ID:config.userId},fetcher,Socket,
      // Socket credentials and subscription identify the logical bot (Client ID).
      // Never trust a requester-supplied app identity and never auto-reply.
      trustedDingReceive:message=>active===transport?intakeOne({...message,chatbotUserId:config.clientId}):null});
    owner.claim(binding,()=>{if(save)persist(config);});
    const prior=active;
    active=transport;
    prior?.stop();
    void transport.start();
    return status();
  }
  function saveAndStart(body) {
    if(body?.handoffConfirmed!==true||Object.keys(body).some(k=>!['clientId','clientSecret','corpId','userId','handoffConfirmed'].includes(k)))
      fail(409,'请确认旧工作台已停止接收，再本人连接钉钉');
    const {clientId,corpId,userId}=body;
    const same=current&&clientId===current.clientId&&corpId===current.corpId&&userId===current.userId;
    const clientSecret=body.clientSecret===''&&same?current.clientSecret:body.clientSecret;
    const next={clientId,clientSecret,corpId,userId,enabledFrom:same?current.enabledFrom:clock(),receiveEnabled:true};
    if(!valid(next))fail(400,'请核对钉钉应用及本人 ID，变更绑定须重新填写密钥');
    return start(next,true);
  }
  function boot(){
    // Legacy files cannot prove that the last session was enabled rather than paused.
    if(!active&&current?.receiveEnabled===true){
      try{return start(current);}catch(error){if(!error.channelIssue)throw error;}
    }
    return status();
  }
  return {status,pause,stop,boot,saveAndStart};
}

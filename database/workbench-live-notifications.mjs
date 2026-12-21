import {lstatSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createNotificationScheduler} from './notification-scheduler.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const refOK=ref=>typeof ref==='string'&&/^[a-f0-9]{64}$/u.test(ref);
// Shared acknowledgement semantics: an unknown provider outcome is never retried.
export async function deliverWorkbenchWechat(wechat,{id,text},ref,signal){
  if(signal?.aborted)return {outcome:'failed',code:'CHANNEL_UNAVAILABLE'};
  try{
    const response=await wechat.sendScheduled({id,text},ref,signal);
    if(response.status==='accepted')return {outcome:'sent',receipt:id};
    if(response.status==='rejected'||response.status==='expired')return {outcome:'failed',code:'WECHAT_REJECTED'};
    return {outcome:'unknown'};
  }catch(error){return error.status===409?{outcome:'failed',code:'CHANNEL_UNAVAILABLE'}:{outcome:'unknown'};}
}
export function createWorkbenchLiveNotifications(db,{workspace,wechat,readPolicy,clock=Date.now}){
  const file=join(workspace,'live-wechat-notifications.json');
  let chosen=null,runner=null,active=false,timer=null,ticking=false;
  const existing=()=>{try{return lstatSync(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
  const safe=s=>s.isFile()&&s.nlink===1&&(s.mode&0o077)===0&&s.size<4096&&(!process.getuid||s.uid===process.getuid());
  const current=existing();
  if(current&&safe(current)){
    try {
      const v=JSON.parse(readFileSync(file,'utf8'));
      if(v?.version===1&&refOK(v.ref)&&Number.isSafeInteger(v.since)&&typeof v.enabled==='boolean')chosen=v;
    }catch{/* Fail closed; never start from an unverified preference. */}
  }
  function view(){
    const target=wechat.deliveryBinding(),enabled=chosen?.enabled===true;
    return {enabled,bound:Boolean(target),ready:Boolean(target?.ready),
      channel:'weixin',state:!enabled||!readPolicy().enabled?'off':chosen.ref!==target?.ref?'unavailable':target.ready?'live':'waiting'};
  }
  function save({enabled,confirmed}={}){
    if(typeof enabled!=='boolean'||confirmed!==true)fail(400,'请先确认是否开启微信定时推送');
    const target=wechat.deliveryBinding();
    if(enabled&&!target)fail(409,'先绑定你的微信，再开启定时推送');
    if(enabled===Boolean(chosen?.enabled)&&(!enabled||chosen.ref===target.ref))return view();
    const prior=existing();
    if(prior&&!safe(prior))fail(409,'微信推送设置文件不安全，未启用推送');
    const next={version:1,enabled,ref:target?.ref??chosen.ref,since:clock()};
    const temp=file+'.'+randomUUID()+'.tmp';
    try{writeFileSync(temp,JSON.stringify(next),{flag:'wx',mode:0o600});renameSync(temp,file);}
    finally{rmSync(temp,{force:true});}
    chosen=next;runner=null;
    return view();
  }
  const permitted=ref=>active&&chosen?.enabled===true&&chosen.ref===ref&&readPolicy().enabled&&
    wechat.deliveryBinding()?.ref===ref&&wechat.deliveryBinding()?.ready===true;
  async function tick(){
    const target=wechat.deliveryBinding();
    if(!target||!permitted(target.ref)||ticking)return;
    const {ref}=target;
    runner??=createNotificationScheduler(db,{binding:{channel:'weixin',ref},clock,deliveryTimeoutMs:14000,
      readPolicy:()=>{const value=readPolicy();return {...value,enabled:permitted(ref),enabledSince:Math.max(value.enabledSince,chosen?.since??0)};},
      send:async({id,text},signal)=>{
        if(signal.aborted||!permitted(ref))return {outcome:'failed',code:'CHANNEL_UNAVAILABLE'};
        return deliverWorkbenchWechat(wechat,{id,text},ref,signal);
      }});
    ticking=true;
    try{return await runner.tick();}finally{ticking=false;}
  }
  function start({managed=false}={}){if(active)return;active=true;if(managed)return;timer=setInterval(()=>{void tick().catch(()=>{});},5000);timer.unref?.();}
  function stop(){active=false;clearInterval(timer);timer=null;}
  return {view,save,stop,start,tick};
}

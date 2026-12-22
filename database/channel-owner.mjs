// One OS-backed lock per binding, shared across local workspaces. The empty
// lock file never contains messages or credentials. A crash releases the lock.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {channelScope} from './trusted-channel-intake.mjs';

function acquire(scope){
  const uid=process.getuid?.();
  const dir=join(process.platform==='darwin'?'/private/tmp':tmpdir(),'niuma-channel-locks-'+(uid??'local'));
  let db;
  try{
    mkdirSync(dir,{recursive:true,mode:0o700});
    const stat=lstatSync(dir);
    if(!stat.isDirectory()||uid!==undefined&&(stat.uid!==uid||stat.mode&0o077))throw Error();
    const file=join(dir,scope.slice('verified-provider:'.length)+'.lock');
    const previous=lstatSync(file,{throwIfNoEntry:false});
    if(previous&&(!previous.isFile()||previous.nlink!==1||uid!==undefined&&previous.uid!==uid))throw Error();
    db=new DatabaseSync(file);
    db.exec('BEGIN IMMEDIATE');
    return ()=>db.close();
  }catch(error){
    db?.close();
    const busy=error.errcode===5;
    throw Object.assign(Error(busy?'此账号已由其他工作台接收，请先暂停原连接再继续。':'无法取得本机接收锁，请检查临时目录权限。'),
      {status:409,channelIssue:busy?'occupied':'lock-unavailable'});
  }
}

export function createChannelOwner(){
  let held=null,issue=null;
  function release(){
    const old=held;
    held=null;issue=null;
    if(old&&!old.pending)old.unlock();
  }
  // Prepare the new lock before persisting a replacement. If either fails
  // the existing receiver and its saved configuration stay intact.
  function claim(binding,prepare=()=>{}){
    let scope;
    try{
      scope=channelScope(binding);
      // DingTalk subscribes at app level, before filtering for the individual.
      if(binding.channel==='dingtalk')scope=channelScope({...binding,account:'stream'});
    }catch{
      if(!held)issue='invalid-binding';
      throw Object.assign(Error('账号身份不完整，请重新绑定。'),{channelIssue:'invalid-binding',status:409});
    }
    if(held?.scope===scope){prepare();return;}
    let unlock;
    try{unlock=acquire(scope);}
    catch(error){if(!held)issue=error.channelIssue;throw error;}
    try{prepare();}catch(error){unlock();throw error;}
    release();
    held={scope,unlock,pending:0};
  }
  async function receive(callback,event){
    const current=held;
    if(!current)return {state:'ignored'};
    current.pending++;
    try{return await callback(event);}
    finally{
      current.pending--;
      if(!current.pending&&held!==current)current.unlock();
    }
  }
  return {claim,release,receive,issue:()=>issue};
}

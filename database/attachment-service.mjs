import {createHash,randomUUID} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,linkSync,mkdirSync,mkdtempSync,openSync,readFileSync,rmSync,writeFileSync,fsyncSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {inTransaction} from './sqlite.mjs';

export const ATTACHMENT_LIMIT=50*1024*1024;
const STAGE_LIMIT=200*1024*1024,STAGE_COUNT=20,TTL=20*60*1000;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const sha=/^[a-f0-9]{64}$/;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function privateDirectory(path){
  const stat=lstatSync(path);
  if(!stat.isDirectory()||(stat.mode&0o022)!==0||(process.getuid&&stat.uid!==process.getuid()))fail(400,'附件目录不安全');
}
function verifiedBytes(path,size,hash){
  let fd;
  try{
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.size!==size||size<0||size>ATTACHMENT_LIMIT)fail(409,'附件大小或存储状态异常');
    const bytes=readFileSync(fd);
    if(bytes.length!==size||digest(bytes)!==hash)fail(409,'附件校验失败');
    return bytes;
  }catch(error){if(error.status)throw error;fail(error.code==='ENOENT'?404:409,'无法读取附件，请检查独立工作区及备份');}
  finally{if(fd!==undefined)closeSync(fd);}
}
function syncDirectory(path){const fd=openSync(path,constants.O_RDONLY);try{fsyncSync(fd);}finally{closeSync(fd);}}

// The attachment rows are the only authoritative file references. Blobs are
// immutable and content-addressed; publishing before the SQLite transaction
// commits means a crash can leave an unreferenced blob, never a dangling row.
export function createAttachmentService(db,{tasks,workspaceDirectory,clock=Date.now}={}){
  if(typeof workspaceDirectory!=='string'||!isAbsolute(workspaceDirectory))throw Error('Use an absolute isolated workspace path');
  privateDirectory(workspaceDirectory);
  const blobs=join(workspaceDirectory,'blobs');
  try{mkdirSync(blobs,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  privateDirectory(blobs);
  const stageDir=mkdtempSync(join(workspaceDirectory,'.attachment-stage-'));
  const staged=new Map();
  const forget=id=>{const row=staged.get(id);if(row){staged.delete(id);try{rmSync(row.path,{force:true});}catch{/* never roll back a committed task for temp cleanup */}}};
  function prune(){for(const [id,row] of staged)if(row.expires<=clock())forget(id);}
  function stage({session,name,mime,bytes}){
    prune();
    if(typeof name!=='string'||!name.trim()||name.length>255||/[\\/\x00-\x1f\x7f]/.test(name))fail(400,'附件名称无效');
    if(!Buffer.isBuffer(bytes)||bytes.length>ATTACHMENT_LIMIT)fail(413,'单个附件不能超过 50 MB');
    if(typeof mime!=='string'||mime.length>150||/[\x00-\x1f\x7f]/.test(mime))fail(400,'附件类型无效');
    const total=[...staged.values()].reduce((sum,row)=>sum+row.size,0);
    if(staged.size>=STAGE_COUNT||total+bytes.length>STAGE_LIMIT)fail(429,'待保存附件过多，请分批保存（最多 20 个、200 MB）');
    const id=randomUUID(),path=join(stageDir,id),hash=digest(bytes);
    const fd=openSync(path,'wx',0o600);
    try{writeFileSync(fd,bytes);fsyncSync(fd);}catch(error){rmSync(path,{force:true});throw error;}finally{closeSync(fd);}
    staged.set(id,{id,session,name,mime:mime||'application/octet-stream',size:bytes.length,hash,path,expires:clock()+TTL});
    return {token:id,expiresAt:clock()+TTL};
  }
  function discard(session,id){if(staged.get(id)?.session===session)forget(id);return {ok:true};}
  function publish(row){
    privateDirectory(blobs);
    const target=join(blobs,row.hash);
    verifiedBytes(row.path,row.size,row.hash);
    try{linkSync(row.path,target);syncDirectory(blobs);}catch(error){if(error.code!=='EEXIST')throw error;verifiedBytes(target,row.size,row.hash);}
  }
  function save({edit,session,existingId},writeTask){
    if(!edit||typeof edit!=='object'||Array.isArray(edit)||Object.keys(edit).some(k=>!['keep','add'].includes(k)))fail(400,'附件修改内容无效');
    const {keep,add}=edit;
    const validIds=ids=>Array.isArray(ids)&&ids.length<=500&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=240);
    if(!validIds(keep)||!validIds(add)||add.length>STAGE_COUNT||(!existingId&&keep.length))fail(400,'附件修改内容无效');
    prune();
    const uploads=add.map(id=>{
      const row=staged.get(id);
      if(!row||row.session!==session)fail(409,'附件待保存凭证已失效，请重新选择文件');
      return row;
    });
    const result=inTransaction(db,()=>{
      const old=existingId?db.prepare('SELECT id FROM attachments WHERE task_id=?').all(existingId):[];
      const oldIds=new Set(old.map(row=>row.id));
      if(keep.some(id=>!oldIds.has(id)))fail(409,'附件列表已变化，请重新打开任务');
      const sequence=db.prepare('SELECT high_water FROM task_number_sequence WHERE id=1').get().high_water;
      const task=writeTask();
      if(!task||task.deletedAt!==null||existingId&&task.id!==existingId||!existingId&&task.number<=sequence)fail(409,'不能把附件修改应用到已有来源任务');
      const removed=old.filter(row=>!keep.includes(row.id));
      if(!removed.length&&!uploads.length)return task;
      for(const row of uploads)publish(row);
      for(const row of removed)db.prepare('DELETE FROM attachments WHERE id=? AND task_id=?').run(row.id,task.id);
      for(const row of uploads)db.prepare('INSERT INTO attachments(id,task_id,name,mime,byte_length,digest,storage_key) VALUES(?,?,?,?,?,?,?)')
        .run(row.id,task.id,row.name,row.mime,row.size,row.hash,'blobs/'+row.hash);
      return tasks.recordAttachmentChange(task.id,{added:uploads.length,removed:removed.length},{expectedRevision:task.revision,actor:'web'});
    });
    for(const row of uploads)forget(row.id);
    return result;
  }
  function download(id){
    if(typeof id!=='string'||!id||id.length>240)fail(400,'附件编号无效');
    const row=db.prepare('SELECT a.* FROM attachments a JOIN tasks t ON t.id=a.task_id WHERE a.id=? AND t.deleted_at IS NULL').get(id);
    if(!row)fail(404,'附件不存在');
    if(!sha.test(row.digest)||row.storage_key!=='blobs/'+row.digest||!Number.isSafeInteger(row.byte_length))fail(409,'附件存储引用无效');
    privateDirectory(blobs);
    return {name:row.name,bytes:verifiedBytes(join(blobs,row.digest),row.byte_length,row.digest)};
  }
  const sweep=setInterval(prune,60000);sweep.unref?.();
  function close(){clearInterval(sweep);staged.clear();try{rmSync(stageDir,{recursive:true,force:true});}catch{/* abandoned staging does not form part of backups */}}
  return {stage,discard,save,download,close};
}

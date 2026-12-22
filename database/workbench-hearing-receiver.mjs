// The optional bridge receives local, explicit uploads. It has no polling or provider client.
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createPreviewHearingImport} from './preview-hearing-import.mjs';

const hash=value=>createHash('sha256').update(value).digest();
const format=/^hearing_[A-Za-z0-9_-]{43}$/u;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const stat=path=>{try{return lstatSync(path);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
const owned=s=>s&&!(s.mode&0o077)&&(!process.getuid||s.uid===process.getuid());

export function createWorkbenchHearingReceiver(db,{workspace,clock=Date.now}={}){
  const dir=join(workspace,'hearing-receiver');
  const file=join(dir,'authorization.json');
  function check(create=false) {
    const root=stat(workspace);
    if(!owned(root)||!root.isDirectory())fail(409,'听记接收仅支持独立的本机工作区');
    let folder=stat(dir);
    if(!folder&&create){mkdirSync(dir,{mode:0o700});folder=stat(dir);}
    if(folder&&(!owned(folder)||!folder.isDirectory()))fail(409,'独立听记设置目录不可用');
    const item=stat(file);
    if(item&&(!owned(item)||!item.isFile()||item.nlink!==1||item.size>512))fail(409,'独立听记设置文件不可用');
    return item;
  }
  function grant(){
    if(!check())return null;
    let saved;
    try{saved=JSON.parse(readFileSync(file,'utf8'));}catch{}
    if(!saved||saved.version!==1||!(/^[a-f0-9]{64}$/u.test(saved.digest))||!Number.isSafeInteger(saved.changedAt))
      fail(409,'独立听记设置无法读取；未启用接收');
    return saved;
  }
  const verifyLocalToken=value=>{
    if(typeof value!=='string'||!format.test(value))return false;
    const saved=grant();
    return Boolean(saved&&timingSafeEqual(hash(value),Buffer.from(saved.digest,'hex')));
  };
  // Count imported entities, not retries or the number of keys for one source.
  // Historical receipts include deleted items, and survive credential rotation.
  const receipts=db.prepare(`SELECT
    COUNT(DISTINCT CASE WHEN entity_type='meeting' THEN entity_id END) AS meetings,
    COUNT(DISTINCT CASE WHEN entity_type='task' THEN entity_id END) AS tasks,
    MAX(occurred_at) AS lastReceiptAt
    FROM audit_logs WHERE operation='desktop_hearing_import_v1' AND entity_type IN ('meeting','task')`);
  const status=()=>{
    const saved=grant();
    return {enabled:Boolean(saved),changedAt:saved?.changedAt??null,automaticSync:false,source:'external-agent',receipts:receipts.get()};
  };
  function change({action,confirmed}={}){
    if(confirmed!==true||!['issue','revoke'].includes(action))fail(400,'请先确认听记接收设置变更');
    if(action==='revoke'){
      if(check())rmSync(file);
      return status();
    }
    check(true);
    const token='hearing_'+randomBytes(32).toString('base64url');
    const temporary=join(dir,randomUUID()+'.tmp');
    try{
      writeFileSync(temporary,JSON.stringify({version:1,digest:hash(token).toString('hex'),changedAt:clock()}),{mode:0o600,flag:'wx'});
      renameSync(temporary,file);
    }finally{rmSync(temporary,{force:true});}
    return {...status(),token};
  }
  return {status,change,receiver:createPreviewHearingImport(db,{verifyLocalToken,clock,scoped:true})};
}

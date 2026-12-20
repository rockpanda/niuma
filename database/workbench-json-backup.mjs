import {createHash} from 'node:crypto';
import {constants,closeSync,fstatSync,fsyncSync,lstatSync,openSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {assertEmptyLegacyImport} from './legacy-import.mjs';
import {inTransaction,migrations,openDatabase} from './sqlite.mjs';

export const workspaceBackupFormat='niuma-workspace-json-v1';
export const workspaceBackupLimit=70*1024*1024;
const attachmentLimit=50*1024*1024;
const tables=Object.freeze(['projects','lists','task_numbers','task_number_sequence','tasks','task_activities','messages','meetings',
  'task_sources','reports','report_items','reviews','attachments','automation_jobs','ai_runs','notifications','audit_logs',
  'idea_categories','ideas','task_templates','saved_filters','notification_settings','report_candidates','report_body_history','report_delivery_settings']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const validDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/u.test(x);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const corrupt=()=>fail(422,'备份不完整、版本不兼容或附件校验失败，未写入工作区。');
const counts=rows=>Object.fromEntries(tables.map(name=>[name,rows[name].length]));
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
function safeBlobs(workspace){
  const dir=join(workspace,'blobs'),s=lstatSync(dir);
  if(!s.isDirectory()||(s.mode&0o022)!==0||(process.getuid&&s.uid!==process.getuid()))corrupt();
  return dir;
}
function readBlob(dir,key,length){
  const fd=openSync(join(dir,key),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const s=fstatSync(fd);
    if(!s.isFile()||s.size!==length)corrupt();
    const bytes=readFileSync(fd);
    if(bytes.length!==length||digest(bytes)!==key)corrupt();
    return bytes;
  }finally{closeSync(fd);}
}
function blobIndex(rows){
  const entries=new Map();
  for(const {digest:key,byte_length:n,storage_key:path} of rows){
    if(!validDigest(key)||path!=='blobs/'+key||!Number.isSafeInteger(n)||n<0||n>attachmentLimit||
      entries.has(key)&&entries.get(key)!==n)corrupt();
    entries.set(key,n);
  }
  if([...entries.values()].reduce((a,b)=>a+b,0)>workspaceBackupLimit*0.75)fail(413,'附件太多，超过单个备份文件的大小限制。');
  return entries;
}
export function exportWorkspaceBackup(db,workspace){
  return inTransaction(db,()=>{
    const rows=Object.fromEntries(tables.map(table=>[table,db.prepare('SELECT * FROM '+table).all()]));
    const index=blobIndex(rows.attachments),dir=safeBlobs(workspace);
    const blobs=Object.fromEntries([...index].map(([key,n])=>[key,readBlob(dir,key,n).toString('base64')]));
    const value={format:workspaceBackupFormat,schema:migrations.length,rows,blobs};
    if(Buffer.byteLength(JSON.stringify(value))>workspaceBackupLimit)fail(413,'备份超过 70 MB，未导出。');
    return value;
  });
}
function verifyEnvelope(value){
  const {format,schema,rows,blobs}=value??{};
  if(format!==workspaceBackupFormat||schema!==migrations.length||!object(rows)||!object(blobs)||
    Object.keys(rows).length!==tables.length||tables.some(table=>!Array.isArray(rows[table])||rows[table].some(row=>!object(row))))corrupt();
  const index=blobIndex(rows.attachments);
  if(Object.keys(blobs).length!==index.size)corrupt();
  const decoded=new Map();
  for(const [key,n] of index){
    const b64=blobs[key];
    if(typeof b64!=='string'||b64.length!==4*Math.ceil(n/3))corrupt();
    const bytes=Buffer.from(b64,'base64');
    if(bytes.length!==n||bytes.toString('base64')!==b64||digest(bytes)!==key)corrupt();
    decoded.set(key,bytes);
  }
  return {rows,decoded};
}
function insertRows(db,rows){
  db.exec('DELETE FROM idea_categories; DELETE FROM audit_logs;');
  for(const table of tables){
    const cols=db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
    const singleton=table==='task_number_sequence';
    if(singleton&&(rows[table].length!==1||rows[table][0].id!==1))corrupt();
    const stmt=db.prepare(singleton?'UPDATE task_number_sequence SET id=?,high_water=? WHERE id=1':
      'INSERT INTO '+table+' VALUES('+cols.map(()=>'?').join(',')+')');
    for(const row of rows[table]){
      if(Object.keys(row).length!==cols.length||cols.some(k=>!Object.hasOwn(row,k)||
        row[k]!==null&&typeof row[k]!=='string'&&!Number.isSafeInteger(row[k])))corrupt();
      stmt.run(...cols.map(k=>row[k]));
    }
  }
  if(!db.prepare('SELECT 1 FROM task_number_sequence WHERE id=1 AND high_water >= (SELECT coalesce(max(number),0) FROM task_numbers)').get()||
    db.prepare('PRAGMA foreign_key_check').get()||db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')corrupt();
  // A restored copy must not resume work, external sends, or their retries.
  db.exec(`UPDATE automation_jobs SET state='cancelled',lease_until=NULL,last_error_code='RESTORE_CANCELLED' WHERE state IN ('queued','running');
    UPDATE notifications SET state='cancelled',failure_code='RESTORE_CANCELLED' WHERE state='queued';
    UPDATE notification_settings SET enabled=0;
    UPDATE report_delivery_settings SET daily=0,weekly=0;`);
}
export function previewWorkspaceBackup(value){
  const {rows}=verifyEnvelope(value),temp=openDatabase(':memory:');
  try{inTransaction(temp,()=>insertRows(temp,rows));}
  catch(error){if(error.status)throw error;corrupt();}
  finally{temp.close();}
  return {counts:counts(rows),warnings:[]};
}
export function restoreWorkspaceBackup(db,workspace,value){
  const {rows,decoded}=verifyEnvelope(value),files=[];
  try{return inTransaction(db,()=>{
    assertEmptyLegacyImport(db);
    if(db.prepare('SELECT 1 FROM notification_settings UNION ALL SELECT 1 FROM report_delivery_settings LIMIT 1').get())
      fail(409,'当前工作区已有提醒设置，不能用备份覆盖。');
    insertRows(db,rows);
    const dir=safeBlobs(workspace);
    for(const [key,bytes] of decoded){
      const file=join(dir,key),fd=openSync(file,'wx',0o600);files.push(file);
      try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
      readBlob(dir,key,bytes.length);
    }
    if(files.length){const fd=openSync(dir,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
    return {counts:counts(rows),warnings:[]};
  });}
  catch(error){
    for(const file of files){try{rmSync(file,{force:true});}catch{}}
    if(error.status)throw error;
    corrupt();
  }
}

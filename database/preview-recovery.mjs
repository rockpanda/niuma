import { backup } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { chmodSync, fstatSync, lstatSync, mkdirSync, openSync, closeSync, readFileSync, realpathSync, rmSync, writeFileSync, constants } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { openPreviewWorkspace } from './preview-mcp.mjs';
import { DatabaseSync } from 'node:sqlite';
import { verifyMigrationHistory } from './sqlite.mjs';

const recoveryName='RECOVERY.json';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sha=/^[a-f0-9]{64}$/;
const requireValue=(ok,message)=>{if(!ok)throw Error(message);};
const tracked=['projects','lists','task_numbers','task_number_sequence','tasks','task_activities','task_sources','meetings','messages','reports','report_items','reviews','attachments','automation_jobs','ai_runs','notifications','audit_logs','task_templates','ideas','idea_categories'];

function readPlain(path,max) {
  const fd=openSync(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st=fstatSync(fd);
    requireValue(st.isFile()&&st.size<=max,'Unsafe or oversized recovery entry');
    const bytes=readFileSync(fd);
    requireValue(bytes.length<=max,'Oversized recovery entry');
    return bytes;
  } finally {closeSync(fd);}
}
function readJson(path){return JSON.parse(readPlain(path,1024*1024).toString('utf8'));}
function writeJson(path,data){writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});}
function checkWorkspacePath(path){
  requireValue(typeof path==='string'&&isAbsolute(path),'Use an explicit absolute path to an isolated workspace');
  const st=lstatSync(path);
  requireValue(st.isDirectory()&&(st.mode&0o022)===0&&(!process.getuid||st.uid===process.getuid()),'Unsafe recovery directory');
}
function summary(db) {
  const integrity=db.prepare('PRAGMA integrity_check').all();
  requireValue(integrity.length===1&&integrity[0].integrity_check==='ok','Recovery DB failed integrity check');
  requireValue(!db.prepare('PRAGMA foreign_key_check').get(),'Recovery DB contains invalid references');
  const count={}, digests={};
  const schemaVersion=verifyMigrationHistory(db,{minimum:3});
  for(const table of [...tracked,...(schemaVersion>=4?['saved_filters']:[]),...(schemaVersion>=5?['notification_settings']:[]),...(schemaVersion>=6?['report_candidates']:[]),...(schemaVersion>=7?['report_body_history']:[]),...(schemaVersion>=8?['report_delivery_settings']:[])]){
    const rows=db.prepare('SELECT * FROM '+table).all();
    // Stable across SQLite page order and database copies, without displaying business text.
    const values=rows.map(row=>JSON.stringify(row)).sort();
    count[table]=values.length;
    digests[table]=hash(JSON.stringify(values));
  }
  const highWater=db.prepare('SELECT high_water FROM task_number_sequence').get().high_water;
  requireValue(highWater>=db.prepare('SELECT COALESCE(MAX(number),0) AS max FROM task_numbers').get().max,'Number sequence below existing numbers');
  return {schemaVersion,counts:count,highWater,digests};
}
function attachments(db,source,dest) {
  const rows=db.prepare('SELECT id,digest,byte_length,storage_key FROM attachments ORDER BY id').all();
  if(rows.length) checkWorkspacePath(join(source,'blobs'));
  const unique=new Map();
  for(const r of rows){
    requireValue(sha.test(r.digest)&&r.storage_key==='blobs/'+r.digest&&Number.isSafeInteger(r.byte_length)&&r.byte_length>=0&&r.byte_length<=50*1024*1024,'Invalid attachment reference in recovery DB');
    if(unique.has(r.digest)){
      requireValue(unique.get(r.digest)===r.byte_length,'Attachment references disagree on size');
      continue;
    }
    const bytes=readPlain(join(source,r.storage_key),r.byte_length);
    requireValue(bytes.length===r.byte_length&&hash(bytes)===r.digest,'Attachment content or checksum mismatch');
    if(dest){
      const path=join(dest,r.storage_key);
      writeFileSync(path,bytes,{flag:'wx',mode:0o600});
      requireValue(hash(readPlain(path,r.byte_length))===r.digest,'Copied attachment checksum mismatch');
    }
    unique.set(r.digest,r.byte_length);
  }
  return unique.size;
}
const addDigest=(data,attachmentBlobs)=>({...data,attachmentBlobs});
const isManifest=(m,actual)=>m?.format==='niuma-preview-recovery-v1'&&JSON.stringify(m.snapshot)===JSON.stringify(actual);
function verifySource(path) {return readJson(join(path,recoveryName));}

function withVerifiedSnapshot(path,read) {
  checkWorkspacePath(path);
  const db=openPreviewWorkspace(path,{allowOlder:true});
  try{
    db.exec('BEGIN');
    const actual=addDigest(summary(db),attachments(db,path));
    requireValue(isManifest(verifySource(path),actual),'Recovery manifest does not match the database and attachments');
    return read(db,actual);
  } finally {db.close();}
}
export function verifyPreviewRecovery(path) {
  return withVerifiedSnapshot(path,(_,actual)=>actual);
}

function loadRowFingerprints(db,manifest) {
  return new Map(Object.keys(manifest.counts).map(table=>{
    const keys=db.prepare('PRAGMA table_info('+table+')').all().filter(col=>col.pk>0).sort((a,b)=>a.pk-b.pk).map(col=>col.name);
    requireValue(keys.length,'Recovery table requires a primary key');
    const rows=new Map();
    for(const row of db.prepare('SELECT * FROM '+table).iterate()) {
      rows.set(JSON.stringify(keys.map(key=>row[key])),hash(JSON.stringify(row)));
    }
    return [table,rows];
  }));
}

// Count changes by primary key without printing row IDs, text, or checksums.
// An unknown/mixed generation must never be reported as safe to roll back.
export function comparePreviewRecovery(baseline,latest) {
  checkWorkspacePath(baseline);
  checkWorkspacePath(latest);
  requireValue(realpathSync(baseline)!==realpathSync(latest),'Choose two different recovery snapshots');
  return withVerifiedSnapshot(baseline,(beforeDb,before)=>withVerifiedSnapshot(latest,(afterDb,after)=>{
    const a=loadRowFingerprints(beforeDb,before), b=loadRowFingerprints(afterDb,after);
    const tables={};
    for(const name of new Set([...a.keys(),...b.keys()])) {
      const oldRows=a.get(name)??new Map(), newRows=b.get(name)??new Map();
      let added=0,changed=0,removed=0;
      for(const [k,value] of newRows) {
        if(!oldRows.has(k))added++;
        else if(oldRows.get(k)!==value)changed++;
      }
      for(const k of oldRows.keys())if(!newRows.has(k))removed++;
      if(added||changed||removed)tables[name]={added,changed,removed};
    }
    const sameSchema=before.schemaVersion===after.schemaVersion;
    return {status:!sameSchema?'schema-diff-review-required':Object.keys(tables).length?'changes-require-reconciliation':'no-row-changes',
      baselineSchema:before.schemaVersion, latestSchema:after.schemaVersion,
      highWater:{baseline:before.highWater,latest:after.highWater},
      attachmentBlobs:{baseline:before.attachmentBlobs,latest:after.attachmentBlobs},tables};
  }));
}

async function copyWorkspace(source,destination,{restore=false}={}) {
  checkWorkspacePath(source);
  requireValue(typeof destination==='string'&&isAbsolute(destination),'Use an explicit absolute new destination');
  const from=openPreviewWorkspace(source,{allowOlder:true});
  let to,created=false;
  try{
    const expected=restore?verifySource(source):null;
    const sourceReady=readJson(join(source,'READY.json'));
    const warnings=Array.isArray(sourceReady.warnings)?sourceReady.warnings:[];
    mkdirSync(destination,{mode:0o700});
    created=true;
    mkdirSync(join(destination,'blobs'),{mode:0o700});
    const dbPath=join(destination,'workspace.sqlite');
    // SQLite's online backup API reads a consistent snapshot, including committed WAL frames.
    // Never copy workspace.sqlite, -wal or -shm files from the running workspace.
    await backup(from,dbPath,{rate:128});
    chmodSync(dbPath,0o600);
    to=new DatabaseSync(dbPath,{readOnly:true});
    verifyMigrationHistory(to,{minimum:3});
    const actual=addDigest(summary(to),attachments(to,source,destination));
    if(restore)requireValue(isManifest(expected,actual),'Recovery manifest does not match the restored database and attachments');
    to.close();to=undefined;
    const manifest={format:'niuma-preview-recovery-v1',capturedAt:restore?expected.capturedAt:new Date().toISOString(),snapshot:actual};
    writeJson(join(destination,recoveryName),manifest);
    // Last publish marker, for both the workbench and recovery verification.
    writeJson(join(destination,'READY.json'),{counts:actual.counts,highWater:actual.highWater,attachmentBlobs:actual.attachmentBlobs,warnings,recovery:true});
    return actual;
  } catch(error){
    if(to)to.close();
    if(created)rmSync(destination,{recursive:true,force:true});
    throw error;
  } finally{from.close();}
}

export const snapshotPreviewWorkspace=(source,destination)=>copyWorkspace(source,destination);
export const restorePreviewWorkspace=(snapshot,destination)=>copyWorkspace(snapshot,destination,{restore:true});

async function cli(){
  const {values,positionals}=parseArgs({allowPositionals:true,options:{source:{type:'string'},destination:{type:'string'},latest:{type:'string'},help:{type:'boolean'}}});
  if(values.help){console.log('Usage: node database/preview-recovery.mjs snapshot|restore|verify --source <absolute-dir> [--destination <fresh-absolute-dir>]\n       node database/preview-recovery.mjs compare --source <baseline-snapshot> --latest <current-snapshot>');return;}
  const [mode]=positionals;
  if(mode==='compare') {
    requireValue(positionals.length===1&&values.source&&values.latest&&values.destination===undefined,
      'Compare requires --source and --latest recovery snapshots, not --destination');
    const result=comparePreviewRecovery(values.source,values.latest);
    console.log(JSON.stringify(result));
    if(result.status!=='no-row-changes')process.exitCode=2;
    return;
  }
  requireValue(values.latest===undefined,'Only compare accepts --latest');
  requireValue(positionals.length===1&&['snapshot','restore','verify'].includes(mode)&&values.source,'Select snapshot, restore or verify and supply --source');
  if(mode==='verify')requireValue(values.destination===undefined,'verify does not accept --destination');
  const result=mode==='verify'?verifyPreviewRecovery(values.source):await copyWorkspace(values.source,values.destination,{restore:mode==='restore'});
  console.log(JSON.stringify({schemaVersion:result.schemaVersion,counts:result.counts,highWater:result.highWater,attachmentBlobs:result.attachmentBlobs}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{await cli();}catch(error){console.error('Recovery refused: '+error.message);process.exitCode=1;}
}

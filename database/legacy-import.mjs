import { createHash } from 'node:crypto';
import { mkdirSync, chmodSync, readFileSync, rmSync, writeFileSync, lstatSync, openSync, closeSync, fsyncSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, inTransaction } from './sqlite.mjs';
import { importFilterRows } from './filter-service.mjs';
import { applyLegacyWechatHistory } from './legacy-wechat-sync.mjs';
import {importLegacyNotificationPreferences} from './legacy-notification-settings.mjs';
import {addLegacyLayoutPreference,legacyLayoutPreference} from './legacy-layout.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const json=JSON.stringify;
const maybe=x=>x==null||x===''?null:x;
const safeInt=x=>Number.isSafeInteger(x)&&x>=0;
const date=x=>{
  if (typeof x!=='string'||!/^\d{4}-\d\d-\d\d$/.test(x)) return false;
  const t=Date.parse(x);
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===x;
};
const clock=x=>typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const ts=x=>safeInt(x)?x:typeof x==='string'&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]));
const legacyPrivate=/^(?:apiKey|accessToken|refreshToken|token|password|credential|secret|cookie|authorization|context_token|ownerKey|api_key)$/i;
const safeJson=o=>JSON.stringify(o,(k,v)=>legacyPrivate.test(k)?undefined:v);
const text=x=>typeof x==='string'?x:'';
const req=(ok,message)=>{if(!ok) throw new Error(message);};
const key=x=>typeof x==='string'&&x.trim().length>0;
const own=(x,k)=>Object.hasOwn(x,k);
const approvalScope='legacy-v1.2.3';

function makePlan(browser, server={}) {
  req(obj(browser)&&Array.isArray(browser.tasks)&&Array.isArray(browser.lists),'Invalid browser backup: expected tasks and lists');
  req(obj(server),'Invalid server export');
  const warnings=[];
  const list=(o,k)=>{
    if (o[k]===undefined) return [];
    req(Array.isArray(o[k]),'Invalid '+k+' collection');
    return o[k];
  };
  const rows={projects:[],lists:[],task_numbers:[],tasks:[],task_activities:[],messages:[],meetings:[],task_sources:[],reports:[],report_items:[],reviews:[],attachments:[],audit_logs:[]};
  const blobs=new Map();
  const append=(kind,row)=>rows[kind].push(row);
  const sets={};
  for (const name of ['projects','lists','tasks']) {
    sets[name]=new Set();
    for(const r of list(browser,name)) {
      req(obj(r)&&key(r.id)&&!sets[name].has(r.id),'Missing or duplicate identifier in '+name);
      sets[name].add(r.id);
      if (name==='projects') append(name,[r.id,r.name,text(r.status)||'active',json(Array.isArray(r.aliases)?r.aliases.filter(key):text(r.aliases).split(/[,，、;；\n]/).map(x=>x.trim()).filter(Boolean)),maybe(r.deletedAt),safeJson(r)]);
      if (name==='lists') append(name,[r.id,r.name,rows.lists.length,maybe(r.archivedAt),maybe(r.deletedAt),safeJson(r)]);
    }
  }
  const registry=server.taskNumberRegistry??{last:0,entries:{}};
  req(obj(registry)&&obj(registry.entries)&&safeInt(registry.last),'Invalid number registry');
  const numbers=new Map(Object.entries(registry.entries));
  const reverse=new Set();
  let watermark=registry.last;
  for (const [id,n] of numbers) {
    req(key(id)&&safeInt(n)&&n>0&&!reverse.has(n),'Invalid or duplicate old task number');
    reverse.add(n);watermark=Math.max(watermark,n);
  }
  const files=new Map();
  for (const f of list(browser,'attachmentFiles')) {
    req(obj(f)&&key(f.id)&&!files.has(f.id)&&typeof f.body==='string','Invalid attachment bytes');
    files.set(f.id,f.body);
  }
  const used=new Set();
  const deletedIds=list(browser,'imDeletedTaskIds');
  req(deletedIds.every(key),'Invalid task deletion receipt');
  const imDeleted=new Set(deletedIds.map(id=>id.startsWith('im-')?id:'im-'+id));
  const sourceTaskIds=new Set(sets.tasks);
  const confirmedIm=new Set(list(browser,'imImportReceipts'));
  req(browser.reportDrafts===undefined||obj(browser.reportDrafts),'Invalid report drafts collection');
  for (const r of [...browser.tasks].sort((a,b)=>(a.created-b.created)||(a.id<b.id?-1:1))) {
    req(safeInt(r.created)&&key(r.title)&&typeof r.done==='boolean','Invalid task: '+r.id);
    if (!numbers.has(r.id)) {
      req(watermark<Number.MAX_SAFE_INTEGER,'Task numbers exhausted');
      numbers.set(r.id,++watermark);
      warnings.push({code:'NUMBER_ASSIGNED',id:r.id});
    }
    const listId=maybe(r.list),project=maybe(r.projectId);
    req(listId===null||sets.lists.has(listId),'Unresolved list on task '+r.id);
    req(project===null||sets.projects.has(project),'Unresolved project on task '+r.id);
    const closed=maybe(r.closedAt);
    req(closed===null||safeInt(closed),'Invalid closed date on '+r.id);
    const state=closed!==null?'closed':r.done?'done':['todo','doing','waiting'].includes(r.stage)?r.stage:'todo';
    const completed=state==='done'?r.completedDate:null;
    req(state!=='done'||date(completed),'Missing completion date on '+r.id);
    for (const [d,t] of [[r.date,r.time],[r.startDate,r.startTime]]) {
      req(!d||date(d),'Invalid task date on '+r.id);
      req(!t||(date(d)&&clock(t)),'Invalid task time on '+r.id);
    }
    const deleted=maybe(r.deletedAt)??(imDeleted.has(r.id)?0:null);
    const updated=ts(r.updatedAt)??r.created;
    append('tasks',[r.id,r.title,text(r.notes),state,listId,project,text(r.priority),maybe(r.startDate),maybe(r.startTime),maybe(r.date),maybe(r.time),completed,closed,deleted,r.created,Math.max(r.created,updated),1,safeJson(r)]);
    list(r,'activity').forEach((a,i)=>{
      req(obj(a)&&safeInt(a.when)&&typeof a.message==='string','Invalid task activity on '+r.id);
      append('task_activities',[json([r.id,i]),r.id,'legacy',text(a.actor),a.message,a.when,a.when]);
    });
    for (const a of list(r,'attachments')) {
      req(obj(a)&&key(a.id)&&files.has(a.id)&&!used.has(a.id)&&safeInt(a.size)&&a.size<=50*1024*1024,'Missing or ambiguous attachment on '+r.id);
      const b64=files.get(a.id);
      req(b64.length===4*Math.ceil(a.size/3),'Attachment byte count mismatch: '+a.id);
      const bytes=Buffer.from(b64,'base64');
      req(bytes.length===a.size&&bytes.toString('base64')===b64,'Attachment byte count/encoding mismatch: '+a.id);
      const digest=hash(bytes);
      used.add(a.id);blobs.set(digest,bytes);
      append('attachments',[a.id,r.id,text(a.name),text(a.type),bytes.length,digest,'blobs/'+digest]);
    }
  }
  req(used.size===files.size,'Unreferenced attachment bytes in browser backup');
  for (const [id,n] of numbers) append('task_numbers',[id,n]);
  for (const r of list(server,'imIntake')) {
    req(obj(r)&&key(r.id)&&key(r.key)&&key(r.source)&&ts(r.created)!==null&&key(r.status),'Invalid server message');
    append('messages',[r.id,r.source,approvalScope,r.key,ts(r.created),text(r.text),r.status,null]);
    const task=r.intakeTask?.id??'im-'+r.id;
    if (sourceTaskIds.has(task))
      append('task_sources',[['weixin','dingtalk','feishu'].includes(r.source)?r.source:'legacy',approvalScope,r.key,'original',task,safeJson(pick(r,['status','archiveReason']))]);
    else if (r.intakeTask||r.status==='ready') warnings.push({code:'SERVER_TASK_NOT_IN_BACKUP',id:r.id});
  }
  for (const r of list(server,'imDeleted')) {
    req(obj(r)&&key(r.id)&&key(r.key),'Invalid message deletion receipt');
    append('messages',[r.id,r.key.split(':')[0]||'legacy',approvalScope,r.key,0,null,'deleted',0]);
  }
  for (const r of list(server,'hearingRecords')) {
    req(obj(r)&&key(r.id)&&key(r.key)&&key(r.title),'Invalid meeting record');
    append('meetings',[r.id,r.key,r.title,maybe(r.recordedAt),r.deletedAt==null?text(r.summary):null,maybe(r.sourceUrl),ts(r.deletedAt)]);
  }
  const recordIds=new Set(rows.meetings.map(r=>r[0]));
  for (const r of list(server,'hearing')) {
    req(obj(r)&&key(r.id)&&key(r.key),'Invalid hearing receipt');
    const task=r.intakeTask?.id??'hearing-'+r.id;
    if (r.recordId) req(recordIds.has(r.recordId),'Unresolved meeting reference: '+r.id);
    if (sourceTaskIds.has(task)) append('task_sources',['hearing',approvalScope,r.recordId||r.id,r.key,task,safeJson(pick(r,['status','recordId','sourceRef','replayKeys']))]);
    else warnings.push({code:'HEARING_TASK_NOT_IN_BACKUP',id:r.id});
  }
  for (const [id,r] of Object.entries(browser.reportDrafts??{})) {
    req(/^(day|week)-\d{4}-\d\d-\d\d$/.test(id)&&date(id.slice(id.indexOf('-')+1))&&obj(r),'Invalid report key '+id);
    const kind=id.startsWith('day-')?'daily':'weekly', period=id.slice(id.indexOf('-')+1);
    append('reports',[id,kind,period,ts(r.generatedAt)??0,1,text(r.text)||text(r.generatedBody)||text(r.reviewed)]);
    // Preserve original body state, undo state, hand edits and component material instead of generating a fresh report.
    append('report_items',[id,'legacy:draft',null,period,safeJson(r)]);
  }
  const reviewIds=new Set();
  for (const [bucket,kind] of [['reviews','daily'],['projectReviews','project']]) {
    for (const r of list(browser,bucket)) {
      req(obj(r)&&date(r.day),'Invalid review in '+bucket);
      const project=kind==='project'?r.projectId:null;
      // The classic daily editor saves by date without generating an ID.
      const id=key(r.id)?r.id:kind==='daily'?'legacy-daily:'+r.day:null;
      req(id&&!reviewIds.has(id)&&(project===null||sets.projects.has(project)),'Invalid or duplicate review in '+bucket);
      reviewIds.add(id);
      append('reviews',[id,kind,project,r.day,safeJson(r)]);
    }
  }
  const defaultCategories=[['idea','方案灵感'],['need','客户需求'],['case','技术案例'],['trend','行业观察'],['memo','备忘']];
  const categoryIds=new Set(), categoryNames=new Set();
  rows.idea_categories=[];
  for(const category of browser.noteCategories===undefined?defaultCategories:list(browser,'noteCategories')) {
    req(Array.isArray(category)&&category.length===2&&category.every(key),'Invalid idea category');
    const [id,name]=category;
    req(id!=='uncategorized'&&!categoryIds.has(id)&&!categoryNames.has(name.trim().toLowerCase()),'Duplicate idea category: '+id);
    categoryIds.add(id);categoryNames.add(name.trim().toLowerCase());
    append('idea_categories',[id,name,1]);
  }
  rows.ideas=[];
  for(const n of list(browser,'notes')){
    req(obj(n)&&key(n.id)&&key(n.title)&&key(n.type)&&(n.type==='uncategorized'||categoryIds.has(n.type)),'Invalid idea record');
    let url=text(n.url);
    if(url){try{const parsed=new URL(url);req(['http:','https:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password,'Invalid idea URL');}
      catch{url='';warnings.push({code:'UNSAFE_IDEA_URL_NOT_IMPORTED',id:n.id});}}
    append('ideas',[n.id,n.title,n.type==='uncategorized'?null:n.type,text(n.text),text(n.tags),url,1,ts(n.updated)??0]);
  }
  rows.task_templates=[];
  for(const t of list(browser,'taskTemplates')) {
    req(obj(t)&&key(t.id)&&!t.id.startsWith('builtin:')&&key(t.name)&&Array.isArray(t.steps)&&t.steps.length<=30&&t.steps.every(key),'Invalid task template');
    const dueAfter=t.dueAfter??null;
    req(dueAfter===null||Number.isInteger(dueAfter)&&dueAfter>=0&&dueAfter<=365,'Invalid task template deadline: '+t.id);
    append('task_templates',[t.id,t.name,json({title:text(t.title),notes:text(t.notes),tags:text(t.tags),dueAfter,steps:t.steps,
      listId:maybe(t.list),projectId:maybe(t.projectId),priority:text(t.priority)||'none'}),1,0]);
  }
  rows.saved_filters=importFilterRows(browser.customFilters);
  if(Array.isArray(browser.customFilters)&&rows.saved_filters.length!==browser.customFilters.length) warnings.push({code:'LEGACY_FILTERS_REQUIRE_REVIEW',count:browser.customFilters.length-rows.saved_filters.length});
  append('audit_logs',['migration:browser-extras','import','workspace','legacy-browser',0,safeJson(pick(browser,['taskTemplates','taskTagNames','customFilters','notes','habits','focusLogs','reportSelection','imImportReceipts','imDeletedTaskIds']))]);
  if (confirmedIm.size) warnings.push({code:'LEGACY_IM_RECEIPTS_RETAINED',count:confirmedIm.size});
  const unsupported=['harness'].filter(k=>own(server,k));
  warnings.push(...unsupported.map(k=>({code:'KEPT_IN_READ_ONLY_LEGACY_BACKUP',key:k})));
  const counts=Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length]));
  return {rows,blobs,watermark,result:{counts,highWater:watermark,warnings,attachmentBlobs:blobs.size}};
}

function applyPlan(db,p,browser,server){
  db.exec('DELETE FROM idea_categories'); // replace bundled defaults with the exact imported set
  for (const [table,list] of Object.entries(p.rows)) {
    if(!list.length) continue;
    const insert=db.prepare('INSERT INTO '+table+' VALUES('+list[0].map(()=>'?').join(',')+')');
    for (const row of list) insert.run(...row);
    req(db.prepare('SELECT count(*) AS count FROM '+table).get().count===list.length,'Count mismatch: '+table);
  }
  db.prepare('UPDATE task_number_sequence SET high_water=?').run(p.watermark);
  p.result.legacyWechat=applyLegacyWechatHistory(db,{browser,server});
  p.result.notificationPreferences=importLegacyNotificationPreferences(db,server?.wechatReminder);
  addLegacyLayoutPreference(db,legacyLayoutPreference(browser.settings));
  p.result.counts.audit_logs=db.prepare('SELECT COUNT(*) AS n FROM audit_logs').get().n;
  req(!db.prepare('PRAGMA foreign_key_check').get(),'Invalid migrated foreign keys');
  req(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','SQLite integrity verification failed');
}

export function migrateLegacy({browser,server,output}={}) {
  const p=makePlan(browser,server);
  let made=false,db;
  try {
    if (output) {
      mkdirSync(output,{mode:0o700}); // exclusive: never replace an existing database/dir
      made=true;
      mkdirSync(join(output,'blobs'),{mode:0o700});
    }
    db=openDatabase(output?join(output,'workspace.sqlite'):':memory:');
    if(output) chmodSync(join(output,'workspace.sqlite'),0o600);
    inTransaction(db,()=>applyPlan(db,p,browser,server));
    db.close();db=undefined;
    if (output) {
      for (const [digest,bytes] of p.blobs) {
        const path=join(output,'blobs',digest);
        writeFileSync(path,bytes,{flag:'wx',mode:0o600});
        req(hash(readFileSync(path))===digest,'Attachment verification failed: '+digest);
      }
      // Consumers must require this marker; an interrupted process may leave an incomplete target.
      writeFileSync(join(output,'READY.json'),json(p.result)+'\n',{flag:'wx',mode:0o600});
    }
    return {...p.result,dryRun:!output};
  } catch (error) {
    if (db) db.close();
    if (made) rmSync(output,{recursive:true,force:true});
    throw error;
  }
}

const initialCategories=[['case','技术案例',1],['idea','方案灵感',1],['memo','备忘',1],['need','客户需求',1],['trend','行业观察',1]];
const occupied=(db)=>['tasks','task_numbers','projects','lists','messages','meetings','reports','reviews','attachments',
  'automation_jobs','ai_runs','notifications','ideas','task_templates','saved_filters','report_candidates'].some(table=>
    db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get())||
  Boolean(db.prepare("SELECT 1 FROM audit_logs WHERE id!='migration:browser-extras' OR detail_json!='{}' LIMIT 1").get())||
  json(db.prepare('SELECT id,name,revision FROM idea_categories ORDER BY id').all().map(r=>[r.id,r.name,r.revision]))!==json(initialCategories);

export function assertEmptyLegacyImport(db){
  if(occupied(db))throw Object.assign(Error('当前工作区已有数据，不能导入旧版备份，以免覆盖。'),{status:409});
}

export function importLegacyIntoEmptyWorkspace({db,browser,workspace}){
  const plan=makePlan(browser);
  const files=[];
  try{
    return inTransaction(db,()=>{
      assertEmptyLegacyImport(db);
      const dir=join(workspace,'blobs');
      const stat=lstatSync(dir);
      if(!stat.isDirectory()||(stat.mode&0o022)!==0||(process.getuid&&process.getuid()!==stat.uid))
        throw Error('Unsafe attachment directory');
      for(const [digest,bytes] of plan.blobs){
        const target=join(dir,digest),fd=openSync(target,'wx',0o600);
        files.push(target);
        try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
        req(hash(readFileSync(target))===digest,'Attachment verification failed');
      }
      if(files.length){const fd=openSync(dir,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
      // The existing bootstrap marker represents only an empty workspace.
      db.prepare("DELETE FROM audit_logs WHERE id='migration:browser-extras' AND detail_json='{}'").run();
      applyPlan(db,plan,browser,undefined);
      return plan.result;
    });
  }catch(error){
    for(const path of files){try{rmSync(path,{force:true});}catch{/* committed DB is never changed on failure */}}
    throw error;
  }
}

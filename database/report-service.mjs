import {hearingTaskTitle} from './task-service.mjs';
import intakeRules from '../dist/intake-rules.js';
import { randomUUID } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';

const DAY=86_400_000, ZONE=8*3_600_000;
const fail=(status,message)=>{throw Object.assign(new Error(message),{status,code:status===409?'CONFLICT':status===404?'NOT_FOUND':'INVALID_INPUT'});};
const dayOf=ms=>new Date(ms+ZONE).toISOString().slice(0,10);
const stamp=day=>{
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'0001-01-01') fail(400,'日期必须为 YYYY-MM-DD');
  const ts=Date.parse(day+'T00:00:00Z');
  if(!Number.isFinite(ts)||new Date(ts).toISOString().slice(0,10)!==day) fail(400,'日期无效');
  return ts;
};
const reportKind=kind=>{
  if(kind==='daily'||kind==='day') return 'daily';
  if(kind==='weekly'||kind==='week') return 'weekly';
  fail(400,'报告类型无效');
};
function period(kind,day) {
  kind=reportKind(kind);
  const t=stamp(day);
  const start=kind==='weekly'?t-((new Date(t).getUTCDay()+6)%7)*DAY:t;
  const end=start+(kind==='weekly'?6:0)*DAY;
  const date=ts=>new Date(ts).toISOString().slice(0,10);
  return {kind,periodStart:date(start),periodEnd:date(end)};
}
const reviewKind=kind=>{
  if(!['daily','project'].includes(kind)) fail(400,'复盘类型无效');
  return kind;
};
const key=(value,label)=>{
  if(typeof value!=='string'||!value.trim()||value.length>240) fail(400,label+'无效');
  return value;
};
const json=(value)=>{
  try {
    const str=JSON.stringify(value);
    if(!str||str.length>2_000_000) fail(400,'内容过长或不可保存');
    return str;
  } catch(error) { if(error.status) throw error; fail(400,'内容不可保存'); }
};
const asReview=row=>({id:row.id,kind:row.kind,projectId:row.project_id,projectName:row.project_name??null,occurredOn:row.occurred_on,body:JSON.parse(row.body_json)});

export function createReportService(db,{clock=Date.now,id=randomUUID}={}) {
  const rowFor=db.prepare('SELECT * FROM reports WHERE kind=? AND period_start=?');
  const savedItems=db.prepare('SELECT * FROM report_items WHERE report_id=? ORDER BY rowid');
  const reportShape=row=>row&&({id:row.id,kind:row.kind,periodStart:row.period_start,revision:row.revision,
    body:row.body,editedAt:row.edited_at,items:savedItems.all(row.id).map(x=>({itemKey:x.item_key,taskId:x.task_id,occurredOn:x.occurred_on,snapshot:JSON.parse(x.snapshot_json)}))});
  function getReport(kind,day=dayOf(clock())) {
    const p=period(kind,day);
    return reportShape(rowFor.get(p.kind,p.periodStart))??null;
  }
  function listReports({kind,limit=100}={}) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>500) fail(400,'报告数量无效');
    const k=kind===undefined?null:reportKind(kind);
    return db.prepare('SELECT * FROM reports WHERE (? IS NULL OR kind=?) ORDER BY period_start DESC,kind LIMIT ?').all(k,k,limit).map(reportShape);
  }
  function saveReport({kind,day=dayOf(clock()),body,expectedRevision,items}={}) {
    const p=period(kind,day);
    if(typeof body!=='string'||body.length>300_000||!Number.isSafeInteger(expectedRevision)||expectedRevision<0) fail(400,'正文或报告版本无效');
    if(items!==undefined&&(!Array.isArray(items)||items.length>1000)) fail(400,'报告素材无效');
    return inTransaction(db,()=>{
      const old=rowFor.get(p.kind,p.periodStart);
      if((old?.revision??0)!==expectedRevision) fail(409,'报告已修改，请重新加载');
      const reportId=old?.id??id();
      if(old) db.prepare('UPDATE reports SET body=?,edited_at=?,revision=revision+1 WHERE id=?').run(body,clock(),reportId);
      else db.prepare('INSERT INTO reports(id,kind,period_start,body,edited_at,revision) VALUES(?,?,?,?,?,1)').run(reportId,p.kind,p.periodStart,body,clock());
      if(items!==undefined) {
        db.prepare('DELETE FROM report_items WHERE report_id=?').run(reportId);
        const write=db.prepare('INSERT INTO report_items(report_id,item_key,task_id,occurred_on,snapshot_json) VALUES(?,?,?,?,?)');
        const keys=new Set();
        for(const item of items) {
          const itemKey=key(item?.itemKey,'素材编号');
          if(keys.has(itemKey)) fail(400,'素材编号重复');
          keys.add(itemKey);
          const taskId=item.taskId??null, occurredOn=item.occurredOn??null;
          if(taskId!==null&&!db.prepare('SELECT 1 FROM tasks WHERE id=?').get(taskId)) fail(400,'关联任务不存在');
          if(occurredOn!==null) stamp(occurredOn);
          write.run(reportId,itemKey,taskId,occurredOn,json(item.snapshot??{}));
        }
      }
      return getReport(p.kind,p.periodStart);
    });
  }
  function getMaterials(kind,day=dayOf(clock())) {
    const p=period(kind,day), from=stamp(p.periodStart)-ZONE, to=stamp(p.periodEnd)-ZONE+DAY;
    const rows=db.prepare(`SELECT t.*,n.number,p.name AS project_name,l.name AS list_name
      FROM tasks t JOIN task_numbers n ON n.task_id=t.id
      LEFT JOIN projects p ON p.id=t.project_id LEFT JOIN lists l ON l.id=t.list_id
      WHERE t.deleted_at IS NULL AND (
        (t.status='done' AND t.completed_date BETWEEN $start AND $end) OR
        (t.status='closed' AND t.closed_at >=$from AND t.closed_at <$to) OR
        (t.status IN ('todo','doing','waiting') AND (
          t.due_date BETWEEN $start AND $end OR t.start_date BETWEEN $start AND $end OR
          (t.created_at >=$from AND t.created_at <$to))) OR
        EXISTS (SELECT 1 FROM task_activities a WHERE a.task_id=t.id
          AND coalesce(a.occurred_at,a.recorded_at) >=$from AND coalesce(a.occurred_at,a.recorded_at) <$to))
      ORDER BY n.number`).all({start:p.periodStart,end:p.periodEnd,from,to});
    const activities=db.prepare(`SELECT id,kind,detail,occurred_at,recorded_at FROM task_activities
      WHERE task_id=? AND coalesce(occurred_at,recorded_at)>=? AND coalesce(occurred_at,recorded_at)<?
      ORDER BY coalesce(occurred_at,recorded_at),id`);
    const sources=db.prepare('SELECT source_kind,source_scope,source_id,item_key FROM task_sources WHERE task_id=? ORDER BY source_kind,source_scope,source_id,item_key');
    const items=[];
    for(const row of rows){
      const links=sources.all(row.id);
      const title=links.some(s=>s.source_kind==='hearing')?hearingTaskTitle(row.title):row.title;
      if(intakeRules.isPrivateWorkspaceTask({title,list:row.list_id},row.list_id?[{id:row.list_id,name:row.list_name}]:[]))continue;
      const evidence=activities.all(row.id,from,to).map(x=>({id:x.id,kind:x.kind,detail:x.detail,
        occurredOn:dayOf(x.occurred_at??x.recorded_at),recordedAt:x.recorded_at,dateBasis:x.occurred_at===null?'recorded':'occurred'}));
      const within=d=>d!==null&&d>=p.periodStart&&d<=p.periodEnd;
      const completedInPeriod=row.status==='done'&&within(row.completed_date);
      const closedInPeriod=row.status==='closed'&&row.closed_at>=from&&row.closed_at<to;
      const occurredOn=completedInPeriod?row.completed_date:closedInPeriod?dayOf(row.closed_at):
        evidence.at(-1)?.occurredOn??(within(row.due_date)?row.due_date:within(row.start_date)?row.start_date:dayOf(row.created_at));
      items.push({itemKey:'task:'+row.id,taskId:row.id,number:row.number,title,notes:row.notes,
        status:row.status,projectId:row.project_id,projectName:row.project_name,listId:row.list_id,listName:row.list_name,
        occurredOn,dueDate:row.due_date,completedInPeriod,closedInPeriod,activities:evidence,
        sources:links.map(s=>({kind:s.source_kind,scope:s.source_scope,id:s.source_id,itemKey:s.item_key}))});
    }
    return {...p,items};
  }
  function listReviews({kind,projectId,from,to}={}) {
    if(kind!==undefined) reviewKind(kind);
    if(projectId!==undefined) key(projectId,'项目编号');
    if(from!==undefined) stamp(from);
    if(to!==undefined) stamp(to);
    if(from&&to&&from>to) fail(400,'复盘日期范围无效');
    return db.prepare(`SELECT r.*,p.name AS project_name FROM reviews r LEFT JOIN projects p ON p.id=r.project_id
      WHERE ($kind IS NULL OR r.kind=$kind) AND ($project IS NULL OR r.project_id=$project)
        AND ($from IS NULL OR r.occurred_on >= $from) AND ($to IS NULL OR r.occurred_on <= $to)
      ORDER BY r.occurred_on DESC,r.id`).all({kind:kind??null,project:projectId??null,from:from??null,to:to??null}).map(asReview);
  }
  function saveReview({id:reviewId,kind,projectId=null,occurredOn,body,expectedBody}={}) {
    reviewKind(kind); stamp(occurredOn);
    if(projectId!==null) key(projectId,'项目编号');
    if(kind==='project'&&!projectId) fail(400,'项目复盘必须关联项目');
    const str=json(body);
    return inTransaction(db,()=>{
      if(projectId!==null&&!db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) fail(400,'关联项目不存在');
      if(reviewId===undefined) {
        if(expectedBody!==undefined&&(expectedBody!==null||db.prepare(
          'SELECT 1 FROM reviews WHERE kind=? AND project_id IS ? AND occurred_on=?'
        ).get(kind,projectId,occurredOn))) fail(409,'该日期的复盘已保存，请重新加载');
        reviewId=id();
        db.prepare('INSERT INTO reviews(id,kind,project_id,occurred_on,body_json) VALUES(?,?,?,?,?)').run(reviewId,kind,projectId,occurredOn,str);
      } else {
        key(reviewId,'复盘编号');
        const existing=db.prepare('SELECT kind,project_id,occurred_on,body_json FROM reviews WHERE id=?').get(reviewId);
        if(!existing) fail(404,'复盘不存在');
        if(existing.kind!==kind) fail(409,'不能改变已保存的复盘类型');
        if(expectedBody!==undefined&&(existing.project_id!==projectId||existing.occurred_on!==occurredOn||
          existing.body_json!==json(expectedBody))) fail(409,'复盘已在其他页面修改，请重新加载');
        db.prepare('UPDATE reviews SET project_id=?,occurred_on=?,body_json=? WHERE id=?').run(projectId,occurredOn,str,reviewId);
      }
      return asReview(db.prepare('SELECT r.*,p.name AS project_name FROM reviews r LEFT JOIN projects p ON p.id=r.project_id WHERE r.id=?').get(reviewId));
    });
  }
  function asOf(periodEnd){return [periodEnd,dayOf(clock())].sort()[0]}
  return {getReport,listReports,saveReport,getMaterials,listReviews,saveReview,asOf};
}

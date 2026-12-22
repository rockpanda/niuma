import {createHash} from 'node:crypto';
import {inTransaction} from './sqlite.mjs';
import {createTaskService} from './task-service.mjs';
import {createCatalogService} from './catalog-service.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sourceKind=channel=>['weixin','dingtalk','feishu'].includes(channel)?channel:'legacy';
const openStatuses=new Set(['todo','doing','waiting']);
const normalizeTitle=title=>String(title??'').normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
const validId=value=>typeof value==='string'&&value.trim()&&value.length<=240;
const sourceIdentity=value=>typeof value==='string'&&URL.canParse(value)?new URL(value).href:'';
const safeUrl=value=>{
  if(typeof value!=='string'||!value||value.length>2048||!URL.canParse(value)) return null;
  const url=new URL(value);
  return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;
};
const messageMonthSql="strftime('%Y-%m',received_at/1000,'unixepoch','+8 hours')";
const monthSql="coalesce(strftime('%Y-%m',recorded_at,'+8 hours'),'unknown')";
const queryText=value=>{
  if(typeof value!=='string'||value.length>200) fail(400,'搜索内容过长');
  return value.trim();
};
function pageOf(value=1) {
  const page=Number(value);
  if(!Number.isSafeInteger(page)||page<1||page>100000) fail(400,'页码无效');
  return page;
}
const pageSize=20;
function pageResult(page,total) {
  const pages=Math.max(1,Math.ceil(total/pageSize));
  const actual=Math.min(page,pages);
  return {page:actual,pages,total,offset:(actual-1)*pageSize};
}

export function createIntakeService(db,{clock=Date.now}={}) {
  const tasks=createTaskService(db,{clock}), catalog=createCatalogService(db,{clock});
  const meetingById=db.prepare('SELECT * FROM meetings WHERE id=?');
  const messageById=db.prepare('SELECT * FROM messages WHERE id=?');
  const meetingLinks=db.prepare(`SELECT DISTINCT t.id FROM task_sources s JOIN tasks t ON t.id=s.task_id
    WHERE s.source_kind='hearing' AND (s.source_id=? OR (s.source_id=? AND NOT EXISTS(SELECT 1 FROM meetings WHERE id=s.source_id)))`);
  const messageLinks=db.prepare(`SELECT DISTINCT t.id,s.receipt_json FROM task_sources s JOIN tasks t ON t.id=s.task_id
    WHERE s.source_kind=? AND s.source_scope=? AND s.source_id=? ORDER BY t.id,s.receipt_json`);
  // Classify from persisted receipts and live task state. Page previews do not read full message bodies.
  const sourceJoin=`s.source_scope=m.source_scope AND s.source_id=m.source_id
      AND s.source_kind=CASE WHEN m.channel IN ('weixin','dingtalk','feishu') THEN m.channel ELSE 'legacy' END`;
  const messageView=`WITH relevant AS (
    SELECT id,channel,source_scope,source_id,state,received_at FROM messages WHERE deleted_at IS NULL AND channel NOT IN ('hearing','harness','mcp')
      AND ($channel='' OR channel=$channel) AND ($q='' OR instr(lower(coalesce(body,'')),lower($q))>0)
      AND ($id='' OR id=$id) AND ($month='' OR ${messageMonthSql}=$month)
  ), links AS (
    SELECT m.id,count(t.id) AS linked,
      coalesce(sum(CASE WHEN t.deleted_at IS NULL AND t.status IN ('todo','doing','waiting') THEN 1 ELSE 0 END),0) AS active,
      coalesce(max(CASE WHEN json_extract(s.receipt_json,'$.archiveReason') IN ('task-completed','task-deleted') THEN 1 ELSE 0 END),0) AS automatic
    FROM relevant m LEFT JOIN task_sources s ON ${sourceJoin}
    LEFT JOIN tasks t ON t.id=s.task_id GROUP BY m.id
  ), classified AS (
    SELECT m.*,CASE
      WHEN m.state IN ('archived_review','archived_task') OR (m.state='archived' AND l.automatic=0) THEN 'archived'
      WHEN l.linked>0 THEN CASE WHEN l.active>0 THEN 'task' ELSE 'archived' END
      WHEN m.source_scope='legacy-v1.2.3' AND (m.state='ready'
        OR EXISTS(SELECT 1 FROM task_numbers WHERE task_id='im-'||m.id)
        OR EXISTS(SELECT 1 FROM audit_logs a,json_each(a.detail_json,'$.imImportReceipts') j WHERE a.id='migration:browser-extras' AND j.value IN (m.id,'im-'||m.id))
        OR EXISTS(SELECT 1 FROM audit_logs a,json_each(a.detail_json,'$.imDeletedTaskIds') j WHERE a.id='migration:browser-extras' AND j.value IN (m.id,'im-'||m.id))) THEN 'reconcile'
      WHEN m.state IN ('review','ready','pending') THEN 'pending'
      ELSE 'reconcile' END AS group_name
    FROM relevant m JOIN links l ON l.id=m.id
  ) `;
  // Match the unfiltered inbox order. Rank before joining so multi-task
  // messages occupy one slot. Never put message bodies in the workspace snapshot.
  const origins=db.prepare(messageView+`, ranked AS (
    SELECT id,channel,source_scope,source_id,group_name,
      row_number() OVER (PARTITION BY group_name ORDER BY received_at DESC,id) AS position
    FROM classified WHERE group_name IN ('task','archived')
  ) SELECT DISTINCT s.task_id AS taskId,m.id AS messageId,m.channel,m.group_name AS inboxGroup,
      1+CAST((m.position-1)/$size AS INTEGER) AS page
    FROM ranked m JOIN task_sources s ON ${sourceJoin}
    JOIN tasks t ON t.id=s.task_id WHERE t.deleted_at IS NULL ORDER BY s.task_id,m.id`);
  function messageOrigins(){
    return origins.all({channel:'',q:'',id:'',month:'',size:pageSize});
  }
  function linkedMeeting(row) {
    return meetingLinks.all(row.id,row.source_key).map(link=>tasks.get(link.id));
  }
  function linkedMessage(row) {
    const unique=new Map();
    for(const link of messageLinks.all(sourceKind(row.channel),row.source_scope,row.source_id)) {
      const reason=JSON.parse(link.receipt_json??'{}')?.archiveReason;
      if(!unique.has(link.id)||['task-completed','task-deleted'].includes(reason)) unique.set(link.id,{task:tasks.get(link.id),reason});
    }
    return [...unique.values()];
  }
  const taskShape=task=>({id:task.id,number:task.number,title:task.title,status:task.status,
    projectId:task.projectId,listId:task.listId,dueDate:task.dueDate,dueTime:task.dueTime,deletedAt:task.deletedAt});

  function listMeetings({q='',month='',page=1,focus=''}={}) {
    q=queryText(q);
    page=pageOf(page);
    if(month!==''&&month!=='unknown'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400,'月份无效');
    const predicate="deleted_at IS NULL AND (instr(lower(title),lower(?))>0 OR instr(lower(coalesce(summary,'')),lower(?))>0 OR ?='')";
    const args=[q,q,q];
    const months=db.prepare(`SELECT ${monthSql} AS month,count(*) AS count FROM meetings WHERE ${predicate} GROUP BY month ORDER BY (month='unknown'),month DESC`).all(...args);
    const filtered=predicate+(month?` AND ${monthSql}=?`:'');
    if(month) args.push(month);
    const total=db.prepare('SELECT count(*) AS total FROM meetings WHERE '+filtered).get(...args).total;
    if(validId(focus)){
      const match=db.prepare(`SELECT pos FROM (
        SELECT id,row_number() OVER (ORDER BY coalesce(julianday(recorded_at),0) DESC,id) AS pos
        FROM meetings WHERE ${filtered}) WHERE id=?`).get(...args,focus);
      if(match)page=Math.ceil(match.pos/pageSize);
    }
    const pagination=pageResult(page,total);
    const rows=db.prepare(`SELECT id,source_key,title,recorded_at,substr(summary,1,160) AS excerpt FROM meetings WHERE ${filtered}
      ORDER BY coalesce(julianday(recorded_at),0) DESC,id LIMIT ? OFFSET ?`).all(...args,pageSize,pagination.offset);
    return {...pagination,months,items:rows.map(row=>{
      const linked=linkedMeeting(row).filter(task=>task.deletedAt===null);
      return {id:row.id,title:row.title,recordedAt:row.recorded_at,excerpt:row.excerpt,taskIds:linked.map(task=>task.id),
        pending:linked.filter(task=>openStatuses.has(task.status)).length,completed:linked.filter(task=>task.status==='done').length};
    })};
  }
  function getMeeting(id) {
    if(!validId(id)) fail(400,'会议编号无效');
    const row=meetingById.get(id);
    if(!row||row.deleted_at!==null) fail(404,'会议纪要不存在');
    return {id:row.id,title:row.title,recordedAt:row.recorded_at,summary:row.summary??'',
      sourceUrl:safeUrl(row.source_url),revision:sha([row.title,row.summary,row.source_url]),tasks:linkedMeeting(row).map(taskShape)};
  }
  function updateMeeting({id,title,summary,sourceUrl,expectedRevision}={}) {
    const sourceOnly=title===undefined&&summary===undefined&&sourceUrl!==undefined;
    const source=safeUrl(sourceUrl);
    if(sourceUrl!==undefined&&!source) fail(400,'请输入有效的 HTTP 或 HTTPS 原文链接');
    if(!sourceOnly&&(typeof title!=='string'||!title.trim()||title.length>240||typeof summary!=='string'||summary.length>80000||!summary.trim())) fail(400,'请填写纪要标题与正文');
    return inTransaction(db,()=>{
      const current=getMeeting(id);
      if(current.revision!==expectedRevision) fail(409,'纪要已更新，请刷新后再核对');
      if(source&&source!==current.sourceUrl&&db.prepare('SELECT source_url FROM meetings WHERE id<>? AND source_url IS NOT NULL').all(id)
        .some(row=>sourceIdentity(row.source_url)===source)) fail(409,'该原文链接已关联另一条纪要，请核对后再保存');
      if(sourceOnly) db.prepare('UPDATE meetings SET source_url=? WHERE id=?').run(source,id);
      else db.prepare('UPDATE meetings SET title=?,summary=?,source_url=coalesce(?,source_url) WHERE id=?').run(title.trim(),summary.trim(),source,id);
      return getMeeting(id);
    });
  }
  function deleteMeeting({id,expectedRevision}={}) {
    return inTransaction(db,()=>{
      const current=getMeeting(id);
      if(current.revision!==expectedRevision) fail(409,'纪要已更新，请刷新后再删除');
      const identity=sourceIdentity(meetingById.get(id).source_url);
      const remove=db.prepare('UPDATE meetings SET deleted_at=? WHERE id=? AND deleted_at IS NULL');
      for(const row of db.prepare('SELECT id,source_url FROM meetings WHERE deleted_at IS NULL').all()) {
        if(row.id===id||identity&&sourceIdentity(row.source_url)===identity) remove.run(clock(),row.id);
      }
      return {id,deleted:true};
    });
  }
  function createMeetingTask({id,draft}={}) {
    return inTransaction(db,()=>{
      const meeting=getMeeting(id);
      if(typeof draft?.title!=='string'||!draft.title.trim()) fail(400,'请输入任务名称');
      const prior=meeting.tasks.find(task=>normalizeTitle(task.title)===normalizeTitle(draft.title));
      if(prior) fail(409,prior.deletedAt!==null?'同名会议任务已删除':'已有同名会议任务 #'+prior.number);
      const assignment=catalog.matchAssignment({kind:'hearing',title:draft.title,notes:draft.notes??'',projectName:meeting.title,
        projectId:draft.projectId,listId:draft.listId});
      return tasks.create({title:draft.title,notes:draft.notes??'',...assignment,dueDate:draft.dueDate,dueTime:draft.dueTime,
        startDate:draft.startDate,startTime:draft.startTime,priority:draft.priority,status:draft.status,completedDate:draft.completedDate,
        milestone:draft.milestone,tags:draft.tags,steps:draft.steps,repeat:draft.repeat,reminders:draft.reminders,manualProjectChoice:draft.manualProjectChoice,actor:'web',source:{kind:'hearing',scope:'preview-web',id,itemKey:'manual:'+sha(normalizeTitle(draft.title))}});
    });
  }

  function visibleMessage(id) {
    if(!validId(id)) fail(400,'消息编号无效');
    const row=messageById.get(id);
    if(!row||row.deleted_at!==null||['hearing','harness','mcp'].includes(row.channel)) fail(404,'消息不存在');
    return row;
  }
  function listMessages({q='',channel='',group='pending',page=1,month=''}={}) {
    q=queryText(q);
    if(!['pending','task','archived','reconcile'].includes(group)||typeof channel!=='string'||channel.length>40) fail(400,'筛选条件无效');
    page=pageOf(page);
    if(month!==''&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400,'月份无效');
    const params={channel,q,id:'',month};
    const months=db.prepare(messageView+'SELECT DISTINCT '+messageMonthSql+' AS month FROM classified WHERE group_name=$group ORDER BY month DESC')
      .all({...params,month:'',group}).map(row=>row.month).filter(Boolean);
    const counts={pending:0,task:0,archived:0,reconcile:0};
    for(const count of db.prepare(messageView+'SELECT group_name,count(*) AS count FROM classified GROUP BY group_name').all(params)) {
      counts[count.group_name]=count.count;
    }
    const pagination=pageResult(page,counts[group]);
    const rows=db.prepare(messageView+`SELECT id,channel,source_scope,source_id,received_at,(SELECT substr(body,1,160) FROM messages WHERE id=classified.id) AS excerpt
      FROM classified WHERE group_name=$group ORDER BY received_at DESC,id LIMIT $limit OFFSET $offset`).all({
        ...params,group,limit:pageSize,offset:pagination.offset});
    const items=rows.map(row=>({id:row.id,channel:row.channel,receivedAt:row.received_at,excerpt:row.excerpt,
      group,tasks:linkedMessage(row).map(link=>taskShape(link.task))}));
    const channels=db.prepare("SELECT DISTINCT channel FROM messages WHERE deleted_at IS NULL AND channel NOT IN ('hearing','harness','mcp') ORDER BY channel").all().map(row=>row.channel);
    return {...pagination,counts,channels,months,items};
  }
  function getMessage(id) {
    const row=visibleMessage(id), links=linkedMessage(row);
    const group=db.prepare(messageView+'SELECT group_name FROM classified').get({channel:'',q:'',id,month:''}).group_name;
    const restorable=row.state==='archived_review'||
      (row.state==='archived_task'||row.state==='archived')&&links.some(link=>link.task.deletedAt===null&&openStatuses.has(link.task.status))&&
        !links.some(link=>['task-completed','task-deleted'].includes(link.reason));
    const reason=group==='pending'?db.prepare(`SELECT j.last_error_code code FROM audit_logs a
      JOIN automation_jobs j ON a.id='im-assist-source:'||j.id
      WHERE a.operation='im_assist_source' AND a.entity_id=? ORDER BY a.occurred_at DESC LIMIT 1`).get(id)?.code:null;
    const reviewReason=reason==='EVIDENCE_INSUFFICIENT'?'模型判断缺少明确的原文依据，请核对后建任务。':
      reason==='MODEL_UNAVAILABLE'?'模型未能完成判断，请手动核对。':'未能唯一确认事项或对应任务，请核对原文。';
    return {...(group==='pending'?{reviewReason}:{}),id:row.id,channel:row.channel,receivedAt:row.received_at,body:row.body??'',group,
      revision:sha([row.state,row.body,links.map(link=>[link.task.id,link.task.revision])]),
      canArchive:['pending','task'].includes(group),canRestore:restorable,
      tasks:links.map(link=>taskShape(link.task))};
  }
  function requireMessage(id,expectedRevision) {
    const current=getMessage(id);
    if(current.revision!==expectedRevision) fail(409,'消息状态已更新，请刷新后再试');
    return current;
  }
  function convertMessage({id,draft,expectedRevision}={}) {
    return inTransaction(db,()=>{
      const current=requireMessage(id,expectedRevision);
      if(current.group!=='pending') fail(409,'此消息已有处理记录，请核对关联任务');
      if(typeof draft?.title!=='string'||!draft.title.trim()) fail(400,'请输入任务名称');
      const row=visibleMessage(id),kind=sourceKind(row.channel);
      const assignment=catalog.matchAssignment({kind,title:draft.title,notes:draft.notes??row.body??'',
        projectId:draft.projectId,listId:draft.listId});
      const task=tasks.create({title:draft.title,notes:draft.notes??row.body??'',...assignment,
        startDate:draft.startDate,startTime:draft.startTime,dueDate:draft.dueDate,dueTime:draft.dueTime,
        priority:draft.priority,milestone:draft.milestone,tags:draft.tags,steps:draft.steps,repeat:draft.repeat,manualProjectChoice:draft.projectId===null,
        reminders:draft.reminders??(draft.remindAt===undefined||draft.remindAt===''?undefined:[{id:'im',kind:'at',at:draft.remindAt}]),actor:'web',
        source:{kind,scope:row.source_scope,id:row.source_id,itemKey:'original'}});
      db.prepare("UPDATE messages SET state='imported' WHERE id=?").run(id);
      return task;
    });
  }
  function archiveMessage({id,expectedRevision,restore=false}={}) {
    return inTransaction(db,()=>{
      const current=requireMessage(id,expectedRevision);
      if(restore?!current.canRestore:!current.canArchive) fail(409,'消息当前状态不支持此操作');
      const next=restore?(current.tasks.length?'imported':'review'):(current.group==='task'?'archived_task':'archived_review');
      db.prepare('UPDATE messages SET state=? WHERE id=?').run(next,id);
      return getMessage(id);
    });
  }

  function deleteArchivedMessage({id,expectedRevision,confirmed=false}={}) {
    if(confirmed!==true) fail(400,'请确认永久删除归档消息');
    return inTransaction(db,()=>{
      const current=requireMessage(id,expectedRevision);
      if(current.group!=='archived') fail(409,'仅可永久删除已归档消息');
      // Keep the original unique source tuple so old deliveries cannot create another record or task.
      db.prepare("UPDATE messages SET body=NULL,state='deleted',deleted_at=? WHERE id=?").run(clock(),id);
      return {id,deleted:true};
    });
  }

  return {messageOrigins,listMeetings,getMeeting,updateMeeting,deleteMeeting,createMeetingTask,listMessages,getMessage,convertMessage,archiveMessage,deleteArchivedMessage};
}

import {createHash} from 'node:crypto';
import {validMoment} from './task-schedule.mjs';
import {createTaskService,hearingTaskTitle} from './task-service.mjs';
import {createCatalogService} from './catalog-service.mjs';
import {inTransaction} from './sqlite.mjs';
import {createJobService} from './job-service.mjs';
import {parseWechatTaskCommand} from '../im-intake.mjs';
import {legacyWechatReceiptKey,legacyWechatReceiptOperation} from './legacy-wechat-commands.mjs';

const known = new Set(['weixin','dingtalk','feishu','hearing','harness','mcp']);
const inputError=(status,message)=>Object.assign(new Error(message),{status});
const hash = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const legacyScope='legacy-v1.2.3';
const text=(s,max)=>typeof s==='string'&&s.trim().length>=1&&s.length<=max;
const sourceUrlIdentity=value=>typeof value==='string'&&URL.canParse(value)?new URL(value).href:'';
const cleanTitle=s=>String(s??'').normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
const statusName={todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成',closed:'已关闭'};
const taskLine=task=>'#'+task.number+'｜'+task.title+'｜'+statusName[task.status]+'｜'+(task.dueDate?[task.dueDate,task.dueTime].filter(Boolean).join(' '):'未设截止');

// Keep parity with the classic WeChat rule: future plans are not evidence of execution.
function wechatProgressShowsWork(value) {
  if(typeof value!=="string") return false;
  const actual=/已(?:经)?\s*(?:开始|启动|跟进|推进|联系|沟通|对接|约|发|提交|同步|确认|核对|验证|测试|完成|处理|排查|收到|回复|安排|整理|更新)|(?:开始|启动|跟进|联系|沟通|对接|确认|核对|验证|测试|发给|发出|提交|回复|处理|讨论|查看|看到|交流)(?:过|完|了)|(?:看到|收到|拿到)(?:了)?(?:对方|客户|前端|研发|产品|通知|回复|反馈|结果|排期|要到)|(?:客户|对方|产品|研发|前端)(?:已)?(?:反馈|回复|确认|给出|告知)/u;
  const planned=/计划|打算|准备|预计|拟于|尚未|还没|没有|未开始|未跟进|未沟通|未发送|未确认|待开始|后再|之后再|再跟进|将(?:要|于|跟进|沟通|联系|提交|发)|如果|假如|确认是否|是否已|[？?]/u;
  return value.split(/[，,。；;\n]/u).some(clause=>actual.test(clause)&&!planned.test(clause));
}

export function createWorkspaceAdapters(db, options={}) {
  const tasks=createTaskService(db,options);
  const catalog=createCatalogService(db,options);
  const stamp=()=> (options.clock??Date.now)();
  const jobs=createJobService(db,options);
  const findMessage=db.prepare('SELECT * FROM messages WHERE channel=? AND source_scope=? AND source_id=?');
  const message=db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)');
  const changeMessage=db.prepare('UPDATE messages SET state=? WHERE id=?');
  const legacyDelete=db.prepare("SELECT 1 FROM messages WHERE source_scope=? AND source_id=? AND deleted_at IS NOT NULL");
  const meeting=db.prepare('SELECT id,source_key,deleted_at,source_url FROM meetings WHERE id=? OR source_key=? ORDER BY id=? DESC LIMIT 1');
  const meetingById=db.prepare('SELECT id,source_key,deleted_at,source_url FROM meetings WHERE id=?');
  const meetingByKey=db.prepare('SELECT id,source_key,deleted_at,source_url FROM meetings WHERE source_key=?');
  const meetingTasks=db.prepare(`SELECT DISTINCT t.id,t.title,t.deleted_at FROM task_sources s JOIN tasks t ON t.id=s.task_id
    WHERE s.source_kind='hearing' AND (s.source_id=? OR (s.source_id=? AND NOT EXISTS(SELECT 1 FROM meetings WHERE id=s.source_id)))`);
  const messageTasks=db.prepare(`SELECT DISTINCT t.id,t.title,t.deleted_at FROM task_sources s JOIN tasks t ON t.id=s.task_id
    WHERE s.source_kind=? AND s.source_scope=? AND s.source_id=?`);
  const browserExtras=db.prepare("SELECT detail_json FROM audit_logs WHERE id='migration:browser-extras'");
  const commandReceipt=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='weixin_command'");
  const writeReceipt=db.prepare("INSERT INTO audit_logs VALUES(?,'weixin_command','message',?,?,?)");
  const migratedWechatReceipt=db.prepare('SELECT 1 FROM audit_logs WHERE id=? AND operation=?');
  const historicalWechatCommand=id=>{
    const key=legacyWechatReceiptKey(id);
    return key&&migratedWechatReceipt.get(key,legacyWechatReceiptOperation);
  };

  // Trusted channel adapters call this only after provider validation. It does not receive tokens.
  function acceptDraft(input) {
    const {kind,scope,id,itemKey='original',body,draft:rawDraft,confirmed,recordId,idempotencyKey}=input??{};
    const draft=kind==='hearing'&&rawDraft?{...rawDraft,title:hearingTaskTitle(rawDraft.title)}:rawDraft;
    if(!known.has(kind)||![scope,id,itemKey].every(v=>text(v,240))||
      body!==undefined&&typeof body!=='string'||String(body??'').length>4000) throw inputError(400,'来源无效');
    if(['hearing','harness','mcp'].includes(kind)&&confirmed!==true) throw inputError(403,'这条来源须明确确认');
    return inTransaction(db,()=>{
      if(kind==='weixin'&&historicalWechatCommand(id)) return {state:'quarantined'};
      const meetingRef=recordId||id;
      const record=kind==='hearing'?meeting.get(meetingRef,meetingRef,meetingRef):null;
      if(record?.deleted_at!=null) return {state:'deleted'};
      if(kind==='hearing'&&recordId&&!record) return {state:'reconcile'};
      const sourceId=record?.id??id;
      const ref={kind,scope,id:sourceId,itemKey};
      const existing=findMessage.get(kind,scope,id);
      const legacy=findMessage.get(kind,legacyScope,id);
      if(legacyDelete.get(legacyScope,id)||existing?.deleted_at!=null||legacy?.deleted_at!=null) return {state:'deleted'};
      const migrated=catalog.findSource({...ref,scope:legacyScope})||
        (kind==='hearing'&&idempotencyKey?catalog.findSource({...ref,scope:legacyScope,itemKey:idempotencyKey}):null);
      const stored=catalog.findSource(ref)??migrated;
      if(stored) return stored.deletedAt!==null?{state:'deleted'}:{state:'duplicate',task:tasks.get(stored.taskId)};
      // Explicitly confirmed tasks from the same meeting retain their identity when a receiver changes its replay key.
      if(record&&draft?.title) {
        const prior=meetingTasks.all(record.id,record.source_key).find(row=>cleanTitle(hearingTaskTitle(row.title))===cleanTitle(draft.title));
        if(prior) return prior.deleted_at!==null?{state:'deleted'}:{state:'duplicate',task:tasks.get(prior.id)};
      }
      for(const row of [existing,legacy]) {
        if(!row) continue;
        if(row.state.startsWith('archived')) return {state:'archived'};
        if(kind!=='hearing') {
          const linked=messageTasks.all(kind,row.source_scope,id);
          const sameTask=draft?.title&&linked.find(task=>cleanTitle(task.title)===cleanTitle(draft.title));
          if(sameTask) return sameTask.deleted_at!==null?{state:'deleted'}:{state:'duplicate',task:tasks.get(sameTask.id)};
          // Distinct items in a compound message are valid; a missing imported source is not.
          if(row.state==='imported'&&!linked.length) return {state:'reconcile'};
        }
        if(row.source_scope===legacyScope&&kind!=='hearing') {
          const extras=JSON.parse(browserExtras.get()?.detail_json??'{}');
          const priorReceipt=[row.id,'im-'+row.id].some(key=>extras.imImportReceipts?.includes(key)||extras.imDeletedTaskIds?.includes(key));
          if(priorReceipt||row.state==='ready'||db.prepare('SELECT 1 FROM task_numbers WHERE task_id=?').get('im-'+row.id)) return {state:'reconcile'};
          ref.scope=row.source_scope;
        }
      }
      const current=existing??legacy;
      const key=current?.id??hash([kind,scope,id]);
      if(!current) message.run(key,kind,scope,id,stamp(),body??null,draft?'ready':'review');
      if(!draft?.title) return {state:'review'};
      const {projectId,listId}=catalog.matchAssignment({kind,title:draft.title,notes:draft.notes??body??'',
        projectName:draft.projectName??'',listName:draft.listName??'',
        ...(Object.hasOwn(draft,'projectId')?{projectId:draft.projectId}:{}),
        ...(Object.hasOwn(draft,'listId')?{listId:draft.listId}:{})});
      if(input.linkExisting&&['weixin','dingtalk'].includes(kind)){
        const date=draft.date||draft.dueDate||null;
        const prior=db.prepare(`SELECT id,project_id,list_id,due_date,due_time,revision FROM tasks
          WHERE deleted_at IS NULL AND status IN ('todo','doing','waiting') AND title=?`).all(draft.title.trim())
          .filter(t=>(!projectId||t.project_id===projectId)&&(!listId||t.list_id===listId)
            &&(!date||!t.due_date||t.due_date===date||draft.completedDate||draft.progressDate)
            &&(!draft.time||t.due_time===draft.time));
        if(prior.length>1)throw Object.assign(inputError(409,'同名任务不唯一'),{ambiguous:true});
        if(prior.length){
          const previous=prior[0];
          db.prepare('INSERT INTO task_sources(source_kind,source_scope,source_id,item_key,task_id) VALUES(?,?,?,?,?)')
            .run(kind,scope,id,itemKey,previous.id);
          const options={actor:kind,expectedRevision:previous.revision};
          let task=tasks.get(previous.id);
          if(draft.completedDate||draft.progressDate){
            task=tasks.recordProgress(previous.id,draft.progressText??draft.title,
              {...options,occurredOn:draft.progressDate??draft.completedDate,advance:false});
          }else if(date&&!previous.due_date){
            task=tasks.update(previous.id,{dueDate:date},options);
          }
          changeMessage.run('imported',key);
          return {state:'linked',task};
        }
        if(draft.progressDate)throw Object.assign(inputError(409,'进展缺少唯一对应任务'),{ambiguous:true});
      }
      const task=tasks.create({title:draft.title,notes:draft.notes??body??'',projectId,listId,
        ...(draft.completedDate?{completedDate:draft.completedDate,status:'done'}:{}),
        dueDate:draft.dueDate||draft.date||null,dueTime:draft.dueTime||draft.time||null,
        startDate:draft.startDate||null,startTime:draft.startTime||null,
        reminders:validMoment(draft.remindAt)?[{id:'intake',kind:'at',at:draft.remindAt}]:undefined,source:ref,actor:kind});
      changeMessage.run('imported',key);
      return {state:'created',task};
    });
  }
  function acceptMeetingRecord(input) {
    const {id,key,title,summary,recordedAt,sourceUrl,deletedAt}=input??{};
    if(![id,key].every(v=>text(v,240))||!text(title,240)||typeof summary!=='string'&&deletedAt==null||
      String(summary??'').length>80000) throw inputError(400,'听记记录无效');
    const identity=sourceUrlIdentity(sourceUrl);
    const date=typeof recordedAt==='string'&&Number.isFinite(Date.parse(recordedAt))?recordedAt:null;
    const removed=deletedAt==null?null:typeof deletedAt==='number'&&Number.isSafeInteger(deletedAt)&&deletedAt>=0?deletedAt:Date.parse(deletedAt);
    if(removed!==null&&!Number.isFinite(removed)) throw inputError(400,'听记删除时间无效');
    return inTransaction(db,()=>{
      const byId=meetingById.get(id),byKey=meetingByKey.get(key);
      if(byId&&byKey&&byId.id!==byKey.id||byId&&byId.source_key!==key&&(!identity||sourceUrlIdentity(byId.source_url)!==identity)) return {state:'reconcile'};
      // Canonical source URLs identify the old record even if the receiver gives it a different key.
      const sameSource=identity?db.prepare('SELECT id,source_key,deleted_at,source_url FROM meetings WHERE source_url IS NOT NULL').all().filter(row=>sourceUrlIdentity(row.source_url)===identity):[];
      const prior=byId??byKey??sameSource.find(row=>row.deleted_at!==null)??sameSource[0];
      if(prior) {
        if(removed!==null||prior.deleted_at!==null||sameSource.some(row=>row.deleted_at!==null)) {
          const stamp=removed??prior.deleted_at??sameSource.find(row=>row.deleted_at!==null)?.deleted_at;
          for(const row of [prior,...sameSource]) db.prepare('UPDATE meetings SET deleted_at=coalesce(deleted_at,?) WHERE id=?').run(stamp,row.id);
          return {state:'deleted',recordId:prior.id};
        }
        return {state:'duplicate',recordId:prior.id};
      }
      db.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary,source_url,deleted_at) VALUES(?,?,?,?,?,?,?)')
        .run(id,key,title,date,removed===null?summary:null,identity||null,removed);
      return {state:removed===null?'created':'deleted',recordId:id};
    });
  }

  function acceptLegacyState(state,{scope='preview-receiver'}={}) {
    const out=[];
    const gone=new Set((state.imDeleted??[]).map(row=>row.key));
    const records=new Map();
    for(const row of state.hearingRecords??[]) {
      try {records.set(row.id,acceptMeetingRecord(row));}
      catch(error) {
        if(error.status!==400) throw error;
        records.set(row?.id,{state:'reconcile'});
      }
    }
    for(const row of state.imIntake??[]) {
      if(gone.has(row.key)||!['weixin','dingtalk','feishu'].includes(row.source)) continue;
      if(row.status!=='ready'&&row.status!=='review') continue;
      out.push(acceptDraft({kind:row.source,scope,id:row.key,body:row.text,
        draft:row.status==='ready'?row.draft:undefined}));
    }
    for(const row of state.hearing??[]) {
      const record=records.get(row.recordId);
      if(row.status!=='pending'||record&&['deleted','reconcile'].includes(record.state)) continue;
      const recordId=record?.recordId??row.recordId;
      out.push(acceptDraft({kind:'hearing',scope,id:recordId||row.id,itemKey:row.key,idempotencyKey:row.key,
        recordId,confirmed:true,draft:row}));
    }
    return out;
  }

  // Source ID is supplied by the verified receiver, never by a chatbot's text.
  function applyWechatCommand({scope,id,body,receivedAt}={}) {
    if(!text(scope,240)||!text(id,240)||!text(body,4000)) throw inputError(400,'微信指令来源无效');
    return inTransaction(db,()=>{
      if(historicalWechatCommand(id)) return {state:'quarantined',duplicate:true,suppressDelivery:true};
      const parsed=parseWechatTaskCommand(body.trim());
      if(!parsed) return null;
      const signature=hash(['weixin-command',scope,id]);
      const old=commandReceipt.get(signature);
      if(old) return {...JSON.parse(old.detail_json),duplicate:true};
      const save=result=>{
        writeReceipt.run(signature,id,stamp(),JSON.stringify(result));
        return result;
      };
      if(parsed.error) return save({state:'rejected',text:parsed.error});
      if(parsed.action==='query-all') {
        const all=tasks.list({}).filter(task=>task.status!=='done');
        if(!all.length&&parsed.page===1) return save({state:'listed',text:'暂无未完成任务'});
        const per=8,total=Math.max(1,Math.ceil(all.length/per)),page=parsed.page;
        if(page>total) return save({state:'rejected',text:'当前只有 '+total+' 页'});
        return save({state:'listed',text:['未完成任务 '+all.length+' 项 · 第 '+page+'/'+total+' 页',
          ...all.slice((page-1)*per,page*per).map(t=>taskLine({...t,title:t.title.slice(0,110)}))].join('\n')});
      }
      let task=tasks.getByNumber(parsed.number);
      if(!task||task.deletedAt!==null) return save({state:'missing',text:'未找到当前任务 #'+parsed.number});
      if(parsed.copiedTitle&&cleanTitle(parsed.copiedTitle)!==cleanTitle(task.title)) return save({state:'rejected',text:'编号与任务名称不一致，未修改。'});
      if(parsed.action==='query') return save({state:'queried',text:taskLine(task)});
      if(task.status==='closed'&&parsed.action!=='finish') return save({state:'rejected',text:'任务 #'+task.number+' 已关闭，未修改。'});
      const occurrence=typeof receivedAt==='string'&&Number.isFinite(Date.parse(receivedAt))?
        new Date(Date.parse(receivedAt)+28800000).toISOString().slice(0,10):undefined;
      const opts=()=>({expectedRevision:task.revision,actor:'weixin',occurredOn:occurrence});
      if(parsed.action==='finish'||parsed.stage==='done') {
        task=tasks.transition(task.id,'complete',{...opts(),result:parsed.finishNote??parsed.progress});
        return save({state:'finished',text:'已完成 '+taskLine(task)});
      }
      if(parsed.action==='close') {
        if(task.status==='done') return save({state:'rejected',text:'任务已完成，不重复关闭。'});
        task=tasks.transition(task.id,'close',{...opts(),result:parsed.closeNote});
        return save({state:'closed',text:'已关闭 '+taskLine(task)});
      }
      if(task.status==='done') return save({state:'rejected',text:'任务已完成，未修改。'});
      if(parsed.notes||parsed.stage) task=tasks.update(task.id,{...(parsed.notes?{notes:parsed.notes}:{}),...(parsed.stage?{status:parsed.stage}:{})},opts());
      if(parsed.progress) {
        task=tasks.recordProgress(task.id,parsed.progress,{...opts(),advance:!parsed.stage&&wechatProgressShowsWork(parsed.progress)});
      }
      return save({state:'updated',text:'已更新 '+taskLine(task)});
    });
  }
  // Transport is explicitly injected by the bound provider, never by the browser or message body.
  async function deliverWechatReceipt(event,{send}={}) {
    if(typeof send!=='function') throw inputError(400,'需要已绑定的发送器');
    const result=applyWechatCommand(event);
    if(!result) return null;
    if(result.suppressDelivery) return {result,delivery:'suppressed'};
    const row=jobs.queueNotification({channel:'weixin',bindingRef:event.scope,scheduleKey:'command:'+hash(event.id)});
    if(row.blocked) return {result,delivery:'suppressed'};
    if(result.duplicate&&row.attempt>0)return {result,delivery:row.state};
    const lease=jobs.reserveNotification(row.id);
    if(!lease) return {result,delivery:jobs.getNotification(row.id).state};
    let outcome='unknown',code=null;
    try {
      const response=await send({id:row.id+'-'+lease.attempt,text:('【牛马罗盘】'+result.text).slice(0,2000)});
      if(response?.status==='accepted') outcome='sent';
      else if(response?.status==='rejected') {outcome='failed';code='PROVIDER_REJECTED';}
    } catch { /* An exception can occur after dispatch, so it must not trigger a second send. */ }
    jobs.settleNotification({id:row.id,attempt:lease.attempt,outcome,code});
    return {result,delivery:outcome};
  }
  return {acceptDraft,acceptMeetingRecord,acceptLegacyState,applyWechatCommand,deliverWechatReceipt};
}

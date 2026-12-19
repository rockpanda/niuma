import {createHash} from 'node:crypto';
import {createTaskService} from './task-service.mjs';
import {createCatalogService} from './catalog-service.mjs';
import {inTransaction} from './sqlite.mjs';
import {createJobService} from './job-service.mjs';
import {parseWechatTaskCommand} from '../im-intake.mjs';

const known = new Set(['weixin','dingtalk','feishu','hearing','harness','mcp']);
const inputError=(status,message)=>Object.assign(new Error(message),{status});
const hash = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const legacyScope='legacy-v1.2.3';
const text=(s,max)=>typeof s==='string'&&s.trim().length>=1&&s.length<=max;
const cleanTitle=s=>String(s??'').normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
const statusName={todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成',closed:'已关闭'};
const taskLine=task=>'#'+task.number+'｜'+task.title+'｜'+statusName[task.status]+'｜'+(task.dueDate?[task.dueDate,task.dueTime].filter(Boolean).join(' '):'未设截止');

export function createWorkspaceAdapters(db, options={}) {
  const tasks=createTaskService(db,options);
  const catalog=createCatalogService(db,options);
  const stamp=()=> (options.clock??Date.now)();
  const jobs=createJobService(db,options);
  const findMessage=db.prepare('SELECT * FROM messages WHERE channel=? AND source_scope=? AND source_id=?');
  const message=db.prepare('INSERT INTO messages(id,channel,source_scope,source_id,received_at,body,state) VALUES(?,?,?,?,?,?,?)');
  const changeMessage=db.prepare('UPDATE messages SET state=? WHERE id=?');
  const legacyDelete=db.prepare("SELECT 1 FROM messages WHERE source_scope=? AND source_id=? AND deleted_at IS NOT NULL");
  const meeting=db.prepare('SELECT deleted_at FROM meetings WHERE id=? OR source_key=?');
  const commandReceipt=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='weixin_command'");
  const writeReceipt=db.prepare("INSERT INTO audit_logs VALUES(?,'weixin_command','message',?,?,?)");

  // Trusted channel adapters call this only after provider validation. It does not receive tokens.
  function acceptDraft(input) {
    const {kind,scope,id,itemKey='original',body,draft,confirmed,recordId,idempotencyKey}=input??{};
    if(!known.has(kind)||![scope,id,itemKey].every(v=>text(v,240))||
      body!==undefined&&typeof body!=='string'||String(body??'').length>4000) throw inputError(400,'来源无效');
    if(['hearing','harness','mcp'].includes(kind)&&confirmed!==true) throw inputError(403,'这条来源须明确确认');
    return inTransaction(db,()=>{
      const ref={kind,scope,id,itemKey};
      const migrated=catalog.findSource({...ref,scope:legacyScope})||
        (kind==='hearing'&&idempotencyKey?catalog.findSource({...ref,scope:legacyScope,itemKey:idempotencyKey}):null);
      const stored=catalog.findSource(ref)??migrated;
      if(stored) return stored.deletedAt!==null?{state:'deleted'}:{state:'duplicate',task:tasks.get(stored.taskId)};
      if(kind==='hearing'&&recordId&&meeting.get(recordId,recordId)?.deleted_at!=null||
         legacyDelete.get(legacyScope,id)||findMessage.get(kind,scope,id)?.deleted_at!=null) return {state:'deleted'};
      const key=hash([kind,scope,id]);
      if(!findMessage.get(kind,scope,id)) message.run(key,kind,scope,id,stamp(),body??null,draft?'ready':'review');
      if(!draft?.title) return {state:'review'};
      const {projectId,listId}=catalog.matchAssignment({kind,title:draft.title,notes:draft.notes??body??'',
        projectName:draft.projectName??'',listName:draft.listName??'',
        ...(Object.hasOwn(draft,'projectId')?{projectId:draft.projectId}:{}),
        ...(Object.hasOwn(draft,'listId')?{listId:draft.listId}:{})});
      const task=tasks.create({title:draft.title,notes:draft.notes??body??'',projectId,listId,
        ...(draft.completedDate?{completedDate:draft.completedDate,status:'done'}:{}),
        dueDate:draft.dueDate||draft.date||null,dueTime:draft.dueTime||draft.time||null,
        startDate:draft.startDate||null,startTime:draft.startTime||null,source:ref,actor:kind});
      changeMessage.run('imported',key);
      return {state:'created',task};
    });
  }
  function acceptLegacyState(state,{scope='preview-receiver'}={}) {
    const out=[];
    const gone=new Set((state.imDeleted??[]).map(row=>row.key));
    const records=new Map((state.hearingRecords??[]).map(row=>[row.id,row]));
    for(const row of state.imIntake??[]) {
      if(gone.has(row.key)||!['weixin','dingtalk','feishu'].includes(row.source)) continue;
      if(row.status!=='ready'&&row.status!=='review') continue;
      out.push(acceptDraft({kind:row.source,scope,id:row.key,body:row.text,
        draft:row.status==='ready'?row.draft:undefined}));
    }
    for(const row of state.hearing??[]) {
      if(row.status!=='pending'||records.get(row.recordId)?.deletedAt) continue;
      out.push(acceptDraft({kind:'hearing',scope,id:row.recordId||row.id,itemKey:row.key,idempotencyKey:row.key,
        recordId:row.recordId,confirmed:true,draft:row}));
    }
    return out;
  }

  // Source ID is supplied by the verified receiver, never by a chatbot's text.
  function applyWechatCommand({scope,id,body,receivedAt}={}) {
    if(!text(scope,240)||!text(id,240)||!text(body,4000)) throw inputError(400,'微信指令来源无效');
    const parsed=parseWechatTaskCommand(body.trim());
    if(!parsed) return null;
    const signature=hash(['weixin-command',scope,id]);
    return inTransaction(db,()=>{
      const old=commandReceipt.get(signature);
      if(old) return {...JSON.parse(old.detail_json),duplicate:true};
      const save=result=>{
        writeReceipt.run(signature,id,stamp(),JSON.stringify(result));
        return result;
      };
      if(parsed.error) return save({state:'rejected',text:parsed.error});
      if(parsed.action==='query-all') {
        const all=tasks.list({}).sort((a,b)=>a.number-b.number);
        const per=8,total=Math.max(1,Math.ceil(all.length/per)),page=parsed.page;
        if(page>total) return save({state:'rejected',text:'当前只有 '+total+' 页'});
        return save({state:'listed',text:['当前任务 '+all.length+' 项 · 第 '+page+'/'+total+' 页',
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
        task=tasks.recordProgress(task.id,parsed.progress,opts());
        if(parsed.stage==='todo'&&task.status!=='todo') task=tasks.update(task.id,{status:'todo'},opts());
      }
      return save({state:'updated',text:'已更新 '+taskLine(task)});
    });
  }
  // Transport is explicitly injected by the bound provider, never by the browser or message body.
  async function deliverWechatReceipt(event,{send}={}) {
    if(typeof send!=='function') throw inputError(400,'需要已绑定的发送器');
    const result=applyWechatCommand(event);
    if(!result) return null;
    const row=jobs.queueNotification({channel:'weixin',bindingRef:event.scope,scheduleKey:'command:'+hash(event.id)});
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
  return {acceptDraft,acceptLegacyState,applyWechatCommand,deliverWechatReceipt};
}

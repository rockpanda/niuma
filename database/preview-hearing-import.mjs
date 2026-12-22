import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {hearingTaskTitle} from './task-service.mjs';
import {inTransaction} from './sqlite.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const digest=value=>hash(JSON.stringify(value));
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const required=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max;
const optional=(value,max)=>value===undefined||typeof value==='string'&&value.length<=max;
const key=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{8,120}$/.test(value);
const tokenPattern=/^preview_[A-Za-z0-9_-]{32,128}$/;
export const hearingImportRoutes=new Map([['/api/collab/hearing/records','record'],['/api/collab/hearing/tasks','task']]);

export function createPreviewHearingImport(db,{token,ownerKey,clock=Date.now,scoped=false,verifyLocalToken}={}) {
  const local=typeof verifyLocalToken==='function';
  if(token===undefined&&!local) return null;
  if(!local&&(typeof token!=='string'||!tokenPattern.test(token)||token===ownerKey)) throw Error('听记预览需要独立的 NIUMA_PREVIEW_HEARING_TOKEN（preview_ 前缀加 32–128 位随机字符）');
  const proof=local?null:Buffer.from(hash(token),'hex');
  const adapter=createWorkspaceAdapters(db,{clock});
  const getMeeting=db.prepare('SELECT id,deleted_at FROM meetings WHERE id=?');
  const getTask=db.prepare('SELECT id,status,deleted_at,updated_at FROM tasks WHERE id=?');
  const scope=local?'desktop-hearing-import-v1':'preview-hearing-import-v1';
  const receiptOperation=local?'desktop_hearing_import_v1':'preview_hearing_import_v1';
  const getReceipt=db.prepare('SELECT entity_id,detail_json FROM audit_logs WHERE id=? AND operation=?');
  const putReceipt=db.prepare('INSERT INTO audit_logs(id,operation,entity_type,entity_id,occurred_at,detail_json) VALUES(?,?,?,?,?,?)');
  const findEntityReceipt=db.prepare('SELECT detail_json FROM audit_logs WHERE operation=? AND entity_type=? AND entity_id=? LIMIT 1');
  const findRecordSource=db.prepare(`SELECT entity_id FROM audit_logs WHERE operation=? AND entity_type='meeting'
    AND json_extract(detail_json,'$.originalSource')=? LIMIT 1`);
  const guard=(req,port)=>{
    if([64034,64035,4177].includes(port)||req.headers.origin!==undefined||req.headers.cookie!==undefined||
      Object.keys(req.headers).some(name=>name.startsWith('sec-fetch-'))) fail(403,local?'仅允许本机服务接收听记':'仅允许独立预览中的服务端导入');
    if(local){
      const supplied=req.headers.authorization?.match(/^Bearer (hearing_[A-Za-z0-9_-]{43})$/u)?.[1];
      if(!verifyLocalToken(supplied))fail(401,'听记接收授权无效');
      return;
    }
    const supplied=req.headers.authorization?.match(/^Bearer (preview_[A-Za-z0-9_-]{32,128})$/)?.[1];
    if(!supplied||!timingSafeEqual(proof,Buffer.from(hash(supplied),'hex'))) fail(401,'听记预览导入授权无效');
  };
  function normalized(kind,b) {
    if(!key(b.idempotencyKey)||!required(kind==='task'?hearingTaskTitle(b.title):b.title,120)) fail(400,'无效的导入键或任务标题');
    if(kind==='record') {
      const {recordedAt,sourceUrl=''}=b;
      if(!required(b.summary,12000)||typeof recordedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(recordedAt)||
        !validDay(recordedAt.slice(0,10))||!Number.isFinite(Date.parse(recordedAt))||!optional(sourceUrl,2048)) fail(400,'无效的听记记录');
      let source='';
      if(sourceUrl.trim()) {
        const url=URL.parse(sourceUrl.trim());
        if(!url||!['http:','https:'].includes(url.protocol)||url.username||url.password) fail(400,'原始听记链接无效');
        source=url.href;
      }
      return {title:b.title.trim(),recordedAt:new Date(recordedAt).toISOString(),summary:b.summary.trim(),sourceUrl:source};
    }
    const dueDate=b.dueDate??'';
    if(b.confirmed!==true||!optional(b.recordId,36)||scoped&&!key(b.recordId)||!optional(b.assignee,80)||!optional(b.notes,1800)||
      !optional(b.sourceRef,240)||!optional(b.projectName,80)||!optional(b.listName,80)||dueDate!==''&&!validDay(dueDate)) fail(400,'仅接受已确认且内容有效的听记待办');
    return {title:b.title.trim(),recordId:b.recordId?.trim()??'',assignee:b.assignee?.trim()??'',notes:b.notes?.trim()??'',
      sourceRef:b.sourceRef?.trim()??'',projectName:b.projectName?.trim()??'',listName:b.listName?.trim()??'',dueDate};
  }
  function result(kind,id,httpStatus) {
    const row=(kind==='record'?getMeeting:getTask).get(id);
    if(!row||row.deleted_at!==null) fail(410,'来源或任务已删除，停止同步');
    if(kind==='record') return {httpStatus,body:{id}};
    const status=row.status==='done'?'completed':row.status==='closed'?'cancelled':'imported';
    return {httpStatus,body:{id,status,updated:new Date(row.updated_at).toISOString(),taskCreated:true}};
  }
  function write(kind,b) {
    const input=normalized(kind,b), payload=digest(input);
    const receiptId=(local?'desktop-hearing:':'preview-hearing:')+digest([kind,b.idempotencyKey]);
    return inTransaction(db,()=>{
      if(kind==='task'&&input.recordId) {
        const meeting=getMeeting.get(input.recordId);
        if(!meeting||scoped&&!findEntityReceipt.get(receiptOperation,'meeting',input.recordId)) fail(400,'听记记录不存在');
        if(meeting.deleted_at!==null) fail(410,'会议纪要已删除，停止同步');
      }
      const receipt=getReceipt.get(receiptId,receiptOperation);
      if(receipt) {
        if(JSON.parse(receipt.detail_json).payload!==payload) fail(409,'同一导入键已用于不同内容');
        return result(kind,receipt.entity_id,200);
      }
      let imported;
      const originalSource=kind==='record'&&input.sourceUrl?hash(input.sourceUrl):null;
      if(kind==='record') {
        // A user can replace the display link without losing the import identity.
        const prior=originalSource&&findRecordSource.get(receiptOperation,originalSource);
        imported=prior?{state:'duplicate',recordId:prior.entity_id}:adapter.acceptMeetingRecord({id:randomUUID(),key:b.idempotencyKey,...input});
      }
      else {
        const notes=[input.assignee&&'负责人：'+input.assignee,input.sourceRef&&'听记来源：'+input.sourceRef,input.notes].filter(Boolean).join('\n');
        imported=adapter.acceptDraft({kind:'hearing',scope,id:input.recordId||receiptId,recordId:input.recordId||undefined,
          itemKey:b.idempotencyKey,idempotencyKey:b.idempotencyKey,confirmed:true,draft:{title:input.title,notes,
            dueDate:input.dueDate,projectName:input.projectName,listName:input.listName}});
      }
      if(imported.state==='deleted') fail(410,'来源或任务已删除，停止同步');
      const id=kind==='record'?imported.recordId:imported.task?.id;
      if(!id||!['created','duplicate'].includes(imported.state)) fail(409,'来源需要对账，未创建记录');
      if(scoped&&imported.state==='duplicate'&&!findEntityReceipt.get(receiptOperation,kind==='record'?'meeting':'task',id)) fail(409,'来源需要对账，未接管已有记录');
      putReceipt.run(receiptId,receiptOperation,kind==='record'?'meeting':'task',id,clock(),JSON.stringify({payload,recordId:input.recordId||null,originalSource}));
      return result(kind,id,imported.state==='created'?201:200);
    });
  }
  function readTask(id) {
    if(!key(id)) fail(400,'请提供有效待办编号');
    const receipt=findEntityReceipt.get(receiptOperation,'task',id);
    if(!receipt) fail(404,'听记待办不存在');
    const recordId=JSON.parse(receipt.detail_json).recordId;
    if(recordId&&getMeeting.get(recordId)?.deleted_at!==null) fail(410,'会议纪要已删除，停止同步');
    return result('task',id,200);
  }
  return {guard,write,readTask};
}

import {createHash} from 'node:crypto';

/** Older message IDs hash the bot, user and provider identity, rather than the user's queue binding secret. */
export const legacyWechatCommandIdentity=id=>typeof id==='string'&&/^(?:weixin:)?[a-f0-9]{64}$/.test(id)
  ? id.replace(/^weixin:/,'') : null;
export const legacyWechatReceiptKey=id=>{
  const identity=legacyWechatCommandIdentity(id);
  return identity&&'migration:weixin-command:'+createHash('sha256').update(identity).digest('hex');
};
export const legacyWechatReceiptOperation='legacy_weixin_command';
const own=(obj,key)=>Object.hasOwn(obj,key);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validDate=value=>typeof value==='string'&&value.length<=40&&Number.isFinite(Date.parse(value));
const failures=new Set(['missing','invalid','already-closed','numbers-pending','title-mismatch']);
const actions=new Map([['update','applied'],['query','queried'],['query-all','listed'],['close','closed'],['finish','finished'],['delete-request',null],['delete-confirm',null]]);
const knownResults=new Set([...failures,...[...actions.values()].filter(Boolean)]);
const terminal=(task,result)=>{
  if(!task) return false;
  const status=task.status??(task.closedAt!=null&&task.closedAt!==''?'closed':task.done?'done':'todo');
  return result==='closed'?status==='closed':result==='finished'?status==='done':true;
};

export function planLegacyWechatCommands({queue,receipts,tasks=[],laterStatusEvidence=()=>false}={}) {
  const counts={applied:0,rejected:0,pending:0,orphan:0,superseded:0,conflict:0,unsupported:0};
  const rows=[];
  const collect=input=>{
    const index=new Map();
    if(input===undefined) return index;
    if(!Array.isArray(input)) {counts.unsupported++;return index;}
    for(const row of input) {
      const id=object(row)&&own(row,'id')&&typeof row.id==='string'&&/^weixin:[a-f0-9]{64}$/.test(row.id)?row.id:null;
      if(!id) {counts.unsupported++;continue;}
      const matches=index.get(id)??[];
      matches.push(row);
      index.set(id,matches);
    }
    return index;
  };
  const queueById=collect(queue), receiptsById=collect(receipts);
  const tasksById=new Map(tasks.filter(object).map(task=>[task.id,task]));
  const allowedAction=row=>own(row,'action')&&row.action!==undefined?row.action:'update';
  for(const id of new Set([...queueById.keys(),...receiptsById.keys()])) {
    const source=queueById.get(id)??[], browser=receiptsById.get(id)??[];
    const command=source[0], receipt=browser[0];
    const action=command&&allowedAction(command);
    let state;
    if(source.length>1||browser.length>1) state='conflict';
    else if(receipt&&!knownResults.has(receipt.result)||
      command&&(!actions.has(action)||!validDate(command.created)||
        command.result!==undefined&&command.result!==null&&!knownResults.has(command.result))) state='unsupported';
    else if(!command) state='orphan';
    else if(command.result&&receipt&&command.result!==receipt.result) state='conflict';
    else {
      const result=command.result??receipt?.result;
      if(!result) state='pending';
      else if(failures.has(result)) state='rejected';
      else if(actions.get(action)!==result||command.error) state='conflict';
      else if(action==='query-all') state='applied';
      else if(typeof command.taskId!=='string'||!tasksById.has(command.taskId)) state='orphan';
      else if(!terminal(tasksById.get(command.taskId),result)) {
        const task=tasksById.get(command.taskId);
        const next=result==='closed'&&task.status==='done'?'done':
          result==='finished'&&task.status==='closed'?'closed':null;
        // A later explicit transition explains the difference, not a replay or overwrite.
        state=next&&command.result===result&&receipt?.result===result&&
          laterStatusEvidence(task.id,Date.parse(command.created),next)?'superseded':'conflict';
      }
      else state='applied';
    }
    counts[state]++;
    const key=legacyWechatReceiptKey(id);
    // Store no command, account, browser receipt text, title, or task details.
    rows.push([key,legacyWechatReceiptOperation,'message',key,0,JSON.stringify({state})]);
  }
  return {rows,counts};
}

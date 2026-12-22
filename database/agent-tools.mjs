import {createHash} from 'node:crypto';
import {inTransaction} from './sqlite.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {str,int,day,enumOf,tool,taskFields,pick,paramsFor} from './tool-schema.mjs';

const number=int(Number.MAX_SAFE_INTEGER);
const page={offset:int(Number.MAX_SAFE_INTEGER,0),limit:int(50)};
const period={kind:enumOf('day','week'),date:day};
const writeFields={confirmed:{type:'boolean',const:true},idempotencyKey:{...str(116,8),pattern:'^[a-zA-Z0-9:_-]{8,116}$'}};
function write(description,fields,required){
  return tool(description,{...writeFields,...fields},['confirmed','idempotencyKey',...required],true);
}
const edit=(description,field)=>write(description,{number,expectedRevision:number,[field]:str(2000)},['number','expectedRevision',field]);
const definitions={
  list_tasks:tool('查询任务，number 为稳定编号，revision 用于并发检查。',{...page,number,q:str(120,0),from:day,until:day,status:enumOf('todo','doing','waiting','done','closed')}),
  list_catalog:tool('分页读取可用项目和清单。',page),
  get_report:tool('读取周期内保存的报告稿件。',period,['kind','date']),
  get_report_materials:tool('分页读取周期内的报告素材，不生成或发送报告。',{...period,...page},['kind','date']),
  create_task:write('经用户确认新建任务，重试请复用原幂等键。',{title:str(120),notes:str(1800,0),projectId:str(240),listId:str(240),dueDate:day,dueTime:{...str(5),pattern:'^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'}},['title']),
  record_progress:edit('记录任务进展，未开始任务进入进行中。','progress'),
  complete_task:edit('经确认完成任务，记录实际结果。','result'),
  close_task:edit('经确认关闭任务，记录原因，不计为完成。','result')
};
for(const name of ['complete_task','close_task'])definitions[name].annotations.destructiveHint=true;
const string={type:'string'},optionalText={type:['string','null']};
const entity=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const array=items=>({type:'array',items});
const version={type:'integer',const:1};
const status=enumOf('todo','doing','waiting','done','closed');
const paged=(row,extra={})=>entity({version,...extra,items:array(row),total:int(Number.MAX_SAFE_INTEGER,0),nextOffset:{type:['integer','null']}});
const outputs={
  list_tasks:paged(entity({id:string,number,title:string,notes:string,status,projectId:optionalText,listId:optionalText,
    dueDate:optionalText,dueTime:optionalText,completedDate:optionalText,revision:number,sources:array(string)})),
  list_catalog:paged({type:'object',properties:{id:string,name:string,kind:enumOf('project','list'),status:string},required:['id','name','kind']}),
  get_report:entity({version,report:{anyOf:[{type:'null'},entity({id:string,kind:string,periodStart:day,revision:number,body:string,editedAt:{type:['integer','null']}})]}}),
  get_report_materials:paged(entity({number,title:string,status,projectName:optionalText,occurredOn:day,
    completedInPeriod:{type:'boolean'},closedInPeriod:{type:'boolean'},
    activities:array(entity({kind:string,detail:optionalText,occurredOn:day}))}),
    {kind:enumOf('daily','weekly'),periodStart:day,periodEnd:day})
};
const writeReceipt=entity({version,id:string,number,revision:number,status,replayed:{type:'boolean'}});
for(const [name,spec] of Object.entries(definitions))spec.outputSchema=outputs[name]??writeReceipt;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const problem=code=>{throw Object.assign(Error(code),{agentCode:code});};
function response(value,isError=false){
  const structuredContent={version:1,...value};
  return {isError,content:[{type:'text',text:JSON.stringify(structuredContent)}],...(isError?{}:{structuredContent})};
}
function paginate(rows,{offset=0,limit=20}){
  const items=rows.slice(offset,offset+limit);
  return {items,total:rows.length,nextOffset:offset+items.length<rows.length?offset+items.length:null};
}
export function createAgentTools(db,{tasks,catalog,reports},clock=Date.now){
  const adapters=createWorkspaceAdapters(db,{clock});
  const sources=db.prepare('SELECT DISTINCT source_kind kind FROM task_sources WHERE task_id=? ORDER BY source_kind');
  const receipt=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='agent_write_v1'");
  function read(name,a){
    if(name==='list_tasks'){
      for(const date of [a.from,a.until]){
        if(date!==undefined&&(!Number.isFinite(Date.parse(date))||date<'0001-01-01'||new Date(date).toISOString().slice(0,10)!==date))problem('INVALID_INPUT');
      }
      if(a.from&&a.until&&a.from>a.until)problem('INVALID_INPUT');
      const tasksFound=a.number?[tasks.getByNumber(a.number)]:tasks.list({includeClosed:true});
      const result=paginate(tasksFound.filter(t=>t&&t.deletedAt===null&&(!a.status||a.status===t.status)&&
        (!a.from||t.dueDate&&t.dueDate>=a.from)&&(!a.until||t.dueDate&&t.dueDate<=a.until)&&
        (!a.q||t.title.toLowerCase().includes(a.q.toLowerCase()))),a);
      result.items=result.items.map(t=>({...pick(t,taskFields),sources:sources.all(t.id).map(s=>s.kind)}));
      return result;
    }
    if(name==='list_catalog'){
      return paginate([...catalog.listProjects().map(p=>({kind:'project',...pick(p,['id','name','status'])})),
        ...catalog.listLists().map(l=>({kind:'list',...pick(l,['id','name'])}))],a);
    }
    if(name==='get_report')return {report:pick(reports.getReport(a.kind,a.date),['id','kind','periodStart','revision','body','editedAt'])??null};
    const {items,...period}=reports.getMaterials(a.kind,a.date);
    const result=paginate(items,a);
    result.items=result.items.map(row=>({...pick(row,['number','title','status','projectName','occurredOn','completedInPeriod','closedInPeriod']),
      activities:row.activities.map(event=>pick(event,['kind','detail','occurredOn']))}));
    return {...period,...result};
  }
  function apply(agent,name,a){
    const {confirmed,idempotencyKey,...fields}=a;
    const id='agent:v1:'+hash([agent,idempotencyKey]);
    const signature=hash([name,fields]);
    const old=receipt.get(id);
    if(old){
      const previous=JSON.parse(old.detail_json);
      if(previous.signature!==signature)problem('KEY_CONFLICT');
      return {...previous.receipt,replayed:true};
    }
    let task;
    if(name==='create_task'){
      const result=adapters.acceptDraft({kind:'mcp',scope:'agent:'+agent,id,confirmed,draft:fields});
      if(result.state!=='created')problem('SOURCE_CONFLICT');
      task=result.task;
    }else{
      const current=tasks.getByNumber(a.number);
      if(!current||current.deletedAt!==null)problem('NOT_FOUND');
      if(current.revision!==a.expectedRevision)problem('REVISION_CONFLICT');
      if(!['todo','doing','waiting'].includes(current.status))problem('TASK_NOT_OPEN');
      const options={actor:'mcp:'+agent,expectedRevision:a.expectedRevision};
      task=name==='record_progress'?tasks.recordProgress(current.id,a.progress,options):
        tasks.transition(current.id,name==='close_task'?'close':'complete',{...options,result:a.result});
    }
    const result=pick(task,['id','number','revision','status']);
    db.prepare("INSERT INTO audit_logs VALUES(?,'agent_write_v1','task',?,?,?)")
      .run(id,task.id,clock(),JSON.stringify({agent,name,signature,receipt:result}));
    return {...result,replayed:false};
  }
  function tools(grant){
    return Object.entries(definitions).filter(([name,def])=>def.annotations.readOnlyHint?
      (!name.startsWith('get_report')||grant.reports):grant.write).map(([name,def])=>({name,...def}));
  }
  function call(grant,name,args){
    const spec=tools(grant).find(t=>t.name===name);
    if(!spec)return response({error:'NOT_ALLOWED'},true);
    let a;
    try{a=paramsFor(spec.inputSchema,args);}catch{return response({error:'INVALID_INPUT'},true);}
    try{
      const result=spec.annotations.readOnlyHint?read(name,a):inTransaction(db,()=>apply(grant.agent,name,a));
      return response(result);
    }catch(error){
      const code=error.agentCode??({400:'INVALID_INPUT',404:'NOT_FOUND',409:'CONFLICT'})[error.status]??'UNAVAILABLE';
      return response({error:code},true);
    }
  }
  return {tools,call};
}

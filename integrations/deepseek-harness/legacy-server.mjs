import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const portText=process.env.NIUMA_MCP_PORT??'64034';
const port=Number(portText);
if(!/^\d{1,5}$/.test(portText)||port<1||port>65535) throw Error('NIUMA_MCP_PORT 无效');
const apiBase='http://127.0.0.1:'+port+'/api/collab/';
const defaultToken=join(homedir(),'Library','Application Support','牛马罗盘','integration-token');
const tokenFile=process.env.NIUMA_MCP_TOKEN_FILE??defaultToken;
const readTokenFile=process.env.NIUMA_MCP_READ_TOKEN_FILE;
const writeTokenFile=process.env.NIUMA_MCP_WRITE_TOKEN_FILE;
const writable=process.env.NIUMA_MCP_ALLOW_WRITE==='1';

const key={type:'string',pattern:'^[a-zA-Z0-9:_-]{8,116}$',description:'调用方生成的稳定唯一键；重试必须复用同一键和相同字段。'};
const id={type:'string',pattern:'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'};
const str=(maxLength,minLength=1)=>({type:'string',minLength,maxLength});
const confirmation={type:'boolean',const:true,description:'用户已经明确同意将这份内容写入自己的罗盘。'};
const input=(properties,required)=>({type:'object',properties,required,additionalProperties:false});
const tools={
  hearing_task_status:{description:'按导入回执 UUID 查询听记待办，只返回导入状态。这不是微信任务短编号。',inputSchema:input({id},['id']),annotations:{readOnlyHint:true,openWorldHint:false}},
  save_hearing:{description:'保存用户确认的精简纪要到本机罗盘。不要写入未经授权的原始转写或其他人的私密信息。',inputSchema:input({
    confirmed:confirmation,idempotencyKey:key,title:str(120),summary:str(12000),recordedAt:{...str(35),description:'明确带时区的 ISO 8601 时间，例如 2026-12-15T09:00:00+08:00。'}
  },['confirmed','idempotencyKey','title','summary','recordedAt']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
  stage_hearing_task:{description:'把用户确认的会议待办提交到指定罗盘纪要。pending 表示暂存，不等于进入看板；未明确的截止时间留空。',inputSchema:input({
    confirmed:confirmation,idempotencyKey:key,recordId:id,title:str(120),notes:str(1800,0),sourceRef:str(240,0),
    dueDate:{type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'},projectName:str(80,0),listName:str(80,0)
  },['confirmed','idempotencyKey','recordId','title']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
};
const day={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'};
const integer=(maximum,minimum=1)=>({type:'integer',minimum,maximum});
const choices=(...values)=>({type:'string',enum:values});
const boundedId=str(240,0);
const callRoute=(path,args)=>path+(Object.keys(args).length?'?'+new URLSearchParams(args):'');
const readTool=(description,path,properties={},required=[])=>({description,inputSchema:input(properties,required),
  annotations:{readOnlyHint:true,openWorldHint:false},scope:'read',path});
const extraTools={
  list_tasks:readTool('按关键词、状态或单个稳定编号查询已同步的任务。数据可能落后于浏览器。','tasks',{
    q:str(120,0),from:day,until:day,status:choices('pending','doing','waiting','done','closed'),number:integer(Number.MAX_SAFE_INTEGER),limit:integer(50),offset:integer(5000,0)}),
  list_catalog:readTool('查看本机已经同步的项目和清单。分配任务请用返回的确切 ID。','catalog'),
  list_hearings:readTool('按关键词查个人罗盘听记，只返回列表信息。','hearings',{q:str(120,0),limit:integer(50),offset:integer(5000,0)}),
  get_hearing:readTool('按听记 UUID 读取单条纪要。先确认对应工作内容可交给当前模型处理。','hearing',{id},['id']),
  get_report:readTool('读取罗盘当前同步的日报或周报素材或稿件；不会生成、保存或发布。','report',{kind:choices('day','week'),date:day},['kind','date']),
  get_reminder_settings:readTool('查看脱敏后的微信提醒与报告发送设置。不会测试或发送消息。','reminder-status'),
  command_status:readTool('按命令回执 UUID 查状态；只有 applied 才表示已写入。','command',{id},['id']),
  submit_task_command:{description:'将用户已确认的任务操作交给原罗盘网页执行，pending 不是已完成。关闭不是删除。',inputSchema:input({
    confirmed:confirmation,idempotencyKey:key,action:choices('create','update','complete','close','reopen','assign','create_list','rename_list','create_project','rename_project','save_report_draft'),
    number:integer(Number.MAX_SAFE_INTEGER),title:str(120),progress:str(1200),notes:str(1800,0),dueDate:{type:'string',pattern:'^(?:[0-9]{4}-[0-9]{2}-[0-9]{2})?$'},
    dueTime:{type:'string',pattern:'^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9])?$'},kind:choices('day','week'),date:day,body:str(20000),overwrite:confirmation,
    projectId:boundedId,listId:boundedId,stage:choices('pending','doing','waiting'),result:str(1200)
  },['confirmed','idempotencyKey','action']),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false},scope:'write',path:'commands'}
};
const toolSet=Object.fromEntries([
  ...Object.entries(tools).filter(([n])=>writable||n==='hearing_task_status'),
  ...Object.entries(extraTools).filter(([,spec])=>spec.scope==='read'?Boolean(readTokenFile):Boolean(readTokenFile&&writeTokenFile&&writable))
]);
const failure=text=>({isError:true,content:[{type:'text',text}]});
const success=value=>({content:[{type:'text',text:JSON.stringify(value)}]});
function validated(schema,args) {
  if(!args||typeof args!=='object'||Array.isArray(args)||schema.required.some(k=>!Object.hasOwn(args,k))) return null;
  const out={};
  for(const [k,v] of Object.entries(args)){
    if(!Object.hasOwn(schema.properties,k)) return null;
    const rule=schema.properties[k];
    if(rule.type==='boolean') { if(v!==true) return null; }
    else if(rule.type==='integer') { if(!Number.isSafeInteger(v)||v<rule.minimum||v>rule.maximum) return null; }
    else if(typeof v!=='string'||(rule.enum&&!rule.enum.includes(v))||(rule.pattern&&!new RegExp(rule.pattern).test(v))||
      v.length>(rule.maxLength??120)||v.trim().length<(rule.minLength??1)) return null;
    out[k]=typeof v==='string'?v.trim():v;
  }
  return out;
}
async function token(file) {
  if(!isAbsolute(file)) throw Error();
  const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>520||(stat.mode&0o077)!==0||(process.getuid&&stat.uid!==process.getuid())) throw Error();
    const buf=Buffer.alloc(521);
    const {bytesRead}=await f.read(buf,0,buf.length,0);
    const value=buf.subarray(0,bytesRead).toString('utf8').trim();
    if(bytesRead>520||!/^[A-Za-z0-9_-]{32,512}$/.test(value)) throw Error();
    return value;
  } finally { await f.close(); }
}
const apiErrors={400:'参数无效，请检查字段、会议编号与日期。',401:'集成令牌无效。',403:'本机罗盘拒绝了请求。',404:'接入未启用，或目标待办不存在。',409:'该幂等键已用于不同内容；请核对原请求，不要更换键盲重试。',410:'关联会议已删除，停止同步。',503:'罗盘尚未同步相应工作区数据；请打开原罗盘页面并授权同步。'};
async function call(name,args,signal) {
  const spec=Object.hasOwn(toolSet,name)?toolSet[name]:null;
  if(!spec) return failure('工具未启用或不存在。');
  const data=validated(spec.inputSchema,args);
  if(!data) return failure('参数不符合工具说明。请检查必填字段与写入确认。');
  let auth;
  try { auth=await token(spec.scope==='read'?readTokenFile:spec.scope==='write'?writeTokenFile:tokenFile); } catch { return failure('无法读取本机专用令牌。请确认路径、文件所有者和权限（仅本人可读）。'); }
  const headers={Authorization:'Bearer '+auth};
  let suffix='hearing/tasks',method='GET',body;
  if(spec.scope==='read') suffix='harness/'+callRoute(spec.path,data);
  else if(name==='hearing_task_status') suffix+='?id='+encodeURIComponent(data.id);
  else {
    if(spec.scope==='write') suffix='harness/'+spec.path;
    else if(name==='save_hearing') suffix='hearing/records';
    data.idempotencyKey='dsh:'+data.idempotencyKey;
    method='POST';headers['Content-Type']='application/json';body=JSON.stringify(data);
  }
  const timeout=AbortSignal.timeout(6000);
  try {
    const res=await fetch(apiBase+suffix,{headers,method,body,redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
    if(!res.ok) return failure(apiErrors[res.status]??'本机罗盘暂不可用，请核对服务状态。');
    const payload=await res.json();
    if(spec.scope==='read') return success(payload);
    if(spec.scope==='write') {
      if(typeof payload.id!=='string'||!new RegExp(id.pattern).test(payload.id)||typeof payload.status!=='string') return failure('回执无法核实；不要更换键重复提交。');
      return success(payload);
    }
    if(typeof payload.id!=='string'||!new RegExp(id.pattern).test(payload.id)) return failure('回执无法核实，请先到罗盘检查，勿用新键重试。');
    if(name==='save_hearing') return success({recordId:payload.id});
    if(!['pending','imported','completed','cancelled','deleted'].includes(payload.status)) return failure('未知的待办状态，请到罗盘核对。');
    return success({receiptId:payload.id,status:payload.status, ...(payload.status==='pending'?{next:'已暂存；请在罗盘里核对是否入任务清单。'}:{})});
  } catch {
    return failure(method==='POST'?'本机连接中断或请求结果未知。先在罗盘核对；需要重试时，只能用原幂等键和原内容。':'无法连接本机罗盘。');
  }
}
const server=new Server({name:'niuma',version:'0.1.0'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:Object.entries(toolSet).map(([name,{scope,path,...spec}])=>({name,...spec}))}));
server.setRequestHandler(CallToolRequestSchema,async({params},extra)=>call(params.name,params.arguments,extra.signal));
await server.connect(new StdioServerTransport());

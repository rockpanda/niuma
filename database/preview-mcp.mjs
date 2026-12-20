import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { inTransaction, migrations, applyMigrations, verifyMigrationHistory } from './sqlite.mjs';
import { createTaskService } from './task-service.mjs';
import { createCatalogService } from './catalog-service.mjs';
import { createReportService } from './report-service.mjs';
import { createWorkspaceAdapters } from './workspace-adapters.mjs';

const str=(maxLength,minLength=1)=>({type:'string',minLength,maxLength});
const int=(maximum,minimum=1)=>({type:'integer',maximum,minimum});
const day={...str(10),pattern:'^\\d{4}-\\d{2}-\\d{2}$'};
const enumOf=(...values)=>({type:'string',enum:values});
function tool(description,properties={},required=[],write=false) {
  return {description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:!write,destructiveHint:false,idempotentHint:write,openWorldHint:false}};
}
const definitions={
  list_tasks:tool('查询已迁移预览库内的任务。',{q:str(120,0),number:int(Number.MAX_SAFE_INTEGER),status:enumOf('todo','doing','waiting','done','closed'),limit:int(50),offset:int(5000,0)}),
  list_catalog:tool('查询预览库项目及清单 ID。'),
  get_report:tool('读指定周期的已保存稿件。不生成、不发送。',{kind:enumOf('day','week'),date:day},['kind','date']),
  create_task:tool('只将用户已明确确认的内容创建到隔离预览库；写入需单独启用。',{
    confirmed:{type:'boolean',const:true},idempotencyKey:{...str(116,8),pattern:'^[a-zA-Z0-9:_-]{8,116}$'},
    title:str(120),notes:str(1800,0),projectId:str(240,0),listId:str(240,0),dueDate:day
  },['confirmed','idempotencyKey','title'],true)
};
const taskFields=['id','number','title','notes','status','projectId','listId','dueDate','dueTime','completedDate','revision'];
const pick=(row,keys)=>row&&Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function paramsFor(spec,args={}) {
  if (!args||typeof args!=='object'||Array.isArray(args)||spec.required.some(k=>!Object.hasOwn(args,k))) throw Error();
  const clean=Object.create(null);
  for(const k of Object.keys(spec.properties)) if(Object.hasOwn(args,k)) {
    const v=args[k], p=spec.properties[k];
    if (typeof v!==p.type && p.type!=='integer') throw Error();
    if (p.type==='integer'&&(!Number.isSafeInteger(v)||v<p.minimum||v>p.maximum)) throw Error();
    if (p.type==='boolean'&&v!==p.const) throw Error();
    if (p.type==='string'&&(v.trim().length<(p.minLength??1)||v.length>(p.maxLength??120)||(p.enum&&!p.enum.includes(v))||(p.pattern&&!new RegExp(p.pattern).test(v)))) throw Error();
    clean[k]=typeof v==='string'?v.trim():v;
  }
  if(Object.keys(clean).length!==Object.keys(args).length) throw Error();
  return clean;
}
function privateItem(path, directory=false) {
  const st=lstatSync(path);
  if (!(directory?st.isDirectory():st.isFile()) || (st.mode&0o022)!==0 || (process.getuid&&st.uid!==process.getuid())) throw Error('Unsafe preview workspace entry');
  return st;
}
export function openPreviewWorkspace(path,{writable=false,allowOlder=false}={}) {
  if(typeof path!=='string'||!isAbsolute(path)) throw Error('Specify an absolute migrated workspace path');
  privateItem(path,true);
  const dir=realpathSync(path);
  const marker=join(dir,'READY.json'), dbPath=join(dir,'workspace.sqlite');
  if(privateItem(marker).size>1024*1024 || !privateItem(dbPath).size) throw Error('Invalid migrated workspace');
  const manifest=JSON.parse(readFileSync(marker,'utf8'));
  if(!manifest?.counts || !Number.isSafeInteger(manifest.highWater)) throw Error('Invalid migrated workspace');
  const db=new DatabaseSync(dbPath,{readOnly:!writable});
  try {
    const version=verifyMigrationHistory(db,{minimum:3});
    if(!db.prepare("SELECT id FROM audit_logs WHERE id='migration:browser-extras' AND operation='import'").get())throw Error('Missing migration receipt');
    db.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA busy_timeout=3000');
    if(version!==migrations.length) {
      // Only explicitly writable, validated isolated copies are upgraded. Old
      // recovery manifests must be verified against their original schema.
      if(writable)applyMigrations(db);
      else if(!allowOlder)throw Error('Workspace requires upgrade');
    }
    return db;
  } catch {db.close();throw Error('Invalid or incompatible migrated workspace');}
}

export function createPreviewMcp(db,{writable=false}={}) {
  const tasks=createTaskService(db),catalog=createCatalogService(db),reports=createReportService(db);
  const adapters=writable ? createWorkspaceAdapters(db):null;
  const tools=Object.entries(definitions).filter(([name])=>name!=='create_task'||writable).map(([name,def])=>({name,...def}));
  function call(name,args) {
    const spec=tools.find(tool=>tool.name===name);
    if(!spec) return {isError:true,content:[{type:'text',text:'工具不存在或未授权。'}]};
    try {
      const a=paramsFor(spec.inputSchema,args);
      let value;
      if(name==='list_tasks') {
        const items=(a.number?[tasks.getByNumber(a.number)]:tasks.list({includeClosed:true})).filter(t=>t&&t.deletedAt==null&&
          (!a.status||t.status===a.status)&&(!a.q||t.title.toLowerCase().includes(a.q.toLowerCase())));
        const offset=a.offset??0;
        value={total:items.length,tasks:items.slice(offset,offset+(a.limit??20)).map(t=>pick(t,taskFields))};
      } else if(name==='list_catalog') {
        value={projects:catalog.listProjects().map(p=>pick(p,['id','name','status'])),lists:catalog.listLists().map(l=>pick(l,['id','name']))};
      } else if(name==='get_report') {
        value={report:pick(reports.getReport(a.kind,a.date),['id','kind','periodStart','revision','body','editedAt'])};
      } else {
        const {idempotencyKey:key,confirmed,...draft}=a;
        value=inTransaction(db,()=>{
          const scope='preview-stdio', id=hash(['preview-stdio',key]), signature=hash(draft);
          const old=db.prepare("SELECT detail_json FROM audit_logs WHERE id=? AND operation='preview_mcp_create'").get(id);
          if(old&&JSON.parse(old.detail_json).signature!==signature) throw Object.assign(Error(),{status:409});
          const result=adapters.acceptDraft({kind:'mcp',scope,id:key,draft,confirmed});
          if(!old) db.prepare("INSERT INTO audit_logs VALUES(?,'preview_mcp_create','task',?,?,?)").run(id,result.task?.id??'',Date.now(),JSON.stringify({signature}));
          return {state:result.state,task:pick(result.task,taskFields)??null};
        });
      }
      return {content:[{type:'text',text:JSON.stringify(value)}]};
    } catch(error) {
      return {isError:true,content:[{type:'text',text:error.status===409?'幂等键原来用于其他内容，请检查后再试。':'参数无效，或预览库未能完成请求。'}]};
    }
  }
  return {tools,call};
}
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
async function serve(mcp) {
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    let request;
    try {if(line.length>65536) throw Error();request=JSON.parse(line);} catch {
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})+'\n'); continue;
    }
    if (!request||typeof request!=='object'||!Object.hasOwn(request,'id')) continue;
    const {method,id,params}=request;
    let result,error;
    if(request.jsonrpc!=='2.0'||typeof method!=='string') error={code:-32600,message:'Invalid request'};
    else if(method==='initialize') result={protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'niuma-preview',version:'1.3.0'}};
    else if(method==='ping') result={};
    else if(method==='tools/list') result={tools:mcp.tools};
    else if(method==='tools/call') result=mcp.call(params?.name,params?.arguments);
    else error={code:-32601,message:'Method not found'};
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(error?{error}:{result})})+'\n');
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if(process.argv.length!==4||process.argv[2]!=='--workspace') throw Error();
    const writable=process.env.NIUMA_PREVIEW_MCP_WRITE==='1';
    const db=openPreviewWorkspace(process.argv[3],{writable});
    try {await serve(createPreviewMcp(db,{writable}));} finally {db.close();}
  } catch {
    console.error('MCP 无法启动：请明确指定已完成迁移的独立预览工作区。用法：node database/preview-mcp.mjs --workspace /绝对路径');
    process.exitCode=1;
  }
}

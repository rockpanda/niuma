import {randomBytes,createHash} from 'node:crypto';
import {fail,readBody} from './workspace-request.mjs';
import {createAgentTools} from './agent-tools.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const validId=value=>typeof value==='string'&&/^[a-z][a-z0-9_-]{1,39}$/.test(value);

// Grants live in this desktop process only. Requests never choose their identity.
export function createAgentAccess(db,shared,clock){
  const tools=createAgentTools(db,shared,clock);
  const grants=new Map();
  const recent=db.prepare(`SELECT occurred_at AS at,json_extract(detail_json,'$.agent') agent,
    json_extract(detail_json,'$.name') action,json_extract(detail_json,'$.receipt.number') number
    FROM audit_logs WHERE operation='agent_write_v1' ORDER BY occurred_at DESC,rowid DESC LIMIT 10`);
  function prune(){
    for(const [key,g] of grants)if(g.expiresAt<=clock())grants.delete(key);
  }
  function settings(body){
    prune();
    let token;
    if(body){
      const {agent,action,confirmed,write,reports}=body;
      if(!validId(agent)||confirmed!==true)fail(400,'请确认 Agent 标识与授权范围');
      const prior=[...grants].find(([,g])=>g.agent===agent);
      if(action==='revoke'){
        if(prior)grants.delete(prior[0]);
      }else if(action==='grant'&&typeof write==='boolean'&&typeof reports==='boolean'){
        if(prior)fail(409,'已有同名授权，请先撤销');
        if(grants.size>=16)fail(409,'临时授权已满');
        token=randomBytes(32).toString('base64url');
        grants.set(digest(token),{agent,write,reports,expiresAt:clock()+3600000});
      }else fail(400,'无效的授权操作');
    }
    const writes=recent.all().filter(row=>validId(row.agent)&&Number.isSafeInteger(row.number)&&
      ['create_task','record_progress','complete_task','close_task'].includes(row.action));
    return {writes,grants:[...grants.values()],...(token?{token}:{})};
  }
  async function dispatch(req){
    if(req.method!=='POST'||req.headers.cookie)fail(403,'仅支持独立工具授权');
    const match=/^Bearer ([\w-]{43})$/.exec(req.headers.authorization??'');
    if(!match)fail(401,'缺少 Agent 授权');
    const body=await readBody(req,65536);
    prune();
    const grant=grants.get(digest(match[1]));
    if(!grant)fail(401,'Agent 授权已失效');
    if(body.method==='tools/list')return {tools:tools.tools(grant)};
    if(body.method==='tools/call')return tools.call(grant,body.name,body.arguments);
    fail(400,'无效的工具方法');
  }
  return {settings,dispatch,clear:()=>grants.clear()};
}

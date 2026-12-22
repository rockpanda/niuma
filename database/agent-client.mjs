import {localDesktopRelease} from './desktop-local-release.mjs';
import {acceptanceRelease} from './acceptance-release.mjs';

export function agentVersion(port){
  if(Number(port)===localDesktopRelease.port)return localDesktopRelease.version;
  if(Number(port)===acceptanceRelease.port)return acceptanceRelease.version;
  return '1.6.0-dev';
}

// Local transport shared by stdio clients. Never open a workspace or retry writes.
export function createAgentClient({NIUMA_AGENT_TOKEN:token,NIUMA_AGENT_PORT:port}){
  if(!/^[\w-]{43}$/.test(token??'')||!/^\d{1,5}$/.test(port??'')||+port<1||+port>65535)return null;
  const origin='http://127.0.0.1:'+port;
  async function request(body){
    const res=await fetch(origin+'/api/agent/v1/tools',{method:'POST',redirect:'error',
      headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw Error(res.status===401?'AUTH_EXPIRED':'UNAVAILABLE');
    const result=await res.json();
    if(body.method==='tools/list'?!Array.isArray(result?.tools):
      typeof result?.isError!=='boolean'||!Array.isArray(result.content))throw Error('UNAVAILABLE');
    return result;
  }
  return {
    get tools(){return request({method:'tools/list'}).then(r=>r.tools);},
    async call(name,args){
      try{return await request({method:'tools/call',name,arguments:args});}
      catch(error){return {isError:true,content:[{type:'text',text:JSON.stringify({version:1,error:error.message==='AUTH_EXPIRED'?'AUTH_EXPIRED':'UNAVAILABLE'})}]};}
    }
  };
}

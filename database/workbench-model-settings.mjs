// Configuration is independent of the stable workbench. Saving is offline;
// explicit connection tests send only the existing fixed model-test prompt.
import {lstatSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createModelSettings} from '../ai/model-settings.mjs';
import {createModelGateway} from '../ai/model-gateway.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function stat(path){try{return lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
export function createWorkbenchModelSettings(workspace,{fetcher=fetch,record,clock}={}) {
  const dir=join(workspace,'model-settings');
  const path=join(dir,'report-ai.json');
  const gateway=createModelGateway({fetcher,record,clock});
  let service,revision=0;
  function localConfig(create=false) {
    const home=stat(workspace);
    if(!home?.isDirectory()||home.isSymbolicLink())fail(409,'模型设置仅能用在独立工作区');
    let folder=stat(dir);
    if(!folder&&create){mkdirSync(dir,{mode:0o700});folder=stat(dir);}
    if(folder&&(!folder.isDirectory()||folder.isSymbolicLink()||(folder.mode&0o077)!==0))fail(409,'独立模型配置目录不安全');
    const file=stat(path);
    if(file&&(!file.isFile()||file.isSymbolicLink()||file.nlink!==1||(file.mode&0o077)!==0||file.size>1024*1024))fail(409,'独立模型配置文件不安全');
    return service??=createModelSettings({dir,env:{},base:new URL('http://127.0.0.1'),fetcher:gateway.transport});
  }
  const status=()=>({...localConfig().status(true),isolatedSettings:true,automaticUse:false});
  const reportTarget=kind=>{
    const target=localConfig().explicit(kind,true);
    return target?{...target,target:revision+':'+target.target}:null;
  };
  const reportKind=kind=>['daily','weekly'].includes(kind);
  const automaticReportTarget=kind=>reportKind(kind)?localConfig().automaticTarget(kind):null;
  function invoke(kind,method,target,port,input,signal,automatic=false){
    const resolve=automatic?automaticReportTarget:reportTarget;
    const valid=()=>Boolean(target)&&resolve(kind)?.target===target;
    return gateway.run({feature:kind,port,signal,valid,status:!automatic&&reportKind(kind)?422:409},
      ()=>localConfig().service(kind)[method](input));
  }
  async function report(kind,method,target,port,input,signal,automatic=false){
    if(!reportKind(kind))fail(automatic?409:422,'报告类型无效');
    return invoke(kind,method,target,port,input,signal,automatic);
  }
  return {
    status,reportTarget,automaticReportTarget,busy:gateway.busy,
    automationTarget:kind=>['im','project'].includes(kind)?localConfig().automaticTarget(kind):null,
    assistMessage:(target,port,input,signal)=>invoke('im','imTaskAssist',target,port,input,signal),
    assistHearing:(target,port,input,signal)=>invoke('hearing','hearingEvidence',target,port,input,signal),
    assistProject:(target,port,input,signal)=>invoke('project','projectEvidence',target,port,input,signal),
    writeAutomaticReport:(kind,target,signal,input)=>report(kind,'writeWorkReport',target,65432,input,signal,true),
    writeManualReport:(kind,target,port,input,signal)=>report(kind,'writeWorkReport',target,port,input,signal),
    assistManualReport:(kind,target,port,input,signal)=>report(kind,'reportAssist',target,port,input,signal),
    save(payload){
      if(!payload||typeof payload!=='object'||Array.isArray(payload))fail(400,'模型设置无效');
      localConfig(true).save(payload,true);
      revision++;
      gateway.invalidate();
      return status();
    },
    async test(input,port,signal){
      if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.providerId!=='string'||typeof input.model!=='string')
        fail(400,'请选择要测试的模型');
      return gateway.run({feature:'test',port,signal},()=>localConfig().test(input));
    }
  };
}

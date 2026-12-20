// Configuration is independent of the stable workbench. Saving is offline;
// explicit connection tests send only the existing fixed model-test prompt.
import {lstatSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createModelSettings} from '../ai/model-settings.mjs';
import {boundedModelJson} from '../ai/model-protocol.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function stat(path){try{return lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
export function createWorkbenchModelSettings(workspace,{fetcher=fetch}={}) {
  const dir=join(workspace,'model-settings');
  const path=join(dir,'report-ai.json');
  let service,testing=false,activePort,activeSignal,revision=0;
  function localConfig(create=false) {
    const home=stat(workspace);
    if(!home?.isDirectory()||home.isSymbolicLink())fail(409,'模型设置仅能用在独立工作区');
    let folder=stat(dir);
    if(!folder&&create){mkdirSync(dir,{mode:0o700});folder=stat(dir);}
    if(folder&&(!folder.isDirectory()||folder.isSymbolicLink()||(folder.mode&0o077)!==0))fail(409,'独立模型配置目录不安全');
    const file=stat(path);
    if(file&&(!file.isFile()||file.isSymbolicLink()||file.nlink!==1||(file.mode&0o077)!==0||file.size>1024*1024))fail(409,'独立模型配置文件不安全');
    return service??=createModelSettings({dir,env:{},base:new URL('http://127.0.0.1'),fetcher:async(url,options)=>{
      const target=new URL(url);
      const port=Number(target.port||(target.protocol==='https:'?443:80));
      if([4177,64034,64035,64142,64144,64146,64148,65432,activePort].includes(port))throw Error('不使用已有罗盘或测试工作台作为模型接口');
      const signals=[options?.signal,activeSignal].filter(Boolean);
      const response=await fetcher(url,{...options,redirect:'error',...(signals.length?{signal:AbortSignal.any(signals)}:{})});
      return {ok:response.ok,json:()=>boundedModelJson(response)};
    }});
  }
  const status=()=>({...localConfig().status(true),isolatedSettings:true,automaticUse:false});
  const reportTarget=kind=>{
    const target=localConfig().explicit(kind,true);
    return target?{...target,target:revision+':'+target.target}:null;
  };
  return {
    status,reportTarget,
    automaticReportTarget:kind=>['daily','weekly'].includes(kind)?localConfig().automaticTarget(kind):null,
    async writeAutomaticReport(kind,target,signal,input) {
      if(!['daily','weekly'].includes(kind)||signal?.aborted||
        !target||localConfig().automaticTarget(kind)?.target!==target)fail(409,'自动报告的模型授权已变化。');
      if(testing)fail(409,'模型正在处理另一项请求。');
      testing=true;activeSignal=signal;activePort=65432;
      try{return await localConfig().service(kind).writeWorkReport(input);}
      finally{testing=false;activeSignal=undefined;activePort=undefined;}
    },
    async writeManualReport(kind,target,serverPort,input){
      if(testing)fail(422,'模型正在处理另一项请求，请稍后再试。');
      if(!['daily','weekly'].includes(kind)||!target||reportTarget(kind)?.target!==target)fail(422,'写作模型配置已变化，未发送素材。');
      testing=true;activePort=serverPort;
      try{return await localConfig().service(kind).writeWorkReport(input);}
      finally{testing=false;activePort=undefined;}
    },
    save(payload){
      if(!payload||typeof payload!=='object'||Array.isArray(payload))fail(400,'模型设置无效');
      localConfig(true).save(payload,true);revision++;return status();
    },
    async test(input,serverPort){
      if(testing)fail(409,'另一项模型测试尚未结束');
      if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.providerId!=='string'||typeof input.model!=='string')
        fail(400,'请选择要测试的模型');
      testing=true;activePort=serverPort;
      try{return await localConfig().test(input);}
      finally{testing=false;activePort=undefined;}
    }
  };
}

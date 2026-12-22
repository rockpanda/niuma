import {createHash} from 'node:crypto';
import {boundedModelJson} from './model-protocol.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status});};

// One gateway per workspace. A request owns its transport context through body
// decoding. Never queue sensitive input behind a settings change or retry a POST.
export function createModelGateway({fetcher=fetch,record,clock=Date.now}={}){
  let current;
  async function transport(url,options={}){
    const call=current;
    if(!call)throw Error('模型请求未初始化');
    const target=new URL(url);
    const port=Number(target.port||(target.protocol==='https:'?443:80));
    if([4177,64034,64035,64142,64144,64146,64148,64150,64152,64154,64156,65432,call.port].includes(port))
      throw Error('不使用已有罗盘或测试工作台作为模型接口');
    const signal=options.signal?AbortSignal.any([options.signal,call.signal]):call.signal;
    call.transportSignal=signal;
    if(record){
      const name=JSON.parse(options.body??'{}').model;
      if(typeof name==='string')call.model='m-'+createHash('sha256').update(name).digest('hex').slice(0,8);
    }
    signal.throwIfAborted();
    const response=await fetcher(url,{...options,redirect:'error',signal});
    if(response.status===429){
      call.limited=true;
      await response.body?.cancel();
      throw Error('模型请求受限');
    }
    return {ok:response.ok,json:async()=>{
      const value=await boundedModelJson(response);
      call.inputTokens=value?.usage?.prompt_tokens??value?.usage?.input_tokens;
      call.outputTokens=value?.usage?.completion_tokens??value?.usage?.output_tokens;
      return value;
    }};
  }
  async function run({port,signal,feature,status=409,valid=()=>true},execute){
    if(current)fail(status,'模型正在处理另一项请求，请稍后再试。');
    if(signal?.aborted||!valid())fail(status,'模型配置已变化或操作已取消，未发送资料。');
    const controller=new AbortController();
    const call={port,controller,signal:signal?AbortSignal.any([signal,controller.signal]):controller.signal};
    const startedAt=clock();
    let state='failed';
    current=call;
    function checkOutcome(){
      if(controller.signal.aborted)fail(status,'模型配置已变化，已忽略旧结果。');
      if(signal?.aborted)fail(status,'操作已取消，已忽略模型结果。');
      if(call.transportSignal?.aborted)fail(504,'模型响应超时，请稍后重试。');
      if(call.limited)fail(429,'模型服务请求过于频繁，请稍后再试。');
    }
    try{
      let value;
      try{value=await execute();}
      catch(error){checkOutcome();throw error;}
      checkOutcome();
      if(!valid())fail(status,'模型配置已变化，已忽略旧结果。');
      state='ok';
      return value;
    }finally{
      current=undefined;
      if(call.transportSignal&&record){
        if(controller.signal.aborted||signal?.aborted)state='cancelled';
        else if(call.limited)state='limited';
        else if(call.transportSignal.aborted)state='timeout';
        try{record({feature,state,startedAt,elapsedMs:Math.max(0,clock()-startedAt),model:call.model,
          inputTokens:call.inputTokens,outputTokens:call.outputTokens});}
        catch{/* A telemetry failure must never trigger a duplicate model request. */}
      }
    }
  }
  return {transport,run,busy:()=>Boolean(current),invalidate:()=>current?.controller.abort()};
}

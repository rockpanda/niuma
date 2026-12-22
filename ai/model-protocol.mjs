export const defaultAiBase = 'https://api.openai.com/v1';
export const anthropicAiBase = 'https://api.anthropic.com/v1';
export function aiModelEndpoint(baseUrl,format='openai') {
  if(!['openai','anthropic'].includes(format)) throw Error('不支持的模型接口类型');
  const endpoint = new URL(baseUrl || (format==='anthropic'?anthropicAiBase:defaultAiBase));
  const loopback = ['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname);
  if (!(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && loopback)) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw Error('模型地址须使用 HTTPS 或本机地址');
  }
  const path=endpoint.pathname.replace(/\/+$/, '');
  if(format==='anthropic') {
    if(path.endsWith('/chat/completions')) throw Error('Anthropic 接口不使用 chat/completions');
    endpoint.pathname=path.endsWith('/messages')?path:path+(path.endsWith('/v1')?'/messages':'/v1/messages');
  } else {
    if(path.endsWith('/messages')) throw Error('此地址使用 Anthropic Messages 格式');
    endpoint.pathname=path.endsWith('/chat/completions')?path:path+'/chat/completions';
  }
  return endpoint;
}


// Shared wire format. Callers own authorization, timeout, and retry policy;
// the preview never uses actual keys or a production endpoint.
export function modelRequest({format='openai',model,apiKey,system='',content,maxTokens,stream}) {
  if(!['openai','anthropic'].includes(format))throw Error('不支持的模型接口类型');
  const user={role:'user',content};
  const anthropic=format==='anthropic';
  const auth=anthropic?{'anthropic-version':'2023-06-01',...(apiKey?{'x-api-key':apiKey}:{})}:
    apiKey?{Authorization:'Bearer '+apiKey}:{};
  const body={model,...(maxTokens!==undefined?{max_tokens:maxTokens}:{}),...(stream!==undefined?{stream}:{}),
    ...(anthropic?{...(system?{system}:{}),messages:[user]}:{messages:[...(system?[{role:'system',content:system}]:[]),user]})};
  return {auth,body};
}

export async function boundedModelJson(response) {
  if(!response.body||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')) {
    await response.body?.cancel();return null;
  }
  const chunks=[];let bytes=0;
  const reader=response.body.getReader();
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>64*1024){await reader.cancel();return null;}
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,bytes)));
  }catch{return null;}
  finally{reader.releaseLock();}
}

// Accept only a complete text response; refuse calls to tools or partial completions.
export function completedModelText(value,format) {
  if(format==='anthropic') {
    if(value?.stop_reason!=='end_turn'||!Array.isArray(value.content)||!value.content.length||
      value.content.some(part=>part?.type!=='text'||typeof part.text!=='string'))return null;
    return value.content.map(part=>part.text).join('');
  }
  if(format!=='openai')return null;
  const choice=value?.choices?.[0];
  return choice?.finish_reason==='stop'&&typeof choice.message?.content==='string'&&!choice.message.refusal&&
    !choice.message.tool_calls?.length&&!choice.message.function_call?choice.message.content:null;
}

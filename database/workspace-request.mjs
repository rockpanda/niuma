export const fail=(status,t)=>{throw Object.assign(Error(t),{status});};

export async function readBody(req,limit=1024*1024) {
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) fail(415,'需要 JSON');
  const chunks=[];let n=0;
  for await(const chunk of req) {n+=chunk.length;if(n>limit) fail(413,'请求过大');chunks.push(chunk);}
  let data;
  try {data=JSON.parse(Buffer.concat(chunks).toString('utf8'));} catch {fail(400,'无效的请求');}
  if(!data||typeof data!=='object'||Array.isArray(data)) fail(400,'无效的请求');
  return data;
}

// Only for interactive inference. Scheduled work owns its own cancellation scope.
export async function whileConnected(res,operation){
  if(res.destroyed)fail(409,'请求已取消');
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  res.once('close',cancel);
  try{return await operation(controller.signal);}
  finally{res.off('close',cancel);}
}

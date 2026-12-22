import {createInterface} from 'node:readline';
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
export async function serve(mcp,serverInfo={name:'niuma-preview',version:'1.3.0'}) {
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    let request;
    try {if(line.length>65536) throw Error();request=JSON.parse(line);} catch {
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})+'\n'); continue;
    }
    if (!request||typeof request!=='object'||!Object.hasOwn(request,'id')) continue;
    const {method,id,params}=request;
    let result,error;
    if(request.jsonrpc!=='2.0'||typeof method!=='string') error={code:-32600,message:'Invalid request'};
    else if(method==='initialize') result={protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo};
    else if(method==='ping') result={};
    else if(method==='tools/list'){
      try{result={tools:await mcp.tools};}
      catch(e){error={code:-32000,message:e.message==='AUTH_EXPIRED'?'AUTH_EXPIRED':'UNAVAILABLE'};}
    }
    else if(method==='tools/call') result=await mcp.call(params?.name,params?.arguments);
    else error={code:-32601,message:'Method not found'};
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(error?{error}:{result})})+'\n');
  }
}

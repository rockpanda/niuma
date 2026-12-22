import {channelCapabilities} from './trusted-channel-intake.mjs';
import {fail,readBody} from './workspace-request.mjs';

// A damaged provider must not hide the other channels or trigger a reconnect.
function connections(mode,channels){
  const result={mode,unavailable:[]};
  for(const [name,service] of Object.entries(channels)){
    result[name]=null;
    if(!service)continue;
    try{
      result[name]=service.status();
      if(name!=='hearing')result[name]={...result[name],capabilities:channelCapabilities(name==='wechat'?'weixin':name)};
    }
    catch{result.unavailable.push(name);}
  }
  return result;
}

export function registerChannelRoutes(routes,{personalWechat:wechat,personalDingtalk:dingtalk,
  hearingReceiver:hearing,invalidateReportAuthorization},{localRelease}){
  routes.set('/api/settings/connections',({req,searchParams,send})=>{
    if(req.method!=='GET'||searchParams.size)fail(400,'接入状态只支持读取');
    return send(200,connections(localRelease?'local':'preview',{wechat,dingtalk,hearing}));
  });
  if(hearing)routes.set('/api/settings/hearing-receiver',async({req,searchParams,send})=>{
    if(searchParams.size)fail(400,'听记接收设置不接受查询参数');
    return send(200,req.method==='GET'?hearing.status():hearing.change(await readBody(req,512)));
  });
  function channel(path,read,write){
    routes.set('/api/channels/'+path,async({req,searchParams,send})=>{
      if(searchParams.size)fail(400,'渠道操作不接受查询参数');
      if(req.method==='GET'&&read)return send(200,read());
      if(req.method!=='POST'||!write)fail(404,'渠道操作不存在');
      return send(200,await write(await readBody(req,8192)));
    });
  }
  if(dingtalk){
    channel('dingtalk/settings',()=>dingtalk.status(),body=>dingtalk.saveAndStart(body));
    channel('dingtalk/pause',null,()=>dingtalk.pause());
  }
  if(wechat){
    channel('weixin/status',()=>wechat.status());
    for(const action of ['begin','resume','poll','cancel','pause','disconnect','send']){
      channel('weixin/'+action,null,async body=>{
        const result=await wechat[action](body);
        if(action==='poll'||action==='disconnect')invalidateReportAuthorization();
        return result;
      });
    }
  }
}

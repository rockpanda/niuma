import {createChannelOwner} from './channel-owner.mjs';
// Independent user-controlled session. Boot restores only the locally enabled
// receiver. Only the provider transport can supply inbound envelopes.
import {lstatSync,readFileSync,mkdirSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createWeixin} from '../weixin.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
import {createTrustedChannelIntake} from './trusted-channel-intake.mjs';

const fail=(status,text)=>{throw Object.assign(Error(text),{status});};
const check=(p)=>{try{return lstatSync(p);}catch(error){if(error.code==='ENOENT')return null;throw error;}};
export function createWorkbenchWeixin(db,{workspace,receiver,clock=Date.now,fetcher=fetch}={}) {
  const directory=join(workspace,'bound-channel');
  const file=join(directory,'weixin.json');
  let current={},activeFrom=0,pairing=null;
  const root=check(workspace);
  if(!root?.isDirectory()||root.isSymbolicLink()||(root.mode&0o077)!==0)fail(409,'渠道需要权限受限的独立工作区');
  function verify(create=false) {
    let folder=check(directory);
    if(!folder&&create){mkdirSync(directory,{mode:0o700});folder=check(directory);}
    if(folder&&(!folder.isDirectory()||folder.isSymbolicLink()||(folder.mode&0o077)!==0))fail(409,'独立渠道配置目录不安全');
    const record=check(file);
    if(record&&(!record.isFile()||record.isSymbolicLink()||record.nlink!==1||(record.mode&0o077)!==0||record.size>512*1024))
      fail(409,'独立渠道配置文件不安全');
    return record;
  }
  if(verify()){
    try{current=JSON.parse(readFileSync(file,'utf8'));if(!current||typeof current!=='object'||Array.isArray(current))throw Error();}
    catch{fail(409,'无法读取独立渠道配置，未启动接收');}
  }
  const owner=createChannelOwner();
  const identity=account=>({channel:'weixin',account:account.user,bot:account.bot});
  const store={
    read:()=>structuredClone(current),
    write(fn){
      verify(true);
      const next=structuredClone(current);
      fn(next);
      if(next.weixin&&!current.weixin){next.enabledFrom=activeFrom;next.receiveEnabled=true;}
      if(!next.weixin){delete next.enabledFrom;delete next.receiveEnabled;}
      const persist=()=>{
        const temp=file+'.'+randomUUID()+'.tmp';
        try{writeFileSync(temp,JSON.stringify(next),{mode:0o600,flag:'wx'});renameSync(temp,file);}
        finally{rmSync(temp,{force:true});}
        current=next;
      };
      if(next.weixin&&!current.weixin)owner.claim(identity(next.weixin),persist);
      else persist();
    }
  };
  const intake=receiver??createIntakeAutomation(db,{clock}),commands=createWorkspaceAdapters(db,{clock});
  let outgoing=Promise.resolve();
  const provider=createWeixin({store,fetcher,async receiveBatch(account,messages,signal){
    if(!activeFrom||signal.aborted)return {added:0,context:[]};
    const replies=[];
    const expected=deliveryBinding()?.ref;
    const ingest=createTrustedChannelIntake({binding:identity(account),enabledFrom:activeFrom,
      async receive(event){
        const result=await owner.receive(intake.receive,event);
        if(result.state==='command'&&!result.command.suppressDelivery&&expected)replies.push(event);
        return result;
      },clock});
    let added=0;const context=[];
    for(const message of messages){
      if(!activeFrom||signal.aborted)break;
      const result=await ingest(message);
      if(result.state!=='ignored')context.push(message);
      if(['created','review','command'].includes(result.state))added++;
    }
    return {added,context,replies,expected};
  },async afterReceive({replies,expected},signal){
    for(const event of replies??[]){
      if(signal.aborted||deliveryBinding()?.ref!==expected||!deliveryBinding()?.ready)break;
      await commands.deliverWechatReceipt(event,{send:body=>sendQueued(body,expected,signal)});
    }
  }});
  const status=()=>activeFrom?provider.status():current.weixin?{state:'paused',outbound:'unbound',...(owner.issue()?{issue:owner.issue()}:{})}:{state:'unbound',outbound:'unbound'};
  function deliveryBinding(){
    const account=current.weixin;
    if(!account||typeof account.user!=='string'||typeof account.bot!=='string')return null;
    const ref=createHash('sha256').update(JSON.stringify([account.bot,account.user])).digest('hex');
    return {ref,ready:Boolean(activeFrom&&current.receiveEnabled===true&&status().outbound==='ready')};
  }
  function sendQueued(body,expected,signal,requireReady=true){
    const promise=outgoing.then(()=>{
      const live=deliveryBinding();
      if(signal?.aborted||!activeFrom||!live||live.ref!==expected||requireReady&&!live.ready)fail(409,'微信回复连接未就绪');
      return provider.sendToSelf(body);
    });
    outgoing=promise.catch(()=>{});
    return promise;
  }
  const confirm=body=>{
    if(body?.handoffConfirmed!==true||Object.keys(body).some(key=>key!=='handoffConfirmed'))fail(409,'请先确认连接操作');
  };
  function stop(){pairing=null;activeFrom=0;provider.stop();owner.release();}
  function pause(){
    if(current.weixin&&current.receiveEnabled!==false)store.write(next=>{next.receiveEnabled=false;});
    stop();return status();
  }
  function activate(){
    owner.claim(identity(current.weixin),()=>{
      if(current.receiveEnabled!==true)store.write(next=>{next.receiveEnabled=true;});
    });
    activeFrom=current.enabledFrom;
    provider.start();
  }
  function boot(){
    if(!activeFrom&&current.weixin&&current.receiveEnabled===true&&Number.isSafeInteger(current.enabledFrom)&&current.enabledFrom>0){
      try{activate();}catch(error){if(!error.channelIssue)throw error;}
    }
    return status();
  }
  return {
    status,pause,boot,stop,deliveryBinding,
    sendScheduled(body,expected,signal){
      const target=deliveryBinding();
      if(target?.ref!==expected||!target?.ready)fail(409,'微信推送连接未就绪');
      return sendQueued(body,expected,signal);
    },
    async begin(body){
      confirm(body);
      if(current.weixin)fail(409,'已有绑定，请继续接收或先在本工作台断开');
      if(pairing?.starting)fail(409,'正在申请二维码，请稍后再试');
      const attempt=pairing={starting:true,id:null};
      activeFrom=clock();
      try{
        const result=await provider.begin();
        if(pairing!==attempt)fail(409,'扫码请求已取消');
        attempt.starting=false;attempt.id=result.id;
        return result;
      }catch(e){if(pairing===attempt)stop();throw e;}
    },
    async resume(body){
      confirm(body);
      if(!current.weixin)fail(409,'请先扫码绑定');
      if(!Number.isSafeInteger(current.enabledFrom)||current.enabledFrom<=0)fail(409,'无法证明此绑定的启用时间，请重新确认独立绑定');
      if(!activeFrom)activate();
      return status();
    },
    async poll(body){
      if(!activeFrom)fail(409,'尚未确认单端接入');
      if(!body||Object.keys(body).some(key=>!['id','pin'].includes(key)))fail(400,'无效扫码状态请求');
      const attempt=pairing;
      if(!attempt||!attempt.id||body.id!==attempt.id)return {status:'expired'};
      let result;
      try{result=await provider.poll(body);}
      catch(error){if(error.channelIssue&&pairing===attempt)stop();throw error;}
      if(pairing===attempt&& !['wait','scanned','pin'].includes(result.status)){
        pairing=null;
        if(result.status!=='confirmed'&&!current.weixin)stop();
      }
      return result;
    },
    cancel(body){
      if(pairing?.id&&body?.id===pairing.id){provider.cancel(body.id);pairing=null;if(!current.weixin)stop();}
      return {ok:true};
    },
    disconnect(){const state=provider.disconnect();stop();return state;},
    send(body){if(!activeFrom)fail(409,'请先手动开启接收');return sendQueued(body,deliveryBinding()?.ref,undefined,false);}
  };
}

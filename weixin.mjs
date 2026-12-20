import {createHash,randomBytes,randomUUID} from 'node:crypto';
import QRCode from './vendor/QRCode/index.js';
import errorLevel from './vendor/QRCode/QRErrorCorrectLevel.js';

const apiOrigin='https://ilinkai.weixin.qq.com';
const baseInfo={channel_version:'3.0.1/niuma-1.2.3',bot_agent:'NiumaCompass/1.2.3'};
const failure=(status,message)=>Object.assign(Error(message),{status});
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
function trustedOrigin(value) {
  const url=new URL(value);
  if(url.protocol!=='https:'||url.port||url.username||url.password||
    !url.hostname.endsWith('.weixin.qq.com')) throw Error('微信服务地址无效');
  return url.origin;
}
function renderQr(content) {
  if(!nonempty(content)||Buffer.byteLength(content)>2000) throw Error('二维码内容无效');
  const qr=new QRCode(-1,errorLevel.M);
  qr.addData(Buffer.from(content).toString('latin1'));
  qr.make();
  const size=qr.getModuleCount()+8;
  const path=[];
  for(let y=0;y<size-8;y++) {
    for(let x=0;x<size-8;x++) {
      if(qr.isDark(y,x)) path.push('M'+(x+4)+' '+(y+4)+'h1v1h-1z');
    }
  }
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+size+' '+size+
    '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path.join('')+'"/></svg>';
  return 'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
}

async function request(fetcher,origin,path,{body,token,signal,timeout=35000}={}) {
  const headers={'iLink-App-Id':'bot','iLink-App-ClientVersion':String(0x030001)};
  if(body) {
    headers['Content-Type']='application/json';
    headers.AuthorizationType='ilink_bot_token';
    headers['X-WECHAT-UIN']=Buffer.from(String(randomBytes(4).readUInt32BE())).toString('base64');
  }
  if(token) headers.Authorization='Bearer '+token;
  const result=await fetcher(origin+'/ilink/bot/'+path,{
    method:body?'POST':'GET',headers,redirect:'error',body:body?JSON.stringify(body):undefined,
    signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])
  });
  if(!result.ok) throw Error('微信服务请求失败');
  // Preserve 64-bit message IDs even when two messages differ only in the low bits.
  const payload=JSON.parse(await result.text(),(key,value,context)=>
    key==='message_id'&&typeof value==='number'&&!Number.isSafeInteger(value)?context?.source??null:value);
  if(!payload||typeof payload!=='object') throw Error('微信服务响应无效');
  if(payload.ret||payload.errcode) {
    const providerCode=[payload.errcode,payload.ret].find(code=>Number.isSafeInteger(code)&&code!==0);
    throw Object.assign(Error('微信请求未成功'),{rejected:true,expired:payload.ret===-14||payload.errcode===-14,providerCode});
  }
  return payload;
}

export function createWeixin({store,fetcher,receive,receiveBatch,afterReceive}) {
  let binding,reader,timer,sending;
  let state=store.read().weixin?'connecting':'unbound';
  function status() {
    const account=store.read().weixin;
    const outbound=!account||state==='expired'?'unbound':!account.contextToken?'needs-message':state==='connected'?'ready':'connecting';
    return {state,lastReceived:account?.lastReceived??'',outbound};
  }
  function stopReader() {
    clearTimeout(timer);
    reader?.abort();
    reader=null;
  }
  function cancel() {
    binding?.controller.abort();
    binding=null;
  }
  function start() {
    stopReader();
    if(!store.read().weixin) return;
    const controller=reader=new AbortController();
    const {signal}=controller;
    let delay=1000,timeout=40000;
    async function read() {
      const account=store.read().weixin;
      if(signal.aborted||!account) return;
      let wait=350;
      try {
        const response=await request(fetcher,trustedOrigin(account.origin),'getupdates',{
          body:{get_updates_buf:account.cursor,base_info:baseInfo},token:account.token,signal,timeout
        });
        if(signal.aborted) return;
        if(response.msgs!=null&&!Array.isArray(response.msgs)) throw Error('消息格式无效');
        const cursor=nonempty(response.get_updates_buf)?response.get_updates_buf:account.cursor;
        let scopedAdded;
        if(response.msgs?.length||cursor!==account.cursor) {
          scopedAdded=receiveBatch?await receiveBatch({user:account.user,bot:account.bot},response.msgs??[],signal):null;
          if(signal.aborted)return;
          const current=store.read().weixin;
          if(!current||current.token!==account.token||current.bot!==account.bot||current.user!==account.user)return;
          store.write(next=>{
            const added=receiveBatch?scopedAdded.added:receive(next,response.msgs??[]);
            for(const msg of receiveBatch?scopedAdded.context:(response.msgs??[])) {
              if(msg?.message_type!==1||msg.from_user_id!==account.user||msg.group_id||msg.delete_time_ms||
                (msg.to_user_id&&msg.to_user_id!==account.bot)||!nonempty(msg.context_token)||msg.context_token.length>4096) continue;
              const stamp=Number(msg.create_time_ms)||0;
              if(stamp<(next.weixin.contextAt??0)) continue;
              next.weixin.contextToken=msg.context_token;
              next.weixin.contextAt=stamp;
            }
            next.weixin.cursor=cursor;
            if(added) next.weixin.lastReceived=new Date().toISOString();
          });
        }
        state='connected';
        // Bound replies can use the first message's newly stored context.
        if(afterReceive&&scopedAdded&&!signal.aborted)await afterReceive(scopedAdded,signal).catch(()=>{});
        if(signal.aborted)return;
        delay=1000;
        const requested=Number(response.longpolling_timeout_ms);
        if(requested>0) timeout=Math.max(10000,Math.min(120000,requested+5000));
      } catch(error) {
        if(signal.aborted) return;
        if(error.expired) {state='expired';return;}
        state='retrying';
        wait=delay;
        delay=Math.min(60000,delay*2);
      }
      timer=setTimeout(read,wait);
      timer.unref();
    }
    void read();
  }
  async function begin() {
    if(store.read().weixin&&state!=='expired') throw failure(409,'已有微信连接，请先断开');
    cancel();
    const attempt=binding={id:randomUUID(),origin:apiOrigin,controller:new AbortController(),until:Date.now()+300000};
    try {
      const qr=await request(fetcher,apiOrigin,'get_bot_qrcode?bot_type=3',{
        body:{local_token_list:[]},signal:attempt.controller.signal,timeout:12000
      });
      if(binding!==attempt||!nonempty(qr.qrcode)) throw Error();
      attempt.code=qr.qrcode;
      return {id:attempt.id,image:renderQr(qr.qrcode_img_content)};
    } catch {
      if(binding===attempt) cancel();
      throw failure(502,'获取微信二维码失败，请检查罗盘服务能否连接 ilinkai.weixin.qq.com 后重试');
    }
  }
  async function poll({id,pin}) {
    const attempt=binding;
    if(!attempt||attempt.id!==id||Date.now()>attempt.until) return {status:'expired'};
    if(attempt.busy) throw failure(409,'扫码状态查询中');
    if(pin!==undefined&&(typeof pin!=='string'||!/^\d{1,12}$/.test(pin))) throw failure(400,'请输入手机显示的数字验证码');
    if(pin!==undefined) attempt.pin=pin;
    const params=new URLSearchParams({qrcode:attempt.code});
    if(attempt.pin) params.set('verify_code',attempt.pin);
    attempt.busy=true;
    try {
      const result=await request(fetcher,attempt.origin,'get_qrcode_status?'+params,{signal:attempt.controller.signal});
      if(binding!==attempt||Date.now()>attempt.until) return {status:'expired'};
      const {status}=result;
      if(status==='confirmed') {
        const {bot_token:token,ilink_bot_id:bot,ilink_user_id:user}=result;
        if(![token,bot,user].every(nonempty)) throw failure(502,'微信未返回完整绑定信息，请重新扫码');
        const origin=trustedOrigin(result.baseurl||apiOrigin);
        store.write(next=>{
          const old=next.weixin;
          const same=old?.bot===bot&&old?.user===user;
          next.weixin={token,bot,user,origin,cursor:same?old.cursor:'',lastReceived:same?old.lastReceived:''};
        });
        cancel();
        state='connected';
        start();
        return {status:'confirmed'};
      }
      if(status?.includes('need_verifycode')) {
        delete attempt.pin;
        return {status:'pin'};
      }
      if(status==='scaned_but_redirect') attempt.origin=trustedOrigin('https://'+result.redirect_host);
      if(status==='scaned'||status==='scaned_but_redirect') {
        delete attempt.pin;
        return {status:'scanned'};
      }
      if(['expired','verify_code_blocked','binded_redirect'].includes(status)) {
        cancel();
        return {status};
      }
      return {status:'wait'};
    } catch(error) {
      if(binding!==attempt) return {status:'expired'};
      if(error.status) throw error;
      if(error.name==='TimeoutError') return {status:'wait'};
      throw failure(502,'微信连接暂时中断，请重试');
    } finally {attempt.busy=false;}
  }
  async function sendToSelf(body) {
    const {id}=body;
    const text=body.test===true&&body.text===undefined?'【牛马罗盘】这是一条微信发送测试。':
      typeof body.text==='string'?body.text.trim():'';
    if(!Object.keys(body).every(key=>['id','text','test'].includes(key))||
      typeof id!=='string'||!/^[a-z0-9-]{16,100}$/i.test(id)||!text||text.length>2000) {
      throw failure(400,'请输入 1 至 2000 字的消息');
    }
    const hash=createHash('sha256').update(text).digest('hex');
    const existing=store.read().weixinSends?.find(row=>row.id===id);
    if(existing) {
      if(existing.hash!==hash) throw failure(409,'该次发送的内容已变更，请重新起草');
      return {status:existing.status==='sending'&&sending!==id?'unknown':existing.status,...(existing.providerCode!==undefined?{providerCode:existing.providerCode}:{})};
    }
    const account=store.read().weixin;
    if(!account||state==='expired') throw failure(409,'请先扫码连接你的微信');
    if(!account.contextToken) throw failure(409,'请先在你的微信里给 ClawBot 发一条消息，再试发送');
    if(state!=='connected'||!reader) throw failure(409,'微信正在重连，请稍后再发送');
    if(sending) throw failure(409,'上一条消息正在发送，请稍等');
    const origin=trustedOrigin(account.origin);
    const signal=reader.signal;
    store.write(next=>{
      // Save before starting the external call. A crash cannot silently resend.
      const recent=(next.weixinSends??[]).slice(-199);
      next.weixinSends=[...recent,{id,hash,status:'sending'}];
    });
    sending=id;
    let delivery='unknown',providerCode;
    try {
      const result=await request(fetcher,origin,'sendmessage',{
        body:{msg:{from_user_id:'',to_user_id:account.user,client_id:id,message_type:2,message_state:2,
          context_token:account.contextToken,item_list:[{type:1,text_item:{text}}]},base_info:baseInfo},
        token:account.token,signal,timeout:12000
      });
      if(result.ret===0||result.errcode===0) delivery='accepted';
    } catch(error) {
      if(error.rejected) {
        delivery=error.expired?'expired':'rejected';
        providerCode=error.providerCode;
        if(error.expired&&reader?.signal===signal) {
          state='expired';
          stopReader();
        }
      }
    } finally {
      try {
        store.write(next=>{
          const entry=next.weixinSends?.find(row=>row.id===id);
          if(entry) {
            entry.status=delivery;
            if(providerCode!==undefined) entry.providerCode=providerCode;
          }
        });
      } finally {sending=null;}
    }
    return {status:delivery,...(providerCode!==undefined?{providerCode}:{})};
  }
  function disconnect() {
    store.write(next=>{delete next.weixin;});
    cancel();
    stopReader();
    state='unbound';
    return status();
  }
  return {start,status,begin,poll,disconnect,sendToSelf,cancel:id=>{if(binding?.id===id) cancel();},stop(){cancel();stopReader();}};
}

import {requestWorkspaceJson,type RequestOptions} from './transport.ts'

interface ChannelStatus {
  issue?:'occupied'|'lock-unavailable'|'invalid-binding'
  capabilities?:{receive:'personal-text';send:'self'|'none';commandReceipts:boolean}
}
export interface WechatConnection extends ChannelStatus {state:string;outbound:string;lastReceived?:string}
export interface DingtalkConnection extends ChannelStatus {clientId:string;corpId:string;userId:string;hasSecret:boolean;dingtalk:string}
export interface DingtalkDraft {clientId:string;corpId:string;userId:string;clientSecret:string}
export interface HearingConnection {enabled:boolean;changedAt:number|null;automaticSync:false
  source?:'external-agent';receipts?:{meetings:number;tasks:number;lastReceiptAt:number|null}
}
export interface ChannelConnections {mode:'local'|'preview';wechat:WechatConnection|null;dingtalk:DingtalkConnection|null;hearing:HearingConnection|null;unavailable:string[]}
export interface WechatBinding {id:string;image:string}
export type WechatPollStatus='wait'|'scanned'|'pin'|'confirmed'|'expired'|'verify_code_blocked'|'binded_redirect'
export interface WechatReceipt {status:string;providerCode?:number|string}
export const wechatStates:Record<string,string>={unbound:'未绑定',expired:'授权已失效',connecting:'正在连接',connected:'已连接，自动接收中',retrying:'正在重连',paused:'接收已暂停，绑定仍保留'}
export const dingStates:Record<string,string>={unconfigured:'未配置',paused:'接收已暂停',connected:'已连接，自动接收中',connecting:'正在连接',disconnected:'连接已断开，等待重试','runtime-unavailable':'当前运行环境不支持连接'}
export const wechatOutbound:Record<string,string>={unbound:'未就绪','needs-message':'请先给已绑定的机器人发一条消息',connecting:'正在连接',ready:'可发送给本人'}
export const wechatReceipts:Record<string,string>={accepted:'微信接口已接收，请在微信对话查看。',unknown:'暂无法确认是否送达，请先核对微信，不要重复发送。',sending:'正在发送，请先核对微信。',expired:'微信授权已失效，请重新连接。',rejected:'微信拒绝了这次发送，请检查连接后再试。'}
export function dingtalkDraft(record:DingtalkConnection):DingtalkDraft {
  return {clientId:record.clientId,corpId:record.corpId,userId:record.userId,clientSecret:''}
}
export function sameDingtalkBinding(saved:DingtalkConnection,draft:DingtalkDraft){
  return draft.clientId.trim()===saved.clientId&&draft.corpId.trim()===saved.corpId&&draft.userId.trim()===saved.userId
}
export function dingtalkWrite(draft:DingtalkDraft,confirmed:boolean,saved?:DingtalkConnection){
  if(!confirmed)throw Error('请确认旧工作台已经停止接收。')
  const result={clientId:draft.clientId.trim(),corpId:draft.corpId.trim(),userId:draft.userId.trim(),clientSecret:draft.clientSecret.trim(),handoffConfirmed:true as const}
  if(!result.clientId||!result.corpId||!result.userId||(!result.clientSecret&&(!saved?.hasSecret||!sameDingtalkBinding(saved,draft))))throw Error('请填写完整的应用、企业及本人 ID；更换绑定必须填写密钥。')
  return result
}
export function wechatSendWrite(id:string,text:string|undefined,confirmed:boolean){
  if(!confirmed)throw Error('请确认只发送给本人微信。')
  if(!/^[a-z0-9-]{16,100}$/i.test(id))throw Error('发送凭证无效。')
  if(text===undefined)return {id,test:true as const}
  if(!text.trim()||text.trim().length>2000)throw Error('请输入 1 至 2000 字的消息。')
  return {id,text:text.trim()}
}
export function createChannelApi(options:RequestOptions={}){
  const ask=<T>(path:string,body?:object)=>requestWorkspaceJson<T>(path,body,options)
  const wx='/api/channels/weixin/',ding='/api/channels/dingtalk/',hearing='/api/settings/hearing-receiver'
  return {
    read:()=>ask<ChannelConnections>('/api/settings/connections'),
    begin:(confirmed:boolean)=>confirmed?ask<WechatBinding>(wx+'begin',{handoffConfirmed:true}):Promise.reject(Error('请确认单端接入。')),
    poll:(id:string,pin?:string)=>ask<{status:WechatPollStatus}>(wx+'poll',{id,...(pin!==undefined?{pin}:{} )}),
    cancel:(id:string)=>ask<{ok:boolean}>(wx+'cancel',{id}),
    resume:(confirmed:boolean)=>confirmed?ask<WechatConnection>(wx+'resume',{handoffConfirmed:true}):Promise.reject(Error('请确认单端接入。')),
    pause:()=>ask<WechatConnection>(wx+'pause',{}),
    disconnect:(confirmed:boolean)=>confirmed?ask<WechatConnection>(wx+'disconnect',{}):Promise.reject(Error('请确认断开连接。')),
    send:(id:string,text:string|undefined,confirmed:boolean)=>ask<WechatReceipt>(wx+'send',wechatSendWrite(id,text,confirmed)),
    saveDing:(draft:DingtalkDraft,confirmed:boolean,saved?:DingtalkConnection)=>ask<DingtalkConnection>(ding+'settings',dingtalkWrite(draft,confirmed,saved)),
    pauseDing:()=>ask<DingtalkConnection>(ding+'pause',{}),
    hearing:(action:'issue'|'revoke',confirmed:boolean)=>confirmed?ask<HearingConnection&{token?:string}>(hearing,{action,confirmed:true}):Promise.reject(Error('请确认听记授权变更。'))
  }
}
export const channelApi=createChannelApi()

export const qrImage=(image:string)=>typeof image==='string'&&image.length<=512*1024&&/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(image)?image:''
export interface BindingView {phase:'idle'|'requesting'|'waiting'|'scanned'|'pin'|'confirmed'|'failed';image:string;message:string}
export type BindingApi=Pick<ReturnType<typeof createChannelApi>,'begin'|'poll'|'cancel'>
const idle:BindingView={phase:'idle',image:'',message:''}
/** One pairing flow per mounted view. Ignore obsolete responses and abandon
 * their own (not another view's) attempt ID if an async begin returns late. */
export function createWechatBindingFlow(api:BindingApi,onView:(view:BindingView)=>void,delay=800){
  let epoch=0,attempt:string|undefined,timer:ReturnType<typeof setTimeout>|undefined,disposed=false,view=idle
  const paint=(next:BindingView)=>{view=next;if(!disposed)onView(next)}
  const clear=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined}
  const abandon=(id?:string)=>{if(id)void api.cancel(id).catch(()=>{})}
  function cancel(){epoch++;clear();const id=attempt;attempt=undefined;abandon(id);paint(idle)}
  function fail(n:number,message:string){
    if(n!==epoch||disposed)return
    clear();const id=attempt;attempt=undefined;abandon(id);paint({phase:'failed',image:'',message})
  }
  async function poll(n:number,pin?:string){
    const id=attempt
    if(n!==epoch||disposed||!id)return
    try{
      const result=await api.poll(id,pin)
      if(n!==epoch||disposed)return
      if(result.status==='confirmed'){attempt=undefined;paint({phase:'confirmed',image:'',message:'微信已连接。'});return}
      if(result.status==='pin'){paint({...view,phase:'pin',message:pin?'验证码未通过，请重新输入。':'请输入手机端显示的验证码。'});return}
      if(result.status==='scanned')paint({...view,phase:'scanned',message:'已扫码，请在微信确认连接。'})
      else if(result.status==='wait')paint({...view,phase:'waiting',message:'请用微信扫码并确认连接。'})
      else {fail(n,({expired:'二维码已过期，请重新获取。',verify_code_blocked:'验证次数过多，请稍后重试。',binded_redirect:'微信提示已绑定，请检查原有连接。'} as Record<string,string>)[result.status]??'微信绑定未完成。');return}
      timer=setTimeout(()=>void poll(n),delay)
    }catch(error){fail(n,error instanceof Error?error.message:'绑定状态读取失败。')}
  }
  async function begin(confirmed:boolean){
    if(!confirmed||disposed||['requesting','waiting','scanned','pin'].includes(view.phase))return
    const n=++epoch
    paint({phase:'requesting',image:'',message:'正在申请二维码…'})
    try{
      const result=await api.begin(true)
      if(n!==epoch||disposed){abandon(result.id);return}
      attempt=result.id
      const image=qrImage(result.image)
      if(!attempt||!image){fail(n,'二维码无效，请重新获取。');return}
      paint({phase:'waiting',image,message:'请用微信扫码并确认连接。'})
      void poll(n)
    }catch(error){fail(n,error instanceof Error?error.message:'二维码获取失败。')}
  }
  function verify(pin:string){
    if(view.phase!=='pin'||!/^\d{1,12}$/.test(pin))return
    paint({...view,phase:'waiting',message:'正在验证…'})
    void poll(epoch,pin)
  }
  return {begin,cancel,verify,dispose(){disposed=true;cancel()}}
}

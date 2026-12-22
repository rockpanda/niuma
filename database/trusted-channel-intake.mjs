// Only authenticated provider clients can submit envelopes. Parsers project
// the provider-specific identity and text; no URL, token or raw envelope escapes.
import {createHash} from 'node:crypto';

const cleanId=v=>typeof v==='string'&&v.length>0&&v.length<=240&&!/[\s\p{C}]/u.test(v);
const hash=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const adapters={
  weixin:{
    capabilities:{receive:'personal-text',send:'self',commandReceipts:true},
    parse(raw,{account,bot}){
      if(raw.message_type!==1||raw.from_user_id!==account||raw.to_user_id!==bot||raw.group_id||raw.delete_time_ms||
        !Array.isArray(raw.item_list)||!raw.item_list.length||raw.item_list.length>20||
        raw.item_list.some(i=>i?.type!==1||typeof i.text_item?.text!=='string'))return;
      return {id:raw.message_id,at:raw.create_time_ms,text:raw.item_list.map(i=>i.text_item.text).join('\n')};
    }
  },
  dingtalk:{
    capabilities:{receive:'personal-text',send:'none',commandReceipts:false},
    parse(raw,{account,corp,bot}){
      if(raw.conversationType!=='1'||raw.senderStaffId!==account||raw.chatbotCorpId!==corp||raw.chatbotUserId!==bot||raw.msgtype!=='text')return;
      return {id:raw.msgId,at:raw.createAt,text:raw.text?.content};
    }
  }
};

export function channelCapabilities(channel){
  if(!Object.hasOwn(adapters,channel))throw Error('未支持的渠道');
  return {...adapters[channel].capabilities};
}
export function channelScope({channel,account,bot,corp}={}){
  if(typeof channel!=='string'||!Object.hasOwn(adapters,channel)||!cleanId(account)||!cleanId(bot)||
    channel==='dingtalk'&&!cleanId(corp))throw Error('必须指定独立已核验的单聊身份');
  // Keep the v1.5 identity and source keys stable across migration.
  return 'verified-provider:'+hash([channel,corp??null,bot,account]);
}

export function createTrustedChannelIntake({binding,enabledFrom,receive,clock=Date.now}={}) {
  if(!binding||!Number.isSafeInteger(enabledFrom)||enabledFrom<=0||typeof receive!=='function')
    throw Error('必须指定独立已核验的单聊身份和明确生效时间');
  const identity={channel:binding.channel,account:binding.account,bot:binding.bot,corp:binding.corp};
  const scope=channelScope(identity),channel=identity.channel;
  return async raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return {state:'ignored'};
    let {id,at,text}=adapters[channel].parse(raw,identity)??{};
    if(typeof at==='string'&&/^\d{13}$/.test(at))at=Number(at);
    if(typeof id==='number'&&Number.isSafeInteger(id)&&id>0)id=String(id);
    const body=typeof text==='string'?text.trim():'';
    if(!cleanId(id)||!Number.isSafeInteger(at)||at<enabledFrom||at>clock()+30000||!body||body.length>4000)
      return {state:'ignored'};
    return receive({kind:channel,scope,id:'provider:'+hash([channel,id]),body});
  };
}

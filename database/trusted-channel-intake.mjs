// Only call from the authenticated provider client's inbound handler.
// This module never acquires a binding, starts a receiver, replies, or reads secrets.
import {createHash} from 'node:crypto';

const cleanId=v=>typeof v==='string'&&v.length>0&&v.length<=240&&!/[\s\p{C}]/u.test(v);
const hash=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export function createTrustedChannelIntake({binding,enabledFrom,receive,clock=Date.now}={}) {
  if(!binding||!['weixin','dingtalk'].includes(binding.channel)||!cleanId(binding.account)||!cleanId(binding.bot)||
    binding.channel==='dingtalk'&&!cleanId(binding.corp)||!Number.isSafeInteger(enabledFrom)||enabledFrom<=0||
    typeof receive!=='function')throw Error('必须指定独立已核验的单聊身份和明确生效时间');
  const {channel,account,bot,corp}=binding;
  const scope='verified-provider:'+hash([channel,corp??null,bot,account]);
  return async raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return {state:'ignored'};
    let id,at,text;
    if(channel==='weixin'){
      if(raw.message_type!==1||raw.from_user_id!==account||raw.to_user_id!==bot||raw.group_id||raw.delete_time_ms||
        !Array.isArray(raw.item_list)||!raw.item_list.length||raw.item_list.length>20||
        raw.item_list.some(i=>i?.type!==1||typeof i.text_item?.text!=='string'))return {state:'ignored'};
      id=raw.message_id;
      at=raw.create_time_ms;
      text=raw.item_list.map(i=>i.text_item.text).join('\n').trim();
    }else{
      if(raw.conversationType!=='1'||raw.senderStaffId!==account||raw.chatbotCorpId!==corp||raw.chatbotUserId!==bot||raw.msgtype!=='text')
        return {state:'ignored'};
      id=raw.msgId;
      at=raw.createAt;
      text=typeof raw.text?.content==='string'?raw.text.content.trim():'';
    }
    // Reject missing timestamps and old deliveries rather than guessing now.
    if(typeof at==='string'&&/^\d{13}$/.test(at))at=Number(at);
    if(typeof id==='number'&&Number.isSafeInteger(id)&&id>0)id=String(id);
    if(!cleanId(id)||!Number.isSafeInteger(at)||at<enabledFrom||at>clock()+30000||!text||text.length>4000)
      return {state:'ignored'};
    return receive({kind:channel,scope,id:'provider:'+hash([channel,id]),body:text});
  };
}

import {randomUUID} from 'node:crypto';
import {createChannelRehearsal} from './channel-rehearsal.mjs';

const malformed=()=>Object.assign(Error('只允许指定模拟场景，不接受账号、原文、收件人或发送正文'),{status:400});

// Simulation only: no imports of provider SDKs, network transports, settings
// or credentials. A browser can only request a fixed synthetic scenario.
export function createChannelRehearsalFixture(db,{clock=Date.now}={}) {
  const approvedAt=clock(),expiresAt=approvedAt+15*60000;
  const stages=Object.create(null);
  const make=(channel,mode)=>{
    const account='mock-'+channel+'-owner',bot='mock-'+channel+'-bot';
    const runner=createChannelRehearsal(db,{isolated:true,channel,trial:'trial-'+randomUUID(),account,bot,clock,approvedAt,expiresAt,
      deadlineMs:35,...(channel==='weixin'?{send:async ({recipient,bot:receiver})=>{
        if(recipient!==account||receiver!==bot)throw Error('fixture identity changed');
        if(mode==='unknown')return new Promise(()=>{});
        return {status:'accepted'};
      }}:{})});
    return {runner,event:{channel,account,bot,id:'single-synthetic-event',direct:true,text:runner.incoming}};
  };
  return async function run(input) {
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['scenario','action','confirmed'].includes(k))||
      !['weixin-accepted','weixin-unknown','dingtalk-inbound'].includes(input.scenario)||
      !['receive','send'].includes(input.action)||
      (input.action==='receive'&&Object.hasOwn(input,'confirmed'))||
      (input.action==='send'&&input.confirmed!==true))throw malformed();
    const slot=stages[input.scenario]??=make(input.scenario==='dingtalk-inbound'?'dingtalk':'weixin',
      input.scenario==='weixin-unknown'?'unknown':'accepted');
    const outcome=input.action==='receive'?await slot.runner.receiveVerified({...slot.event,at:clock()}):
      await slot.runner.sendOnce({confirmed:true});
    return {mode:'simulation',...outcome};
  };
}

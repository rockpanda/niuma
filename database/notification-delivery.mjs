import {inTransaction} from './sqlite.mjs';

// A reserved receipt is already marked unknown. On timeout, process interruption
// or ambiguous response, never retry that attempt. Only explicit rejection can retry.
export async function performNotificationDelivery(db,{jobs,send,type,body,lease,receipt,deliveryTimeoutMs}) {
  const controller=new AbortController();
  let timer,result;
  try {
    result=await Promise.race([
      Promise.resolve().then(()=>send({id:receipt.id,attempt:receipt.attempt,type,text:body},controller.signal)),
      new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({outcome:'unknown'});},deliveryTimeoutMs);})
    ]);
  }catch{result={outcome:'unknown'};}
  finally{clearTimeout(timer);}
  const outcome=result?.outcome;
  const code=typeof result?.code==='string'&&/^[A-Z0-9_]{1,48}$/.test(result.code)?result.code:'SEND_FAILED';
  const providerReceipt=typeof result?.receipt==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(result.receipt)?result.receipt:null;
  return inTransaction(db,()=>{
    if(outcome==='sent') {
      jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome,receipt:providerReceipt});
      jobs.complete(lease);
      return 'sent';
    }
    if(outcome==='failed') {
      jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome,code});
      jobs.fail({...lease,code,retryable:result.retryable===true});
      return 'failed';
    }
    jobs.settleNotification({id:receipt.id,attempt:receipt.attempt,outcome:'unknown'});
    jobs.fail({...lease,code:'DELIVERY_UNKNOWN',retryable:false});
    return 'unknown';
  });
}

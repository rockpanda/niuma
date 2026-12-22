// Fresh legacy import only: copy validated preferences, never a binding or a secret.
import {createNotificationSettings} from './notification-settings.mjs';
import {createReportDeliverySettings} from './report-delivery-settings.mjs';
import {effectiveWeeklyTemplate} from '../ai/report-template.mjs';
import {inTransaction} from './sqlite.mjs';

const isTime=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const isBool=v=>typeof v==='boolean';
const hour=v=>Number.isInteger(v)&&v>=1&&v<=168;
const isTemplate=v=>typeof v==='string'&&v.length<=4000&&!/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/.test(v);
export function importLegacyNotificationPreferences(db,cfg,{clock=Date.now}={}){
  const skipped=[];
  if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))return {notification:0,reports:0,skipped};
  const notification=createNotificationSettings(db,{clock}),reports=createReportDeliverySettings(db,{clock});
  function fields(service,checks){
    const {revision,...next}=service.read();
    if(revision!==0)return 0; // never overwrite a newer workspace preference
    for(const [key,validate] of Object.entries(checks)){
      if(!Object.hasOwn(cfg,key))continue;
      if(validate(cfg[key]))next[key]=cfg[key];
      else skipped.push(key);
    }
    if(Object.hasOwn(next,'first')&&next.first<next.second){
      const defaults=service.read();next.first=defaults.first;next.second=defaults.second;skipped.push('first/second');
    }
    if(Object.hasOwn(next,'weeklyTemplate'))next.weeklyTemplate=effectiveWeeklyTemplate(next.weeklyTemplate);
    return service.save({...next,expectedRevision:0}).revision;
  }
  return inTransaction(db,()=>{
    const n=fields(notification,{enabled:isBool,deadline:isBool,brief:isBool,first:hour,second:hour,clock:isTime});
    const r=fields(reports,{daily:isBool,dailyClock:isTime,dailyTemplate:isTemplate,weekly:isBool,weeklyDay:v=>Number.isInteger(v)&&v>=0&&v<=6,weeklyClock:isTime,weeklyTemplate:isTemplate});
    return {notification:n,reports:r,skipped};
  });
}

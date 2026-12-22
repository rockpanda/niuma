import {inTransaction} from './sqlite.mjs';
import {dailyTemplate,effectiveWeeklyTemplate} from '../ai/report-template.mjs';
const isTime=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const isTemplate=v=>typeof v==='string'&&v.length<=4000&&!/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/.test(v);
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
export const reportDeliveryDefaults=Object.freeze({daily:false,dailyClock:'22:00',dailyTemplate,
  weekly:false,weeklyClock:'22:00',weeklyDay:0,weeklyTemplate:effectiveWeeklyTemplate()});
const keys=Object.keys(reportDeliveryDefaults);
export function createReportDeliverySettings(db,{clock=Date.now,templates={},initial={}}={}){
  const defaults={...reportDeliveryDefaults,...initial,dailyTemplate:templates.daily??dailyTemplate,weeklyTemplate:templates.weekly??effectiveWeeklyTemplate()};
  const select=db.prepare('SELECT * FROM report_delivery_settings WHERE singleton=1');
  const upsert=db.prepare(`INSERT INTO report_delivery_settings VALUES(1,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,daily=excluded.daily,daily_clock=excluded.daily_clock,
    daily_template=excluded.daily_template,daily_since=excluded.daily_since,weekly=excluded.weekly,weekly_clock=excluded.weekly_clock,
    weekly_day=excluded.weekly_day,weekly_template=excluded.weekly_template,weekly_since=excluded.weekly_since`);
  function read(){
    const r=select.get();
    return r?{revision:r.revision,daily:!!r.daily,dailyClock:r.daily_clock,dailyTemplate:r.daily_template,weekly:!!r.weekly,
      weeklyClock:r.weekly_clock,weeklyDay:r.weekly_day,weeklyTemplate:r.weekly_template}:{revision:0,...defaults};
  }
  function save(input){
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length+1||
      !keys.every(k=>Object.hasOwn(input,k))||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
      !['daily','weekly'].every(k=>typeof input[k]==='boolean')||!isTime(input.dailyClock)||!isTime(input.weeklyClock)||
      !Number.isInteger(input.weeklyDay)||input.weeklyDay<0||input.weeklyDay>6||
      !isTemplate(input.dailyTemplate)||!isTemplate(input.weeklyTemplate))fail(400,'请选择有效日报、周报时间及模板（最多 4000 字）。');
    const next={...input,dailyTemplate:input.dailyTemplate.replace(/\r\n?/g,'\n').trim()||defaults.dailyTemplate,weeklyTemplate:input.weeklyTemplate.replace(/\r\n?/g,'\n').trim()||defaults.weeklyTemplate};
    return inTransaction(db,()=>{
      const row=select.get(),prev=read();
      if(prev.revision!==input.expectedRevision)fail(409,'另一处已更新报告设置，请刷新后保存。');
      if(keys.every(k=>prev[k]===next[k]))return prev;
      const now=clock();
      const dailyChanged=['daily','dailyClock','dailyTemplate'].some(k=>prev[k]!==next[k]);
      const weeklyChanged=['weekly','weeklyClock','weeklyDay','weeklyTemplate'].some(k=>prev[k]!==next[k]);
      upsert.run(prev.revision+1,+next.daily,next.dailyClock,next.dailyTemplate,dailyChanged?now:row?.daily_since??0,
        +next.weekly,next.weeklyClock,next.weeklyDay,next.weeklyTemplate,weeklyChanged?now:row?.weekly_since??0);
      return read();
    });
  }
  function schedulerPolicy(){
    const r=select.get(),s=read();
    return {dailyTime:s.daily?s.dailyClock:null,weeklyTime:s.weekly?s.weeklyClock:null,weeklyDay:s.weeklyDay,
      dailySince:r?.daily_since??0,weeklySince:r?.weekly_since??0,dailyTemplate:s.dailyTemplate,weeklyTemplate:s.weeklyTemplate};
  }
  return {read,save,schedulerPolicy,templateFor:kind=>read()[kind+'Template']};
}

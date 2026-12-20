import {inTransaction} from './sqlite.mjs';

export const notificationDefaults=Object.freeze({enabled:true,deadline:true,first:24,second:2,brief:true,clock:'22:00'});
const keys=Object.keys(notificationDefaults);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const isTime=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const hour=value=>Number.isInteger(value)&&value>=1&&value<=168;

export function createNotificationSettings(db,{clock=Date.now}={}) {
  const select=db.prepare('SELECT * FROM notification_settings WHERE singleton=1');
  const upsert=db.prepare(`INSERT INTO notification_settings VALUES(1,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,enabled=excluded.enabled,deadline=excluded.deadline,
    first_hours=excluded.first_hours,second_hours=excluded.second_hours,brief=excluded.brief,clock=excluded.clock,
    enabled_since=excluded.enabled_since,deadline_since=excluded.deadline_since,brief_since=excluded.brief_since`);
  function view(row) {
    return row?{revision:row.revision,enabled:!!row.enabled,deadline:!!row.deadline,first:row.first_hours,
      second:row.second_hours,brief:!!row.brief,clock:row.clock}:{revision:0,...notificationDefaults};
  }
  function read() {return view(select.get());}
  function save(input) {
    if(!input||typeof input!=='object'||Array.isArray(input)||
       Object.keys(input).length!==keys.length+1||!keys.every(key=>Object.hasOwn(input,key))||
       !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
       !['enabled','deadline','brief'].every(key=>typeof input[key]==='boolean')||
       !hour(input.first)||!hour(input.second)||input.first<input.second||!isTime(input.clock)) {
      fail(400,'请选择有效时间：提前量为 1–168 小时，第一次不能晚于第二次。');
    }
    return inTransaction(db,()=>{
      const row=select.get(), previous=view(row);
      if(previous.revision!==input.expectedRevision)fail(409,'另一处已更新设置。请重新读取后再保存。');
      if(keys.every(key=>input[key]===previous[key]))return previous;
      const now=clock();
      upsert.run(previous.revision+1,+input.enabled,+input.deadline,input.first,input.second,+input.brief,input.clock,
        previous.enabled!==input.enabled?now:row?.enabled_since??0,
        ['deadline','first','second'].some(key=>input[key]!==previous[key])?now:row?.deadline_since??0,
        ['brief','clock'].some(key=>input[key]!==previous[key])?now:row?.brief_since??0);
      return read();
    });
  }
  function schedulerPolicy() {
    const row=select.get(), settings=view(row);
    return {enabled:settings.enabled,leadHours:settings.deadline?[settings.first,settings.second]:[],
      dailyBriefTime:settings.brief?settings.clock:null, enabledSince:row?.enabled_since??0,
      deadlineSince:row?.deadline_since??0, briefSince:row?.brief_since??0};
  }
  return {read,save,schedulerPolicy};
}

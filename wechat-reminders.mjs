import {createHash} from 'node:crypto';
import intakeRules from './dist/intake-rules.js';
import {backgroundReminderRows,reportWithBackgroundTasks,ensureTaskNumbers} from './background-intake.mjs';

const HOUR=3600000, DAY=24*HOUR, CLOCK=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const weeklyHeadings=[
  '周报｜本周日期范围',
  '一、售前项目支撑',
  '二、产品需求与迭代',
  '三、产品方案建设',
  '四、内外部赋能／培训',
  '五、成果沉淀与复用',
  '六、行业交流与市场',
  '七、风险与阻塞',
  '八、下周计划'
];
const weeklyTemplateV1=[...weeklyHeadings,'同一项目内按「行动、实际进展、下一步」列要点。风险和计划有依据才写。'].join('\n');
const weeklyTemplate=[
  ...weeklyHeadings,
  '涉及项目的条目采用「项目名称：本周行动、实际进展或结果」的写法。每个栏目内同一项目合并为一条。',
  '使用素材已有的客户或项目全称。没有明确归属的事项直接写工作内容，风险和下周计划有依据才写。'
].join('\n');
const dailyTemplate=weeklyTemplate.replace('周报｜本周日期范围','日报｜报告日期').replace('下周计划','下一步安排')
  .replace('本周行动','今日行动').replace('下周计划','下一步安排');
const effectiveWeeklyTemplate=value=>!value||value===weeklyTemplateV1?weeklyTemplate:value;
const defaults={deadline:true,brief:true,weekly:false,first:24,second:2,clock:'22:00',weeklyDay:0,weeklyClock:'22:00',daily:false,dailyClock:'22:00'};
const sha=value=>createHash('sha256').update(value).digest('hex');
const canSendReceipt=(receipt,now)=>!receipt||receipt.status==='rejected'&&
  Number.isInteger(receipt.attempts)&&receipt.attempts<3&&now-receipt.at>=60000;

const day=ms=>new Date(ms+8*HOUR).toISOString().slice(0,10);
const todayAt=(date,time)=>Date.parse(date+'T'+time+':00+08:00');
function weeklySchedule(now,cfg) {
  const weekday=cfg.weeklyDay??defaults.weeklyDay;
  const time=cfg.weeklyClock??defaults.weeklyClock;
  const currentDay=new Date(day(now)+'T00:00:00Z').getUTCDay();
  const offset=(currentDay-weekday+7)%7;
  let scheduled=todayAt(day(now-offset*DAY),time);
  if(scheduled>now) scheduled-=7*DAY;
  return {at:scheduled,end:day(scheduled+((7-weekday)%7)*DAY)};
}
function previousSnapshot(current,previous,next) {
  if(!next) return null;
  return current&&current.end<next.end?current:previous??null;
}
function dailySchedule(now,cfg) {
  let at=todayAt(day(now),cfg.dailyClock??defaults.dailyClock);
  if(at>now) at-=DAY;
  return {at,end:day(at)};
}

const validDate=value=>value===''||typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&
  Number.isFinite(todayAt(value,'00:00'))&&day(todayAt(value,'00:00'))===value;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const validDevice=value=>typeof value==='string'&&/^[a-z0-9-]{16,100}$/i.test(value);
const binding=state=>state.weixin?.token?sha(JSON.stringify([state.weixin.bot,state.weixin.user,state.weixin.token])):'';
const line=(value,n)=>[...value.replace(/[\p{Cc}\p{Cf}]+/gu,' ').trim()].slice(0,n).join('');
function readRows(rows) {
  if(!Array.isArray(rows)) fail(400,'任务同步格式无效');
  const seen=new Set();
  return rows.map(row=>{
    if(!row||typeof row.id!=='string'||!row.id||row.id.length>240||seen.has(row.id)||typeof row.title!=='string'||!row.title.trim()||row.title.length>260||
      ![row.date,row.start,row.completed].every(validDate)||!(row.time===''||typeof row.time==='string'&&CLOCK.test(row.time))||
      !['done','work','touched'].every(key=>typeof row[key]==='boolean')) fail(400,'任务同步格式无效');
    seen.add(row.id);
    const {id,title,date,start,completed,time,done,work,touched}=row;
    return {id,title:line(title,120),date,start,completed,time,done,work,touched};
  });
}
function readTaskIds(value) {
  if(!Array.isArray(value)||value.length>20000||value.some(id=>typeof id!=='string'||!/^(?:hearing|im)-[a-f0-9-]{36}$/i.test(id))) {
    fail(400,'任务同步格式无效');
  }
  return [...new Set(value)];
}
function readReport(value,type) {
  if(value===undefined||value===null) return null;
  const {end,text,source,tooLong,projectNames=[]}=value;
  if(!end||!validDate(end)||type==='week'&&new Date(end+'T00:00:00Z').getUTCDay()!==0||
    typeof text!=='string'||text.length>20000||typeof source!=='string'||source.length>80000||
    typeof tooLong!=='boolean'||!Array.isArray(projectNames)||projectNames.length>200||
    projectNames.some(name=>typeof name!=='string'||!name.trim()||name.length>100||/[\r\n]/.test(name))) fail(400,'报告同步格式无效');
  const refs=value.taskRefs;
  if(refs!==undefined&&(!Array.isArray(refs)||refs.length>500||refs.some(row=>!row||
    typeof row.id!=="string"||!row.id||row.id.length>240||typeof row.title!=="string"||!row.title.trim()||row.title.length>160))) fail(400,'报告任务编号格式无效');
  const names=[...new Set(projectNames.map(name=>name.trim()))];
  return {end,text:text.trim(),source:source.trim(),tooLong,...(names.length?{projectNames:names}:{}),
    ...(value.taskIds===undefined?{}:{taskIds:readTaskIds(value.taskIds)}),
    ...(type==='day'&&refs?.length?{taskRefs:intakeRules.reportTaskRefs(refs)}:{})};
}
function displayRows(rows,numbers,labels=false) {
  return rows.length?rows.slice(0,7).map(row=>'• '+[intakeRules.taskReference(numbers[row.id]),line(row.title,58)].filter(Boolean).join(' ')+(labels&&row.date&&row.time?'（'+row.time+' 截止）':''))
    .concat(rows.length>7?['另有 '+(rows.length-7)+' 项，请在罗盘查看。']:[]).join('\n'):'暂无';
}
function onDay(row,date) {
  const first=row.start||row.date,last=row.date||row.start;
  return Boolean(first&&last&&first<=date&&date<=last);
}
function digest(rows,date,tomorrow,numbers) {
  const work=rows.filter(row=>row.work);
  const finished=work.filter(row=>row.done&&row.completed===date);
  const current=work.filter(row=>!row.done&&(onDay(row,date)||row.touched));
  const next=work.filter(row=>!row.done&&onDay(row,tomorrow)).sort((a,b)=>a.time.localeCompare(b.time));
  return '【牛马罗盘】'+date.slice(5)+' 工作简报\n\n今日完成 '+finished.length+' 项\n'+displayRows(finished,numbers)+
    '\n\n今日未完成 '+current.length+' 项\n'+displayRows(current,numbers)+
    '\n\n明日安排 '+next.length+' 项\n'+displayRows(next,numbers,true);
}
export function createWechatReminders({store,weixin,clock=Date.now,polishWeekly,weeklyReady=()=>false,polishDaily,dailyReady=()=>false,backgroundIntake=false}) {
  let busy=false,timer;
  function status(device) {
    const state=store.read(), cfg=state.wechatReminder;
    const {device:source,account,since,weeklySince,dailySince,...safe}=cfg??{};
    const enabled=cfg?.enabled===true&&Boolean(account)&&account===binding(state);
    const now=clock();
    return {...defaults,...safe,enabled,backgroundIntake,
      weeklyNextAt:enabled&&cfg.weekly?weeklySchedule(now,cfg).at+7*DAY:0,
      dailyNextAt:enabled&&cfg.daily?dailySchedule(now,cfg).at+DAY:0,
      boundSource:Boolean(source),source:typeof source==='string'&&source===device,lastSync:state.wechatReminderSnapshot?.at??0,
      outbound:weixin.status().outbound,last:state.wechatReminderLast??null,
      weeklyModelConfigured:weeklyReady(),weeklyTemplate:effectiveWeeklyTemplate(cfg?.weeklyTemplate),
      weeklyLast:state.wechatWeeklyLast??null,dailyModelConfigured:dailyReady(),dailyTemplate:cfg?.dailyTemplate||dailyTemplate,
      dailyLast:state.wechatDailyLast??null};
  }
  function configure(body) {
    if(!validDevice(body.device)||!['enabled','deadline','brief'].every(key=>typeof body[key]==='boolean')||
      ![body.first,body.second].every(v=>Number.isSafeInteger(v)&&v>=1&&v<=168)||body.first<=body.second||
      typeof body.clock!=='string'||!CLOCK.test(body.clock)) fail(400,'请输入有效时间，第一次提前量须大于第二次');
    const current=store.read(), previous=current.wechatReminder;
    const account=binding(current);
    if(body.enabled&&(!account||['unbound','needs-message'].includes(weixin.status().outbound))) {
      fail(409,'请先绑定微信，并用微信给机器人发一条消息');
    }
    if(body.weekly!==undefined&&typeof body.weekly!=='boolean'||
      body.weeklyTemplate!==undefined&&(typeof body.weeklyTemplate!=='string'||body.weeklyTemplate.length>4000)) fail(400,'周报设置无效');
    if(body.weeklyDay!==undefined&&(!Number.isInteger(body.weeklyDay)||body.weeklyDay<0||body.weeklyDay>6)||
      body.weeklyClock!==undefined&&(typeof body.weeklyClock!=='string'||!CLOCK.test(body.weeklyClock))) {
      fail(400,'请选择有效的周报发送星期和时间');
    }
    if(body.daily!==undefined&&typeof body.daily!=='boolean'||
      body.dailyClock!==undefined&&(typeof body.dailyClock!=='string'||!CLOCK.test(body.dailyClock))||
      body.dailyTemplate!==undefined&&(typeof body.dailyTemplate!=='string'||body.dailyTemplate.length>4000)) fail(400,'日报设置无效');
    const daily=body.daily??previous?.daily??false;
    const dailyClock=body.dailyClock??previous?.dailyClock??defaults.dailyClock;
    const dailyTemplate=body.dailyTemplate?.trim()??previous?.dailyTemplate??'';
    const weekly=body.weekly??previous?.weekly??false;
    const weeklyDay=body.weeklyDay??previous?.weeklyDay??defaults.weeklyDay;
    const weeklyClock=body.weeklyClock??previous?.weeklyClock??defaults.weeklyClock;
    const template=body.weeklyTemplate?.trim()??previous?.weeklyTemplate??'';
    if(body.enabled&&!body.deadline&&!body.brief&&!weekly&&!daily) fail(400,'请选择至少一种通知');
    const {enabled,deadline,brief,first,second,clock:sendTime,device}=body;
    const same=previous?.enabled&&previous.device===device&&previous.account===account;
    const rows=enabled?readRows(body.rows):null;
    const snapshot=same?current.wechatReminderSnapshot:null;
    const taskIds=body.taskIds===undefined?snapshot?.taskIds:readTaskIds(body.taskIds);
    const week=enabled&&weekly?(body.week===undefined?snapshot?.week??null:readReport(body.week,'week')):null;
    const dailyReport=enabled&&daily?(body.dailyReport===undefined?snapshot?.dailyReport??null:readReport(body.dailyReport,'day')):null;
    const at=clock();
    const changed=!same||previous.deadline!==deadline||previous.brief!==brief||
      previous.first!==first||previous.second!==second||previous.clock!==sendTime;
    const sameSchedule=same&&previous.weekly&&(previous.weeklyDay??defaults.weeklyDay)===weeklyDay&&
      (previous.weeklyClock??defaults.weeklyClock)===weeklyClock;
    const sameDaily=same&&previous.daily&&(previous.dailyClock??defaults.dailyClock)===dailyClock;
    store.write(next=>{
      next.wechatReminder={enabled,deadline,brief,first,second,clock:sendTime,device,account,since:changed?at:previous.since,
        weekly,weeklyDay,weeklyClock,weeklyTemplate:template,weeklySince:sameSchedule?previous.weeklySince??previous.since:at,
        daily,dailyClock,dailyTemplate,dailySince:sameDaily?previous.dailySince??previous.since:at};
      if(enabled) next.wechatReminderSnapshot={at,day:day(at),rows,week,dailyReport,taskIds,
        previousWeek:previousSnapshot(snapshot?.week,snapshot?.previousWeek,week),
        previousDaily:previousSnapshot(snapshot?.dailyReport,snapshot?.previousDaily,dailyReport)};
      else delete next.wechatReminderSnapshot;
    });
    return status(device);
  }
  function sync(body) {
    const state=store.read(),cfg=state.wechatReminder;
    if(!cfg?.enabled||cfg.account!==binding(state)||cfg.device!==body.device) return status(body.device);
    const rows=readRows(body.rows),at=clock();
    const snap=state.wechatReminderSnapshot;
    const taskIds=body.taskIds===undefined?snap?.taskIds:readTaskIds(body.taskIds);
    const week=cfg.weekly?(body.week===undefined?snap?.week??null:readReport(body.week,'week')):null;
    const dailyReport=cfg.daily?(body.dailyReport===undefined?snap?.dailyReport??null:readReport(body.dailyReport,'day')):null;
    if(snap?.day!==day(at)||JSON.stringify(snap?.rows)!==JSON.stringify(rows)||JSON.stringify(snap?.week)!==JSON.stringify(week)||
      JSON.stringify(snap?.dailyReport)!==JSON.stringify(dailyReport)||JSON.stringify(snap?.taskIds)!==JSON.stringify(taskIds)) {
      store.write(next=>{next.wechatReminderSnapshot={at,day:day(at),rows,week,dailyReport,taskIds,
        previousWeek:previousSnapshot(snap?.week,snap?.previousWeek,week),
        previousDaily:previousSnapshot(snap?.dailyReport,snap?.previousDaily,dailyReport)};});
    }
    return status(body.device);
  }
  function disconnect() {
    if(!store.read().wechatReminder?.enabled) return;
    store.write(next=>{
      next.wechatReminder.enabled=false;
      delete next.wechatReminderSnapshot;
    });
  }
  const reportTypes={
    week:{label:'周报',key:'weekly',source:'week',previous:'previousWeek',last:'wechatWeeklyLast',drafts:'wechatWeeklyDrafts',
      schedule:weeklySchedule,ready:weeklyReady,polish:polishWeekly,template:cfg=>effectiveWeeklyTemplate(cfg.weeklyTemplate)},
    day:{label:'日报',key:'daily',source:'dailyReport',previous:'previousDaily',last:'wechatDailyLast',drafts:'wechatDailyDrafts',
      schedule:dailySchedule,ready:dailyReady,polish:polishDaily,template:cfg=>cfg.dailyTemplate||dailyTemplate}
  };
  function materialFor(type,state,end) {
    const snap=state.wechatReminderSnapshot;
    const report=[snap?.[type.source],snap?.[type.previous]].find(row=>row?.end===end);
    return backgroundIntake?reportWithBackgroundTasks(state,snap,report,type.key==='weekly'?'week':'day',end):report;
  }
  function reportDraft(type,end) {
    return validDate(end)&&end?store.read()[reportTypes[type].drafts]?.[end]??null:null;
  }
  function saveDraft(type,end,draft) {
    store.write(next=>{(next[type.drafts]??={})[end]=draft;});
    return draft;
  }
  async function renderReport(type,report,template) {
    const {end,text:raw,source,projectNames}=report;
    const start=type.key==='weekly'?day(todayAt(end,'12:00')-6*DAY):end;
    const {text}=await type.polish({start,end,text:raw,source,template,...(projectNames?.length?{projectNames}:{})});
    const body=type.label+'｜'+(start===end?end:start+' 至 '+end)+'\n\n'+text.trim();
    if(!text.trim()||body.length>1970) fail(502,'模型未返回有效正文，或正文超出微信长度');
    return {body,generatedAt:clock()};
  }
  async function previewReport(key,input,template,{save=false}={}) {
    const type=reportTypes[key];
    const report=readReport(input,key);
    if(!report?.text||report.tooLong) fail(400,'本期素材为空或过长，请先检查报告素材');
    if(!type.ready()) fail(503,'请先配置'+type.label+'写作模型');
    const draft=await renderReport(type,report,template);
    if(save) return {draft:saveDraft(type,report.end,draft)};
    return {text:'【牛马罗盘｜'+type.label+'发送测试】\n'+draft.body};
  }
  function hasPendingTasks(state,type,end) {
    const start=type.key==='weekly'?day(todayAt(end,'12:00')-6*DAY):end;
    const starts=when=>{
      const timestamp=Date.parse(when);
      if(!Number.isFinite(timestamp)) return false;
      const date=day(timestamp);
      return date>=start&&date<=end;
    };
    const deleted=new Set((state.hearingRecords??[]).filter(record=>record.deletedAt).map(record=>record.id));
    return (state.hearing??[]).some(task=>task.status==='pending'&&(!backgroundIntake||!task.intakeTask)&&!deleted.has(task.recordId)&&starts(task.created))||
      (state.imIntake??[]).some(row=>row.status==='ready'&&(!backgroundIntake||!row.intakeTask)&&starts(row.created));
  }
  async function prepareReport(type,cfg,state,now,{end,at}) {
    const previous=store.read()[type.last];
    const attempts=previous?.end===end?previous.attempts??0:0;
    const mark=(status,count=attempts)=>{
      if(previous?.end!==end||previous.status!==status||previous.attempts!==count) {
        store.write(next=>{next[type.last]={at:clock(),end,status,attempts:count};});
      }
    };
    const report=materialFor(type,state,end);
    if(report?.end!==end||hasPendingTasks(state,type,end)) {mark('awaiting-sync');return;}
    if(report.tooLong) {mark('too-long');return;}
    if(!report.text) {mark('empty');return;}
    if(!type.ready()) {mark('model-unconfigured');return;}
    if(attempts>=3||previous?.end===end&&previous.status==='model-failed'&&now-previous.at<60000) return;
    try {
      const template=type.template(cfg);
      const draft=await renderReport(type,report,template);
      const latest=store.read(),config=latest.wechatReminder;
      if(!config?.enabled||!config[type.key]||config.device!==cfg.device||config.account!==cfg.account||
        binding(latest)!==cfg.account||type.template(config)!==template||
        config[type.key+'Since']!==cfg[type.key+'Since']||type.schedule(clock(),config).at!==at||
        hasPendingTasks(latest,type,end)||
        JSON.stringify(materialFor(type,latest,end))!==JSON.stringify(report)||clock()>=at+HOUR) return;
      saveDraft(type,end,draft);
      const refs=type.key==='daily'?report.taskRefs??[]:[];
      const numbers=refs.length?ensureTaskNumbers(store,refs.map(row=>row.id)):{};
      return '【牛马罗盘】'+intakeRules.appendReportTaskRefs(draft.body,refs,1970,id=>numbers[id]);
    } catch {
      mark('model-failed',attempts+1);
    }
  }
  async function run() {
    if(busy||weixin.status().outbound!=='ready') return;
    const state=store.read(),cfg=state.wechatReminder,snap=state.wechatReminderSnapshot,now=clock();
    if(!cfg?.enabled||!snap||!cfg.account||cfg.account!==binding(state)) return;
    const receipts=state.wechatReminderReceipts??{};
    const date=day(now),tomorrow=day(now+DAY);
    const baseRows=snap.day===date?snap.rows:snap.rows.map(row=>({...row,touched:false}));
    const rows=backgroundIntake?[...baseRows,...backgroundReminderRows(state,snap,date)]:baseRows;
    const dueBrief=todayAt(date,cfg.clock);
    const briefKey=sha('brief:'+date);
    const jobs=[];
    if(cfg.brief&&!cfg.daily&&dueBrief>=cfg.since&&now>=dueBrief&&now<dueBrief+HOUR&&date===day(dueBrief)&&canSendReceipt(receipts[briefKey],now)) {
      jobs.push({keys:[briefKey],text:digest(rows,date,tomorrow,ensureTaskNumbers(store,rows.filter(row=>row.work).map(row=>row.id))),kind:'brief'});
    }
    if(cfg.deadline) {
      const batches=new Map();
      for(const row of rows) {
        if(row.done||!row.date||!row.time) continue;
        const deadline=todayAt(row.date,row.time);
        if(now>=deadline) continue;
        for(const offset of [cfg.first,cfg.second]) {
          const at=deadline-offset*HOUR,key=sha(JSON.stringify(['due',row.id,deadline,offset]));
          if(at<cfg.since||now<at||now>=at+30*60000||!canSendReceipt(receipts[key],now)) continue;
          const batch=batches.get(offset)??[];
          batch.push({key,row});batches.set(offset,batch);
        }
      }
      for(const [offset,batch] of batches) {
        batch.sort((a,b)=>(a.row.date+a.row.time).localeCompare(b.row.date+b.row.time));
        const limit=15;
        for(let i=0;i<batch.length;i+=limit) {
          const entries=batch.slice(i,i+limit);
          jobs.push({kind:'deadline',keys:entries.map(entry=>entry.key),
            text:'【牛马罗盘】截止前 '+offset+' 小时提醒\n'+entries.map(({row})=>
              '• '+line(row.title,72)+'（'+row.date.slice(5)+' '+row.time+' 截止）').join('\n')});
        }
      }
    }
    const dueReports=Object.values(reportTypes).filter(type=>cfg[type.key]).map(type=>{
      const schedule=type.schedule(now,cfg);
      return {type,schedule,receipt:sha(type.key+':'+schedule.end)};
    }).filter(({type,schedule,receipt})=>schedule.at>=(cfg[type.key+'Since']??cfg.since)&&
      now>=schedule.at&&now<schedule.at+HOUR&&canSendReceipt(receipts[receipt],now)).sort((a,b)=>a.schedule.at-b.schedule.at);
    let job=jobs[0];
    if(!job&&!dueReports.length) return;
    busy=true;
    try {
      if(!job) {
        for(const {type,schedule,receipt} of dueReports) {
          const text=await prepareReport(type,cfg,state,now,schedule);
          if(text&&weixin.status().outbound==='ready') {
            job={keys:[receipt],text,kind:type.key,reportLast:type.last,end:schedule.end};
            break;
          }
        }
        if(!job) return;
      }
      const previous=store.read().wechatReminderReceipts??{};
      if(job.keys.some(key=>!canSendReceipt(previous[key],now))) return;
      const attempts=Object.fromEntries(job.keys.map(key=>[key,(previous[key]?.attempts??0)+1]));
      const attempt=Math.max(...Object.values(attempts));
      // A provider rejection has a new attempt ID. Unknown delivery remains terminal.
      const id='auto-'+sha(job.keys.join(':')+(attempt===1?'':':retry:'+attempt)).slice(0,56);
      store.write(next=>{
        next.wechatReminderReceipts=Object.fromEntries(Object.entries(previous).filter(([,item])=>item.at>now-8*DAY));
        for(const key of job.keys) next.wechatReminderReceipts[key]={at:now,status:'unknown',attempts:attempts[key]};
      });
      let result;
      try {
        result=await weixin.sendToSelf({id,text:job.text});
      } catch(error) {
        if(error.status===409) {
          // No request was dispatched. Keep earlier rejection receipts for retry accounting.
          store.write(next=>{
            for(const key of job.keys) {
              if(previous[key]) next.wechatReminderReceipts[key]=previous[key];
              else delete next.wechatReminderReceipts[key];
            }
          });
          return;
        }
        result={status:'unknown'};
      }
      store.write(next=>{
        const delivery=result.status==='sending'?'unknown':result.status;
        const details={status:delivery,...(Number.isSafeInteger(result.providerCode)?{providerCode:result.providerCode}:{})};
        for(const key of job.keys) next.wechatReminderReceipts[key]={at:now,...details,attempts:attempts[key]};
        next.wechatReminderLast={at:now,kind:job.kind,...details,sendAttempts:attempt};
        if(job.reportLast) next[job.reportLast]={at:now,end:job.end,...details,attempts:0,sendAttempts:attempt};
      });
    } finally {busy=false;}
  }
  return {status,configure,sync,disconnect,previewReport,reportDraft,weeklyDraft:end=>reportDraft("week",end),run,start(){
    clearInterval(timer);
    timer=setInterval(()=>void run().catch(()=>{}),15000);
    timer.unref();
  },stop(){clearInterval(timer);}};
}

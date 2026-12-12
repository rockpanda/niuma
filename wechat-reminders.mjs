import {createHash} from 'node:crypto';

const HOUR=3600000, DAY=24*HOUR, CLOCK=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const defaults={deadline:true,brief:true,first:24,second:2,clock:'22:00'};
const sha=value=>createHash('sha256').update(value).digest('hex');
const day=ms=>new Date(ms+8*HOUR).toISOString().slice(0,10);
const todayAt=(date,time)=>Date.parse(date+'T'+time+':00+08:00');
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
function displayRows(rows,labels=false) {
  return rows.length?rows.slice(0,7).map(row=>'• '+line(row.title,58)+(labels&&row.date&&row.time?'（'+row.time+' 截止）':''))
    .concat(rows.length>7?['另有 '+(rows.length-7)+' 项，请在罗盘查看。']:[]).join('\n'):'暂无';
}
function onDay(row,date) {
  const first=row.start||row.date,last=row.date||row.start;
  return Boolean(first&&last&&first<=date&&date<=last);
}
function digest(rows,date,tomorrow) {
  const work=rows.filter(row=>row.work);
  const finished=work.filter(row=>row.done&&row.completed===date);
  const current=work.filter(row=>!row.done&&(onDay(row,date)||row.touched));
  const next=work.filter(row=>!row.done&&onDay(row,tomorrow)).sort((a,b)=>a.time.localeCompare(b.time));
  return '【牛马罗盘】'+date.slice(5)+' 工作简报\n\n今日完成 '+finished.length+' 项\n'+displayRows(finished)+
    '\n\n今日未完成 '+current.length+' 项\n'+displayRows(current)+
    '\n\n明日安排 '+next.length+' 项\n'+displayRows(next,true);
}
export function createWechatReminders({store,weixin,clock=Date.now}) {
  let busy=false,timer;
  function status(device) {
    const state=store.read(), cfg=state.wechatReminder;
    const {device:source,account,since,...safe}=cfg??{};
    return {...defaults,...safe,enabled:cfg?.enabled===true&&account===binding(state)&&Boolean(account),
      boundSource:Boolean(source),source:typeof source==='string'&&source===device,lastSync:state.wechatReminderSnapshot?.at??0,
      outbound:weixin.status().outbound,last:state.wechatReminderLast??null};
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
    if(body.enabled&&!body.deadline&&!body.brief) fail(400,'请选择至少一种通知');
    const {enabled,deadline,brief,first,second,clock:sendTime,device}=body;
    const same=previous?.enabled&&previous.device===device&&previous.account===account;
    const rows=enabled?readRows(body.rows):null;
    const at=clock();
    const changed=!same||previous.deadline!==deadline||previous.brief!==brief||
      previous.first!==first||previous.second!==second||previous.clock!==sendTime;
    store.write(next=>{
      next.wechatReminder={enabled,deadline,brief,first,second,clock:sendTime,device,account,since:changed?at:previous.since};
      if(enabled) next.wechatReminderSnapshot={at,day:day(at),rows};
      else delete next.wechatReminderSnapshot;
    });
    return status(device);
  }
  function sync(body) {
    const state=store.read(),cfg=state.wechatReminder;
    if(!cfg?.enabled||cfg.account!==binding(state)||cfg.device!==body.device) return status(body.device);
    const rows=readRows(body.rows),at=clock();
    const snap=state.wechatReminderSnapshot;
    if(snap?.day!==day(at)||JSON.stringify(snap?.rows)!==JSON.stringify(rows)) {
      store.write(next=>{next.wechatReminderSnapshot={at,day:day(at),rows};});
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
  async function run() {
    if(busy||weixin.status().outbound!=='ready') return;
    const state=store.read(),cfg=state.wechatReminder,snap=state.wechatReminderSnapshot,now=clock();
    if(!cfg?.enabled||!snap||!cfg.account||cfg.account!==binding(state)) return;
    const receipts=state.wechatReminderReceipts??{};
    const date=day(now),tomorrow=day(now+DAY);
    const dueBrief=todayAt(date,cfg.clock);
    const briefKey=sha('brief:'+date);
    const jobs=[];
    if(cfg.brief&&dueBrief>=cfg.since&&now>=dueBrief&&now<dueBrief+HOUR&&date===day(dueBrief)&&!receipts[briefKey]) {
      const rows=snap.day===date?snap.rows:snap.rows.map(row=>({...row,touched:false}));
      jobs.push({keys:[briefKey],text:digest(rows,date,tomorrow),kind:'brief'});
    }
    if(cfg.deadline) {
      const batches=new Map();
      for(const row of snap.rows) {
        if(row.done||!row.date||!row.time) continue;
        const deadline=todayAt(row.date,row.time);
        if(now>=deadline) continue;
        for(const offset of [cfg.first,cfg.second]) {
          const at=deadline-offset*HOUR,key=sha(JSON.stringify(['due',row.id,deadline,offset]));
          if(at<cfg.since||now<at||now>=at+30*60000||receipts[key]) continue;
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
    const job=jobs[0];
    if(!job) return;
    busy=true;
    const id='auto-'+sha(job.keys.join(':')).slice(0,56);
    try {
      store.write(next=>{
        next.wechatReminderReceipts=Object.fromEntries(Object.entries(receipts).filter(([,item])=>item.at>now-8*DAY));
        for(const key of job.keys) next.wechatReminderReceipts[key]={at:now,status:'unknown'};
      });
      let result;
      try {
        result=await weixin.sendToSelf({id,text:job.text});
      } catch(error) {
        if(error.status===409) {
          // The send path rejected before dispatching (e.g. a manual send in progress).
          store.write(next=>{for(const key of job.keys) delete next.wechatReminderReceipts[key];});
          return;
        }
        result={status:'unknown'};
      }
      store.write(next=>{
        const delivery=result.status==='sending'?'unknown':result.status;
        for(const key of job.keys) next.wechatReminderReceipts[key]={at:now,status:delivery};
        next.wechatReminderLast={at:now,kind:job.kind,status:delivery};
      });
    } finally {busy=false;}
  }
  return {status,configure,sync,disconnect,run,start(){
    clearInterval(timer);
    timer=setInterval(()=>void run().catch(()=>{}),15000);
    timer.unref();
  },stop(){clearInterval(timer);}};
}

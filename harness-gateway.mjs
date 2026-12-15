import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(s).digest('hex');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
const tokenPattern=/^[A-Za-z0-9_-]{32,512}$/;
const devicePattern=/^[A-Za-z0-9-]{16,100}$/;
const uuid=/^[a-f0-9-]{36}$/i;
const statusSet=['pending','doing','waiting','done','closed'];
const record=(v)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const clean=(v,n,empty=false)=>typeof v==='string'&&v.length<=n&&(empty||!!v.trim())&&!v.includes('\0');
const num=(v)=>Number.isSafeInteger(v)&&v>0;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const time=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const invalid=()=>fail(400,'Harness 参数格式无效');
function array(rows,cap,fn){
  if(!Array.isArray(rows)||rows.length>cap) invalid();
  return rows.map(fn);
}
function catalogRow(v){
  if(!record(v)||!clean(v.id,240)||!clean(v.name,240)) invalid();
  return {id:v.id,name:v.name};
}
function taskRow(v){
  if(!record(v)||!clean(v.id,240)||!num(v.number)||!clean(v.title,260)||!statusSet.includes(v.status)||
    !clean(v.listId??'',240,true)||!clean(v.projectId??'',240,true)||(v.dueDate&&!date(v.dueDate))||(v.dueTime&&!time(v.dueTime))) invalid();
  return {id:v.id,number:v.number,title:v.title,status:v.status,listId:v.listId??'',projectId:v.projectId??'',dueDate:v.dueDate||'',dueTime:v.dueTime||''};
}
function reportRow(v){
  if(!record(v)||!['day','week'].includes(v.kind)||!date(v.date)||!clean(v.body,24000,true)||!clean(v.title??'',260,true)) invalid();
  return {kind:v.kind,date:v.date,title:v.title??'',body:v.body};
}
const unique=(items,k)=>new Set(items.map(v=>v[k])).size===items.length;
const actionFields={
  create:['title','notes','dueDate','dueTime','projectId','listId'],
  update:['number','title','progress','notes','dueDate','dueTime','stage'],
  complete:['number','result'],close:['number','result'],reopen:['number'],
  assign:['number','projectId','listId'],
  create_list:['title'],rename_list:['title','listId'],
  create_project:['title'],rename_project:['title','projectId'],
  save_report_draft:['kind','date','body','overwrite']
};
const resourceKinds={create_list:'list',rename_list:'list',create_project:'project',rename_project:'project',save_report_draft:'report'};
function normalizeCommand(body){
  if(body.confirmed!==true||!clean(body.idempotencyKey,120)||!/^[A-Za-z0-9:_-]{8,120}$/.test(body.idempotencyKey)||!Object.hasOwn(actionFields,body.action)) invalid();
  const {action}=body, fields=actionFields[action], out={action};
  if(Object.keys(body).some(k=>!['confirmed','idempotencyKey','action',...fields].includes(k))) invalid();
  for(const k of fields){
    if(!Object.hasOwn(body,k)) continue;
    const v=body[k];
    const valid=k==='number'?num(v):k==='dueDate'?v===''||date(v):k==='stage'?['pending','doing','waiting'].includes(v):
      k==='dueTime'?v===''||time(v):k==='kind'?['day','week'].includes(v):k==='date'?date(v):k==='overwrite'?v===true:
      clean(v,{title:120,progress:1800,notes:3000,result:1800,projectId:240,listId:240,body:20000}[k],!['title','progress','body'].includes(k));
    if(!valid) invalid();
    out[k]=typeof v==='string'?v.trim():v;
  }
  if(action==='save_report_draft'){
    if(!out.kind||!out.date||!out.body) invalid();
  } else if(resourceKinds[action]) {
    if(!out.title||out.title.length>60||action==='rename_list'&&!out.listId||action==='rename_project'&&!out.projectId) invalid();
  } else if(action==='create'?!out.title:!out.number) invalid();
  if(action==='update'&&Object.keys(out).length<=2||action==='assign'&&Object.keys(out).length<=2) invalid();
  return out;
}
const receipt=row=>({id:row.id,status:row.status,...(row.task?{task:row.task}:{}),...(row.resource?{resource:row.resource}:{})});
const norm=s=>s.normalize('NFKC').toLowerCase().trim();
function page(query,max=50){
  const read=(k,d,cap)=>{const v=query.get(k); if(v===null) return d;if(!/^\d{1,6}$/.test(v)||Number(v)>cap) invalid();return Number(v);};
  const limit=read('limit',20,max);
  if(!limit) invalid();
  return {limit,offset:read('offset',0,100000)};
}
const heading=({id,title,recordedAt})=>({id,title,recordedAt});

export function createHarnessGateway({env,store,ownerKey,hearingKey,reminderStatus}){
  const read=env.NIUMA_HARNESS_READ_TOKEN??'',write=env.NIUMA_HARNESS_WRITE_TOKEN??'';
  const configured=[read,write].filter(Boolean);
  const enabled=Boolean(read)&&configured.every(v=>typeof v==='string'&&tokenPattern.test(v)&&!same(v,ownerKey)&&!same(v,hearingKey))&&(!write||!same(read,write));
  return {enabled,async handle({route,req,query,isLocal,origin,body:parseBody}){
    if(!enabled) fail(404,'Harness 接入未启用');
    if(!isLocal()) fail(403,'仅开放本机 Harness 接入');
    const state=store.read(), bound=state.imDevice??state.wechatReminder?.device??state.intakeContext?.device;
    const bridge=bound&&state.harness?.device!==bound?{}:state.harness??{}, commands=bridge.commands??[];
    const snapshot=bridge.snapshot, syncedAt=snapshot?.syncedAt??null;
    const browser=route==='/sync'||route==='/poll'||route==='/ack'||route==='/disconnect';
    if(browser){
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers.authorization) fail(403,'仅允许原罗盘工作区同步');
      const body=await parseBody(route==='/sync'?2*1024*1024:10000);
      const device=body.device;
      // Recheck after body read; concurrent registrations may have changed the selected browser.
      const current=store.read(), live=current.harness??{};
      const receiver=current.imDevice??current.wechatReminder?.device??current.intakeContext?.device??live.device;
      if(!devicePattern.test(typeof device==='string'?device:'')||(receiver&&device!==receiver)) fail(403,'仅允许已登记的本机工作区');
      if(route==='/sync'){
        const tasks=array(body.tasks,5000,taskRow),projects=array(body.projects,2000,catalogRow),
          lists=array(body.lists,2000,catalogRow),reports=array(body.reports,20,reportRow);
        if(!unique(tasks,'id')||!unique(tasks,'number')||!unique(projects,'id')||!unique(lists,'id')) invalid();
        store.write(next=>{
          if(next.harness?.device!==device) next.harness={};
          next.harness.device=device;
          next.harness.snapshot={tasks,projects,lists,reports,syncedAt:new Date().toISOString()};
        });
        return {ok:true};
      }
      if(live.device!==device) fail(403,'请先从当前工作区同步');
      if(route==='/disconnect'){
        store.write(next=>{
          delete next.harness.snapshot;
          for(const row of next.harness.commands??[]){
            if(row.status==='pending') row.status='invalid';
            delete row.args;
            delete row.task;
            delete row.resource;
          }
        });
        return {ok:true};
      }
      const pending=live.commands??[];
      if(route==='/poll') return {items:write?pending.filter(row=>row.status==='pending').slice(0,20).map(({id,args,targetId})=>({id,...args,...(targetId?{targetId}:{})})):[]};
      const row=typeof body.id==='string'&&pending.find(v=>v.id===body.id);
      if(!row) fail(404,'命令不存在');
      if(row.status!=='pending') return {ok:true};
      const expectedResource=resourceKinds[row.args?.action];
      if(!write||!['applied','missing','invalid','stale','conflict'].includes(body.result)||
        (body.result==='applied'&&!expectedResource)!==Boolean(body.task)||body.resource&&(body.result!=='applied'||!expectedResource)) invalid();
      const task=body.task?taskRow(body.task):undefined;
      let resource;
      if(body.resource){
        const r=body.resource, expectedId=row.args?.action==='rename_list'?row.args.listId:row.args?.action==='rename_project'?row.args.projectId:null;
        if(!record(r)||r.kind!==expectedResource||!clean(r.id,240)||!clean(r.title??'',260,true)||expectedId&&r.id!==expectedId) invalid();
        resource={kind:r.kind,id:r.id,title:r.title??''};
      }
      if(task&&row.targetId&&(task.id!==row.targetId||task.number!==row.args?.number)) invalid();
      store.write(next=>{
        const target=next.harness.commands.find(v=>v.id===row.id);
        target.status=body.result;
        if(task) target.task=task;
        if(resource) target.resource=resource;
        delete target.args;
      });
      return {ok:true};
    }
    if(req.headers.origin) fail(403,'Harness 令牌接口不接受网页请求');
    const bearer=req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{32,512})$/)?.[1];
    const writing=req.method==='POST'&&route==='/commands';
    if(!bearer||!same(bearer,writing?write:read)) fail(401,'Harness 授权无效');
    if(writing){
      const body=await parseBody(100000),args=normalizeCommand(body), signature=hash(JSON.stringify(args));
      const key=hash(body.idempotencyKey), latest=store.read();
      const receiver=latest.imDevice??latest.wechatReminder?.device??latest.intakeContext?.device;
      const current=receiver&&latest.harness?.device!==receiver?{}:latest.harness??{}, rows=current.commands??[];
      const existing=rows.find(v=>v.key===key);
      if(existing){
        if(existing.signature!==signature) fail(409,'该幂等键已用于不同命令');
        return receipt(existing);
      }
      if(!current.snapshot) fail(503,'尚无工作区快照，请先打开罗盘');
      if(rows.length>=5000||rows.filter(v=>v.status==='pending').length>=200) fail(429,'Harness 命令队列已满');
      for(const [field,collection] of [['projectId','projects'],['listId','lists']]) {
        if(args[field]&&!current.snapshot[collection].some(v=>v.id===args[field])) fail(400,'项目或清单不存在');
      }
      const target=args.number&&current.snapshot.tasks.find(v=>v.number===args.number);
      if(args.number&&!target) fail(404,'未在已同步任务中找到编号');
      const row={id:randomUUID(),key,signature,args,status:'pending',...(target?{targetId:target.id}:{})};
      store.write(next=>(next.harness.commands??=[]).push(row));
      return receipt(row);
    }
    if(req.method!=='GET') fail(405,'请求方式不支持');
    if(route==='/command'){
      const row=commands.find(v=>v.id===query.get('id'));
      if(!row) fail(404,'命令不存在');
      return receipt(row);
    }
    if(['/catalog','/tasks','/report'].includes(route)&&!snapshot) fail(503,'尚无工作区快照，请先打开罗盘');
    if(route==='/catalog') return {projects:snapshot?.projects??[],lists:snapshot?.lists??[],syncedAt};
    if(route==='/tasks'){
      const {limit,offset}=page(query), q=norm(query.get('q')??''),status=query.get('status'),number=query.get('number');
      if(q.length>120||status!==null&&!statusSet.includes(status)||number!==null&&(!/^\d+$/.test(number)||!num(Number(number)))) invalid();
      const from=query.get('from'),until=query.get('until');
      if(from!==null&&!date(from)||until!==null&&!date(until)||from&&until&&from>until) invalid();
      const rows=(snapshot?.tasks??[]).filter(v=>(!from&&!until||v.dueDate&&(!from||v.dueDate>=from)&&(!until||v.dueDate<=until))&&(number===null||v.number===Number(number))&&(!status||v.status===status)&&(!q||norm(v.title).includes(q)));
      return {items:rows.slice(offset,offset+limit),total:rows.length,syncedAt};
    }
    if(route==='/report'){
      const kind=query.get('kind'), day=query.get('date');
      if(!['day','week'].includes(kind)||!date(day)) invalid();
      const d=new Date(day);
      if(kind==='week') d.setUTCDate(d.getUTCDate()+(7-d.getUTCDay())%7);
      const key=d.toISOString().slice(0,10);
      return {report:snapshot?.reports.find(v=>v.kind===kind&&v.date===key)??null,syncedAt};
    }
    if(route==='/reminder-status'){
      const v=reminderStatus(bound??bridge.device);
      return Object.fromEntries(['enabled','deadline','first','second','brief','clock','daily','dailyClock','weekly','weeklyClock','weeklyDay','outbound','lastSync']
        .filter(k=>[ 'string','number','boolean'].includes(typeof v[k])).map(k=>[k,v[k]]));
    }
    if(route==='/hearings'||route==='/hearing'){
      const rows=(state.hearingRecords??[]).filter(v=>!v.deletedAt);
      if(route==='/hearing'){
        const id=query.get('id');
        if(!id||!uuid.test(id)) invalid();
        const r=rows.find(v=>v.id===id);
        if(!r) fail(404,'会议纪要不存在');
        return {...heading(r),summary:r.summary,tasks:(state.hearing??[]).filter(v=>v.recordId===id).map(({id,title,status,dueDate})=>({id,title,status,dueDate}))};
      }
      const {limit,offset}=page(query), q=norm(query.get('q')??'');
      if(q.length>120) invalid();
      const filtered=rows.filter(v=>!q||[v.title,v.summary].some(s=>typeof s==='string'&&norm(s).includes(q)))
        .sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt));
      return {items:filtered.slice(offset,offset+limit).map(heading),total:filtered.length};
    }
    fail(404,'Harness 接口不存在');
  }};
}

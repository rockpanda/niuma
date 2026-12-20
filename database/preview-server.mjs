import {createWorkbenchDingtalk} from './workbench-dingtalk.mjs';
import {createWorkbenchWeixin} from './workbench-weixin.mjs';
import {createChannelRehearsalFixture} from './channel-rehearsal-fixture.mjs';
import {createWorkbenchModelSettings} from './workbench-model-settings.mjs';
import {createAttachmentService,ATTACHMENT_LIMIT} from './attachment-service.mjs';
import {createBoardService} from './board-service.mjs';
import {createFilterService} from './filter-service.mjs';
import {createOrganizer} from './organizer-service.mjs';
import {readLegacyLayoutPreference} from './legacy-layout.mjs';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,readdirSync,mkdtempSync,rmSync,lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {openDatabase,inTransaction} from './sqlite.mjs';
import {createReportCandidateWorker} from './report-candidate-worker.mjs';
import {createHearingSummaryService} from './hearing-summary-service.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
import {createFixtureReportPolisher,createFixtureReportRouter,createFixtureImAssistant,createFixtureProjectAssistant,createFixtureHearingAssistant} from './report-model-fixture.mjs';
import {createReportDeliveryScheduler} from './report-delivery-scheduler.mjs';
import {createReportCandidateScheduler} from './report-candidate-scheduler.mjs';
import {createReportDeliverySettings} from './report-delivery-settings.mjs';
import {createNotificationSettings} from './notification-settings.mjs';
import {createNotificationScheduler} from './notification-scheduler.mjs';
import {createTaskReminderService} from './task-reminder-service.mjs';
import {createTaskService} from './task-service.mjs';
import {createCatalogService} from './catalog-service.mjs';
import {createReportService} from './report-service.mjs';
import {createReportBodyUpdate} from './report-body-update.mjs';
import {openPreviewWorkspace} from './preview-mcp.mjs';
import {createIntakeService} from './intake-service.mjs';
import {createPreviewEvents} from './preview-events.mjs';
import {getPreviewOperations} from './preview-operations.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {createPreviewHearingImport,hearingImportRoutes} from './preview-hearing-import.mjs';

import {assertEmptyLegacyImport,importLegacyIntoEmptyWorkspace,migrateLegacy} from './legacy-import.mjs';
import {exportWorkspaceBackup,previewWorkspaceBackup,restoreWorkspaceBackup,workspaceBackupFormat,workspaceBackupLimit} from './workbench-json-backup.mjs';
import {createWorkbenchHearingReceiver} from './workbench-hearing-receiver.mjs';
import {createWorkbenchLiveNotifications} from './workbench-live-notifications.mjs';
import {makeManualReportMaterial,manualDailyNotes,reportHeadings,materialSignature,renderManualReport} from './manual-report-material.mjs';
import {createWorkbenchManualReport} from './workbench-manual-report.mjs';
import {localDesktopRelease} from './desktop-local-release.mjs';

const fail=(status,t)=>{throw Object.assign(Error(t),{status});};
const sha=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>timingSafeEqual(sha(a),sha(b));
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
function previewAssets(frontendDirectory, workbenchDirectory, localRelease=false) {
  const assets=new Map();
  const add=(url,path,mime)=>{
    if(!lstatSync(path).isFile()) throw Error('无效的预览静态文件');
    assets.set(url,{content:readFileSync(path),mime});
  };
  if(workbenchDirectory) {
    const names=['intake-rules.js','workbench-board.js','app.js','advanced.js','planner.js','reports.js','collab.js',
      'hearing.js','private.js','harness.js','workbench-sqlite.js'];
    for(const name of names) add('/'+name,join(workbenchDirectory,name),'text/javascript');
    add('/style.css',join(workbenchDirectory,'style.css'),'text/css');
    const page=join(workbenchDirectory,'index.html');
    if(!lstatSync(page).isFile()) throw Error('无效的前端入口');
    let html=readFileSync(page,'utf8')
      .replace('<body>','<body data-workbench-sqlite="true" data-hearing-personal="true" data-niuma-desktop="true"'+(localRelease?' data-niuma-local-launch="true"':'')+'>')
      .replace(/(<span class="sidebar-version" id="sidebar-version" title="当前版本">)[^<]+/,(_,label)=>label+(localRelease?'v'+localDesktopRelease.version:'v1.3.0-rc.6'))
      .replace('  <script defer src="app.js"></script>', '  <script defer src="workbench-sqlite.js"></script>\n  <script defer src="app.js"></script>');
    if(localRelease){
      add('/compass-mark.svg',join(workbenchDirectory,'compass-mark.svg'),'image/svg+xml');
      const oldBrand='<span class="brand-mark" data-icon="panels"></span>';
      if(!html.includes(oldBrand))throw Error('缺少工作台品牌入口');
      html=html.replace(oldBrand,'<img class="brand-mark brand-mark-local" src="/compass-mark.svg" width="34" height="34" alt="">')
        .replace('</head>','  <link rel="icon" href="/compass-mark.svg" type="image/svg+xml">\n</head>');
    }
    if(!html.includes('data-workbench-sqlite')||!html.includes('workbench-sqlite.js')) throw Error('缺少原界面联调入口');
    assets.set('/',{content:html,mime:'text/html'});
    return assets;
  }
  if(!frontendDirectory) {
    for(const [url,file,mime] of [['/','index.html','text/html'],['/app.js','app.js','text/javascript'],['/style.css','style.css','text/css']]) {
      add(url,fileURLToPath(new URL('../preview/'+file,import.meta.url)),mime);
    }
    return assets;
  }
  try {
    add('/',join(frontendDirectory,'index.html'),'text/html');
    const folder=join(frontendDirectory,'assets');
    if(!lstatSync(folder).isDirectory()) throw Error('无效的静态目录');
    for(const entry of readdirSync(folder,{withFileTypes:true})) {
      if(!entry.isFile()||!/^[-\w.]+\.(js|css)$/.test(entry.name)) continue;
      add('/assets/'+entry.name,join(folder,entry.name),entry.name.endsWith('.js')?'text/javascript':'text/css');
    }
    if(![...assets.keys()].some(url=>url.endsWith('.js'))) throw Error('缺少构建脚本');
  } catch {
    throw Error('请先运行 npm --prefix frontend run build 生成 Vue 预览页面');
  }
  return assets;
}
async function readBody(req,limit=1024*1024) {
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) fail(415,'需要 JSON');
  const chunks=[];let n=0;
  for await(const chunk of req) {n+=chunk.length;if(n>limit) fail(413,'请求过大');chunks.push(chunk);}
  let data;
  try {data=JSON.parse(Buffer.concat(chunks).toString('utf8'));} catch {fail(400,'无效的请求');}
  if(!data||typeof data!=='object'||Array.isArray(data)) fail(400,'无效的请求');
  return data;
}

async function readAttachment(req) {
  if(req.headers['content-type']!=='application/octet-stream')fail(415,'附件需要二进制内容');
  const length=Number(req.headers['content-length']??0);
  if(!Number.isSafeInteger(length)||length<0||length>ATTACHMENT_LIMIT)fail(413,'单个附件不能超过 50 MB');
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>ATTACHMENT_LIMIT)fail(413,'单个附件不能超过 50 MB');chunks.push(chunk);}
  return Buffer.concat(chunks,size);
}

export function createPreviewServer({db,key,clock=Date.now,frontendDirectory,workbenchDirectory,workspaceDirectory,localRelease=false,hearingImportToken,hearingFixture=false,notificationSimulation=false,channelRehearsalFixture=false,reportFixturePolish,reportDeliverySettings,reportDeliverySimulation=false,imFixture=false,imFixtureAssist,projectFixtureAssist,hearingFixtureAssist}={}) {
  if(typeof key!=='string'||key.length<12||key.length>256) throw Error('请设置 12–256 字符的 NIUMA_PREVIEW_KEY');
  if(frontendDirectory&&workbenchDirectory) throw Error('前端模式不能叠加');
  if(reportFixturePolish!==undefined&&(!workbenchDirectory||!notificationSimulation||typeof reportFixturePolish!=='function')) throw Error('模型联调仅允许在原界面模拟工作区使用');
  if(reportDeliverySimulation&&(!notificationSimulation||!reportFixturePolish||!workbenchDirectory))throw Error('报告送达仅允许在明确启用模型的合成工作区运行');
  if([projectFixtureAssist,hearingFixtureAssist].some(assist=>assist!==undefined&&(!workbenchDirectory||!notificationSimulation||typeof assist!=='function')))throw Error('模型联调仅允许在合成工作区使用');
  if((imFixture||imFixtureAssist!==undefined)&&(!workbenchDirectory||!notificationSimulation||!imFixture))throw Error('消息接收模拟仅允许在合成工作区使用');
  if(hearingFixture&&(!workbenchDirectory||hearingImportToken===undefined)||workbenchDirectory&&!hearingFixture&&hearingImportToken!==undefined) throw Error('原界面听记测试需要显式启用并设置独立凭据');
  if(channelRehearsalFixture&&(!workbenchDirectory||!notificationSimulation))throw Error('渠道演练只允许原界面独立模拟工作区');
  const channelRehearsal=channelRehearsalFixture?createChannelRehearsalFixture(db,{clock}):null;
  if(localRelease&&(!workbenchDirectory||!workspaceDirectory||notificationSimulation||hearingFixture||imFixture||channelRehearsalFixture))throw Error('本地版不得启用联调或模拟调度');
  const assets=previewAssets(frontendDirectory,workbenchDirectory,localRelease);
  const assetHeaders=workbenchDirectory?{...headers,'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}:headers;
  const hearingReceiver=localRelease?createWorkbenchHearingReceiver(db,{workspace:workspaceDirectory,clock}):null;
  const hearingImport=hearingReceiver?.receiver??createPreviewHearingImport(db,{token:hearingImportToken,ownerKey:key,clock,scoped:hearingFixture});
  const tasks=createTaskService(db,{clock}), catalog=createCatalogService(db,{clock}), reports=createReportService(db,{clock});
  const reminders=createTaskReminderService(db,tasks,{clock});
  const intake=createIntakeService(db,{clock});
  const hearingSummary=hearingFixtureAssist?createHearingSummaryService(db,{clock,assist:hearingFixtureAssist}):null;
  const meetingView=row=>({...row,...(hearingSummary?{aiSummary:{label:'本机模拟模型',target:'fixture-hearing'}}:{})});
  const imAutomation=imFixture?createIntakeAutomation(db,{clock,assist:imFixtureAssist}):null;
  const organizer=createOrganizer(db,{tasks,catalog,clock}),filtersService=createFilterService(db,{clock});
  const board=createBoardService(db,{tasks,catalog,clock});
  const attachmentService=workbenchDirectory&&workspaceDirectory?createAttachmentService(db,{tasks,workspaceDirectory,clock}):null;
  const modelSettings=workbenchDirectory&&workspaceDirectory?createWorkbenchModelSettings(workspaceDirectory):null;
  const personalWechat=localRelease?createWorkbenchWeixin(db,{workspace:workspaceDirectory,clock}):null;
  const personalDingtalk=localRelease?createWorkbenchDingtalk(db,{workspace:workspaceDirectory,clock}):null;
  const notificationSettings=workbenchDirectory?createNotificationSettings(db,{clock}):null;
  const liveNotifications=personalWechat?createWorkbenchLiveNotifications(db,{workspace:workspaceDirectory,wechat:personalWechat,clock,
    readPolicy:notificationSettings.schedulerPolicy}):null;
  const reportSettings=workbenchDirectory?(reportDeliverySettings??createReportDeliverySettings(db,{clock,templates:reportFixturePolish?.templates})):null;
  const manualMaterial=localRelease?(kind,day)=>makeManualReportMaterial(reports,kind,day,
    reportSettings.templateFor(kind==='daily'||kind==='day'?'daily':'weekly'),period=>manualDailyNotes(db,reports,period)):null;
  const reportBody=workbenchDirectory?createReportBodyUpdate(db,reports,
    {manual:manualMaterial?{material:manualMaterial,signature:materialSignature,render:renderManualReport}:undefined}):null;
  const manualReport=localRelease?createWorkbenchManualReport({reports,body:reportBody,material:manualMaterial,models:modelSettings,
    templates:reportSettings,clock}):null;
  const reportCandidates=workbenchDirectory&&notificationSimulation?createReportCandidateWorker(db,{clock,polish:reportFixturePolish,templateFor:reportSettings.templateFor}):null;
  let activeUploads=0;
  const withAttachments=(body,session,writeTask,existingId)=>{
    if(!Object.hasOwn(body,'attachments'))return writeTask();
    if(!attachmentService)fail(501,'当前预览未启用附件文件服务');
    return attachmentService.save({edit:body.attachments,session,existingId},writeTask);
  };
  const sessions=new Map(), ttl=12*3600000, maxSessions=10;
  const events=createPreviewEvents(db,{clock,sessionActive:(token,now)=>(sessions.get(token)??0)>now});
  const sessionCookie=localRelease?'niuma_desktop_local':'niuma_preview';
  const sessionPattern=new RegExp('(?:^|;\\s*)'+sessionCookie+'=([A-Za-z0-9_-]{43})(?:;|$)');
  const launchTickets=new Map(), ticketLifetime=60_000;
  const pruneTickets=now=>{for(const [id,expires] of launchTickets)if(expires<=now)launchTickets.delete(id);};
  const establishSession=(res,now)=>{
    while(sessions.size>=maxSessions)sessions.delete(sessions.keys().next().value);
    const id=randomBytes(32).toString('base64url');
    sessions.set(id,now+ttl);
    res.setHeader('Set-Cookie',sessionCookie+'='+id+'; Path=/api/; HttpOnly; SameSite=Strict; Max-Age='+ttl/1000);
  };
  const importChecks=new Map(), importByteLimit=workspaceBackupLimit+1024*1024;
  const importSummary=({counts,warnings})=>({
    counts:Object.fromEntries(['tasks','projects','lists','reports','reviews','attachments','ideas','task_templates'].map(key=>[key,counts[key]??0])),
    warnings:[...new Set(warnings.map(w=>w.code))]
  });
  let failures=[];
  const server=createServer(async(req,res)=>{
    const send=(status,body)=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));};
    const port=server.address()?.port, host='127.0.0.1:'+port, origin='http://'+host;
    try {
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host||
        ['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'].some(h=>req.headers[h])||
        req.headers.origin&&req.headers.origin!==origin||
        req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])) fail(403,'仅允许从本机预览地址访问');
      if(!['GET','POST'].includes(req.method)) fail(405,'请求方式不支持');
      if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')) fail(400,'无效的路径');
      const {pathname,searchParams}=new URL(req.url,origin);
      if(localRelease&&pathname==='/api/collab/hearing/receiver'){
        if(req.method!=='GET'||searchParams.size)fail(405,'仅能查询听记接收状态');
        hearingImport.guard(req,port);
        return send(200,{ready:true,receiver:'niuma-desktop-hearing-v1',automaticSync:false});
      }
      const hearingRoute=hearingImportRoutes.get(pathname);
      if(hearingRoute) {
        if(!hearingImport) fail(404,'听记导入未启用');
        if(req.method==='GET'&&(!(hearingFixture||localRelease)||hearingRoute!=='task')) fail(405,'请求方式不支持');
        hearingImport.guard(req,port);
        if(req.method==='GET'?searchParams.size!==1||!searchParams.has('id'):searchParams.size) fail(400,'听记请求查询参数无效');
        const body=req.method==='POST'?await readBody(req,hearingRoute==='record'?80000:16000):null;
        if(localRelease&&body)hearingImport.guard(req,port); // revocation during upload takes effect before SQLite writes
        const result=req.method==='GET'?hearingImport.readTask(searchParams.get('id')):hearingImport.write(hearingRoute,body);
        return send(result.httpStatus,result.body);
      }
      if(req.method==='POST'&&req.headers.origin!==origin) fail(403,'请求来源无效');
      if(req.method==='GET'&&assets.has(pathname)) {
        const {content,mime}=assets.get(pathname);
        res.writeHead(200,{...assetHeaders,'Content-Type':mime+'; charset=utf-8'});return res.end(content);
      }
      const now=clock();
      for(const [id,expires] of sessions) if(expires<=now) sessions.delete(id);
      if(pathname==='/api/desktop-session'&&localRelease&&req.method==='POST') {
        if(searchParams.size)fail(400,'启动验证不接受查询参数');
        const {ticket}=await readBody(req,256);
        if(typeof ticket!=='string'||!(/^[A-Za-z0-9_-]{43}$/u.test(ticket)))fail(401,'请从罗盘菜单栏重新打开工作台');
        const checkedAt=clock();
        pruneTickets(checkedAt);
        if(!launchTickets.delete(ticket))fail(401,'请从罗盘菜单栏重新打开工作台');
        establishSession(res,checkedAt);
        return send(200,{ok:true});
      }
      if(pathname==='/api/session'&&req.method==='POST') {
        if(localRelease)fail(404,'本地版请从应用打开工作台');
        failures=failures.filter(t=>t>now-60000);
        if(failures.length>=8) fail(429,'尝试过多，请稍后再试');
        const {key:supplied}=await readBody(req);
        if(typeof supplied!=='string'||supplied.length>256||!same(key,supplied)) {failures.push(now);fail(401,'口令错误');}
        failures=[];
        establishSession(res,now);
        return send(200,{ok:true});
      }
      const token=(req.headers.cookie??'').match(sessionPattern)?.[1];
      if(!sessions.has(token)) fail(401,'请先解锁预览');
      if(localRelease&&req.method==='GET'&&pathname==='/api/workspace-backup'){
        if(searchParams.size)fail(400,'导出不接受查询参数');
        try{return send(200,exportWorkspaceBackup(db,workspaceDirectory));}catch(error){if(error.status)throw error;fail(422,'无法完整读取备份或附件，未导出。');}
      }
      if(hearingReceiver&&pathname==='/api/settings/hearing-receiver'){
        if(searchParams.size)fail(400,'听记接收设置不接受查询参数');
        return send(200,req.method==='GET'?hearingReceiver.status():hearingReceiver.change(await readBody(req,512)));
      }
      if(localRelease&&req.method==='POST'&&['/api/legacy-import/check','/api/legacy-import/apply'].includes(pathname)){
        if(searchParams.size)fail(400,'导入不接受查询参数');
        assertEmptyLegacyImport(db);
        const {backup,previewId}=await readBody(req,importByteLimit);
        const nativeBackup=backup?.format===workspaceBackupFormat;
        if(!backup||typeof backup!=='object'||!nativeBackup&&(backup.format!==undefined||!Array.isArray(backup.tasks)||!Array.isArray(backup.lists)))
          fail(400,'请选择牛马罗盘导出的 JSON 备份文件');
        if((sessions.get(token)??0)<=clock())fail(401,'请从罗盘菜单重新打开工作台');
        const fingerprint=sha(JSON.stringify(backup)).toString('hex');
        if(pathname.endsWith('/check')){
          let result;
          try{result=nativeBackup?previewWorkspaceBackup(backup):migrateLegacy({browser:backup});}
          catch{fail(422,'备份中有无法核对的数据或附件，未写入工作区。请重新导出备份。');}
          const id=randomBytes(32).toString('base64url');
          for(const [session,entry] of importChecks)if(entry.expires<=clock()||!sessions.has(session))importChecks.delete(session);
          importChecks.set(token,{id,fingerprint,expires:clock()+5*60000});
          return send(200,{previewId:id,kind:nativeBackup?'workspace':'legacy',...importSummary(result)});
        }
        const check=importChecks.get(token);
        if(!check||check.expires<=clock()||check.id!==previewId||check.fingerprint!==fingerprint)
          fail(409,'导入预览已失效或文件已变化，请重新选择备份');
        importChecks.delete(token);
        try{return send(201,importSummary(nativeBackup?restoreWorkspaceBackup(db,workspaceDirectory,backup):importLegacyIntoEmptyWorkspace({db,browser:backup,workspace:workspaceDirectory})));}
        catch(error){if(error.status)throw error;fail(422,'无法完整保存备份，本次没有导入数据。');}
      }
      if(liveNotifications&&pathname==='/api/settings/wechat-live-push'){
        if(searchParams.size)fail(400,'微信推送设置不接受查询参数');
        return send(200,req.method==='GET'?liveNotifications.view():liveNotifications.save(await readBody(req,512)));
      }
      if(pathname.startsWith('/api/channels/dingtalk/')&&personalDingtalk) {
        const action=pathname.slice('/api/channels/dingtalk/'.length);
        if(searchParams.size)fail(400,'渠道操作不接受查询参数');
        if(action==='settings'&&req.method==='GET')return send(200,personalDingtalk.status());
        if(req.method!=='POST'||!['settings','pause'].includes(action))fail(404,'渠道操作不存在');
        const body=await readBody(req,8192);
        return send(200,action==='settings'?personalDingtalk.saveAndStart(body):personalDingtalk.pause());
      }
      if(pathname.startsWith('/api/channels/weixin/')&&personalWechat) {
        const action=pathname.slice('/api/channels/weixin/'.length);
        if(searchParams.size)fail(400,'渠道操作不接受查询参数');
        if(action==='status'&&req.method==='GET')return send(200,personalWechat.status());
        if(req.method!=='POST'||!['begin','resume','poll','cancel','pause','disconnect','send'].includes(action))
          fail(404,'渠道操作不存在');
        const body=await readBody(req,8192);
        return send(200,await personalWechat[action](body));
      }

      if(pathname==='/api/settings/ai-models'&&modelSettings) {
        if(searchParams.size)fail(400,'模型设置不接受查询参数');
        if(req.method==='GET')return send(200,modelSettings.status());
        return send(200,modelSettings.save(await readBody(req,128*1024)));
      }
      if(pathname==='/api/settings/ai-models/test'&&modelSettings) {
        if(req.method!=='POST'||searchParams.size)fail(400,'模型连接测试需要手动提交');
        return send(200,await modelSettings.test(await readBody(req,32*1024),port));
      }
      if(pathname==='/api/fixture/channel-rehearsal'&&channelRehearsal) {
        if(req.method!=='POST'||searchParams.size)fail(400,'渠道演练必须明确提交合成场景');
        return send(200,await channelRehearsal(await readBody(req,1024)));
      }
      if(pathname==='/api/fixture/im/receive'&&imAutomation) {
        if(req.method!=='POST'||searchParams.size)fail(400,'无效的模拟接收请求');
        const event=await readBody(req,8192);
        if(!event||Object.keys(event).some(key=>!['kind','id','body','forwarded'].includes(key)))fail(400,'只允许模拟消息字段');
        const result=await imAutomation.receive({...event,scope:'isolated-im-receiver'});
        return send(200,{state:result.state,tasks:(result.tasks??(result.task?[result.task]:[])).map(t=>({id:t.id,number:t.number,status:t.status})),...(result.command?{command:result.command}:{})});
      }
      if(pathname==='/api/settings/notifications'&&notificationSettings) {
        if(searchParams.size)fail(400,'通知设置不接受查询参数');
        if(req.method==='POST'){
          const {reports,...settings}=await readBody(req,64000);
          inTransaction(db,()=>{
            notificationSettings.save(settings);
            if(reports!==undefined)reportSettings.save(reports);
          });
        }
        return send(200,{settings:notificationSettings.read(),reports:reportSettings.read(),reportDeliveryMode:reportDeliverySimulation?'simulation':'off',mode:notificationSimulation?'simulation':'off',...(liveNotifications?{livePush:liveNotifications.view()}:{})});
      }
      if(localRelease&&pathname==='/api/reports/weekly-plan'){
        if(req.method!=='POST'||searchParams.size)fail(400,'请通过设置保存每周发布计划');
        const {weeklyDay,weeklyClock,expectedRevision}=await readBody(req,1024);
        const {revision,...current}=reportSettings.read();
        if(expectedRevision!==revision)fail(409,'报告设置已更新，请重新打开后保存。');
        const saved=reportSettings.save({...current,weeklyDay,weeklyClock,expectedRevision});
        return send(200,{revision:saved.revision,weeklyDay:saved.weeklyDay,weeklyClock:saved.weeklyClock});
      }
      if(manualReport&&pathname==='/api/reports/manual-ai'){
        if(req.method!=='POST'||searchParams.size)fail(400,'必须手动确认报告生成操作');
        return send(200,await manualReport.execute(token,await readBody(req,4096),port));
      }
      if(manualReport&&pathname==='/api/reports/template'){
        if(req.method!=='POST'||searchParams.size)fail(400,'必须手动保存模板');
        const {kind,template,expectedRevision}=await readBody(req,20000);
        if(!['day','week'].includes(kind)||typeof template!=='string'||!reportHeadings(template).length)
          fail(400,'模板至少需要一个栏目标题，例如「一、售前项目支撑」。');
        const {revision,...options}=reportSettings.read();
        return send(200,reportSettings.save({...options,[kind==='day'?'dailyTemplate':'weeklyTemplate']:template,expectedRevision}));
      }
      if(pathname==='/api/reports/candidate'&&reportCandidates) {
        if(req.method==='GET')return send(200,reportCandidates.inspect({kind:searchParams.get('kind'),day:searchParams.get('day')??undefined}));
        if(searchParams.size)fail(400,'报告候选写入不接受查询参数');
        const body=await readBody(req,4096);
        if(body.action==='generate')return send(200,await reportCandidates.generate({kind:body.kind,day:body.day}));
        const candidate=reportCandidates.decide(body);
        return send(200,{state:candidate.state,candidate,...(body.action==='adopt'?{report:reports.getReport(candidate.kind,candidate.periodStart)}:{})});
      }
      if(pathname==='/api/events'&&req.method==='GET') return events.subscribe(req,res,token,headers);
      if(pathname==='/api/attachments/stage'&&req.method==='POST') {
        if(!attachmentService)fail(501,'当前预览未启用附件文件服务');
        if(activeUploads>=2)fail(429,'有附件正在上传，请稍后重试');
        activeUploads++;
        try{return send(201,attachmentService.stage({session:token,name:searchParams.get('name')??'',mime:searchParams.get('mime')??'',bytes:await readAttachment(req)}));}
        finally{activeUploads--;}
      }
      if(pathname==='/api/attachments/download'&&req.method==='GET') {
        if(!attachmentService)fail(501,'当前预览未启用附件文件服务');
        const {name,bytes}=attachmentService.download(searchParams.get('id'));
        const fileName=encodeURIComponent(String(name).toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
        res.writeHead(200,{...headers,'Content-Type':'application/octet-stream','Content-Length':bytes.length,
          'Content-Disposition':"attachment; filename=\"attachment\"; filename*=UTF-8''"+fileName});
        return res.end(bytes);
      }

      if(req.method==='GET') {
        if(pathname==='/api/filters') return send(200,{filters:filtersService.list()});
        if(pathname==='/api/organizer') return send(200,organizer.list());
        const page=searchParams.get('page')??1, q=searchParams.get('q')??'', id=searchParams.get('id')??'';
        if(pathname==='/api/meetings') return send(200,intake.listMeetings({q,page,month:searchParams.get('month')??''}));
        if(pathname==='/api/meetings/detail') return send(200,meetingView(intake.getMeeting(id)));
        if(pathname==='/api/messages') return send(200,intake.listMessages({q,page,month:searchParams.get('month')??'',channel:searchParams.get('channel')??'',group:searchParams.get('group')??'pending'}));
        if(pathname==='/api/messages/detail') return send(200,intake.getMessage(id));
        if(pathname==='/api/reviews') {
          const filters={};
          for(const field of ['kind','projectId','from','to']) if(searchParams.get(field)) filters[field]=searchParams.get(field);
          const requested=Number(page);
          if(!Number.isSafeInteger(requested)||requested<1||requested>100000) fail(400,'页码无效');
          const sort=searchParams.get('sort')??'recent';
          if(!['recent','oldest'].includes(sort)||q.length>200) fail(400,'复盘搜索或排序参数无效');
          const normalized=value=>String(value??'').normalize('NFKC').toLocaleLowerCase().trim();
          const query=normalized(q);
          const rows=reports.listReviews(filters).filter(row=>!query||[
            row.occurredOn,row.projectName,row.kind==='daily'?'每日复盘':'项目复盘',
            typeof row.body==='object'?JSON.stringify(row.body):row.body,
          ].some(value=>normalized(value).includes(query)));
          if(sort==='oldest') rows.sort((a,b)=>a.occurredOn.localeCompare(b.occurredOn));
          const size=8,pages=Math.max(1,Math.ceil(rows.length/size)),actual=Math.min(requested,pages);
          return send(200,{items:rows.slice((actual-1)*size,actual*size),page:actual,pages,total:rows.length});
        }
        if(pathname==='/api/operations') return send(200,{...getPreviewOperations(db,{kind:searchParams.get('kind')??'notifications',page,includeLegacyWechat:!localRelease}),...(workbenchDirectory?{reminders:reminders.list(),schedulerMode:notificationSimulation?'simulation':liveNotifications?'local':'off',...(liveNotifications?{livePush:liveNotifications.view(),notificationPlan:notificationSettings.read()}: {})}: {})});
      }
      if(pathname==='/api/workspace'&&req.method==='GET') {
        const kind=searchParams.get('kind')??'daily';
        const day=searchParams.get('day')||new Date(now+28800000).toISOString().slice(0,10);
        const materials=reports.getMaterials(kind,day),draft=reports.getReport(kind,day);
        const taskOrigins=workbenchDirectory?db.prepare(`SELECT DISTINCT s.task_id AS taskId,m.id AS hearingRecordId,m.title AS hearingRecordTitle
          FROM task_sources s JOIN meetings m ON m.id=s.source_id JOIN tasks t ON t.id=s.task_id
          WHERE s.source_kind='hearing' AND t.deleted_at IS NULL AND m.deleted_at IS NULL ORDER BY s.task_id,m.id`).all():undefined;
        const taskActivities=workbenchDirectory?db.prepare(
          "SELECT taskId,kind,detail,whenAt FROM (SELECT a.task_id AS taskId,a.kind,a.detail,a.occurred_at AS whenAt,ROW_NUMBER() OVER (PARTITION BY a.task_id ORDER BY a.recorded_at DESC,a.rowid DESC) AS position FROM task_activities a JOIN tasks t ON t.id=a.task_id WHERE t.deleted_at IS NULL) WHERE position<=25 ORDER BY taskId,position"
        ).all():undefined;
        const taskReminders=workbenchDirectory?reminders.list():undefined;
        const taskAttachments=workbenchDirectory?db.prepare(`SELECT a.task_id AS taskId,a.id,a.name,a.mime AS type,a.byte_length AS size
          FROM attachments a JOIN tasks t ON t.id=a.task_id WHERE t.deleted_at IS NULL ORDER BY a.task_id,a.id`).all():undefined;
        return send(200,{tasks:tasks.list({includeClosed:true}), projects:catalog.listProjects(),lists:catalog.listLists({includeArchived:Boolean(workbenchDirectory)}),taskOrigins,taskActivities,taskAttachments,taskReminders,
          attachmentFiles:Boolean(attachmentService),organizer:workbenchDirectory?organizer.list():undefined, savedFilters:workbenchDirectory?filtersService.list():undefined, legacyLayout:readLegacyLayoutPreference(db), report:{draft,materials,...(reportBody?{canUndo:reportBody.canUndo(draft)}:{}),...(reportCandidates?{candidateStatus:reportCandidates.inspect({kind,day})}:{})}, reviews:reports.listReviews({from:materials.periodStart,to:materials.periodEnd}),
          kind:materials.kind,day});
      }
      if(req.method==='POST') {
        const body=await readBody(req);
        const {id,expectedRevision,patch,action,result,text}=body;
        if(pathname==='/api/task-reminders/read'&&workbenchDirectory)return send(200,reminders.mark(body));
        if(pathname==='/api/attachments/discard') {
          if(!attachmentService)fail(501,'当前预览未启用附件文件服务');
          return send(200,attachmentService.discard(token,body.token));
        }
        const organizerMatch=pathname.match(/^\/api\/organizer\/(templates|ideas|categories)\/(save|delete|task)$/);
        if(organizerMatch) {
          const [,kind,op]=organizerMatch;
          if(op==='task'&&kind!=='categories') return send(201,{task:withAttachments(body,token,()=>organizer.fromOrganizer(kind,body))});
          const handler=({templates:{save:organizer.saveTemplate,delete:organizer.deleteTemplate},
            ideas:{save:organizer.saveIdea,delete:organizer.deleteIdea},
            categories:{save:organizer.saveCategory,delete:organizer.deleteCategory}})[kind][op];
          if(handler)return send(200,handler(body));
        }

        if(pathname==='/api/filters/save') return send(200,{filter:filtersService.save(body)});
        if(pathname==='/api/filters/delete') return send(200,filtersService.remove(body));
        if(pathname==='/api/tasks/create') {
          const {id:requestedId,title,notes,projectId,listId,dueDate,dueTime,startDate,startTime,priority,status,milestone,tags,steps,repeat,reminders}=body;
          if(status!==undefined&&!["todo","doing","waiting"].includes(status)) fail(400,"无效的初始任务状态");
          const assignment=catalog.matchAssignment({kind:'web',title,notes:notes??'',projectId,listId});
          return send(201,{task:withAttachments(body,token,()=>tasks.create({...(workbenchDirectory&&requestedId?{id:requestedId}:{}),title,notes,dueDate,dueTime,startDate,startTime,priority,status,milestone,tags,steps,repeat,reminders,manualProjectChoice:projectId===null,...assignment,actor:'web'}))});
        }
        if(pathname==='/api/board/tasks') return send(201,{task:board.quickCreate(body)});
        if(pathname==='/api/board/stage') return send(200,{task:tasks.moveBoardStage(id,body.status,{expectedRevision,actor:'web'})});
        if(pathname==='/api/board/assign-unassigned') return send(200,projectFixtureAssist?await board.assignUnassignedWithModel(projectFixtureAssist):board.assignUnassigned());
        if(pathname==='/api/board/undo-assignment') return send(200,board.undoAssignment(body.batchId));
        if(pathname==='/api/tasks/update') return send(200,{task:withAttachments(body,token,()=>tasks.update(id,patch,{expectedRevision,actor:'web'}),id)});
        if(pathname==='/api/tasks/transition') return send(200,{task:tasks.transition(id,action,{expectedRevision,result,actor:'web'})});
        if(pathname==='/api/tasks/checklist') return send(200,{task:tasks.setStep(id,body.stepId,body.done,{expectedRevision,actor:'web'})});
        if(pathname==='/api/tasks/progress') return send(200,{task:tasks.recordProgress(id,text,{expectedRevision,actor:'web'})});
        if(pathname==='/api/reports/body-update'&&reportBody) return send(200,reportBody.update(body));
        if(pathname==='/api/reports/save') return send(200,{report:reports.saveReport({kind:body.kind,day:body.day,body:body.body,expectedRevision})});
        if(pathname==='/api/reviews/save') return send(200,{review:reports.saveReview(body)});
        if(pathname==='/api/meetings/model-summary'&&hearingSummary)return send(200,await hearingSummary.summarize(body));
        if(pathname==='/api/meetings/update') return send(200,{meeting:meetingView(intake.updateMeeting(body))});
        if(pathname==='/api/meetings/delete') return send(200,intake.deleteMeeting(body));
        if(pathname==='/api/meetings/task') return send(201,{task:withAttachments(body,token,()=>intake.createMeetingTask(body))});
        if(pathname==='/api/messages/convert') return send(201,{task:intake.convertMessage(body)});
        if(pathname==='/api/messages/archive') return send(200,{message:intake.archiveMessage(body)});
        if(pathname==='/api/messages/delete') return send(200,intake.deleteArchivedMessage(body));
        if(pathname==='/api/projects/create') return send(201,{project:catalog.createProject(body)});
        if(pathname==='/api/projects/update') return send(200,{project:catalog.updateProject(id,patch)});
        if(pathname==='/api/lists/create') return send(201,{list:catalog.createList({name:body.name,color:body.color})});
        if(workbenchDirectory&&pathname==='/api/lists/archive') return send(200,{list:catalog.archiveList(id)});
        if(workbenchDirectory&&pathname==='/api/lists/restore') return send(200,{list:catalog.restoreList(id)});
        if(pathname==='/api/lists/update') {
          if(!patch||typeof patch!=="object"||Array.isArray(patch)) fail(400,'缺少清单修改内容');
          return send(200,{list:catalog.updateList(id,{name:patch.name,color:patch.color})});
        }
      }
      fail(404,'接口不存在');
    } catch(error) {
      if(res.headersSent||res.destroyed) return res.destroy();
      send(error.status??500,{error:error.status?error.message:'预览服务处理失败'});
    }
  });
  // Issuance is available only to the parent desktop launcher through its private pipes, never HTTP.
  if(localRelease)server.issueDesktopLaunch=()=>{
    const now=clock();
    pruneTickets(now);
    while(launchTickets.size>=8)launchTickets.delete(launchTickets.keys().next().value);
    const ticket=randomBytes(32).toString('base64url');
    launchTickets.set(ticket,now+ticketLifetime);
    return ticket;
  };
  server.closeEventStreams=events.close;
  server.once('close',events.close);
  if(attachmentService)server.once('close',attachmentService.close);
  if(personalWechat){
    server.once('listening',personalWechat.boot);
    server.once('close',personalWechat.stop);
  }
  if(personalDingtalk)server.once('close',personalDingtalk.pause);
  if(liveNotifications){server.once('listening',liveNotifications.start);server.once('close',liveNotifications.stop);}
  server.tickIntakeAutomation=()=>imAutomation?.tick();
  return server;
}

function cli() {
  const {values}=parseArgs({options:{demo:{type:'boolean'},workspace:{type:'string'},port:{type:'string',default:'64130'},ui:{type:'string',default:'classic'},open:{type:'boolean'},'simulate-notifications':{type:'boolean'},'fixture-im-import':{type:'boolean'},'fixture-channel-rehearsal':{type:'boolean'},'simulate-report-delivery':{type:'boolean'},'simulate-daily-report':{type:'boolean'},'fixture-hearing-import':{type:'boolean'},'fixture-report-model':{type:'string'},'fixture-report-format':{type:'string'},'fixture-report-config':{type:'string'},help:{type:'boolean'}}});
  if(values.help) {console.log('用法：node database/preview-server.mjs (--demo | --workspace <迁移结果目录>) [--port 64130] [--ui classic|vue|workbench] [--simulate-notifications｜--fixture-hearing-import，各仅限 demo workbench] [--fixture-im-import] [--fixture-channel-rehearsal] [--simulate-report-delivery [--simulate-daily-report]] [--fixture-report-model http://127.0.0.1:<port>/v1 --fixture-report-format openai|anthropic | --fixture-report-config <合成配置JSON>]');return;}
  if(Boolean(values.demo)===Boolean(values.workspace)) throw Error('必须且只能选择 --demo 或 --workspace <迁移结果目录>');
  const simulation=values['simulate-notifications']===true;
  if(simulation&&(!values.demo||values.ui!=='workbench'))throw Error('模拟调度只允许在合成数据的原界面联调版中运行');
  const hearingFixture=values['fixture-hearing-import']===true;
  if(hearingFixture&&(!values.demo||values.ui!=='workbench'))throw Error('听记模拟仅允许在合成数据的原界面联调版中运行');
  const hearingImportToken=hearingFixture?process.env.NIUMA_WORKBENCH_FIXTURE_HEARING_TOKEN:values.ui==='workbench'?undefined:process.env.NIUMA_PREVIEW_HEARING_TOKEN;
  const generated=process.env.NIUMA_PREVIEW_KEY===undefined;
  const key=generated?randomBytes(9).toString('base64url'):process.env.NIUMA_PREVIEW_KEY;
  if(key.length<12||key.length>256) throw Error('请设置 12–256 字符的 NIUMA_PREVIEW_KEY');
  if(!['classic','vue','workbench'].includes(values.ui)) throw Error('请选择 classic、vue 或 workbench 预览界面');
  const workbenchDirectory=values.ui==='workbench'?fileURLToPath(new URL('../dist/',import.meta.url)):undefined;
  const frontendDirectory=values.ui==='vue'?fileURLToPath(new URL('../frontend/build/',import.meta.url)):undefined;
  const port=Number(values.port);
  if(!Number.isInteger(port)||port<1024||port>65535||[64034,64035,4177].includes(port)) throw Error('请选择独立的非既有罗盘端口');
  const fixture=values['fixture-report-model'];
  const fixtureFormat=values['fixture-report-format'],fixtureConfig=values['fixture-report-config'];
  if((fixture!==undefined||fixtureFormat!==undefined||fixtureConfig!==undefined)&&(!simulation||!fixture&&!fixtureConfig||
    fixtureConfig!==undefined&&(fixture!==undefined||fixtureFormat!==undefined)))
    throw Error('报告模型联调需要显式指定本机模拟地址并启用合成数据调度（单地址与合成配置二选一）');
  const imFixture=values['fixture-im-import']===true;
  const channelRehearsalFixture=values['fixture-channel-rehearsal']===true;
  if(channelRehearsalFixture&&!simulation)throw Error('渠道演练需要显式启用合成数据调度');
  if(imFixture&&!simulation)throw Error('消息接收模拟需要显式启用合成工作区调度');
  let reportFixturePolish,imFixtureAssist,projectFixtureAssist,hearingFixtureAssist;
  if(fixtureConfig!==undefined) {
    let config;
    try {
      const stat=lstatSync(fixtureConfig);
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error();
      config=JSON.parse(readFileSync(fixtureConfig,'utf8'));
    }catch{throw Error('无法读取合成模型配置，请使用不超过 64 KB 的独立 JSON 文件');}
    reportFixturePolish=createFixtureReportRouter(config,{excludedPort:port});
    if(imFixture)imFixtureAssist=createFixtureImAssistant(config,{excludedPort:port});
    projectFixtureAssist=createFixtureProjectAssistant(config,{excludedPort:port});
    hearingFixtureAssist=createFixtureHearingAssistant(config,{excludedPort:port});
  }else if(fixture!==undefined)reportFixturePolish=createFixtureReportPolisher(fixture,{format:fixtureFormat,excludedPort:port});
  const reportDelivery=values['simulate-report-delivery']===true,dailyDelivery=values['simulate-daily-report']===true;
  if(dailyDelivery&&!reportDelivery||reportDelivery&&(!simulation||!reportFixturePolish))
    throw Error('报告发送模拟需要合成数据调度和明确的模拟模型，日报发送须先启用周报发送模拟');
  const path=values.demo?mkdtempSync(join(tmpdir(),'niuma-v13-demo-')):realpathSync(values.workspace);
  const dbPath=join(path,'workspace.sqlite');
  if(!values.demo) {
    const ready=join(path,'READY.json');
    if(!lstatSync(dbPath).isFile()||lstatSync(dbPath).isSymbolicLink()||!lstatSync(ready).isFile()||lstatSync(ready).isSymbolicLink()) {
      throw Error('需要迁移工具完成对账的独立工作区（带 READY.json）');
    }
  }
  let db,timer,activeTick;
  const clean=()=>{clearInterval(timer);if(db) db.close();if(values.demo) rmSync(path,{recursive:true,force:true});};
  try {
    db=values.demo?openDatabase(dbPath):openPreviewWorkspace(path,{writable:true});
    if(values.demo) {
      const catalog=createCatalogService(db), tasks=createTaskService(db);
      const project=catalog.createProject({name:'示例客户交付'}),list=catalog.createList({name:'客户项目'});
      const date=new Date(Date.now()+28800000).toISOString().slice(0,10);
      tasks.create({title:'核对迁移预演清单',projectId:project.id,listId:list.id,dueDate:date,notes:'这是一条合成示例，不属于真实工作区。'});
      db.prepare('INSERT INTO meetings(id,source_key,title,recorded_at,summary) VALUES(?,?,?,?,?)').run('demo-meeting','demo-meeting-key','示例客户交付 · 迁移沟通',new Date().toISOString(),'会议结论：梳理测试环境迁移范围。\n\n待办事项：核对迁移清单并明确交付时间。');
      if(simulation) {
        const at=new Date(Date.now()+28800000).toISOString().slice(0,16);
        tasks.create({title:'模拟调度：任务与子任务提醒',reminders:[{id:'demo-task',kind:'at',at}],
          steps:[{id:'demo-check',title:'查看模拟通知回执',done:false,alert:at}]});
      }
      const adapters=createWorkspaceAdapters(db);
      adapters.acceptDraft({kind:'hearing',scope:'demo',id:'demo-meeting',itemKey:'demo-action',recordId:'demo-meeting',confirmed:true,draft:{title:'示例客户交付：确认迁移范围',dueDate:date}});
      adapters.acceptDraft({kind:'weixin',scope:'demo',id:'demo-message',body:'请跟进测试环境的迁移排期。'});
      adapters.acceptDraft({kind:'dingtalk',scope:'demo',id:'demo-message-2',body:'整理测试方案',draft:{title:'整理测试方案',projectId:project.id,dueDate:date}});
    }
    const reportSettings=createReportDeliverySettings(db,{templates:reportFixturePolish?.templates,initial:reportDelivery?{weekly:true,daily:dailyDelivery}:{}});
    const server=createPreviewServer({db,key,frontendDirectory,workbenchDirectory,workspaceDirectory:path,notificationSimulation:simulation,channelRehearsalFixture,reportFixturePolish,reportDeliverySettings:reportSettings,reportDeliverySimulation:reportDelivery,imFixture,imFixtureAssist,projectFixtureAssist,hearingFixtureAssist,hearingFixture,hearingImportToken});
    server.once('close',clean);
    server.once('error',error=>{clean();console.error(error.code==='EADDRINUSE'?'预览端口已占用':'预览服务无法启动');process.exitCode=1;});
    const send=async ({id})=>({outcome:'sent',receipt:'sim-'+id});
    const binding={channel:'simulation',ref:'demo-only'};
    const readSettings=createNotificationSettings(db).schedulerPolicy;
    const scheduler=simulation?createNotificationScheduler(db,{binding,
      readPolicy:()=>{const policy=readSettings();return {...policy,...(reportDelivery&&reportSettings.read().daily?{dailyBriefTime:null}:{})};},send}):null;
    const worker=simulation?createReportCandidateWorker(db,{polish:reportFixturePolish,templateFor:reportSettings.templateFor}):null;
    const candidateScheduler=simulation?createReportCandidateScheduler({worker,readPolicy:()=>{const p=reportSettings.read();return {dailyTime:reportDelivery&&p.daily?null:'22:00',weeklyTime:reportDelivery&&p.weekly?null:'22:00'};}}):null;
    const deliveryScheduler=reportDelivery?createReportDeliveryScheduler(db,{worker,binding,send,
      readPolicy:()=>{const {enabled,enabledSince}=readSettings();return {enabled,enabledSince,...reportSettings.schedulerPolicy()};}}):null;
    const tick=()=>{
      if(scheduler&&!activeTick)activeTick=Promise.allSettled([scheduler.tick(),candidateScheduler.tick(),...(deliveryScheduler?[deliveryScheduler.tick()]:[Promise.resolve()]),server.tickIntakeAutomation()])
        .then(results=>{
          if(results[0].status==='rejected')console.error('模拟通知调度运行失败');
          if(results[1].status==='rejected')console.error('模拟候选稿调度运行失败');
          if(results[2]?.status==='rejected')console.error('模拟报告发送调度运行失败');
          if(results[3]?.status==='rejected')console.error('模拟消息补判调度运行失败');
        }).finally(()=>{activeTick=null;});
    };
    for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
      clearInterval(timer);
      await activeTick;
      server.closeEventStreams();server.close();server.closeIdleConnections();
    });
    server.listen(port,'127.0.0.1',()=>{
      console.log('牛马罗盘 v1.3.0-rc.6 隔离预览：http://127.0.0.1:'+port);
      if(generated)console.log('临时预览口令：'+key);
      if(scheduler){console.log('后台通知和候选稿模拟已启用（不访问任何外部渠道）');if(reportDelivery)console.log('报告送达模拟已启用，按已保存的北京时间计划运行');tick();timer=setInterval(tick,5000);}
      if(values.open&&workbenchDirectory&&process.platform==='darwin') {
        const browser=spawn('/usr/bin/open',['http://127.0.0.1:'+port+'/'],{stdio:'ignore'});
        browser.on('error',()=>{});
      }
    });
  } catch(error) {clean();throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {cli();} catch(error) {console.error(error.message);process.exitCode=1;}
}

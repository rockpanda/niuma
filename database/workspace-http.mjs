import {recentModelRuns} from './model-runs.mjs';
import {registerReportRoutes} from './workspace-report-routes.mjs';
import {registerChannelRoutes} from './workspace-channel-routes.mjs';
import {registerTaskRoutes} from './workspace-task-routes.mjs';
import {ATTACHMENT_LIMIT} from './attachment-service.mjs';
import {readWorkspaceSnapshot} from './workspace-snapshot.mjs';
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,readdirSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPreviewEvents} from './preview-events.mjs';
import {getPreviewOperations} from './preview-operations.mjs';
import {hearingImportRoutes} from './preview-hearing-import.mjs';
import {assertEmptyLegacyImport,importLegacyIntoEmptyWorkspace,migrateLegacy} from './legacy-import.mjs';
import {exportWorkspaceBackup,previewWorkspaceBackup,restoreWorkspaceBackup,workspaceBackupFormat,workspaceBackupLimit} from './workbench-json-backup.mjs';
import {localDesktopRelease} from './desktop-local-release.mjs';
import {acceptanceRelease} from './acceptance-release.mjs';
import {fail,readBody,whileConnected} from './workspace-request.mjs';
import {createWorkspaceServices} from './workspace-services.mjs';
import {createWorkspaceSessions} from './workspace-sessions.mjs';
import {registerSettingsRoutes} from './workspace-settings-routes.mjs';

const sha=s=>createHash('sha256').update(s).digest();
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
function previewAssets(frontendDirectory, workbenchDirectory, localRelease=false, acceptance=false,tryout=false) {
  const version=tryout?'1.6.0-dev':acceptance?acceptanceRelease.version:localRelease?localDesktopRelease.version:'1.3.0-rc.6';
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
      .replace(/(<span class="sidebar-version" id="sidebar-version" title="当前版本">)[^<]+/,(_,label)=>label+('v'+version))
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
    const page=join(frontendDirectory,'index.html');
    if(!lstatSync(page).isFile())throw Error('无效的前端入口');
    const html=readFileSync(page,'utf8').replace('<body>', '<body data-niuma-version="'+('v'+version)+'"'+(localRelease?' data-niuma-local-launch="true"':'')+'>');
    if(localRelease)add('/compass-mark.svg',fileURLToPath(new URL('../dist/compass-mark.svg',import.meta.url)),'image/svg+xml');
    assets.set('/',{content:localRelease?html.replace('</head>','<link rel="icon" href="/compass-mark.svg" type="image/svg+xml"></head>'):html,mime:'text/html'});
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
async function readAttachment(req) {
  if(req.headers['content-type']!=='application/octet-stream')fail(415,'附件需要二进制内容');
  const length=Number(req.headers['content-length']??0);
  if(!Number.isSafeInteger(length)||length<0||length>ATTACHMENT_LIMIT)fail(413,'单个附件不能超过 50 MB');
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>ATTACHMENT_LIMIT)fail(413,'单个附件不能超过 50 MB');chunks.push(chunk);}
  return Buffer.concat(chunks,size);
}


export function createWorkspaceHttpServer(options,compose){
  const {db,key,clock,frontendDirectory,workbenchDirectory,workspaceDirectory,localRelease=false,acceptance=false,tryout=false}=options;
  if(typeof key!=='string'||key.length<12||key.length>256) throw Error('请设置 12–256 字符的 NIUMA_PREVIEW_KEY');
  if(frontendDirectory&&workbenchDirectory) throw Error('前端模式不能叠加');
  if(acceptance&&!localRelease)throw Error('验收版必须启用本地授权模式');
  if(tryout&&(!localRelease||acceptance||!frontendDirectory))throw Error('源码试用入口配置无效');
  const assets=previewAssets(frontendDirectory,workbenchDirectory,localRelease,acceptance,tryout);
  const assetHeaders=(workbenchDirectory||frontendDirectory)?{...headers,'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}:headers;
  const shared=createWorkspaceServices(options);
  const routes=new Map();
  const services=compose(options,shared,routes);
  const {catalog,reports,reminders,intake,organizer,filtersService,attachmentService,modelSettings,notificationSettings}=shared;
  const {hearingImport,allowHearingTaskRead,hearingSummary,hearingTarget=()=>null,
    reportSettings,reportAutomation,suppressBrief,liveNotifications,
    invalidateReportAuthorization=()=>{},
    notificationSimulation,reportDeliverySimulation}=services;
  registerReportRoutes(routes,shared,services);
  registerSettingsRoutes(routes,{db,...shared,...services,invalidateReportAuthorization});
  const projectTarget=()=>{try{return localRelease?modelSettings.reportTarget('project'):null;}catch{return null;}};
  const meetingView=row=>{let target=null;try{target=hearingTarget();}catch{/* unreadable model settings do not hide records */}return {...row,...(target?{aiSummary:target}:{})};};
  let activeUploads=0;
  const withAttachments=(body,session,writeTask,existingId)=>{
    if(!Object.hasOwn(body,'attachments'))return writeTask();
    if(!attachmentService)fail(501,'当前预览未启用附件文件服务');
    return attachmentService.save({edit:body.attachments,session,existingId},writeTask);
  };
  if(workbenchDirectory||frontendDirectory)registerChannelRoutes(routes,services,options);
  registerTaskRoutes(routes,shared,services,{localRelease,workbenchDirectory,projectTarget,withAttachments});
  const sessions=createWorkspaceSessions({key,clock,localRelease,acceptance,tryout});
  const events=createPreviewEvents(db,{clock,sessionActive:sessions.active});
  const importChecks=new Map(), importByteLimit=workspaceBackupLimit+1024*1024;
  const importSummary=({counts,warnings})=>({
    counts:Object.fromEntries(['tasks','projects','lists','reports','reviews','attachments','ideas','task_templates'].map(key=>[key,counts[key]??0])),
    warnings:[...new Set(warnings.map(w=>w.code))]
  });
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
        if(req.method==='GET'&&(!allowHearingTaskRead||hearingRoute!=='task')) fail(405,'请求方式不支持');
        hearingImport.guard(req,port);
        if(req.method==='GET'?searchParams.size!==1||!searchParams.has('id'):searchParams.size) fail(400,'听记请求查询参数无效');
        const body=req.method==='POST'?await readBody(req,hearingRoute==='record'?80000:16000):null;
        if(localRelease&&body)hearingImport.guard(req,port); // revocation during upload takes effect before SQLite writes
        const result=req.method==='GET'?hearingImport.readTask(searchParams.get('id')):hearingImport.write(hearingRoute,body);
        return send(result.httpStatus,result.body);
      }
      if(req.method==='POST'&&req.headers.origin!==origin) fail(403,'请求来源无效');
      if(services.agents&&pathname==='/api/agent/v1/tools'){
        if(searchParams.size)fail(400,'工具调用不接受查询参数');
        return send(200,await services.agents.dispatch(req));
      }
      if(req.method==='GET'&&assets.has(pathname)) {
        const {content,mime}=assets.get(pathname);
        res.writeHead(200,{...assetHeaders,'Content-Type':mime+'; charset=utf-8'});return res.end(content);
      }
      const now=clock();
      const token=await sessions.authenticate({req,res,pathname,searchParams,now,send});
      if(!token)return;
      if(services.agents&&pathname==='/api/settings/agents'){
        if(searchParams.size)fail(400,'授权管理不接受查询参数');
        const body=req.method==='POST'?await readBody(req,1024):undefined;
        if(!sessions.active(token))fail(401,'请重新打开工作台');
        return send(200,services.agents.settings(body));
      }
      const handler=routes.get(pathname);
      if(handler)return await handler({req,res,searchParams,port,token,send});
      if(localRelease&&req.method==='GET'&&pathname==='/api/workspace-backup'){
        if(searchParams.size)fail(400,'导出不接受查询参数');
        try{return send(200,exportWorkspaceBackup(db,workspaceDirectory));}catch(error){if(error.status)throw error;fail(422,'无法完整读取备份或附件，未导出。');}
      }
      if(localRelease&&req.method==='POST'&&['/api/legacy-import/check','/api/legacy-import/apply'].includes(pathname)){
        if(searchParams.size)fail(400,'导入不接受查询参数');
        assertEmptyLegacyImport(db);
        const {backup,previewId}=await readBody(req,importByteLimit);
        const nativeBackup=backup?.format===workspaceBackupFormat;
        if(!backup||typeof backup!=='object'||!nativeBackup&&(backup.format!==undefined||!Array.isArray(backup.tasks)||!Array.isArray(backup.lists)))
          fail(400,'请选择牛马罗盘导出的 JSON 备份文件');
        if(!sessions.active(token))fail(401,'请从罗盘菜单重新打开工作台');
        const fingerprint=sha(JSON.stringify(backup)).toString('hex');
        if(pathname.endsWith('/check')){
          let result;
          try{result=nativeBackup?previewWorkspaceBackup(backup):migrateLegacy({browser:backup});}
          catch{fail(422,'备份中有无法核对的数据或附件，未写入工作区。请重新导出备份。');}
          const id=randomBytes(32).toString('base64url');
          for(const [session,entry] of importChecks)if(entry.expires<=clock()||!sessions.active(session))importChecks.delete(session);
          importChecks.set(token,{id,fingerprint,expires:clock()+5*60000});
          return send(200,{previewId:id,kind:nativeBackup?'workspace':'legacy',...importSummary(result)});
        }
        const check=importChecks.get(token);
        if(!check||check.expires<=clock()||check.id!==previewId||check.fingerprint!==fingerprint)
          fail(409,'导入预览已失效或文件已变化，请重新选择备份');
        importChecks.delete(token);
        try{
          const restored=nativeBackup?restoreWorkspaceBackup(db,workspaceDirectory,backup):
            importLegacyIntoEmptyWorkspace({db,browser:backup,workspace:workspaceDirectory});
          services.agents?.clear();
          return send(201,importSummary(restored));
        }
        catch(error){if(error.status)throw error;fail(422,'无法完整保存备份，本次没有导入数据。');}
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
        if(pathname==='/api/meetings') return send(200,intake.listMeetings({q,page,focus:searchParams.get('focus'),month:searchParams.get('month')??''}));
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
        if(pathname==='/api/operations') {
          const result=getPreviewOperations(db,{kind:searchParams.get('kind')??'notifications',page,includeLegacyWechat:!localRelease});
          if(!notificationSettings)return send(200,result);
          const config=reportSettings.read();
          const reportPlan=reportAutomation?.planView()??{enabled:false,ready:false,connected:false,reason:reportDeliverySimulation?'SIMULATION_ONLY':'PREVIEW_ONLY',
            plans:['daily','weekly'].map(kind=>({kind,configured:config[kind],clock:config[kind+'Clock'],weekday:kind==='weekly'?config.weeklyDay:null,nextAt:null,last:null}))};
          return send(200,{...result,assignments:shared.board.recentAssignments(),modelRuns:recentModelRuns(db,now),workerFailures:services.runner?.health()??[],reminders:reminders.list(),schedulerMode:notificationSimulation?'simulation':liveNotifications?'local':'off',
            notificationPlan:notificationSettings.read(),reportPlan,...(liveNotifications?{livePush:liveNotifications.view(),briefSuppressed:suppressBrief()}: {})});
        }
      }
      if(pathname==='/api/workspace'&&req.method==='GET') {
        const kind=searchParams.get('kind')??'daily';
        const day=searchParams.get('day')||new Date(now+28800000).toISOString().slice(0,10);
        return send(200,readWorkspaceSnapshot({
          db,kind,day,localRelease,projectTarget,extended:Boolean(workbenchDirectory||frontendDirectory)
        },shared,services));
      }
      if(req.method==='POST') {
        const body=await readBody(req);
        const {id,patch}=body;
        if(pathname==='/api/task-reminders/read'&&(workbenchDirectory||frontendDirectory))return send(200,reminders.mark(body));
        if(pathname==='/api/attachments/discard') {
          if(!attachmentService)fail(501,'当前预览未启用附件文件服务');
          return send(200,attachmentService.discard(token,body.token));
        }
        const organizerMatch=pathname.match(/^\/api\/organizer\/(templates|ideas|categories)\/(save|delete)$/);
        if(organizerMatch) {
          const [,kind,op]=organizerMatch;
          const handler=({templates:{save:organizer.saveTemplate,delete:organizer.deleteTemplate},
            ideas:{save:organizer.saveIdea,delete:organizer.deleteIdea},
            categories:{save:organizer.saveCategory,delete:organizer.deleteCategory}})[kind][op];
          if(handler)return send(200,handler(body));
        }

        if(pathname==='/api/filters/save') return send(200,{filter:filtersService.save(body)});
        if(pathname==='/api/filters/delete') return send(200,filtersService.remove(body));
        if(pathname==='/api/meetings/model-summary'&&hearingSummary)
          return send(200,await whileConnected(res,signal=>hearingSummary.summarize(body,port,signal)));
        if(pathname==='/api/meetings/update') return send(200,{meeting:meetingView(intake.updateMeeting(body))});
        if(pathname==='/api/meetings/delete') return send(200,intake.deleteMeeting(body));
        if(pathname==='/api/messages/archive') return send(200,{message:intake.archiveMessage(body)});
        if(pathname==='/api/messages/delete') return send(200,intake.deleteArchivedMessage(body));
        if(pathname==='/api/projects/create') return send(201,{project:catalog.createProject(body)});
        if(pathname==='/api/projects/update') return send(200,{project:catalog.updateProject(id,patch)});
        if(pathname==='/api/lists/create') return send(201,{list:catalog.createList({name:body.name,color:body.color})});
        if((workbenchDirectory||frontendDirectory)&&pathname==='/api/lists/archive') return send(200,{list:catalog.archiveList(id)});
        if((workbenchDirectory||frontendDirectory)&&pathname==='/api/lists/restore') return send(200,{list:catalog.restoreList(id)});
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
  if(localRelease)server.issueDesktopLaunch=sessions.issueDesktopLaunch;
  server.closeEventStreams=events.close;
  server.once('close',events.close);
  if(attachmentService)server.once('close',attachmentService.close);
  services.attach?.(server);
  return server;
}

import {createWorkspaceRunner} from './workspace-runner.mjs';
import {createChannelRehearsalFixture} from './channel-rehearsal-fixture.mjs';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync,lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {openDatabase} from './sqlite.mjs';
import {createReportCandidateWorker} from './report-candidate-worker.mjs';
import {createHearingSummaryService} from './hearing-summary-service.mjs';
import {createIntakeAutomation} from './intake-automation.mjs';
import {createFixtureReportPolisher,createFixtureReportRouter,createFixtureImAssistant,createFixtureProjectAssistant,createFixtureHearingAssistant} from './report-model-fixture.mjs';
import {createReportDeliveryScheduler} from './report-delivery-scheduler.mjs';
import {createReportCandidateScheduler} from './report-candidate-scheduler.mjs';
import {createReportDeliverySettings} from './report-delivery-settings.mjs';
import {createNotificationSettings} from './notification-settings.mjs';
import {createNotificationScheduler} from './notification-scheduler.mjs';
import {createTaskService} from './task-service.mjs';
import {createCatalogService} from './catalog-service.mjs';
import {createReportBodyUpdate} from './report-body-update.mjs';
import {openPreviewWorkspace} from './preview-mcp.mjs';
import {createWorkspaceAdapters} from './workspace-adapters.mjs';
import {createPreviewHearingImport} from './preview-hearing-import.mjs';
import {fail,readBody} from './workspace-request.mjs';
import {createWorkspaceHttpServer} from './workspace-http.mjs';
import {createDesktopServer} from './desktop-server.mjs';

// Compatibility for earlier desktop integration checks. Desktop startup imports
// desktop-server directly and never depends on this preview CLI.
export function createPreviewServer(options={}){
  if(options.localRelease)return createDesktopServer(options);
  const config={...options,clock:options.clock??Date.now};
  const {workbenchDirectory,frontendDirectory,notificationSimulation,reportFixturePolish,
    reportDeliverySimulation,projectFixtureAssist,hearingFixtureAssist,imFixture,imFixtureAssist,
    hearingFixture,hearingImportToken,channelRehearsalFixture}=config;
  if(reportFixturePolish!==undefined&&(!workbenchDirectory||!notificationSimulation||typeof reportFixturePolish!=='function')) throw Error('模型联调仅允许在原界面模拟工作区使用');
  if(reportDeliverySimulation&&(!notificationSimulation||!reportFixturePolish||!workbenchDirectory))throw Error('报告送达仅允许在明确启用模型的合成工作区运行');
  if([projectFixtureAssist,hearingFixtureAssist].some(assist=>assist!==undefined&&(!(workbenchDirectory||frontendDirectory)||!notificationSimulation||typeof assist!=='function')))throw Error('模型联调仅允许在合成工作区使用');
  if((imFixture||imFixtureAssist!==undefined)&&(!workbenchDirectory||!notificationSimulation||!imFixture))throw Error('消息接收模拟仅允许在合成工作区使用');
  if(hearingFixture&&(!workbenchDirectory||hearingImportToken===undefined)||workbenchDirectory&&!hearingFixture&&hearingImportToken!==undefined) throw Error('原界面听记测试需要显式启用并设置独立凭据');
  if(channelRehearsalFixture&&(!workbenchDirectory||!notificationSimulation))throw Error('渠道演练只允许原界面独立模拟工作区');
  return createWorkspaceHttpServer(config,previewServices);
}

function previewServices(options,{reports},routes){
  const {db,key,clock,workbenchDirectory,frontendDirectory,notificationSimulation,reportFixturePolish,
    reportDeliverySimulation,reportDeliverySettings,projectFixtureAssist,hearingFixtureAssist,
    imFixture,imFixtureAssist,hearingFixture,hearingImportToken,channelRehearsalFixture}=options;
  const channelRehearsal=channelRehearsalFixture?createChannelRehearsalFixture(db,{clock}):null;
  const hearingImport=createPreviewHearingImport(db,{token:hearingImportToken,ownerKey:key,clock,scoped:hearingFixture});
  const imAutomation=imFixture?createIntakeAutomation(db,{clock,assist:imFixtureAssist}):null;
  const hearingTarget=()=>hearingFixtureAssist?{label:'本机模拟模型',target:'fixture-hearing',host:'本机模拟'}:null;
  const hearingSummary=hearingFixtureAssist?createHearingSummaryService(db,{clock,assist:hearingFixtureAssist}):null;
  const reportSettings=(workbenchDirectory||frontendDirectory)?(reportDeliverySettings??createReportDeliverySettings(db,{clock,templates:reportFixturePolish?.templates})):null;
  const reportCandidates=workbenchDirectory&&notificationSimulation?createReportCandidateWorker(db,{clock,polish:reportFixturePolish,templateFor:reportSettings.templateFor}):null;
  if(channelRehearsal)routes.set('/api/fixture/channel-rehearsal',async({req,searchParams,send})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'渠道演练必须明确提交合成场景');
    return send(200,await channelRehearsal(await readBody(req,1024)));
  });
  if(imAutomation)routes.set('/api/fixture/im/receive',async({req,searchParams,send})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'无效的模拟接收请求');
    const event=await readBody(req,8192);
    if(!event||Object.keys(event).some(key=>!['kind','id','body','forwarded'].includes(key)))fail(400,'只允许模拟消息字段');
    const result=await imAutomation.receive({...event,scope:'isolated-im-receiver'});
    return send(200,{state:result.state,tasks:(result.tasks??(result.task?[result.task]:[])).map(t=>({id:t.id,number:t.number,status:t.status})),...(result.command?{command:result.command}:{})});
  });
  if(reportCandidates)routes.set('/api/reports/candidate',async({req,searchParams,send})=>{
    if(req.method==='GET')return send(200,reportCandidates.inspect({kind:searchParams.get('kind'),day:searchParams.get('day')??undefined}));
    if(searchParams.size)fail(400,'报告候选写入不接受查询参数');
    const body=await readBody(req,4096);
    if(body.action==='generate')return send(200,await reportCandidates.generate({kind:body.kind,day:body.day}));
    const candidate=reportCandidates.decide(body);
    return send(200,{state:candidate.state,candidate,...(body.action==='adopt'?{report:reports.getReport(candidate.kind,candidate.periodStart)}:{})});
  });
  return {hearingImport,allowHearingTaskRead:hearingFixture,hearingTarget,hearingSummary,
    notificationSimulation,reportDeliverySimulation,reportSettings,reportCandidates,
    reportBody:createReportBodyUpdate(db,reports),projectAssist:projectFixtureAssist,
    attach(server){server.tickIntakeAutomation=()=>imAutomation?.tick();}};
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
  let db,runner;
  const clean=()=>{runner?.stop();if(db) db.close();if(values.demo) rmSync(path,{recursive:true,force:true});};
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
    if(scheduler)runner=createWorkspaceRunner({reminders:scheduler,candidates:candidateScheduler,
      ...(deliveryScheduler?{reports:deliveryScheduler}:{}),ai:{tick:server.tickIntakeAutomation}},
      {onError:name=>console.error('模拟调度失败',name)});
    for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
      await runner?.stop();
      server.closeEventStreams();server.close();server.closeIdleConnections();
    });
    server.listen(port,'127.0.0.1',()=>{
      console.log('牛马罗盘 v1.3.0-rc.6 隔离预览：http://127.0.0.1:'+port);
      if(generated)console.log('临时预览口令：'+key);
      if(scheduler){console.log('后台通知和候选稿模拟已启用（不访问任何外部渠道）');if(reportDelivery)console.log('报告送达模拟已启用，按已保存的北京时间计划运行');runner.start();void runner.tick();}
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

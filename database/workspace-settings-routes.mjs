import {inTransaction} from './sqlite.mjs';
import {reportHeadings} from './manual-report-material.mjs';
import {fail,readBody,whileConnected} from './workspace-request.mjs';

// Called only after the workspace session has been verified.
export function registerSettingsRoutes(routes,{db,automation,modelSettings,liveNotifications,
  notificationSettings,reportSettings,reportAutomation,suppressBrief,
  invalidateReportAuthorization,reportDeliverySimulation,notificationSimulation}){
  if(liveNotifications)routes.set('/api/settings/wechat-live-push',async({req,searchParams,send})=>{
    if(searchParams.size)fail(400,'微信推送设置不接受查询参数');
    return send(200,req.method==='GET'?liveNotifications.view():liveNotifications.save(await readBody(req,512)));
  });
  const status=()=>({...modelSettings.status(),...(automation?{automation:automation.view()}:{})});
  if(automation)routes.set('/api/settings/ai-automation',async({req,searchParams,send})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'请明确选择授权操作');
    automation.change(await readBody(req,2048));
    return send(200,status());
  });
  if(modelSettings)routes.set('/api/settings/ai-models',async({req,searchParams,send})=>{
    if(searchParams.size)fail(400,'模型设置不接受查询参数');
    if(req.method==='GET')return send(200,status());
    modelSettings.save(await readBody(req,128*1024));invalidateReportAuthorization();automation?.reset();return send(200,status());
  });
  if(modelSettings)routes.set('/api/settings/ai-models/test',async({req,res,searchParams,send,port})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'模型连接测试需要手动提交');
    const input=await readBody(req,32*1024);
    return send(200,await whileConnected(res,signal=>modelSettings.test(input,port,signal)));
  });
  if(notificationSettings)routes.set('/api/settings/notifications',async({req,searchParams,send})=>{
    if(searchParams.size)fail(400,'通知设置不接受查询参数');
    if(req.method==='POST'){
      const {reports,...settings}=await readBody(req,64000);
      const currentTemplates=reportAutomation&&reports!==undefined?reportSettings.read():null;
      if(currentTemplates&&['dailyTemplate','weeklyTemplate'].some(k=>
        typeof reports?.[k]!=='string'||reports[k]!==currentTemplates[k]&&reports[k].trim()&&!reportHeadings(reports[k]).length))
        fail(400,'模板至少需要一个栏目标题，例如「一、售前项目支撑」。');
      inTransaction(db,()=>{
        notificationSettings.save(settings);
        if(reports!==undefined)reportSettings.save(reports);
      });
    }
    if(req.method==='POST')invalidateReportAuthorization();
    return send(200,{settings:notificationSettings.read(),reports:reportSettings.read(),reportDeliveryMode:reportDeliverySimulation?'simulation':reportAutomation?'local':'off',mode:notificationSimulation?'simulation':'off',...(liveNotifications?{livePush:liveNotifications.view(),reportAuthorization:reportAutomation.describe(),briefSuppressed:suppressBrief()}:{})});
  });
  if(reportAutomation)routes.set('/api/reports/weekly-plan',async({req,searchParams,send})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'请通过设置保存每周发布计划');
    const {weeklyDay,weeklyClock,expectedRevision}=await readBody(req,1024);
    const {revision,...current}=reportSettings.read();
    if(expectedRevision!==revision)fail(409,'报告设置已更新，请重新打开后保存。');
    const saved=reportSettings.save({...current,weeklyDay,weeklyClock,expectedRevision});
    invalidateReportAuthorization();
    return send(200,{revision:saved.revision,weeklyDay:saved.weeklyDay,weeklyClock:saved.weeklyClock});
  });
  if(reportAutomation)routes.set('/api/reports/delivery-plan',async({req,searchParams,send})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'请通过设置保存报告发送计划');
    const input=await readBody(req,64*1024);
    const fields=['expectedRevision','daily','dailyClock','weekly','weeklyDay','weeklyClock'];
    const templates=['dailyTemplate','weeklyTemplate'];
    if(!fields.every(k=>Object.hasOwn(input,k))||Object.keys(input).some(k=>!fields.includes(k)&&!templates.includes(k))||
      templates.some(k=>Object.hasOwn(input,k))&&!templates.every(k=>Object.hasOwn(input,k)))fail(400,'报告计划参数不完整');
    if(templates.some(k=>Object.hasOwn(input,k)&&(typeof input[k]!=='string'||input[k].trim()&&!reportHeadings(input[k]).length)))
      fail(400,'模板至少需要一个栏目标题，例如「一、售前项目支撑」。');
    const {revision,...current}=reportSettings.read();
    const saved=reportSettings.save({...current,...input});invalidateReportAuthorization();
    return send(200,{reports:saved,reportAuthorization:reportAutomation.describe()});
  });
  if(reportAutomation)routes.set('/api/reports/delivery-authorization',async({req,searchParams,send})=>{
    if(searchParams.size)fail(400,'报告授权不接受查询参数');
    if(req.method==='GET')return send(200,reportAutomation.describe());
    const {action,signature,confirmed}=await readBody(req,1024);
    if(confirmed!==true||!['authorize','revoke'].includes(action))fail(400,'请明确确认报告授权操作');
    if(action==='revoke'){reportAutomation.revoke();return send(200,reportAutomation.describe());}
    return send(200,reportAutomation.authorize({signature,confirmed}));
  });
}

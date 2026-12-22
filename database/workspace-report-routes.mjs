import {saveProof} from './report-proof.mjs';
import {fail,readBody,whileConnected} from './workspace-request.mjs';
import {reportHeadings} from './manual-report-material.mjs';

export function registerReportRoutes(routes,{reports},{reportBody,manualReport,reportSettings,invalidateReportAuthorization}){
  const write=(path,operation)=>routes.set(path,async({req,send})=>{
    if(req.method!=='POST')fail(404,'接口不存在');
    return send(200,operation(await readBody(req)));
  });
  write('/api/reports/proof',body=>({report:saveProof(reports,body)}));
  if(reportBody)write('/api/reports/body-update',body=>reportBody.update(body));
  write('/api/reports/save',({kind,day,body,expectedRevision})=>({
    report:reports.saveReport({kind,day,body,expectedRevision})
  }));
  write('/api/reviews/save',body=>({review:reports.saveReview(body)}));
  if(manualReport)routes.set('/api/reports/manual-ai',async({req,res,searchParams,send,port,token})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'必须手动确认报告生成操作');
    const body=await readBody(req,4096);
    return send(200,await whileConnected(res,signal=>manualReport.execute(token,body,port,signal)));
  });
  if(manualReport)routes.set('/api/reports/template',async({req,searchParams,send})=>{
    if(req.method!=='POST'||searchParams.size)fail(400,'必须手动保存模板');
    const {kind,template,expectedRevision}=await readBody(req,20000);
    if(!['day','week'].includes(kind)||typeof template!=='string'||!reportHeadings(template).length)
      fail(400,'模板至少需要一个栏目标题，例如「一、售前项目支撑」。');
    const {revision,...options}=reportSettings.read();
    const saved=reportSettings.save({...options,[kind==='day'?'dailyTemplate':'weeklyTemplate']:template,expectedRevision});invalidateReportAuthorization();return send(200,saved);
  });
}

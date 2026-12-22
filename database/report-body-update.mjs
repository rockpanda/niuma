import {correctedMaterials} from './report-proof.mjs';
import {reportMaterialFrame,renderReportCandidate} from './report-candidate-worker.mjs';
import {inTransaction} from './sqlite.mjs';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export function createReportBodyUpdate(db,reports,{manual}={}) {
  const byReport=db.prepare('SELECT * FROM report_body_history WHERE report_id=?');
  const persist=db.prepare(`INSERT INTO report_body_history(report_id,generated_block,prior_block,prior_body,applied_revision) VALUES(?,?,?,?,?)
    ON CONFLICT(report_id) DO UPDATE SET generated_block=excluded.generated_block,prior_block=excluded.prior_block,
      prior_body=excluded.prior_body,applied_revision=excluded.applied_revision`);
  const canUndo=report=>Boolean(report&&byReport.get(report.id)?.applied_revision===report.revision);

  function update({kind,day,expectedRevision,action}={},prepared) {
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||!['refresh','undo'].includes(action)) fail(400,'无效的报告正文操作');
    return inTransaction(db,()=>{
      const previous=reports.getReport(kind,day), revision=previous?.revision??0, before=previous?.body??'';
      if(expectedRevision!==revision)fail(409,'报告已在其他页面修改，当前正文未覆盖。');
      const history=previous&&byReport.get(previous.id);
      const previousBlock=history?.generated_block??null;
      if(action==='undo') {
        if(!canUndo(previous))fail(409,'正文已被修改，不能覆盖修改后的内容。');
        const report=reports.saveReport({kind,day,expectedRevision,body:history.prior_body});
        if(history.prior_block===null)db.prepare('DELETE FROM report_body_history WHERE report_id=?').run(report.id);
        else persist.run(report.id,history.prior_block,null,null,null);
        return {report,canUndo:false,state:'undone'};
      }
      const materials=reports.getMaterials(kind,day), data=manual?.material(kind,day)??reportMaterialFrame(correctedMaterials(reports,materials));
      if(!data.items.length&&!data.reviews?.length&&!data.dailyNotes?.length)return {report:previous,canUndo:canUndo(previous),state:'empty',materials};
      if(data.items.length>500||JSON.stringify(data).length>150000)fail(413,'本期素材过多，正文未改动。');
      if(prepared&&manual.signature(data)!==prepared.signature)fail(409,'模板或素材已变化，请重新生成；正文未改动。');
      const rendered=prepared?.body??(manual?manual.render(data):renderReportCandidate(data));
      if(!rendered.trim())fail(422,'模板需要至少一个可用的业务栏目，正文未改。');
      const title=(data.kind==='weekly'?'周报':'日报')+'｜'+data.start+(data.start!==data.end?' 至 '+data.end:'');
      const block='【本期工作汇总】\n'+(manual?title+'\n\n':'')+rendered+'\n【工作汇总结束】';
      let body;
      if(previousBlock===null)body=before+(before?'\n\n':'')+block;
      else {
        const at=before.indexOf(previousBlock),end=at+previousBlock.length;
        if(at<0||at!==before.lastIndexOf(previousBlock)||(at>0&&before[at-1]!=='\n')||(end<before.length&&before[end]!=='\n')){
          fail(422,'上次生成的汇总已被编辑或重复，未覆盖正文。可保留手工内容后恢复原汇总块再更新。');
        }
        body=before.slice(0,at)+block+before.slice(end);
      }
      if(body===before)return {report:previous,canUndo:canUndo(previous),state:'unchanged',materials};
      const report=reports.saveReport({kind,day,expectedRevision,body});
      persist.run(report.id,block,previousBlock,before,report.revision);
      return {report,canUndo:true,state:'updated',materials};
    });
  }
  return {update,canUndo};
}

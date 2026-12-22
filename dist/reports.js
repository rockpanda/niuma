"use strict";

const reportDimensions = [
  ["presales","售前项目支撑","flag",/客户|投标|招标|标书|\bPOC\b|测试|验收|项目跟进|项目支撑/i],
  ["product","产品需求与迭代","settings",/产品需求|需求反馈|缺陷|使用痛点|产品迭代|功能优化|需求澄清|版本迭代|界面优化|UI优化/i],
  ["solution","产品方案建设","layers",/方案建设|方案设计|方案编制|方案评审|设计方案|架构设计|配置规划|资源规划/],
  ["training","内外部赋能／培训","sun",/培训|试讲|分享会|授课|赋能|技术宣讲/],
  ["knowledge","成果沉淀与复用","note",/知识|沉淀|归档|手册|案例库|操作指南|复用/],
  ["industry","行业交流与市场","external",/行业洞察|行业交流|行业趋势|行业动态|技术趋势|竞品|市场调研|行业观察/],
  ["issues","风险与阻塞","flag"],
  ["next","下一步计划","calendar"],
  ["other","待归类","inbox"]
];
const reportMatchOrder = [1,2,3,4,5,0];
const reportNames = {day:"日报",week:"周报"};
const reportFallback = {project:"presales",bid:"presales",poc:"presales",knowledge:"knowledge"};
const reportActions = {polish:"润色",rewrite:"重写",expand:"扩写"};
const reportState = {};
const reportAi = {busy:false,status:"",suggestion:null,availability:"unknown"};
let reportAiStatusRequest;
let reportReviewGroup="";
let reportReviewPage=0;
const reportPageSize=8;
let reportHearingSyncNotice="";
let reportHearingSync;
let weeklyUpdating=false, weeklyUpdateNotice="";
let reportBodyJob=null, reportBodyNotice=null;
let projectAiBusy=false, projectAiNotice="";

// The preview uses server revisions. Never write its contents into the legacy localStorage workspace.
const sqliteReporting=()=>typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
const sqliteReportDrafts=new Map();
let sqliteReportSequence=0;
function sqliteReportEntry(type=reportState.type,day=reportState.day) {
  const id=reportKey(type,day);
  if(!sqliteReportDrafts.has(id)) sqliteReportDrafts.set(id,{id,type,day,text:"",stored:"",revision:0,loaded:false,error:"",saving:false,updatingBody:false,canUndo:false,bodyNotice:"",timer:0,materials:null,reviews:[],candidateStatus:null,candidateBusy:false,candidateNotice:""});
  return sqliteReportDrafts.get(id);
}
const sqliteReportActive=entry=>view==="reports"&&entry.id===reportKey(reportState.type,reportState.day);
function sqliteReportStatus(entry) {
  return entry.error||(entry.saving?"正在保存…":!entry.loaded?"正在读取 SQLite 草稿…":
    entry.text!==entry.stored?"等待保存…":entry.revision?"已保存到 SQLite":"待填写");
}
function saveSqliteReport(entry) {
  clearTimeout(entry.timer);entry.timer=0;
  if(entry.savePending) return entry.savePending;
  if(!entry.loaded||entry.conflict||entry.text===entry.stored) return Promise.resolve();
  entry.savePending=persistSqliteReport(entry).finally(()=>{entry.savePending=null;});
  return entry.savePending;
}
async function persistSqliteReport(entry) {
  if(!entry.loaded||entry.saving||entry.conflict||entry.text===entry.stored) return;
  entry.saving=true;entry.error="";
  const text=entry.text,expectedRevision=entry.revision;
  if(sqliteReportActive(entry)) refreshReportWriting();
  try {
    const {report}=await workbenchSqliteRequest("/api/reports/save",{kind:entry.type,day:entry.day,body:text,expectedRevision});
    entry.revision=report.revision;entry.stored=report.body;entry.canUndo=false;
  } catch(error) {
    entry.conflict=error.status===409||/已修改/.test(error.message);
    entry.error=entry.conflict?"报告已在其他页面修改。当前文字已保留，请先复制再重新打开，未覆盖服务器。":error.message||"SQLite 草稿保存失败，当前文字已保留";
  } finally {
    entry.saving=false;
    if(!entry.error&&!entry.updatingBody&&entry.text!==entry.stored) scheduleSqliteReport(entry);
    if(sqliteReportActive(entry)) refreshReportWriting();
  }
}
function scheduleSqliteReport(entry) {
  if(entry.timer) clearTimeout(entry.timer);
  entry.timer=setTimeout(()=>void saveSqliteReport(entry),420);
}
async function loadSqliteReport({materialsOnly=false}={}) {
  const {type,day}=reportState, entry=sqliteReportEntry(type,day), ticket=++sqliteReportSequence;
  if(!entry.conflict) entry.error="";
  try {
    const query=new URLSearchParams({kind:type,day});
    const {report,reviews}=await workbenchSqliteRequest("/api/workspace?"+query);
    if(ticket!==sqliteReportSequence||!sqliteReportActive(entry)) return;
    entry.materials=report.materials;
    if(!entry.candidateBusy)entry.candidateStatus=report.candidateStatus??null;
    entry.reviews=reviews.filter(row=>row.kind==="daily").map(row=>({day:row.occurredOn,...row.body}));
    if(!materialsOnly&&!entry.saving&&!entry.updatingBody&&!entry.timer&&entry.text===entry.stored&&!entry.conflict&&(report.draft?.revision??0)>=entry.revision) {
      entry.revision=report.draft?.revision??0;entry.canUndo=Boolean(report.canUndo);
      entry.stored=entry.text=report.draft?.body??"";
      reportState.text=entry.text;
    }
    entry.loaded=true;
    if(materialsOnly) weeklyUpdateNotice="汇总已更新 · "+entry.materials.items.length+" 条任务素材 · 正文未改动";
  } catch(error) {
    if(ticket===sqliteReportSequence) entry.error=error.message||"无法读取 SQLite 报告";
  } finally {
    if(ticket===sqliteReportSequence&&sqliteReportActive(entry)) {
      const focused=document.activeElement?.id;
      if(focused==="report-text"&&entry.loaded&&!$("report-text").readOnly&&$("report-text").value===entry.text) {
        // Do not remount the active editor during typing/IME. Refresh on its next blur.
        entry.candidateRenderPending=Boolean(entry.candidateStatus);refreshReportWriting();
      }
      else {renderPanel();if(focused?.startsWith("report-")) $(focused)?.focus();}
    }
  }
}
const candidateCanAdopt=entry=>{
  const candidate=entry.candidateStatus?.candidate;
  return Boolean(entry.loaded&&candidate?.state==="ready"&&!candidate.stale&&candidate.baseRevision===entry.revision&&
    !entry.candidateBusy&&!entry.updatingBody&&!entry.saving&&!entry.conflict&&!entry.text.trim()&&entry.text===entry.stored);
};
function candidateModel(entry) {
  if(!entry?.candidateStatus)return null;
  const {state,candidate}=entry.candidateStatus;
  const stale=Boolean(candidate?.stale||candidate&&candidate.state==="ready"&&candidate.baseRevision!==entry.revision);
  return {state,body:candidate?.body??"",stale,busy:entry.candidateBusy,
    canAdopt:candidateCanAdopt(entry),canGenerate:["idle","queued"].includes(state)&&!entry.candidateBusy,
    notice:entry.candidateNotice,guard:state==="ready"?(stale?"素材或草稿已变化，请手动参考。":entry.text.trim()?"已有人工正文，请复制候选手动合并。":"采用后写入空白草稿，不会发送。"):""};
}
async function actSqliteCandidate(action) {
  const entry=sqliteReportEntry(), model=candidateModel(entry);
  if(!model||entry.candidateBusy||entry.updatingBody)return;
  if(action==="copy") {
    try {await navigator.clipboard.writeText(model.body);toast("已复制候选稿");}
    catch {const field=$("report-candidate-text");const details=field?.closest("details");if(details)details.open=true;field?.focus();field?.select();toast("请复制选中的候选正文");}
    return;
  }
  if(action==="adopt"&&!model.canAdopt||action==="generate"&&!model.canGenerate||action==="discard"&&model.state!=="ready")return;
  ++sqliteReportSequence;
  entry.candidateBusy=true;entry.candidateNotice="";
  if(action==="adopt")entry.updatingBody=true;
  renderPanel();
  try {
    const before=entry.text;
    const path="/api/reports/candidate";
    const result=action==="refresh"
      ?await workbenchSqliteRequest(path+"?"+new URLSearchParams({kind:entry.type,day:entry.day}))
      :await workbenchSqliteRequest(path,action==="generate"?{action,kind:entry.type,day:entry.day}:{action,id:entry.candidateStatus.candidate.id,expectedRevision:entry.revision});
    entry.candidateStatus={state:result.state,candidate:result.candidate};
    if(action==="adopt") {
      const {report}=result;
      entry.revision=report.revision;entry.stored=report.body;entry.canUndo=false;
      if(entry.text===before)entry.text=entry.stored;
      else {entry.conflict=true;entry.error="本地文字已保留，请核对服务器已采用的候选稿。";}
      if(sqliteReportActive(entry))reportState.text=entry.text;
      entry.candidateNotice="已采用到草稿，未发送。";
    }
  }catch(error){entry.candidateNotice=error.message||"操作未完成，请刷新候选状态。";}
  finally {
    entry.candidateBusy=false;
    if(action==="adopt")entry.updatingBody=false;
    if(sqliteReportActive(entry)){
      if(document.activeElement?.id==="report-text"&&action!=="adopt"){
        entry.candidateRenderPending=true;refreshReportWriting();
      }else {renderPanel();$("report-candidate-refresh")?.focus();}
    }
  }
}
const allowSqliteUndo=entry=>entry.canUndo&&!entry.updatingBody&&!entry.saving&&!entry.conflict&&entry.text===entry.stored;
function applySqliteBodyResult(entry,before,{report,canUndo,state,materials}) {
  entry.revision=report?.revision??0;entry.stored=report?.body??"";entry.canUndo=Boolean(canUndo);
  if(entry.text===before)entry.text=entry.stored;
  if(materials)entry.materials=materials;
  if(sqliteReportActive(entry))reportState.text=entry.text;
  const msg=typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch()?"已按模板更新正文，保留人工文字，未发布。":"已更新正文，保留人工文字，未发送。";
  entry.bodyNotice=globalThis.NiumaBoardUI?.reportBodyNotice?.(state,typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch())??({updated:msg,unchanged:typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch()?"素材与模板未变，正文未改。":"素材与上次一致，正文未改。",empty:"本期没有工作素材，正文未改。",undone:"已恢复上次更新前的正文。",edited:"已应用 AI 写作建议，其他段落保持不变。"})[state]??"";
}
async function openSqliteReportGeneration() {
  const entry=sqliteReportEntry();
  if(!entry.loaded||entry.updatingBody||entry.conflict)return;
  if(!entry.savePending&&entry.text===entry.stored)entry.error="";
  await saveSqliteReport(entry);
  if(!sqliteReportActive(entry)||entry.error||entry.text!==entry.stored)return;
  const revision=entry.revision,request={kind:entry.type,day:entry.day,expectedRevision:revision};
  const unchanged=()=>sqliteReportActive(entry)&&entry.revision===revision&&entry.text===entry.stored;
  const target="/api/reports/manual-ai";
  modal("更新正文",'<p class="settings-note" id="report-generation-status" role="status">正在读取本期素材和写作模板…</p>');
  const initial=$("report-generation-status");
  let plan;
  try{plan=await workbenchSqliteRequest(target,globalThis.NiumaBoardUI?.reportCommands?.prepare(request).body??{action:"prepare",...request});}
  catch(error){if(initial?.isConnected)initial.textContent=error.message;return;}
  if(!initial?.isConnected||!unchanged())return;
  modal("更新正文",'<form class="collab-form" id="report-generation-form">'+
    '<p class="settings-note">本期有 '+esc(String(plan.count))+' 条素材。更新只替换自动生成的汇总段落，保留手写文字。</p>'+
    '<details><summary>查看或编辑本期模板</summary>'+field("写作模板",'<textarea id="report-update-template" rows="10" maxlength="4000">'+esc(plan.template)+'</textarea>')+
    '<button class="secondary" type="button" id="report-update-save-template">保存模板</button></details>'+
    (plan.ai?'<details><summary>查看会发送给 AI 的素材</summary><p class="settings-note">目标：'+esc(plan.destination.label)+'（'+esc(plan.destination.host)+'）。只有点击下方 AI 生成按钮才发送素材。</p>'+
      field("本次素材",'<textarea rows="10" readonly>'+esc(plan.material)+'</textarea>')+'</details>':
      '<p class="settings-note">本次可在本机按模板整理，不会向模型发送数据。</p>')+
    '<p class="settings-note" id="report-generation-status" role="status"></p><div class="modal-foot">'+
    '<button class="secondary" type="button" id="report-update-local">仅按模板更新</button>'+
    (plan.ai?'<button class="primary" type="button" id="report-update-ai">发送上述素材并生成 AI 草稿</button>':'')+'</div></form>');
  const status=$("report-generation-status");
  $("report-update-save-template").onclick=async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    try {
      await workbenchSqliteRequest("/api/reports/template",{kind:entry.type,template:$("report-update-template").value,expectedRevision:plan.templateRevision});
      if(status.isConnected){await openSqliteReportGeneration();toast("模板已保存");}
    }catch(error){if(status.isConnected)status.textContent=error.message;}
    finally{button.disabled=false;}
  };
  $("report-update-local").onclick=()=>{
    if(!unchanged()){status.textContent="草稿有变化，请重新打开更新窗口。";return;}
    dialog.close();void changeSqliteReportBody("refresh");
  };
  if(!$("report-update-ai"))return;
  $("report-update-ai").onclick=async event=>{
    if(!unchanged()){status.textContent="草稿有变化，请重新打开更新窗口。";return;}
    const button=event.currentTarget;
    button.disabled=true;$("report-update-local").disabled=true;$("report-update-save-template").disabled=true;
    status.textContent="正在生成 AI 草稿…";
    let result;
    try{result=await workbenchSqliteRequest(target,globalThis.NiumaBoardUI?.reportCommands?.generate(plan.token).body??{action:"generate",token:plan.token});}
    catch(error){if(status.isConnected){status.textContent=error.message+" 原正文未改。";$("report-update-local").disabled=false;$("report-update-save-template").disabled=false;}return;}
    if(!status.isConnected||!unchanged())return;
    modal("核对 AI 草稿",'<form class="collab-form" id="report-apply-form">'+
      field("AI 生成内容",'<textarea rows="14" readonly>'+esc(result.text)+'</textarea>')+
      '<p class="settings-note" id="report-generation-status" role="status">核对后再应用，不会直接发布或推送。</p>'+
      '<div class="modal-foot"><button type="button" class="secondary" id="report-ai-cancel-preview">关闭</button><button class="primary" type="submit">应用到正文</button></div></form>');
    $("report-ai-cancel-preview").onclick=()=>dialog.close();
    $("report-apply-form").onsubmit=async ev=>{
      ev.preventDefault();
      const state=$("report-generation-status"),button=ev.submitter;
      if(!unchanged()){state.textContent="草稿有变化，请重新生成。";return;}
      button.disabled=true;
      try{
        const done=await workbenchSqliteRequest(target,globalThis.NiumaBoardUI?.reportCommands?.apply(plan.token).body??{action:"apply",token:plan.token});
        applySqliteBodyResult(entry,entry.text,done);
        dialog.close();if(sqliteReportActive(entry))renderPanel();
      }catch(error){if(state.isConnected)state.textContent=error.message;}
      finally{button.disabled=false;}
    };
  };
}
async function openSqliteReportAssist(){
  const entry=sqliteReportEntry(),editor=$("report-text");
  if(!entry.loaded||entry.conflict||entry.updatingBody||!editor||!entry.text.trim())return;
  let start=editor.selectionStart,end=editor.selectionEnd;
  const original=entry.text;
  if(start===end){
    start=0;end=original.length;
    const marker="【本期工作汇总】",tail="【工作汇总结束】",from=original.indexOf(marker),to=original.indexOf(tail);
    if(from>=0&&to>from+marker.length){start=from+marker.length;end=to;while(/\s/u.test(original[start]??""))start++;while(end>start&&/\s/u.test(original[end-1]))end--;}
  }
  if(!original.slice(start,end).trim())return toast("请先选择正文段落");
  await saveSqliteReport(entry);
  if(!sqliteReportActive(entry)||entry.error||entry.text!==original||entry.stored!==original)return;
  const revision=entry.revision,request={kind:entry.type,day:entry.day,expectedRevision:revision,start,end},target="/api/reports/manual-ai";
  const unchanged=()=>sqliteReportActive(entry)&&entry.revision===revision&&entry.text===original&&entry.stored===original;
  modal("AI 写作",'<form id="report-assist-form" class="collab-form">'+field("写作方式",'<select id="report-assist-mode"><option value="polish">润色</option><option value="rewrite">重写</option><option value="expand">扩写</option></select>')+field("将处理的正文",'<textarea rows="8" readonly>'+esc(original.slice(start,end))+'</textarea>')+'<p id="report-assist-status" class="settings-note" role="status"></p><div class="modal-foot"><button type="submit" class="primary">核对并继续</button></div></form>');
  $("report-assist-form").onsubmit=async event=>{
    event.preventDefault();const status=$("report-assist-status"),button=event.submitter,mode=$("report-assist-mode").value;
    if(!unchanged())return status.textContent="草稿已变化，请重新打开。";
    button.disabled=true;
    try{
      const proposal=await workbenchSqliteRequest(target,globalThis.NiumaBoardUI?.reportCommands?.assist({kind:request.kind,day:request.day,expectedRevision:request.expectedRevision},mode,start,end).body??{action:"prepare-assist",mode,...request});
      if(!status.isConnected||!unchanged())return;
      modal("确认 AI "+reportActions[mode],'<div class="collab-form"><p class="settings-note">将使用 '+esc(proposal.destination.label)+'（'+esc(proposal.destination.host)+'）处理以下正文，不发送微信。</p>'+field("正文",'<textarea rows="8" readonly>'+esc(proposal.text)+'</textarea>')+(proposal.material?'<details><summary>查看用于扩写的本期工作素材</summary>'+field("素材",'<textarea rows="8" readonly>'+esc(proposal.material)+'</textarea>')+'</details>':'')+'<p class="settings-note" id="report-assist-status" role="status"></p><div class="modal-foot"><button type="button" class="primary" id="report-assist-generate">生成建议</button></div></div>');
      $("report-assist-generate").onclick=async ev=>{
        const current=$("report-assist-status"),generate=ev.currentTarget;
        if(!unchanged())return current.textContent="草稿已变化，请重新打开。";
        generate.disabled=true;current.textContent="正在生成建议…";
        try{
          const result=await workbenchSqliteRequest(target,globalThis.NiumaBoardUI?.reportCommands?.generate(proposal.token).body??{action:"generate",token:proposal.token});
          if(!current.isConnected||!unchanged())return;
          modal("核对 AI 写作建议",'<form class="collab-form" id="report-assist-apply">'+field("原文",'<textarea rows="6" readonly>'+esc(proposal.text)+'</textarea>')+field("建议",'<textarea rows="8" readonly>'+esc(result.text)+'</textarea>')+'<p class="settings-note" id="report-assist-status" role="status"></p><div class="modal-foot"><button type="submit" class="primary">应用建议</button></div></form>');
          $("report-assist-apply").onsubmit=async applyEvent=>{
            applyEvent.preventDefault();const feedback=$("report-assist-status"),apply=applyEvent.submitter;
            if(!unchanged())return feedback.textContent="草稿已变化，未覆盖。";
            apply.disabled=true;
            try{const done=await workbenchSqliteRequest(target,globalThis.NiumaBoardUI?.reportCommands?.apply(proposal.token).body??{action:"apply",token:proposal.token});applySqliteBodyResult(entry,original,done);dialog.close();if(sqliteReportActive(entry))renderPanel();}
            catch(error){if(feedback.isConnected)feedback.textContent=error.message;}finally{apply.disabled=false;}
          };
        }catch(error){if(current.isConnected)current.textContent=error.message+" 原稿未改动，请关闭后重试。";}
      };
    }catch(error){if(status.isConnected)status.textContent=error.message;}finally{button.disabled=false;}
  };
}
async function changeSqliteReportBody(action) {
  const entry=sqliteReportEntry();
  if(!entry.loaded||entry.updatingBody||entry.conflict||(action==="undo"&&!allowSqliteUndo(entry)))return;
  entry.updatingBody=true;entry.bodyNotice="";
  if(!entry.savePending&&entry.text===entry.stored)entry.error="";
  refreshReportWriting();
  try {
    if(action==="refresh") {
      // Flush recent typing before the revision-checked update. No model call is
      // made here, so only lock the textarea during a local SQLite operation.
      await saveSqliteReport(entry);
      if(entry.error||entry.text!==entry.stored) return;
    }
    const before=entry.text;
    const context={kind:entry.type,day:entry.day,expectedRevision:entry.revision};
    const command=globalThis.NiumaBoardUI?.reportCommands?.body(context,action)??{path:"/api/reports/body-update",body:{...context,action}};
    const {report,canUndo,state,materials}=await workbenchSqliteRequest(command.path,command.body);
    applySqliteBodyResult(entry,before,{report,canUndo,state,materials});
  } catch(error) {
    if(error.status===409){entry.conflict=true;entry.error="报告已在其他页面修改，未覆盖服务器。";}
    else entry.bodyNotice=error.message||"更新未完成，请先核对当前草稿。";
  } finally {
    entry.updatingBody=false;
    if(sqliteReportActive(entry)){
      const focused=document.activeElement?.id;
      renderPanel();
      if(focused?.startsWith("report-")) ($(focused)?.hidden?$("report-week-generate"):$(focused))?.focus();
    }
  }
}
function sqliteReportRows(state) {
  const entry=sqliteReportEntry(state.type,state.day);
  const statuses={todo:"待处理",doing:"进行中",waiting:"等反馈",done:"已完成",closed:"已关闭"};
  const rows=(entry.materials?.items??[]).map(item=>({
    id:item.itemKey,taskId:item.taskId,number:item.number,text:item.title,original:item.title,status:statuses[item.status]??"",
    category:classifyReportLine(item.title+" "+item.notes),project:item.projectName??"",date:item.occurredOn,dateLabel:"依据日期",
    source:item.sources?.some(source=>source.kind==="hearing")?"听记任务":"任务",dueDate:item.dueDate
  }));
  for(const review of entry.reviews) for(const [field,category] of [["wins",""],["issues","issues"],["next","next"]]) {
    for(const text of reportLines(review[field])) rows.push({id:JSON.stringify(["review",review.day,field,text]),text,original:text,
      category:category||classifyReportLine(text),date:review.day,source:"复盘"});
  }
  return rows;
}

const reportInRange = (day,start,end)=>Boolean(day&&day>=start&&day<=end);
const reportCategory = id=>reportDimensions.some(([key])=>key===id);
const reportCategoryLabel = (id,type)=>id==="next"&&type==="week"?"下周计划":reportDimensions.find(([key])=>key===id)?.[1];
const reportDayValid = day=>dateInBounds(day)&&day<="9999-12-24";
function reportPeriod(type,day) {
  const start=type==="week"?weekStart(day):day;
  const end=type==="week"?addDays(start,6):day;
  return {start,end,nextStart:addDays(end,1),nextEnd:addDays(end,type==="week"?7:1)};
}
function reportKey(type,day) {
  return type+"-"+reportPeriod(type,day).start;
}
function reportDraftFor(type,day,workspace=data) {
  if(sqliteReporting()) {
    const entry=sqliteReportEntry(type,day);
    return {type,day,phase:entry.phase??"write",text:entry.text,generatedBody:"",generatedAt:0,reviewed:"",
      edits:{},extras:[],reviewedExtras:[],bodyMaterials:null,previousBody:null};
  }
  const draft=workspace.reportDrafts?.[reportKey(type,day)];
  const storedText=typeof draft?.text==="string"?draft.text:"";
  const generatedBody=typeof draft?.generatedBody==="string"?draft.generatedBody:"";
  const generatedAt=Number.isFinite(draft?.generatedAt)?draft.generatedAt:0;
  const materialBody=value=>value?.replace(/^#\s*[日周]报[^\r\n]*[\r\n]+/,"").trim();
  const rawReport=!generatedBody&&[draft?.reviewed,draft?.autoBody].some(value=>
    typeof value==="string"&&materialBody(storedText)===materialBody(value));
  return {type,day,
    phase:draft?.phase==="review"?"review":"write",
    text:rawReport?"":storedText,generatedBody,generatedAt,
    reviewed:typeof draft?.reviewed==="string"?draft.reviewed:"",
    edits:draft?.edits&&typeof draft.edits==="object"?draft.edits:{},
    extras:Array.isArray(draft?.extras)?draft.extras:[],
    reviewedExtras:Array.isArray(draft?.reviewedExtras)?draft.reviewedExtras:[],
    bodyMaterials:Array.isArray(draft?.bodyMaterials)?draft.bodyMaterials:null,
    previousBody:draft?.previousBody&&typeof draft.previousBody.text==="string"&&typeof draft.previousBody.appliedText==="string"?draft.previousBody:null};
}
function restoreReportDraft(useCurrent=false) {
  const selection=sqliteReporting()?(reportState.type?{type:reportState.type,day:reportState.day}:null):data.reportSelection;
  const type=selection?.type==="week"?"week":"day";
  const day=!useCurrent&&reportDayValid(selection?.day)?selection.day:currentDay();
  if(useCurrent&&reportState.type&&reportKey(type,day)!==reportKey(reportState.type,reportState.day)) weeklyUpdateNotice="";
  Object.assign(reportState,reportDraftFor(type,day));
  reportReviewGroup="";
  reportReviewPage=0;
  reportAi.suggestion=null;
  reportAi.status="";
}
function storeReportDraft() {
  if(sqliteReporting()) {
    const entry=sqliteReportEntry();
    entry.phase=reportState.phase;
    if(!entry.loaded) return false;
    const changed=entry.text!==reportState.text;
    entry.text=reportState.text;
    if(changed&&!entry.conflict) {entry.error="";scheduleSqliteReport(entry);}
    return !entry.error;
  }
  const {type,day,phase,text,reviewed,edits,extras,reviewedExtras,generatedBody,generatedAt,bodyMaterials,previousBody}=reportState;
  data.reportSelection={type,day};
  const oldDrafts=data.reportDrafts;
  const key=reportKey(type,day);
  // Merge with old drafts so their original saved fields remain readable in backups.
  data.reportDrafts={...oldDrafts,[key]:{...oldDrafts?.[key],phase,text,reviewed,edits,extras,reviewedExtras,generatedBody,generatedAt,bodyMaterials,previousBody}};
  try {saveWorkspace();return true;}
  catch {data.reportDrafts=oldDrafts;toast("报告草稿写入失败，请检查本机存储空间");return false;}
}
function classifyReportLine(text) {
  return reportMatchOrder.map(i=>reportDimensions[i]).find(([,label,,rx])=>text.includes(label)||rx.test(text))?.[0]??"other";
}
function reportLines(value) {
  return value.split(/\r?\n/).map(line=>line.trim().replace(/^\s*(?:#{1,6}\s*|[-*•●]\s+|\d{1,2}[.、)）]\s*)/,"").trim()).filter(Boolean);
}
function isStarterReportTask(t) {
  if(typeof t.sample==="boolean") return t.sample;
  return !t.notes&&seedExamples.some(([title,list,,,tag])=>t.title===title&&t.list===list&&t.tags===tag);
}
const isHearingReportTask = task=>Boolean(task.hearingRecordId)||task.id.startsWith("hearing-");
const reportDayOf = time=>Number.isFinite(time)&&time>0?dateKey(new Date(time)):"";
function tasksForReport(workspace=data) {
  return workspace.tasks.filter(task=>{
    const state=listState(workspace.lists.find(list=>list.id===task.list));
    return !isPrivateWorkspaceTask(task,workspace)&&!isStarterReportTask(task)&&(state==="active"||state==="archived"&&task.done);
  });
}
function reportTaskStatus(task,day) {
  const current={stage:stage(task),completedDate:task.done?task.completedDate:""};
  if(!day) return current;
  const keys=Object.keys(stages);
  const lookup=label=>keys.find(key=>stages[key]===label);
  let earlierStage;
  for(const entry of task.activity??[]) {
    const match=entry.message.match(/(?:^|；)状态：([^；]+) → ([^；]+)(?:；|$)/);
    const when=reportDayOf(entry.when);
    const before=lookup(match?.[1]), after=lookup(match?.[2]);
    if(!when||!before||!after) continue;
    if(when<=day) {
      return {stage:after,completedDate:after==="done"?(current.completedDate&&current.completedDate<=day?current.completedDate:when):""};
    }
    earlierStage=before;
  }
  if(earlierStage) {
    return {stage:earlierStage,completedDate:earlierStage==="done"&&current.completedDate<=day?current.completedDate:""};
  }
  if(current.completedDate>day) return {stage:"todo",completedDate:""};
  return current;
}
function reportTaskRow(task,period,asOf,historicalDay,workspace) {
  const {start,end,nextStart,nextEnd}=period;
  const closedDay=reportDayOf(task.closedAt);
  if(closedDay&&closedDay<=asOf) {
    if(!task.closureResult||!reportInRange(closedDay,start,end)) return null;
    const project=workspace.projects?.find(item=>item.id===task.projectId)?.name??"";
    const classification=classifyReportLine([task.title,task.tags,project].join(" "));
    const category=classification==="other"?(reportFallback[task.list]??classification):classification;
    return {id:"task:"+task.id,taskId:task.id,text:task.title,progress:task.closureResult,
      source:"任务",status:"已关闭",category,project,projectId:task.projectId||"",nextCandidate:false,risk:"",dateLabel:"关闭于",date:closedDay};
  }
  const created=reportDayOf(task.created);
  const inPeriod=day=>reportInRange(day,start,end);
  const taskStatus=reportTaskStatus(task,historicalDay);
  const done=taskStatus.stage==="done";
  const completed=done&&inPeriod(taskStatus.completedDate);
  if(created>asOf&&!completed&&!inPeriod(task.date)&&!inPeriod(task.startDate)) return null;
  const active=(!task.imHistoricalRecord&&inPeriod(created))||inPeriod(task.date)||inPeriod(task.startDate)||task.activity?.some(entry=>
    !/^(?:AI )?自动归入项目：/.test(entry.message)&&
    !(task.imHistoricalRecord&&/^从.+补记 \d{4}-\d{2}-\d{2} 的已完成工作$/.test(entry.message))&&inPeriod(reportDayOf(entry.when)));
  const overdue=!done&&asOf>=start&&task.date&&task.date<asOf;
  const scheduled=!done&&reportInRange(task.date,nextStart,nextEnd);
  if(!completed&&!active&&!overdue&&!scheduled) return null;
  const project=workspace.projects?.find(item=>item.id===task.projectId)?.name??"";
  const hearing=isHearingReportTask(task);
  const createdStart=hearing&&typeof hearingTaskStart==="function"?hearingTaskStart(task.created):null;
  const displayStart=createdStart&&task.startDate===createdStart.startDate&&task.startTime===createdStart.startTime?"":task.startDate;
  const classification=classifyReportLine([task.title,task.tags,project].join(" "));
  const category=overdue?"issues":scheduled&&(!active||taskStatus.stage==="todo")?"next":classification==="other"?
    reportFallback[task.list]??classifyReportLine(workspace.lists.find(list=>list.id===task.list)?.name??""):classification;
  const progress=(completed&&task.completionResult)|| (task.activity??[]).find(entry=>inPeriod(reportDayOf(entry.when))&&(!historicalDay||reportDayOf(entry.when)<=historicalDay)&&entry.message.startsWith("微信进展："))?.message.slice(5);
  return {id:"task:"+task.id,taskId:task.id,text:task.title,progress,category,source:hearing?"听记待办":task.imSource==="dingtalk"?"钉钉待办":["wechat","weixin"].includes(task.imSource)?"微信待办":"任务",
    status:stages[taskStatus.stage],risk:overdue?"已逾期":"",project,projectId:task.projectId||"",nextCandidate:scheduled,dateLabel:taskStatus.completedDate?"完成于":task.date?"截止":"开始",
    date:taskStatus.completedDate||task.date||displayStart};
}
const reportIdentity = text=>text.normalize("NFKC").replace(/^\s*【跟进引导】\s*/,"").replace(/[\s\p{P}]+/gu,"").toLowerCase();
const validReportExtra = row=>row&&typeof row.id==="string"&&typeof row.text==="string"&&row.text.trim()&&reportCategory(row.category);

function reportRows(state=reportState,workspace=data) {
  if(sqliteReporting()) return sqliteReportRows(state);
  const period=reportPeriod(state.type,state.day);
  const {start,end}=period;
  const now=state.asOf??currentDay();
  const historicalDay=state.type==="day"&&end<now?end:"";
  const rows=tasksForReport(workspace).map(task=>reportTaskRow(task,period,end<now?end:now,historicalDay,workspace)).filter(Boolean);
  const known=new Set(rows.map(row=>reportIdentity(row.text)));
  const add=row=>{
    const key=reportIdentity(row.text);
    if(key&&!known.has(key)) {rows.push(row);known.add(key);}
  };
  for(const review of (workspace.reviews??[]).filter(row=>reportInRange(row.day,start,end)).sort((a,b)=>a.day.localeCompare(b.day))) {
    for(const [field,category] of [["wins",""],["issues","issues"],["next","next"]]) {
      for(const line of reportLines(review[field])) {
        add({id:JSON.stringify(["review",review.day,field,line]),text:line,category:category||classifyReportLine(line),
          source:"复盘",date:review.day});
      }
    }
  }
  if(state.type==="week") {
    const taskRows=new Map(rows.filter(row=>row.taskId).map(row=>[row.taskId,row.id]));
    for(let day=start;day<=end;day=addDays(day,1)) {
      const extras=workspace.reportDrafts?.["day-"+day]?.reviewedExtras;
      if(!Array.isArray(extras)) continue;
      for(const row of extras.filter(validReportExtra)) add({id:"daily:"+day+":"+row.id,text:row.text,category:row.category,
        source:"已校对日报补充",date:day,mergeInto:taskRows.get(row.attachedTaskId)});
    }
  }
  for(const row of state.extras.filter(validReportExtra)) rows.push({...row,source:"手工补充",manual:true});
  return rows.map(row=>{
    const edit=Object.hasOwn(state.edits,row.id)?state.edits[row.id]:null;
    return {...row,
      original:row.text,
      text:typeof edit?.text==="string"&&edit.text.trim()?edit.text:row.text,
      category:reportCategory(edit?.category)?edit.category:row.category,
      excluded:edit?.excluded===true,
      mergeInto:typeof edit?.mergeInto==="string"?edit.mergeInto:row.mergeInto??""};
  });
}
function groupReportRows(rows) {
  const byId=new Map(rows.map(row=>[row.id,row]));
  const children=new Map();
  const primary=[];
  const omitted=[];
  for(const row of rows) {
    if(row.excluded) {omitted.push(row);continue;}
    const target=byId.get(row.mergeInto);
    if(target&&target!==row&&!target.mergeInto) {
      if(target.excluded) omitted.push(row);
      else {
        if(!children.has(target.id)) children.set(target.id,[]);
        children.get(target.id).push(row);
      }
    } else primary.push(row);
  }
  return {included:primary.map(row=>({...row,merged:children.get(row.id)??[]})),omitted};
}
function reportMeta(row) {
  return [row.source,row.risk,row.status,row.project,row.date&&[row.dateLabel,row.date].filter(Boolean).join(" ")].filter(Boolean);
}
function reportEntryText(row) {
  const meta=reportMeta(row).slice(1);
  const value=(row.text.trim()+(row.progress?"｜进展："+row.progress:"")).replace(/\r?\n/g,"\n  ");
  return value+(meta.length?"（"+meta.join(" · ")+"）":"");
}
function reportProjectFollowUps(included) {
  const projects=new Map();
  const seen=new Set();
  for(const row of included.flatMap(row=>[row,...row.merged])) {
    if(!row.taskId||!row.projectId||!row.project||seen.has(row.taskId)||(!row.nextCandidate&&!row.risk)) continue;
    seen.add(row.taskId);
    const group=projects.get(row.projectId)??{name:row.project,next:[],risks:[]};
    if(row.nextCandidate) group.next.push(reportEntryText(row));
    if(row.risk) group.risks.push(reportEntryText(row));
    projects.set(row.projectId,group);
  }
  if(!projects.size) return "";
  return "## 项目下一步与风险\n"+[...projects.values()].map(({name,next,risks})=>
    "### "+name+"\n"+
      [...next.map(item=>"- 下一步："+item),...risks.map(item=>"- 风险："+item)].join("\n")
  ).join("\n\n");
}
function reportBody(state,included) {
  const {start,end}=reportPeriod(state.type,state.day);
  const range=start===end?start:start+" 至 "+end;
  const groups=reportDimensions.flatMap(([id])=>{
    const rows=included.filter(row=>row.category===id);
    if(!rows.length) return [];
    return ["## "+reportCategoryLabel(id,state.type)+"\n"+rows.map(row=>
      "- "+reportEntryText(row)+row.merged.map(child=>"\n  - "+reportEntryText(child)).join("")).join("\n")];
  });
  const followUp=state.type==="week"?reportProjectFollowUps(included):"";
  return groups.length?["# "+reportNames[state.type]+"｜"+range,...groups,...(followUp?[followUp]:[])].join("\n\n"):"";
}
function reviewReport(state=reportState,workspace=data) {
  const {included,omitted}=groupReportRows(reportRows(state,workspace));
  return {included,omitted,body:reportBody(state,included)};
}

function reportMaterialSnapshot(review) {
  return review.included.flatMap(parent=>[parent,...parent.merged].map(row=>({
    id:row.id,title:row.original??row.text,category:row.category,projectId:row.projectId??"",
    group:parent===row?"":parent.id,next:Boolean(row.nextCandidate),line:reportEntryText(row),
  })));
}
function reportMaterialChanges(previous,current) {
  if(previous===null) return null;
  const before=new Map(previous.filter(row=>row&&typeof row.id==="string"&&typeof row.line==="string").map(row=>[row.id,row]));
  const after=new Map(current.map(row=>[row.id,row]));
  return [...new Set([...after.keys(),...before.keys()])].flatMap(id=>{
    const old=before.get(id),next=after.get(id);
    return JSON.stringify(old)===JSON.stringify(next)?[]:[{id,old,next}];
  });
}
function reportBodyKey() {
  return reportKey(reportState.type,reportState.day);
}
function reportBodyNoticeText(review) {
  const id=reportBodyKey();
  if(reportBodyJob?.id===id) return "正在同步素材并更新正文…";
  if(reportBodyNotice?.id===id) return reportBodyNotice.text;
  if(!reportState.text.trim()) return "";
  const changes=reportMaterialChanges(reportState.bodyMaterials,reportMaterialSnapshot(review));
  if(changes===null) return "可按最新素材更新旧稿";
  return changes.length?"素材已变化 · 正文未更新":"";
}
function reportCanUndo() {
  return reportState.previousBody?.appliedText===reportState.text&&!reportBodyJob;
}
function undoReportBody() {
  if(!reportCanUndo()||localStorage.getItem(key)!==lastWorkspaceValue) return;
  const {text,generatedBody,generatedAt,bodyMaterials}=reportState.previousBody;
  const snapshot={...reportState};
  Object.assign(reportState,{text,generatedBody,generatedAt,bodyMaterials,previousBody:null});
  if(!storeReportDraft()) {Object.assign(reportState,snapshot);return;}
  reportBodyNotice={id:reportBodyKey(),text:"已恢复上一版正文"};
  renderPanel();
}

function dailyReportTaskRefs(included) {
  if(typeof intakeRules==="undefined"||!intakeRules.reportTaskRefs) return [];
  return intakeRules.reportTaskRefs(included.flatMap(row=>[row,...row.merged]).map(row=>({id:row.taskId,title:row.text})));
}
function wechatReportSnapshot(type,day,asOf=day,workspace=data) {
  const draft=reportDraftFor(type,day,workspace);
  const {start,end}=reportPeriod(type,day);
  const {body:source,included}=reviewReport({...draft,asOf},workspace);
  const projectNames=[...new Set(included.flatMap(row=>[row,...row.merged])
    .map(row=>row.project?.trim()).filter(name=>name&&name.length<=100&&!/[\r\n]/.test(name)))].slice(0,200);
  const saved=workspace.reportDrafts?.[type+"-"+start];
  const manual=draft.text.trim()&&draft.text!==draft.reviewed&&draft.text!==saved?.autoBody&&draft.text!==draft.generatedBody;
  const text=(manual?draft.text:source).trim();
  const tooLong=text.length>20000||Boolean(manual&&source.length>80000);
  return {end,text:tooLong?"":text,source:!tooLong&&manual?source:"",tooLong,taskIds:workspaceIntakeTaskIds(workspace),...(type==="day"?{taskRefs:dailyReportTaskRefs(included).slice(0,500)}:{}),...(projectNames.length?{projectNames}:{})};
}

function useGeneratedReportDraft(draft,bodyMaterials=null) {
  if(!draft?.body||!Number.isFinite(draft.generatedAt)) return false;
  Object.assign(reportState,{phase:"write",text:draft.body,generatedBody:draft.body,generatedAt:draft.generatedAt,bodyMaterials});
  reportAi.suggestion=null;
  reportAi.status="";
  const saved=storeReportDraft();
  renderPanel();
  return saved;
}
const reportPreviewPath=type=>"im/weixin/"+(type==="week"?"weekly":"daily")+"-preview";
async function loadGeneratedReportDraft() {
  const {type,day}=reportState;
  const {start,end}=reportPeriod(type,day);
  try {
    const {draft}=await collabApi(reportPreviewPath(type)+"?end="+encodeURIComponent(end),undefined,8000);
    if(view!=="reports"||reportState.type!==type||start!==reportPeriod(type,reportState.day).start||
      !draft?.body||draft.generatedAt<=reportState.generatedAt||localStorage.getItem(key)!==lastWorkspaceValue) return;
    if(reportState.text!==reportState.generatedBody&&reportState.text.trim()) return;
    useGeneratedReportDraft(draft);
  } catch { /* Saved local text remains editable while the service is unavailable. */ }
}
async function openReportGeneration() {
  if(reportBodyJob||view!=="reports"||reportState.phase!=="write") return;
  if(localStorage.getItem(key)!==lastWorkspaceValue) return toast("其他标签页已更新工作区，请刷新后重试");
  const {type,day,text:original}=reportState;
  const id=reportBodyKey();
  const job={id};
  const active=()=>view==="reports"&&reportBodyKey()===id&&reportState.phase==="write"&&reportBodyJob===job;
  reportBodyJob=job;
  reportBodyNotice=null;
  refreshReportWriting();
  try {
    const [settings]=await Promise.all([
      collabApi(reportPreviewPath(type),undefined,8000),
      syncReportHearingTasks(),
      isPersonalHearing()?importImInbox().catch(()=>{}):undefined
    ]);
    if(!active()) return;
    if(reportState.text!==original||localStorage.getItem(key)!==lastWorkspaceValue) throw Error("草稿已变化，本次未覆盖，请重新点击更新");
    const asOf=wechatDay.format(Date.now());
    const review=reviewReport({...reportDraftFor(type,day),asOf});
    const materials=reportMaterialSnapshot(review);
    if(original.trim()&&reportMaterialChanges(reportState.bodyMaterials,materials)?.length===0) {
      reportBodyNotice={id,text:"素材没有变化，正文保持原样"};
      return;
    }
    // The old narrative is backed up locally, not reintroduced as stale model evidence.
    // Reviewed work materials already include hand-entered supplements.
    const report={...wechatReportSnapshot(type,day,asOf),text:review.body.trim(),source:""};
    report.tooLong=report.text.length>20000;
    if(!report.text||report.tooLong) throw Error("本期素材为空或过长，原稿未改");
    if(!settings.model) throw Error("请先在「AI 模型设置」中配置报告写作模型，原稿未改");
    // Preview only: no send or server draft overwrite if the workspace changes mid-request.
    const result=await collabApi(reportPreviewPath(type),{target:settings.model.target,report,saveDraft:false},95000);
    if(!active()) return;
    const text=result.text?.replace(/^【牛马罗盘｜[日周]报发送测试】\r?\n/,"").trim();
    if(!text) throw Error("未生成有效正文，原稿未改");
    if(reportState.text!==original||localStorage.getItem(key)!==lastWorkspaceValue||
      reportMaterialChanges(materials,reportMaterialSnapshot(reviewReport({...reportDraftFor(type,day),asOf}))).length)
      throw Error("正文或素材刚刚变化，本次未覆盖，请重新点击更新");
    const before={...reportState};
    const previousBody=original.trim()?{text:original,appliedText:text,generatedBody:before.generatedBody,
      generatedAt:before.generatedAt,bodyMaterials:before.bodyMaterials}:null;
    Object.assign(reportState,{text,generatedBody:text,generatedAt:Date.now(),bodyMaterials:materials,previousBody});
    if(!storeReportDraft()) {
      Object.assign(reportState,before);
      throw Error("更新未保存，原稿未改");
    }
    reportAi.suggestion=null;
    reportAi.status="";
    reportBodyNotice={id,text:"正文已按最新素材更新"};
    renderPanel();
  } catch(error) {
    if(active()) reportBodyNotice={id,text:error.message||"正文更新失败，原稿未改"};
  } finally {
    if(reportBodyJob===job) reportBodyJob=null;
    if(view==="reports") refreshReportWriting();
  }
}

function weeklyUpdateButton() {
  return '<button type="button" class="secondary" id="weekly-update"'+(weeklyUpdating?" disabled":"")+'>'+
    icon("calendar")+(weeklyUpdating?"正在更新…":"更新素材")+'</button>';
}

const {findProjectMatches,matchTaskProject}=intakeRules;
const projectAssignmentIndex=(projects=data.projects??[])=>intakeRules.projectAssignmentIndex(projects);
function unassignedWorkTasks() {
  return activeTasks().filter(task=>!task.projectId&&!isPrivateWorkspaceTask(task)&&!isStarterReportTask(task));
}
function projectAssignmentButton() {
  if(projectAiBusy||!(data.projects??[]).some(p=>["planned","active"].includes(projectStatus(p)))||!unassignedWorkTasks().length) return "";
  return '<button type="button" class="secondary" id="project-match-unassigned">'+icon("layers")+'归类未分配任务</button>';
}
function applyProjectAssignments(matches,originals,label,projects=data.projects??[]) {
  const updated=new Map();
  const next=data.tasks.map(task=>{
    const project=matches.get(task.id);
    if(!project||!projects.includes(project)||
      originals.get(task.id)!==task||task.projectId||
      isPrivateWorkspaceTask(task)||listState(listFor(task.list))!=="active") return task;
    const value={...task,projectId:project.id};
    planner.record(value,label+project.name);
    updated.set(task.id,value);
    return value;
  });
  return {next,updated};
}
function assignTasksForSavedProject(project,projects) {
  const index=projectAssignmentIndex(projects);
  const tasks=unassignedWorkTasks();
  const matches=new Map(tasks.filter(task=>matchTaskProject(task,index)===project).map(task=>[task.id,project]));
  return applyProjectAssignments(matches,new Map(tasks.map(task=>[task.id,task])),"自动归入项目：",projects);
}
function saveProjectAssignments(matches,tasks,{ai=false}={}) {
  const originals=new Map(tasks.map(task=>[task.id,task]));
  const {next,updated}=applyProjectAssignments(matches,originals,ai?"AI 自动归入项目：":"自动归入项目：");
  projectAiNotice="已归入项目 "+updated.size+" 项 · "+(tasks.length-updated.size)+" 项保留未分配";
  if(!updated.size) return toast(projectAiNotice);
  if(!commitOrganizer({...data,tasks:next})) {
    projectAiNotice="归类结果未保存，请刷新后重试。";
    return;
  }
  toast(projectAiNotice,()=>{
    const undone=data.tasks.map(task=>updated.get(task.id)===task?originals.get(task.id):task);
    if(commitOrganizer({...data,tasks:undone},"已撤销本次未修改的项目归类")) projectAiNotice="";
    if(view==="board"||view==="projects") renderPanel();
  });
}
function matchUnassignedTasks() {
  if(projectAiBusy) return;
  const index=projectAssignmentIndex();
  const tasks=unassignedWorkTasks();
  const matches=new Map(tasks.map(task=>[task.id,matchTaskProject(task,index)]));
  saveProjectAssignments(matches,tasks);
  renderPanel();
  if(view==="board") ($("project-ai-classify")??$("board-project"))?.focus({preventScroll:true});
}
function projectAiStatus() {
  if(!projectAiNotice) return "";
  return '<div class="tool-controls project-ai-status"><span role="status">'+esc(projectAiNotice)+'</span>'+
    (!projectAiBusy&&unassignedWorkTasks().length?'<button type="button" class="secondary" id="project-ai-classify" title="使用已配置模型分析其余任务及关联纪要">'+
      icon("spark")+'用 AI 分析其余任务</button>':"")+'</div>';
}
async function classifyUnassignedTasks() {
  if(projectAiBusy) return;
  const projects=projectAssignmentIndex().map(row=>row.project);
  const tasks=unassignedWorkTasks();
  if(!projects.length) return toast("请先创建待启动或进行中的项目");
  if(!tasks.length) return toast("当前没有待归类的工作任务");
  if(projects.length>200) return toast("本次最多支持匹配 200 个项目");
  const index=new Map(projects.map(project=>[project.id,project]));
  projectAiBusy=true;
  projectAiNotice="正在分析 "+tasks.length+" 项未分配任务…";
  renderPanel();
  try {
    const matches=new Map();
    for(let offset=0;offset<tasks.length;offset+=15) {
      const batch=tasks.slice(offset,offset+15).map(({id,title,notes,tags})=>({id,title,notes,tags}));
      const {assignments}=await collabApi("projects/ai-classify",{projects,tasks:batch},95000);
      for(const {taskId,projectId} of assignments) matches.set(taskId,index.get(projectId));
    }
    saveProjectAssignments(matches,tasks,{ai:true});
  } catch(error) {
    projectAiNotice=([401,404].includes(error.status)&&isPersonalHearing())?
      "本机服务需要重启以加载 AI 项目归类。":(error.name==="TimeoutError"?"AI 归类超时，请重试。":error.message);
    toast(projectAiNotice);
  } finally {
    projectAiBusy=false;
    if(view==="projects"||view==="board") renderPanel();
  }
}

function saveReportDataUpdate(type,day) {
  const id=reportKey(type,day);
  const prior=data.reportDrafts;
  const previous=prior?.[id]??{};
  const draft=reportDraftFor(type,day);
  const review=reviewReport(draft);
  // Refresh only this report. User-authored text, review decisions and saved daily extras are untouched.
  const next={...previous,...draft,autoBody:review.body};
  const generated=false;
  data.reportDrafts={...prior,[id]:next};
  try {saveWorkspace();}
  catch(error) {data.reportDrafts=prior;throw error;}
  return {reportRows:review.included.length,generated};
}

async function updateReportData() {
  if(weeklyUpdating||view!=="reports") return;
  const {type,day}=reportState;
  const selected=reportKey(type,day);
  weeklyUpdating=true;
  weeklyUpdateNotice="";
  renderPanel();
  if(sqliteReporting()) {
    try { await loadSqliteReport({materialsOnly:true}); }
    finally {weeklyUpdating=false;if(view==="reports"){renderPanel();$("weekly-update")?.focus();}}
    return;
  }
  try {
    await syncReportHearingTasks();
    if(view!=="reports"||selected!==reportKey(reportState.type,reportState.day)) return;
    if(localStorage.getItem(key)!==lastWorkspaceValue) return toast("工作台数据刚刚更新，请刷新页面后重试");
    const result=saveReportDataUpdate(type,day);
    weeklyUpdateNotice="汇总已更新 · "+result.reportRows+" 条素材"+(reportState.text.trim()?" · 正文未改动":"")+(reportHearingSyncNotice?" · 听记未同步":"");
    restoreReportDraft();
  } catch {
    toast("更新未保存，请检查工作台存储后重试");
  } finally {
    weeklyUpdating=false;
    if(view==="reports") {renderPanel();$("weekly-update")?.focus();}
  }
}

function renderReportRow(row) {
  const title=row.text.replace(/^\s*【跟进引导】\s*/,"")||row.text;
  const source=[row.source,row.project].filter(Boolean).map(value=>'<span>'+esc(value)+'</span>').join("");
  const status=row.risk?"risk":({"已完成":"done","进行中":"doing","等反馈":"waiting"})[row.status]??"todo";
  return '<li class="report-entry"><div class="report-entry-content">'+
    (row.taskId?'<button type="button" class="report-entry-title report-task-link"'+attr("data-task",row.taskId)+
      attr("aria-label","查看任务 "+title)+attr("title",row.text)+'>'+esc(title)+'</button>':
      '<p class="report-entry-title"'+attr("title",row.text)+'>'+esc(title)+'</p>')+
    (source?'<div class="report-entry-meta">'+source+'</div>':"")+'</div>'+
    '<div class="report-entry-attributes">'+
    (row.status||row.risk?'<span class="report-status-pill"'+attr("data-tone",status)+'>'+
      esc([row.risk,row.status].filter(Boolean).join(" · "))+'</span>':'<span class="report-row-spacer"></span>')+
    (row.date?'<span class="report-entry-date">'+(row.dateLabel?'<span>'+esc(row.dateLabel)+'</span>':"")+reportDateText(row.date)+'</span>':"")+
    '</div><button type="button" class="report-edit-button"'+attr("data-report-edit",row.id)+
    attr("aria-label","校对 "+title)+'>'+icon("edit")+'校对</button>'+
    (row.merged?.length?'<details class="report-merged"><summary>合并条目 '+row.merged.length+'</summary><ul>'+
      row.merged.map(renderReportRow).join("")+'</ul></details>':"")+'</li>';
}
function reportReviewGroups({included,omitted}) {
  const groups=reportDimensions.map(([id,,glyph])=>({id,glyph,title:reportCategoryLabel(id,reportState.type),
    rows:included.filter(row=>row.category===id)})).filter(group=>group.rows.length);
  if(omitted.length) groups.push({id:"excluded",glyph:"inbox",title:"已排除",rows:omitted});
  return groups;
}
function renderReportGroup(group) {
  const pages=Math.ceil(group.rows.length/reportPageSize);
  reportReviewPage=Math.min(reportReviewPage,pages-1);
  const first=reportReviewPage*reportPageSize;
  const rows=group.rows.slice(first,first+reportPageSize);
  const pageButton=(value,label,glyph)=>'<button class="secondary" type="button"'+attr("data-report-page",value)+
    (value<0||value>=pages?" disabled":"")+'>'+icon(glyph)+label+'</button>';
  return '<section class="report-category"'+attr("data-category",group.id)+' aria-labelledby="report-category-title">'+
    '<header class="report-category-head"><h3 id="report-category-title" tabindex="-1">'+icon(group.glyph)+
    group.title+'</h3><span>'+group.rows.length+' 项</span></header>'+
    '<ul>'+rows.map(renderReportRow).join("")+'</ul>'+
    (pages>1?'<footer class="report-pagination"><span>第 '+(first+1)+'–'+(first+rows.length)+' 项，共 '+group.rows.length+' 项</span>'+
      '<div class="report-actions">'+pageButton(reportReviewPage-1,"上一页","left")+pageButton(reportReviewPage+1,"下一页","right")+'</div></footer>':"")+
    '</section>';
}
function renderReportReview({included,omitted,body}) {
  const groups=reportReviewGroups({included,omitted});
  const current=groups.find(group=>group.id===reportReviewGroup)??groups.find(group=>group.id==="issues")??groups[0];
  if(reportReviewGroup!==current?.id) {
    reportReviewGroup=current?.id??"";
    reportReviewPage=0;
  }
  const tasks=included.flatMap(row=>[row,...row.merged]).filter(row=>row.taskId);
  const done=tasks.filter(row=>row.status==="已完成").length;
  const summary='<div class="report-review-summary"><span>'+icon("layers")+'<strong>'+included.length+'</strong> 项纳入报告</span>'+
    (tasks.length?'<span class="report-overview-done">'+icon("checkcircle")+'<strong>'+done+'</strong> 已完成</span><span><strong>'+
      (tasks.length-done)+'</strong> 未完成</span>':"")+
    (omitted.length?'<span><strong>'+omitted.length+'</strong> 已排除</span>':"")+'</div>';
  return '<section class="report-review" aria-label="分类校对">'+
    '<header class="report-section-head"><div><h2 class="visual-section-title">'+visualMark("layers","report")+'分类汇总</h2>'+summary+'</div>'+
    '<div class="report-actions"><button type="button" class="secondary" id="report-add">'+icon("plus")+'添加补充</button>'+
    weeklyUpdateButton()+(reportState.type==="day"&&reportState.extras.length?
      '<button type="button" class="secondary" id="report-confirm">保存补充到周报</button>':"")+'</div></header>'+
    (current?'<div class="report-review-layout'+(groups.length===1?' report-review-single':"")+'">'+
      (groups.length>1?'<div class="report-index" role="group" aria-label="报告分类">'+groups.map(group=>
        '<button type="button"'+attr("id","report-category-"+group.id)+attr("data-report-group",group.id)+
        attr("aria-pressed",String(group.id===current.id))+'>'+icon(group.glyph)+
        '<span>'+group.title+'</span><strong>'+group.rows.length+'</strong></button>').join("")+'</div>':"")+
      renderReportGroup(current)+'</div>':'<p class="report-empty">本期暂无可汇总的工作记录。</p>')+'</section>';
}
function reportWritingToolbar(writing) {
  const hasText=Boolean(reportState.text.trim());
  return '<div class="weekly-toolbar"><nav class="report-workflow" aria-label="报告视图">'+
    '<button type="button" id="report-write-step" aria-current="'+(writing?"step":"false")+'">'+icon("edit")+'正文</button>'+
    '<button type="button" id="report-review-step" aria-current="'+(!writing?"step":"false")+'">'+icon("layers")+'工作素材</button></nav>'+
    (writing?'<div class="report-actions weekly-actions" aria-label="报告操作">'+
      '<button type="button" class="primary" id="report-week-generate"'+(reportBodyJob?" disabled":"")+'>'+
      icon("spark")+'<span>'+(reportBodyJob?.id===reportBodyKey()?"正在更新…":hasText?"更新正文":"生成"+reportNames[reportState.type])+'</span></button>'+
      '<button class="secondary" type="button" id="report-week-send"'+(hasText?"":" hidden")+'>'+icon("chat")+'发到微信</button>'+
      '<button class="primary" type="button" id="copy-report"'+(hasText?"":" hidden")+'>'+icon("copy")+'复制正文</button></div>':"")+'</div>';
}
function renderReportWriting(review) {
  const label=reportNames[reportState.type];
  return '<section class="report-writing weekly-editor" aria-label="'+label+'正文"><div class="report-body-update">'+
    '<span id="report-body-notice" role="status">'+esc(reportBodyNoticeText(review))+'</span>'+
    '<button type="button" class="secondary" id="report-body-undo"'+(reportCanUndo()?"":" hidden")+'>撤回上次更新</button></div>'+
    '<textarea id="report-text" aria-label="报告正文"'+
    attr("placeholder","点击「生成"+label+"」，按模板整理"+(reportState.type==="day"?"当日":"本周")+"工作。生成后可直接修改。")+
    ' rows="14">'+esc(reportState.text)+'</textarea>'+
    '<footer class="weekly-editor-foot"><span id="weekly-save-status" role="status">'+(reportState.text.trim()?"已自动保存":"待生成")+
    '</span></footer></section>';
}
const reportDateText=date=>'<time datetime="'+esc(date)+'">'+esc(date.replaceAll("-","/"))+'</time>';
function reportItemModel(row) {
  return {id:row.id,title:sqliteReporting()?row.text:row.text.replace(/^\s*【跟进引导】\s*/,"")||row.text,original:row.text,taskId:row.taskId,number:row.number,dueDate:row.dueDate,
    source:[row.source,row.project].filter(Boolean),tone:row.risk?"risk":({"已完成":"done","进行中":"doing","等反馈":"waiting"})[row.status]??"todo",
    status:[row.risk,row.status].filter(Boolean).join(" · "),date:row.date,dateLabel:row.dateLabel,merged:(row.merged??[]).map(reportItemModel)};
}
function reportWorkspaceModel() {
  const {type,day}=reportState, {start,end}=reportPeriod(type,day);
  const review=reviewReport(), {included,omitted}=review, groups=reportReviewGroups(review);
  const shared=globalThis.NiumaBoardUI?.materialPage?.(groups,reportReviewGroup,reportReviewPage,reportPageSize,"issues");
  const current=shared?shared.current:groups.find(group=>group.id===reportReviewGroup)??groups.find(group=>group.id==="issues")??groups[0];
  if(reportReviewGroup!==current?.id) {reportReviewGroup=current?.id??"";reportReviewPage=0;}
  const categories=groups.map(({id,glyph,title,rows})=>({id,glyph,title,count:rows.length}));
  const pages=shared?.pages??(current?Math.ceil(current.rows.length/reportPageSize):0);
  if(current) reportReviewPage=shared?.page??Math.max(0,Math.min(reportReviewPage,pages-1));
  const first=shared?.first??reportReviewPage*reportPageSize;
  const group=current?{id:current.id,glyph:current.glyph,title:current.title,count:current.rows.length,pages,page:reportReviewPage,first,
    rows:(shared?.rows??current.rows.slice(first,first+reportPageSize)).map(reportItemModel)}:null;
  const tasks=included.flatMap(row=>[row,...row.merged]).filter(row=>row.taskId);
  const hasText=Boolean(reportState.text.trim());
  const entry=sqliteReporting()?sqliteReportEntry(type,day):null;
  return {kind:type,day,start,end,min:calendarMin,isCurrent:reportKey(type,day)===reportKey(type,currentDay()),
    hearingNotice:reportHearingSyncNotice,updateNotice:weeklyUpdateNotice,writing:reportState.phase==="write",text:reportState.text,
    bodyNotice:entry?entry.bodyNotice:reportBodyNoticeText(review),hasText,generating:entry?entry.updatingBody:Boolean(reportBodyJob),
    generationLabel:entry?(entry.updatingBody?"正在更新…":"更新正文"):reportBodyJob?.id===reportBodyKey()?"正在更新…":hasText?"更新正文":"生成"+reportNames[type],
    localDesktop:Boolean(entry)&&typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch(),sqlite:Boolean(entry),bodyReadOnly:entry?!entry.loaded||entry.updatingBody:false,saveStatus:entry?sqliteReportStatus(entry):"",saveDisabled:entry?entry.saving||entry.conflict||entry.text===entry.stored:false,bodyUpdateDisabled:entry?!entry.loaded||entry.updatingBody||entry.conflict:false,
    candidate:candidateModel(entry),
    integrationNote:entry?(entry.error||"素材自动汇总；AI 生成与微信发送待正式联调。"):"",
    canUndo:entry?allowSqliteUndo(entry):reportCanUndo(),updating:weeklyUpdating,canSaveSupplement:type==="day"&&Boolean(reportState.extras.length),
    included:included.length,tasks:tasks.length,done:tasks.filter(row=>row.status==="已完成").length,excluded:omitted.length,categories,group};
}
function reportsPanel() {
  if(supportsReporting("renderReports")) return '<div data-vue-reporting="reports" style="display:contents"></div>';
  const {type,day}=reportState;
  const {start,end}=reportPeriod(type,day);
  const review=reviewReport();
  const writing=reportState.phase==="write";
  const isCurrent=reportKey(type,day)===reportKey(type,currentDay());
  return '<div class="reports-workspace">'+pageHeading("日报 / 周报")+' <div class="report-period-bar">'+
    '<div class="report-period-fields">'+
    '<div class="control-segment report-type-switch" role="group" aria-label="报告类型">'+Object.entries(reportNames).map(([id,label])=>
      '<button type="button"'+attr("id","report-type-"+id)+attr("data-report-type",id)+
      attr("aria-pressed",String(id===type))+'>'+label+'</button>').join("")+'</div>'+
    '<div class="report-period-field">'+
    '<input type="date" id="report-day" aria-label="报告日期" required'+
    attr("value",day)+attr("min",calendarMin)+attr("max","9999-12-24")+
    (type==="week"?attr("data-range-start",start)+attr("data-range-end",end)+' data-today-label="本周"':"")+'>'+
    (!isCurrent?'<button type="button" class="secondary" id="report-period-current">回到'+(type==="week"?"本周":"今天")+'</button>':"")+'</div>'+
    (type==="week"?'<p class="report-period-range" aria-label="统计周期"><strong>'+reportDateText(start)+' 至 '+reportDateText(end)+'</strong></p>':"")+'</div>'+
    '<small id="report-hearing-summary" role="status">'+esc(reportHearingSyncNotice)+'</small>'+
    (weeklyUpdateNotice?
      '<p class="weekly-update-note" role="status">'+esc(weeklyUpdateNotice)+'</p>':"")+'</div>'+
    reportWritingToolbar(writing)+(writing?renderReportWriting(review):renderReportReview(review))+'</div>';
}

function refreshReportAfterHearingImport() {
  if(view!=="reports") return;
  $("report-hearing-summary").textContent=reportHearingSyncNotice;
  if(reportState.phase==="review") renderPanel();
  else refreshReportWriting();
}
function syncReportHearingTasks() {
  if(typeof importHearingInbox!=="function"||!isPersonalHearing()&&!collaboration.overview?.features?.hearing) return;
  reportHearingSync??=importHearingInbox(undefined,4000).then(()=>{
    if(reportHearingSyncNotice) {
      reportHearingSyncNotice="";
      refreshReportAfterHearingImport();
    }
  }).catch(()=>{
    reportHearingSyncNotice="听记暂未同步，正在使用已保存的任务。";
    if(view==="reports") $("report-hearing-summary").textContent=reportHearingSyncNotice;
  }).finally(()=>{reportHearingSync=null;});
  return reportHearingSync;
}
function openReportWorkspace() {
  if(sqliteReporting()) return void loadSqliteReport();
  if(!weeklyUpdating) void syncReportHearingTasks();
  if(reportState.phase==="write") void loadGeneratedReportDraft();
}
function setReportPhase(phase) {
  reportState.phase=phase;
  storeReportDraft();
  renderPanel();
  $(phase==="write"?"report-text":"report-review-step")?.focus();
  if(phase==="write"&&!sqliteReporting()) void loadGeneratedReportDraft();
}
function confirmReport(review,keepText=false) {
  reportState.reviewed=review.body;
  reportState.reviewedExtras=review.included.flatMap(row=>
    [row,...row.merged].filter(item=>item.manual).map(item=>({id:item.id,text:item.text,category:row.category,attachedTaskId:row.taskId})));
  if(!keepText&&reportState.type!=="week") {
    reportState.text=review.body;
    reportState.bodyMaterials=reportMaterialSnapshot(review);
  }
  reportAi.status="";
  reportAi.suggestion=null;
  setReportPhase("write");
}
function showEditedReportRow(id) {
  for(const group of reportReviewGroups(reviewReport())) {
    const index=group.rows.findIndex(row=>row.id===id||row.merged?.some(child=>child.id===id));
    if(index<0) continue;
    reportReviewGroup=group.id;
    reportReviewPage=Math.floor(index/reportPageSize);
    break;
  }
  renderPanel();
  const button=[...document.querySelectorAll("[data-report-edit]")].find(node=>node.dataset.reportEdit===id);
  const merged=button?.closest(".report-merged");
  if(merged) merged.open=true;
  (button??$("report-add")).focus();
}
function openReportEdit(id) {
  const rows=reportRows();
  const {included}=groupReportRows(rows);
  const row=rows.find(item=>item.id===id);
  if(id&&!row) return;
  const hasChildren=rows.some(item=>item.mergeInto===id);
  const targets=included.filter(item=>item.id!==id);
  const merge=targets.length&&!hasChildren;
  const renderer=supportsReporting("renderReportEntryEditor");
  modal(row?"校对报告条目":"添加补充",renderer?'<div id="vue-reporting-editor" style="display:contents"></div>':'<form class="collab-form" id="report-entry-form">'+
    (row&&row.original!==row.text?'<p class="tool-empty report-original">原始条目 '+esc(row.original)+'</p>':"")+
    field("报告中的措辞",'<textarea name="entryText" rows="4" required maxlength="4000">'+esc(row?.text??"")+'</textarea>',true)+
    field("分类",'<select name="category">'+options(reportDimensions.map(([key])=>[key,reportCategoryLabel(key,reportState.type)]),row?.category??"other")+'</select>',true)+
    (merge?field("合并到",'<select name="mergeInto">'+options([["","作为独立条目"],...targets.map(item=>[item.id,item.text.slice(0,60)])],row?.mergeInto??"")+'</select>',true):"")+
    (row?'<label class="toggle-field"><input type="checkbox" name="excluded"'+(row.excluded?" checked":"")+'>从本期报告排除</label>':"")+
    '<div class="modal-foot"><button type="button" class="secondary" id="report-entry-cancel">取消</button><button class="primary">'+(row?"保存校对":"保存补充")+'</button></div></form>');
  if(renderer) mountReportingEditor(renderer,"renderReportEntryEditor",{
    original:row&&row.original!==row.text?row.original:"",text:row?.text??"",editing:Boolean(row),excluded:Boolean(row?.excluded),
    category:row?.category??"other",categories:reportDimensions.map(([key])=>({value:key,label:reportCategoryLabel(key,reportState.type)})),
    mergeInto:row?.mergeInto??"",targets:merge?targets.map(item=>({value:item.id,label:item.text.slice(0,60)})):[]
  });
  $("report-entry-cancel").onclick=()=>dialog.close();
  $("report-entry-form").onsubmit=event=>{
    event.preventDefault();
    const fields=event.currentTarget.elements;
    const text=fields.entryText.value.trim();
    if(!text) return reportInput(fields.entryText,"请输入条目内容");
    const category=fields.category.value;
    const entryId=id??"manual:"+uid();
    if(row) reportState.edits={...reportState.edits,[id]:{text,category,excluded:fields.excluded.checked,mergeInto:fields.mergeInto?.value??""}};
    else reportState.extras=[...reportState.extras,{id:entryId,text,category,mergeInto:fields.mergeInto?.value??""}];
    storeReportDraft();
    dialog.close();
    showEditedReportRow(entryId);
  };
}

function makeReportJob(action,editor,state) {
  const snapshot=editor.value;
  const selected=snapshot.slice(editor.selectionStart,editor.selectionEnd);
  const range=selected.trim()?
    [editor.selectionStart+selected.length-selected.trimStart().length,editor.selectionStart+selected.trimEnd().length]:
    [0,snapshot.length];
  const {start,end}=reportPeriod(state.type,state.day);
  return {key:reportKey(state.type,state.day),snapshot,range,
    payload:{action,type:state.type,start,end,text:snapshot.slice(...range),source:action==="expand"?state.reviewed:""}};
}
function reviewIsCurrent(body) {
  return Boolean(reportState.reviewed&&reportState.reviewed===body);
}
function currentReportJob(job) {
  return job.key===reportKey(reportState.type,reportState.day)&&job.snapshot===reportState.text&&
    (job.payload.action!=="expand"||job.payload.source===reportState.reviewed);
}
function currentReportSuggestion() {
  const suggestion=reportAi.suggestion;
  return suggestion&&currentReportJob(suggestion.job)?suggestion:null;
}
function reportActionsEnabled() {
  return reportAi.availability==="ready"&&!reportAi.busy&&Boolean(reportState.text.trim());
}
const reportAiCanRecheck=()=>["unconfigured","restart","unavailable"].includes(reportAi.availability);
function reportAiStatusText() {
  return reportAi.status||({
    checking:"正在检查 AI 模型…",
    unconfigured:isPersonalHearing()?"请在左下角「个人设置 → AI 模型设置」中配置。":"请联系工作台管理员配置 AI 模型。",
    restart:"本机服务还在运行旧版。请重启听记工作台以启用 AI 写作。",
    owner:"连接工作台后可使用 AI 写作。",
    unavailable:"暂时无法检测 AI 模型。"
  })[reportAi.availability]||"";
}
function reportAiAccessError(error) {
  if([401,404].includes(error.status)&&isPersonalHearing()) return "restart";
  if(error.status===401) return "owner";
  if(error.status===503) return "unconfigured";
  return "unavailable";
}
function checkReportAi() {
  if(reportState.type==="week") return;
  if(reportAiStatusRequest) return reportAiStatusRequest;
  reportAi.availability="checking";
  reportAi.status="";
  refreshReportWriting();
  const type=reportState.type;
  reportAiStatusRequest=collabApi("reports/ai/status?type="+(type==="week"?"week":"day"),undefined,5000).then(({configured})=>{
    reportAi.availability=configured===true?"ready":configured===false?"unconfigured":"unavailable";
  }).catch(error=>{
    reportAi.availability=reportAiAccessError(error);
  }).finally(()=>{
    reportAiStatusRequest=null;
    if(reportState.type!==type) {void checkReportAi();return;}
    refreshReportWriting();
  });
  return reportAiStatusRequest;
}
function refreshReportWriting(saved=true) {
  if(view!=="reports"||(!sqliteReporting()&&reportState.phase!=="write")) return;
  if(sqliteReporting()) {
    const entry=sqliteReportEntry(), status=$("weekly-save-status");
    if(status) status.textContent=sqliteReportStatus(entry);
    const copy=$("copy-report");
    if(copy) {copy.hidden=false;copy.disabled=!reportState.text.trim();}
    const assist=$("report-assist");if(assist)assist.disabled=!entry.loaded||entry.updatingBody||entry.conflict||!entry.text.trim();
    const save=$("report-save-draft");if(save)save.disabled=!entry.loaded||entry.saving||entry.updatingBody||entry.conflict||entry.text===entry.stored;
    const editor=$("report-text");if(editor)editor.readOnly=!entry.loaded||entry.updatingBody;
    const update=$("report-week-generate");if(update){
      update.disabled=!entry.loaded||entry.updatingBody||entry.conflict;
      update.querySelector("span").textContent=entry.updatingBody?"正在更新…":"更新正文";
    }
    const undo=$("report-body-undo");if(undo)undo.hidden=!allowSqliteUndo(entry);
    const adopt=$("report-candidate-adopt");if(adopt)adopt.disabled=!candidateCanAdopt(entry);
    const guard=$("report-candidate-guard");if(guard)guard.textContent=candidateModel(entry)?.guard??"";
    return;
  }
  const hasText=Boolean(reportState.text.trim());
  const generate=$("report-week-generate"),status=$("weekly-save-status");
  if(!generate||!status) return;
  for(const id of ["report-week-send","copy-report"]) $(id).hidden=!hasText;
  generate.disabled=Boolean(reportBodyJob);
  generate.querySelector("span").textContent=reportBodyJob?.id===reportBodyKey()?"正在更新…":hasText?"更新正文":"生成"+reportNames[reportState.type];
  status.textContent=saved?(hasText?"已自动保存":"待生成"):"本机保存失败";
  const notice=$("report-body-notice"), text=reportBodyNoticeText(reviewReport());
  if(supportsReporting("renderReports")) notice.textContent=text;
  else notice.innerHTML=esc(text);
  $("report-body-undo").hidden=!reportCanUndo();
}
function previewReportSuggestion() {
  const result=currentReportSuggestion();
  if(!result) return;
  const {job,text}=result;
  const hasSelection=job.range[0]>0||job.range[1]<job.snapshot.length;
  const renderer=supportsReporting("renderReportDialog");
  modal("AI "+reportActions[job.payload.action]+"对比",renderer?'<div id="vue-reporting-editor" style="display:contents"></div>':'<form id="report-ai-preview" class="collab-form">'+
    '<div class="report-ai-compare">'+field("原文",'<textarea rows="10" readonly>'+esc(job.payload.text)+'</textarea>')+
    field("AI 建议（可编辑）",'<textarea id="report-ai-output" rows="10" required>'+esc(text)+'</textarea>')+'</div>'+
    '<p class="tool-empty" id="report-ai-apply-status" role="status"></p>'+
    '<div class="modal-foot"><button class="secondary" type="button" id="report-ai-cancel">关闭对比</button>'+
    '<button class="primary">'+(hasSelection?"应用并替换选中段落":"应用并更新正文")+'</button></div></form>');
  if(renderer) mountReportingEditor(renderer,"renderReportDialog",{kind:"suggestion",original:job.payload.text,suggested:text,selection:hasSelection});
  $("report-ai-cancel").onclick=()=>dialog.close();
  $("report-ai-preview").onsubmit=event=>{
    event.preventDefault();
    if(!currentReportJob(job)) {
      $("report-ai-apply-status").textContent="报告或校对素材已变化，请重新生成建议。";
      return;
    }
    const output=$("report-ai-output").value.trim();
    if(!output) {
      $("report-ai-apply-status").textContent="请输入要应用的正文。";
      return;
    }
    const [start,end]=job.range;
    reportState.text=job.snapshot.slice(0,start)+output+job.snapshot.slice(end);
    reportAi.suggestion=null;
    reportAi.status="已应用 AI "+reportActions[job.payload.action]+(hasSelection?" · 已替换选中段落":" · 已更新正文");
    storeReportDraft();
    dialog.close();
    if(view==="reports") {
      renderPanel();
      const editor=$("report-text");
      editor?.focus();
      if(hasSelection) editor?.setSelectionRange?.(start,start+output.length);
    }
  };
}
function connectReportOwner() {
  modal("连接工作台",'<form class="collab-form" id="report-ai-login">'+
    field("所有者口令",'<input name="key" type="password" required autocomplete="current-password">',true)+
    '<p class="tool-empty" id="report-ai-login-status" role="status"></p>'+
    '<button class="primary">连接工作台</button></form>');
  $("report-ai-login").onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget,button=event.submitter;
    button.disabled=true;
    try {
      await collabApi("owner/login",{key:form.elements.key.value});
      if(!form.isConnected||!dialog.open) return;
      dialog.close();
      await checkReportAi();
    } catch(error) {
      if(form.isConnected) $("report-ai-login-status").textContent=error.message;
    } finally {button.disabled=false;}
  };
}
const reportModelFields=[
  ["im","消息转任务 · AI 补判"],["project","项目归类"],["daily","日报写作"],["weekly","周报写作"],["hearing","听记提炼（手动触发）"]
];
const modelSettingsPath="reports/ai/settings?schema=2";
const modelFormats={openai:"OpenAI 兼容",anthropic:"Anthropic 原生"};
const anthropicDefaultUrl="https://api.anthropic.com/v1";
const modelRouteValue=route=>route?JSON.stringify([route.providerId,route.model]):"";
function reportModelRoutingHtml(draft) {
  const group=draft.providers.filter(p=>p.models.length);
  const select=(label,id,route,empty,note)=>{
    const value=modelRouteValue(route);
    const exists=group.some(p=>p.id===route?.providerId&&p.models.includes(route.model));
    const invalid=value&&!exists?options([[value,"原模型不可用，请重新选择"]],value):"";
    const catalog=group.map(p=>'<optgroup label="'+esc(p.name||"未命名接口")+'">'+options(p.models.map(model=>[
      modelRouteValue({providerId:p.id,model}),model
    ]),value)+'</optgroup>').join("");
    return '<div class="model-route-row"><div class="model-route-copy"><strong>'+esc(label)+'</strong><small>'+esc(note)+'</small></div>'+
      '<select data-model-route="'+id+'" aria-label="'+esc(label)+'">'+options([["",empty]],value)+invalid+catalog+'</select></div>';
  };
  const inherited=group.find(p=>p.id===draft.defaultRoute?.providerId&&p.models.includes(draft.defaultRoute.model));
  const defaultName=inherited?inherited.name+" · "+draft.defaultRoute.model:"未设置默认模型";
  const status=(route)=>group.find(p=>p.id===route?.providerId&&p.models.includes(route.model));
  return '<section class="model-settings-card model-default-card"><h4>默认模型</h4>'+
    select("系统默认","default",draft.defaultRoute,"不使用默认模型",defaultName)+'</section>'+
    '<section class="model-settings-card"><h4>按功能分配</h4>'+
    '<div class="model-routing-grid">'+reportModelFields.map(([id,label])=>{
      const route=draft.routes[id],p=status(route);
      const note=p?p.name+" · "+route.model:route?"请重新选择模型":id==="hearing"?"在本机提炼，不调用接口":
        inherited?"继承 "+defaultName:"未启用";
      return select(label,id,route,id==="hearing"?"仅本机提炼":"沿用默认",note);
    }).join("")+'</div><p class="report-model-note">专用接口不可用时，不会切换到其他接口。</p></section>';
}
async function openReportModelSettings(backToSettings) {
  const renderer=globalThis.NiumaBoardUI;
  const vue=typeof renderer?.mountReportModelSettings==="function"&&typeof renderer?.unmountPersonalSettings==="function";
  const show=body=>{
    if(vue) settingsSubpageView("AI 模型设置",renderer,renderer.mountReportModelSettings,body);
    else settingsSubpage("AI 模型设置",body);
    $("report-model-back").onclick=backToSettings;
  };
  const back='<button type="button" class="secondary" id="report-model-back">返回个人设置</button>';
  if(!isPersonalHearing()) return show(vue?{state:"unavailable"}:'<p>当前工作台的 AI 模型由管理员配置。</p><div class="modal-foot">'+back+'</div>');
  show(vue?{state:"loading"}:'<p id="report-model-loading" role="status">正在读取本机模型配置…</p><div class="modal-foot">'+back+'</div>');
  const loading=$("report-model-loading");
  let saved;
  try {
    saved=await collabApi(modelSettingsPath,undefined,5000);
    if(!Array.isArray(saved?.providers)) throw Error("请重启牛马罗盘服务，再打开新版模型设置。");
  } catch(error) {
    if(loading.isConnected) loading.textContent=error.message;
    return;
  }
  if(!loading.isConnected||!dialog.open) return;
  const draftFrom=value=>({providers:value.providers.map(p=>({...p,format:p.format??"openai",modelText:p.models.join("\n"),apiKey:""})),
    defaultRoute:value.defaultRoute,routes:{...value.routes}});
  let draft=draftFrom(saved);
  let viewTab="providers",selected=draft.providers[0]?.id??"",dirty=false,busy=false,removing=false,line="";
  let testModel="",tone="",saveMessage="";
  const verified=new Map();
  const readModels=text=>[...new Set(text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))];
  const valueOf=p=>{const {modelText,hasKey,...value}=p;return value;};
  const isLoopbackUrl=url=>{
    try {return ["127.0.0.1","localhost","[::1]"].includes(new URL(url.trim()).hostname);}
    catch {return false;}
  };
  const testOptionsFor=p=>options(p.models.map(m=>[m,m]),p.models.includes(testModel)?testModel:p.models[0]);
  const providerPanel=()=>{
    const current=draft.providers.find(p=>p.id===selected);
    const add='<button type="button" class="secondary" id="model-provider-add">'+icon("plus")+'新增接口</button>';
    if(!current) return '<section class="model-settings-card model-empty"><h4>还没有模型接口</h4>'+
      '<p class="report-model-note">添加公司网关、云端服务或本机模型，然后为需要的功能选模型。</p>'+add+'</section>';
    const cards=draft.providers.map(p=>{
      const isDefault=draft.defaultRoute?.providerId===p.id;
      const count=p.models.length;
      const meta=verified.has(p.id)?"测试通过":p.hasKey||p.noKey?count+" 个模型":"待配置";
      return '<button type="button" class="model-provider-pick"'+attr("data-model-provider",p.id)+
        ' aria-pressed="'+(p.id===selected)+'"><strong>'+esc(p.name||"未命名接口")+'</strong><small>'+esc(modelFormats[p.format]+" · "+meta)+
        (isDefault?' <span>默认</span>':'')+'</small></button>';
    }).join("");
    const testOptions=testOptionsFor(current);
    const old=saved.providers.find(p=>p.id===current.id);
    const canKeep=current.hasKey&&(old?.format??"openai")===current.format&&
      old?.baseUrl.replace(/\/+$/,"")===current.baseUrl.trim().replace(/\/+$/,"");
    return '<section class="model-provider-index"><div class="model-index-head"><h4>已添加接口 <small>'+draft.providers.length+'</small></h4>'+add+'</div>'+
      '<div class="model-provider-cards" aria-label="选择接口">'+cards+'</div></section>'+
      '<section class="model-settings-card"><h4>接口信息</h4><div class="fields model-provider-fields">'+
      field("接口名称",'<input id="model-provider-name" maxlength="60" placeholder="例如：本机模型"'+attr("value",current.name)+'>')+
      field("接口协议",'<select id="model-provider-format">'+options(Object.entries(modelFormats),current.format)+'</select>')+
      field("接口地址",'<input id="model-provider-url" type="url" maxlength="2048" autocomplete="off" spellcheck="false"'+
      attr("placeholder",current.format==="anthropic"?anthropicDefaultUrl:"https://服务商地址/v1")+attr("value",current.baseUrl)+'>',true)+
      field("API Key",'<input id="model-provider-key" type="password" autocomplete="off" maxlength="4096"'+attr("value",current.apiKey)+
      (current.noKey?' disabled placeholder="本机免密"':canKeep?' placeholder="已保存，留空沿用"':' placeholder="粘贴该地址的密钥"')+'>',true)+
      '<label class="toggle-field model-no-key" id="model-no-key-wrap"'+(isLoopbackUrl(current.baseUrl)||current.noKey?"":" hidden")+
      '><input type="checkbox" id="model-provider-nokey"'+(current.noKey?' checked':'')+'> 本机接口免填密钥</label>'+
      field("模型 ID（每行一个）",'<textarea id="model-provider-models" rows="3" maxlength="5000" placeholder="粘贴服务商给出的模型 ID，可一次粘贴多行" spellcheck="false">'+esc(current.modelText)+'</textarea>',true)+'</div>'+
      '<div class="model-card-controls model-card-actions">'+field("测试或设为默认",'<select id="model-test-target"'+(testOptions?"":" disabled")+'>'+testOptions+'</select>')+
      '<button class="secondary" type="button" id="model-test"'+(testOptions?"":" disabled")+'>测试连接</button>'+
      '<button class="secondary" type="button" id="model-make-default"'+(testOptions?"":" disabled")+'>设为默认</button></div>'+
      feedback()+'<p class="report-model-note">测试只发送固定短句，不发送业务内容。</p>'+
      '<div class="model-card-remove"><button class="text-button danger" type="button" id="model-provider-remove">'+(removing?"确认移除此接口":"移除接口")+'</button>'+
      (removing?'<button type="button" class="text-button" id="model-cancel-remove">取消</button>':'')+'</div></section>';
  };
  function modelView() {
    const group=draft.providers.filter(p=>p.models.length);
    const routeProvider=route=>group.find(p=>p.id===route?.providerId&&p.models.includes(route.model));
    const inherited=routeProvider(draft.defaultRoute);
    const defaultName=inherited?inherited.name+" · "+draft.defaultRoute.model:"未设置默认模型";
    const routeRow=(id,label,route,empty,note)=>({
      id,label,empty,note,value:modelRouteValue(route),invalid:Boolean(route&&!routeProvider(route))
    });
    const current=draft.providers.find(p=>p.id===selected);
    const old=current?saved.providers.find(p=>p.id===current.id):null;
    const canKeep=current?.hasKey&&(old?.format??"openai")===current.format&&
      old?.baseUrl.replace(/\/+$/,"")===current.baseUrl.trim().replace(/\/+$/,"");
    return {
      state:"loaded",editor:{
        view:viewTab,readError:Boolean(saved.readError),isolatedSettings:saved.isolatedSettings===true,removing,line,tone,dirty,saveMessage,
        providers:draft.providers.map(p=>({
          id:p.id,name:p.name||"未命名接口",selected:p.id===selected,default:draft.defaultRoute?.providerId===p.id,
          meta:modelFormats[p.format]+" · "+(verified.has(p.id)?"测试通过":p.hasKey||p.noKey?p.models.length+" 个模型":"待配置")
        })),
        current:current?{
          name:current.name,format:current.format,url:current.baseUrl,urlPlaceholder:current.format==="anthropic"?anthropicDefaultUrl:"https://服务商地址/v1",
          apiKey:current.apiKey,noKey:current.noKey,hideNoKey:!isLoopbackUrl(current.baseUrl)&&!current.noKey,
          keyPlaceholder:current.noKey?"本机免密":canKeep?"已保存，留空沿用":"粘贴该地址的密钥",
          modelText:current.modelText,testModels:current.models,testValue:current.models.includes(testModel)?testModel:current.models[0]??""
        }:null,
        formats:Object.entries(modelFormats),
        routes:[routeRow("default","系统默认",draft.defaultRoute,"不使用默认模型",defaultName),
          ...reportModelFields.map(([id,label])=>{
            const route=draft.routes[id],p=routeProvider(route);
            const note=p?p.name+" · "+route.model:route?"请重新选择模型":id==="hearing"?"在本机提炼，不调用接口":
              inherited?"继承 "+defaultName:"未启用";
            return routeRow(id,label,route,id==="hearing"?"仅本机提炼":"沿用默认",note);
          })],
        groups:group.map(p=>({id:p.id,label:p.name||"未命名接口",options:p.models.map(model=>({
          value:modelRouteValue({providerId:p.id,model}),label:model
        }))}))
      }
    };
  }
  const feedback=()=>'<p id="report-model-result" role="status"'+attr("data-tone",tone)+'>'+esc(line)+'</p>';
  function renderModel({focusTab=false}={}) {
    const host=activeSettingsSubview();
    const pane=host?$("personal-settings-body"):null;
    const top=focusTab?0:pane?.scrollTop??0;
    show(vue?modelView():'<div id="model-settings-editor">'+
      (saved.isolatedSettings?'<p class="report-model-note">独立工作区：可保存接口和手动测试。设置不会自动发送任务、听记或报告。</p>':'')+
      (saved.readError?'<p class="report-model-note">旧配置读取失败，未启用模型。恢复本机配置文件后可继续设置。</p>':'')+
      '<div class="model-settings-tabs" aria-label="模型设置分类">'+[["providers","接口管理"],["routing","功能分配"]]
        .map(([id,label])=>'<button type="button" class="secondary" data-model-tab="'+id+'" aria-pressed="'+(id===viewTab)+'">'+label+'</button>').join("")+'</div>'+
      (viewTab==="providers"?providerPanel()+(draft.providers.length?"":feedback()):reportModelRoutingHtml(draft)+feedback())+
      '<div class="model-footer-fallback">'+back+'<div id="model-footer-actions" class="model-footer-actions">'+
      '<small id="model-dirty" role="status">'+esc(saveMessage||(dirty?"有未保存的修改":""))+'</small>'+
      '<button type="button" class="primary" id="model-settings-save"'+(dirty?"":" hidden disabled")+'>保存设置</button></div></div></div>');
    const root=$("model-settings-editor");
    const actions=$("model-footer-actions"), save=$("model-settings-save");
    const close=$("personal-settings-cancel");
    if(host&&close) {
      close.before(actions);
      host.addEventListener("settings-subview-leave",()=>actions.remove(),{once:true});
    }
    if(pane) pane.scrollTop=top;
    if(focusTab) root.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    const status=$("report-model-result"), label=$("model-dirty");
    const say=(text,type="")=>{line=text;tone=type;status.textContent=text;status.dataset.tone=type;};
    const savedFeedback=text=>{saveMessage=text;label.textContent=text|| (dirty?"有未保存的修改":"");};
    const current=()=>draft.providers.find(p=>p.id===selected);
    const touch=()=>{
      dirty=true;say("");
      savedFeedback("");
      save.hidden=false;
      save.disabled=false;
    };
    const refreshTest=()=>{
      const p=current(),target=$("model-test-target");
      if(!p||!target) return;
      target.innerHTML=testOptionsFor(p);
      target.disabled=$("model-test").disabled=$("model-make-default").disabled=!p.models.length;
    };
    const inUse=id=>draft.defaultRoute?.providerId===id||Object.values(draft.routes).some(r=>r?.providerId===id);
    root.oninput=event=>{
      const node=event.target,p=current();
      if(!p||busy) return;
      if(node.id==="model-provider-name") p.name=node.value;
      else if(node.id==="model-provider-url") {
        p.baseUrl=node.value;
        const local=isLoopbackUrl(p.baseUrl), box=$("model-provider-nokey"),key=$("model-provider-key");
        $("model-no-key-wrap").hidden=!local;
        if(!local&&p.noKey) {p.noKey=false;box.checked=false;key.disabled=false;}
        const original=saved.providers.find(item=>item.id===p.id);
        key.placeholder=p.noKey?"本机免密":p.hasKey&&(original?.format??"openai")===p.format&&(original?.baseUrl??"").replace(/\/+$/,"")===p.baseUrl.trim().replace(/\/+$/,"")
          ?"已保存，留空沿用":"粘贴该地址的密钥";
      }
      else if(node.id==="model-provider-key") p.apiKey=node.value;
      else if(node.id==="model-provider-models") {p.modelText=node.value;p.models=readModels(node.value);refreshTest();}
      else return;
      verified.delete(p.id);touch();
    };
    root.onchange=event=>{
      const node=event.target,p=current();
      if(node.id==="model-provider-format"&&p) {
        p.format=node.value;p.apiKey="";
        if(p.format==="anthropic"&&!p.baseUrl.trim()) p.baseUrl=anthropicDefaultUrl;
        else if(p.format==="openai"&&p.baseUrl===anthropicDefaultUrl) p.baseUrl="";
        verified.delete(p.id);touch();renderModel();$("model-provider-format").focus({preventScroll:true});return;
      }
      if(node.id==="model-provider-nokey"&&p) {
        p.noKey=node.checked;
        if(p.noKey) p.apiKey="";
        const key=$("model-provider-key");key.disabled=p.noKey;key.value=p.apiKey;
        key.placeholder=p.noKey?"本机免密":p.hasKey?"已保存；原地址留空可沿用":"填写此接口对应的密钥";
        verified.delete(p.id);touch();
      }
      if(node.id==="model-test-target") testModel=node.value;
      if(node.dataset.modelRoute) {
        const [providerId,model]=node.value?JSON.parse(node.value):[];
        const route=providerId?{providerId,model}:null;
        if(node.dataset.modelRoute==="default") {draft.defaultRoute=route;touch();renderModel();return;}
        if(route) draft.routes[node.dataset.modelRoute]=route;
        else delete draft.routes[node.dataset.modelRoute];
        touch();renderModel();$("model-settings-editor").querySelector('[data-model-route="'+node.dataset.modelRoute+'"]')?.focus();
      }
    };
    root.onclick=async event=>{
      const button=event.target.closest("button");
      if(!button||busy) return;
      if(button.dataset.modelTab) {
        viewTab=button.dataset.modelTab;removing=false;line="";renderModel({focusTab:true});return;
      }
      if(button.dataset.modelProvider) {
        selected=button.dataset.modelProvider;removing=false;testModel="";line="";renderModel();
        $("model-settings-editor").querySelector('[data-model-provider][aria-pressed="true"]')?.focus();
        return;
      }
      if(button.id==="model-cancel-remove"){removing=false;renderModel();return;}
      if(button.id==="model-provider-add") {
        if(draft.providers.length>=12) return say("最多保留 12 个接口。");
        selected=uid();testModel="";removing=false;
        draft.providers.push({id:selected,name:"",format:"openai",baseUrl:"",models:[],modelText:"",apiKey:"",noKey:false,hasKey:false});
        touch();renderModel();$("model-provider-name").focus();return;
      }
      if(button.id==="model-provider-remove") {
        if(inUse(selected)) return say("此接口仍在使用。请先在「功能分配」改选默认或专用模型。");
        if(!removing) {removing=true;renderModel();return;}
        draft.providers=draft.providers.filter(p=>p.id!==selected);
        selected=draft.providers[0]?.id??"";testModel="";removing=false;touch();renderModel();return;
      }
      if(button.id==="model-make-default") {
        const p=current(),model=$("model-test-target").value;
        if(!p||!model) return;
        draft.defaultRoute={providerId:p.id,model};
        touch();line="已选为默认模型，保存后生效。";tone="ok";renderModel();return;
      }
      if(button.id==="model-test") {
        const model=$("model-test-target").value,p=current();
        if(!p||!model) return;
        if(!p.name.trim()||!p.baseUrl.trim()) return say("先填写接口名称和地址。","error");
        busy=true;
        const controls=[...root.querySelectorAll("button,input,select,textarea")].filter(n=>!n.disabled);
        controls.forEach(n=>{n.disabled=true;});
        say("正在测试连接…");
        let rerender=false;
        try {
          await collabApi("reports/ai/settings/test",{providerId:p.id,model,draft:valueOf(p)},16000);
          if(root.isConnected) {
            verified.set(p.id,model);line="连接成功："+p.name+" · "+model;tone="ok";rerender=true;
          }
        } catch(e) {if(root.isConnected) say(e.message,"error");}
        finally {busy=false;controls.forEach(n=>{n.disabled=false;});if(rerender)renderModel();}
        return;
      }
      if(button.id==="model-settings-save") {
        let invalid=draft.providers.find(p=>!p.name.trim()||!p.baseUrl.trim()||!p.models.length);
        if(invalid) {selected=invalid.id;viewTab="providers";line="请填写接口名称、地址和至少一个模型。";tone="error";saveMessage=line;renderModel({focusTab:true});$("model-provider-name").focus();return;}
        const hasRoute=r=>!r||draft.providers.some(p=>p.id===r.providerId&&p.models.includes(r.model));
        if(!hasRoute(draft.defaultRoute)||Object.values(draft.routes).some(r=>!hasRoute(r))) {
          viewTab="routing";line="有模型已移除，请先重新分配。";tone="error";saveMessage=line;renderModel({focusTab:true});return;
        }
        const payload={...draft,providers:draft.providers.map(valueOf)};
        busy=true;button.disabled=true;
        const controls=[...root.querySelectorAll("input,select,textarea")].filter(n=>!n.disabled);
        controls.forEach(n=>{n.disabled=true;});
        say("");savedFeedback("正在保存…");
        try {
          saved=await collabApi(modelSettingsPath,payload,7000);
          if(!Array.isArray(saved?.providers)) throw Error("请重启服务以使用新版模型设置。");
          await reportAiStatusRequest;
          void checkReportAi();
          if(root.isConnected) {
            draft=draftFrom(saved);dirty=false;line="";tone="";saveMessage="设置已保存";renderModel();
          }
        } catch(e) {if(root.isConnected){say(e.message,"error");savedFeedback(e.message);}}
        finally {busy=false;button.disabled=false;controls.forEach(n=>{n.disabled=false;});}
      }
    };
    if(!root.contains(save)) save.onclick=root.onclick;
  }
  renderModel();
}
async function requestReportAi(job) {
  if(reportAi.busy) return;
  reportAi.busy=true;
  reportAi.suggestion=null;
  const action=reportActions[job.payload.action];
  const pending="正在生成 AI "+action+"建议…";
  reportAi.status=pending;
  refreshReportWriting();
  const wasHere=()=>view==="reports"&&reportState.phase==="write"&&currentReportJob(job);
  try {
    const {text}=await collabApi("reports/ai",job.payload,95000);
    if(typeof text!=="string"||!text.trim()) throw Error("模型未返回可用正文");
    if(!currentReportJob(job)) return;
    if(text.trim().replaceAll("\r\n","\n")===job.payload.text.trim().replaceAll("\r\n","\n")) {
      reportAi.status="模型返回的"+action+"结果与原文相同。可选中一段后重试。";
      return;
    }
    reportAi.suggestion={job,text};
    reportAi.status="AI "+action+"建议已生成，可查看对比并应用。";
    if(wasHere()&&!dialog.open) previewReportSuggestion();
  } catch(error) {
    if(!currentReportJob(job)) return;
    if([401,404,503].includes(error.status)) {
      reportAi.availability=reportAiAccessError(error);
      reportAi.status="";
    } else reportAi.status=error.name==="TimeoutError"?"模型响应超时，请稍后重试。":error.message;
  } finally {
    reportAi.busy=false;
    if(reportAi.status===pending&&!currentReportJob(job)) reportAi.status="";
    refreshReportWriting();
  }
}
function selectReportPeriod(type,day,focus) {
  if(!reportDayValid(day)||!Object.hasOwn(reportNames,type)) return;
  if(reportKey(type,day)!==reportKey(reportState.type,reportState.day)) weeklyUpdateNotice="";
  if(reportKey(type,day)!==reportKey(reportState.type,reportState.day)) {
    reportReviewGroup="";
    reportReviewPage=0;
  }
  Object.assign(reportState,reportDraftFor(type,day));
  reportAi.suggestion=null;
  reportAi.status="";
  storeReportDraft();
  renderPanel();
  $(focus)?.focus();
  openReportWorkspace();
}
document.addEventListener("focusout",event=>{
  if(event.target.id!=="report-text"||!sqliteReporting()||view!=="reports")return;
  const entry=sqliteReportEntry();
  if(entry.candidateRenderPending) {
    entry.candidateRenderPending=false;
    // Allow the click/focus transition to finish before remounting.
    setTimeout(()=>{if(sqliteReportActive(entry)&&!entry.candidateBusy&&!entry.updatingBody&&document.activeElement?.id!=="report-text"){
      const focused=document.activeElement?.id;renderPanel();if(focused?.startsWith("report-"))$(focused)?.focus();
    }},150);
  }
});
document.addEventListener("change",event=>{
  if(sqliteReporting()&&view==="reports"&&event.target.id==="report-text") {
    const entry=sqliteReportEntry();
    if(entry.timer) clearTimeout(entry.timer);
    void saveSqliteReport(entry);
  }
  if(view==="reports"&&event.target.id==="report-type"&&["day","week"].includes(event.target.value)) selectReportPeriod(event.target.value,reportState.day,"report-type");
  if(view==="reports"&&event.target.id==="report-day") selectReportPeriod(reportState.type,event.target.value,"report-day");
});
document.addEventListener("input",event=>{
  if(event.target.id!=="report-text") return;
  reportState.text=event.target.value;
  if(reportBodyNotice?.id===reportBodyKey()) reportBodyNotice=null;
  reportAi.suggestion=null;
  if(!reportAi.busy) reportAi.status="";
  refreshReportWriting(storeReportDraft());
});
document.addEventListener("click",async event=>{
  const button=event.target.closest("button");
  if(button?.id==="weekly-update") return updateReportData();
  if(view!=="reports"||!button) return;
  if(sqliteReporting()&&button.id.startsWith("report-candidate-")) return actSqliteCandidate(button.id.slice("report-candidate-".length));
  if(sqliteReporting()&&button.id==="report-assist")return openSqliteReportAssist();
  if(sqliteReporting()&&button.id==="report-week-generate") return typeof isLocalDesktopLaunch==="function"&&isLocalDesktopLaunch()?openSqliteReportGeneration():changeSqliteReportBody("refresh");
  if(sqliteReporting()&&button.id==="report-body-undo") return changeSqliteReportBody("undo");
  if(sqliteReporting()&&button.id==="report-save-draft") {const entry=sqliteReportEntry();clearTimeout(entry.timer);return void saveSqliteReport(entry);}
  if(sqliteReporting()&&(button.dataset.reportEdit||button.dataset.reportAi||
    ["report-body-undo","report-week-generate","report-week-send","report-add","report-confirm","report-ai-connect","report-ai-recheck","report-ai-review"].includes(button.id))) return;
  if(button.dataset.reportType&&button.dataset.reportType!==reportState.type) return selectReportPeriod(button.dataset.reportType,currentDay(),button.id);
  if(button.id==="report-period-current") return selectReportPeriod(reportState.type,currentDay(),"report-day");
  if(button.id==="report-review-step") setReportPhase("review");
  if(button.id==="report-write-step") setReportPhase("write");
  if(button.id==="report-body-undo") return undoReportBody();
  if(button.id==="report-week-generate") return openReportGeneration();
  if(button.id==="report-week-send"&&reportState.text.trim()) {
    if(reportState.text.trim().length>2000) return toast(reportNames[reportState.type]+"超过微信单条消息字数，请缩短后再发送");
    if(reportState.type==="day"&&typeof syncWorkspaceTaskNumbers==="function") await syncWorkspaceTaskNumbers();
    const body=reportState.text.trim();
    const text=reportState.type==="day"&&typeof intakeRules!=="undefined"&&intakeRules.appendReportTaskRefs?
      intakeRules.appendReportTaskRefs(body,dailyReportTaskRefs(reviewReport().included),1970,workspaceTaskNumber):body;
    return openWeixinComposer(text,{report:reportNames[reportState.type]});
  }
  if(button.id==="report-add") openReportEdit();
  if(button.dataset.reportEdit) openReportEdit(button.dataset.reportEdit);
  if(button.dataset.reportGroup) {
    reportReviewGroup=button.dataset.reportGroup;
    reportReviewPage=0;
    renderPanel();
    $(button.id)?.focus();
    return;
  }
  if(button.dataset.reportPage!==undefined) {
    reportReviewPage=Number(button.dataset.reportPage);
    renderPanel();
    $("report-category-title").focus();
    return;
  }
  if(button.id==="report-confirm") {
    const key=reportKey(reportState.type,reportState.day);
    await syncReportHearingTasks();
    if(view!=="reports"||reportState.phase!=="review"||key!==reportKey(reportState.type,reportState.day)) return;
    const review=reviewReport();
    confirmReport(review,true);
    toast("已校对的日报补充已纳入周报素材");
  }
  if(button.id==="save-report"&&reportState.text.trim()&&storeReportDraft()) toast("已保存报告");
  if(button.id==="copy-report"&&reportState.text.trim()) {
    const plain=reportState.text.replace(/^#{1,6}\s+/gm,"");
    try {
      await navigator.clipboard.writeText(plain);
      toast("已复制报告正文");
    } catch {
      const renderer=supportsReporting("renderReportDialog");
      modal("复制正文",renderer?'<div id="vue-reporting-editor" style="display:contents"></div>':field("报告正文",'<textarea id="report-copy" readonly rows="10">'+esc(plain)+'</textarea>',true));
      if(renderer) mountReportingEditor(renderer,"renderReportDialog",{kind:"copy",text:plain});
      $("report-copy").select();
    }
  }
  if(button.id==="report-ai-connect"&&reportAi.availability==="owner"&&!isPersonalHearing()) connectReportOwner();
  if(button.id==="report-ai-recheck"&&reportAiCanRecheck()) void checkReportAi();
  if(button.id==="report-ai-review") previewReportSuggestion();
  const action=button.dataset.reportAi;
  if(action&&Object.hasOwn(reportActions,action)&&reportActionsEnabled()) {
    const job=makeReportJob(action,$("report-text"),reportState);
    if(job.payload.text.trim()) void requestReportAi(job);
  }
});
restoreReportDraft(true);
toolsNav.push(["reports","日报 / 周报","note"]);
panels.reports=reportsPanel;
render();


document.addEventListener("DOMContentLoaded",()=>{
  if(document.body?.dataset?.niumaDesktop!=="true") return;
  const url=new URL(globalThis.location.href);
  if(url.searchParams.get("settings")!=="ai") return;
  url.searchParams.delete("settings");
  history.replaceState(history.state,"",url);
  settings(data.settings,"ai");
},{once:true});

"use strict";

const hearingRecords={items:[],months:null,next:null,needsOwner:false,loading:false,error:"",selected:"",detail:null,detailError:""};
const hearingSearch={query:"",draft:"",month:"",items:[],next:null,loading:false,error:""};
const hearingSearchPageSize=20;
const hearingTabSelectionKey="niuma-hearing-tab-selection-v1";
const hearingModuleName="AI 听记";
const hearingDateFormat=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"medium",timeStyle:"short"});
const hearingMonthFormat=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"long"});
const hearingListTimeFormat=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const hearingTime=value=>'<time class="hearing-record-meta" datetime="'+esc(value)+'">'+esc(hearingDateFormat.format(new Date(value)))+'</time>';
const hearingNewestFirst=(a,b)=>b.recordedAt.localeCompare(a.recordedAt)||b.id.localeCompare(a.id);
let hearingDetailRequest=0;
let hearingSearchRequest=0;

function hearingSourceUrl(value) {
  if(typeof value!=="string"||!value||value.length>2048) return "";
  try {
    const url=new URL(value);
    return ["http:","https:"].includes(url.protocol)&&!url.username&&!url.password?url.href:"";
  } catch { return ""; }
}

const hearingSourceAction=local=>local?"修改原文链接":"补充原文链接";

function hearingSourceActions(row) {
  const upstream=hearingSourceUrl(row.sourceUrl);
  const sqlite=typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
  const local=hearingSourceUrl(sqlite?row.sourceUrl:data.hearingSourceLinks?.[row.id]);
  const url=upstream||local;
  return '<div class="hearing-source-actions">'+
    (url?'<a class="hearing-control"'+attr("href",url)+' target="_blank" rel="noopener noreferrer">'+icon("external")+'查看原文</a>':
      '<span class="hearing-record-meta">上游未提供原文链接</span>')+
    (upstream&&!sqlite?"":'<button type="button" class="hearing-control" id="hearing-source-edit">'+icon("edit")+hearingSourceAction(local)+'</button>')+
    '</div>';
}

const vueIntakeModalId="vue-intake-modal-body";
let activeVueIntakeModal;
function openIntakeModal(title,model) {
  const ui=globalThis.NiumaBoardUI;
  if(typeof ui?.renderIntakeModal!=="function") return false;
  if(activeVueIntakeModal) activeVueIntakeModal.cleanup();
  modal(title,'<div id="vue-intake-modal-body"></div>');
  const target=$(vueIntakeModalId);
  if(!target) return false;
  target.style.display="contents";
  const closed=()=>{if(!dialog.open||!target.isConnected)cleanup();};
  const cleanup=()=>{
    ui.unmountIntakeModal?.(target);
    dialog.removeEventListener("close",closed);
    if(activeVueIntakeModal?.target===target) activeVueIntakeModal=undefined;
  };
  activeVueIntakeModal={target,cleanup};
  ui.renderIntakeModal(target,model);
  dialog.addEventListener("close",closed);
  return true;
}

function editHearingSource(row) {
  const sqlite=typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite();
  const local=hearingSourceUrl(sqlite?row.sourceUrl:data.hearingSourceLinks?.[row.id]);
  if(!openIntakeModal(hearingSourceAction(local),{kind:"source",url:local})) modal(hearingSourceAction(local),'<form id="hearing-source-form">'+
    field("上游听记的原文地址",'<input name="source" type="url" required maxlength="2048"'+attr("value",local)+'>',true)+
    '<div class="modal-foot"><button class="primary" type="submit">保存原文链接</button></div></form>');
  const form=$("hearing-source-form");
  form.elements.source.focus();
  form.onsubmit=event=>{
    event.preventDefault();
    const input=form.elements.source;
    const url=hearingSourceUrl(input.value.trim());
    if(!url) return reportInput(input,"请输入有效的 HTTP 或 HTTPS 原文链接");
    if(sqlite) return runCollabAction(event.submitter,async()=>{
      const revised=await collabApi("hearing/records/update",{id:row.id,revision:row.revision,sourceUrl:url});
      if(hearingRecords.selected===row.id) {
        hearingDetailRequest++;
        hearingRecords.detail=revised;
      }
      if(dialog.open&&form.isConnected) dialog.close();
      if(view==="hearing") renderPanel();
      toast("原文链接已保存");
    });
    const next={...data,hearingSourceLinks:{...data.hearingSourceLinks,[row.id]:url}};
    try {
      if(localStorage.getItem(key)!==lastWorkspaceValue) return toast("工作台已在其他标签页更新，请刷新后再保存");
      saveWorkspace(next);
    } catch {
      return toast("浏览器未能保存原文链接，请重试");
    }
    data=next;
    dialog.close();
    if(view==="hearing") renderPanel();
    toast("原文链接已保存");
  };
}

function editHearingRecord(row) {
  if(!openIntakeModal("校对纪要",{kind:"proofread",title:row.title,summary:row.summary})) modal("校对纪要",'<form id="hearing-edit-form"><div class="fields">'+
    field("会议标题",'<input name="title" required maxlength="120"'+attr("value",row.title)+'>',true)+
    field("会议纪要",'<textarea name="summary" class="hearing-edit-summary" required maxlength="12000">'+esc(row.summary)+'</textarea>',true)+
    '</div><div class="modal-foot"><button class="primary" type="submit">保存纪要</button></div></form>');
  const form=$("hearing-edit-form");
  form.elements.title.focus();
  form.onsubmit=event=>{
    event.preventDefault();
    const {title,summary}=form.elements;
    if(!title.value.trim()) return reportInput(title,"请输入会议标题");
    if(!summary.value.trim()) return reportInput(summary,"请输入会议纪要");
    return runCollabAction(event.submitter,async()=>{
      const revised=await collabApi("hearing/records/update",{id:row.id,revision:row.revision,title:title.value,summary:summary.value});
      hearingRecords.items=hearingRecords.items.map(item=>item.id===row.id?{...item,title:revised.title}:item);
      if(hearingSearch.query) void searchHearingArchive(hearingSearch.query,hearingSearch.month);
      if(hearingRecords.selected===row.id) {
        hearingDetailRequest++;
        hearingRecords.detail={...row,...hearingRecords.detail,...revised};
      }
      if(dialog.open&&form.isConnected) dialog.close();
      if(view==="hearing") renderPanel();
      toast("已保存纪要");
    });
  };
}

function saveHearingDeletion(id,synced) {
  if(localStorage.getItem(key)!==lastWorkspaceValue) throw Error("工作台已在其他标签页更新，请刷新后重试");
  const next={...data,hearingDeletedRecords:{...data.hearingDeletedRecords,[id]:synced}};
  saveWorkspace(next);
  data=next;
}

async function syncHearingDeletions() {
  if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite())return;
  for(const [id,synced] of Object.entries(data.hearingDeletedRecords??{})) {
    if(synced!==false) continue;
    try {
      const result=await collabApi("hearing/records/delete",{id},3500);
      if(result.deleted!==true) return;
      saveHearingDeletion(id,true);
    } catch(error) {
      // Keep hiding the meeting while offline or connected to an older server.
      if(error.status!==404||error.message!=="听记不存在") return;
      saveHearingDeletion(id,true);
    }
  }
}

function removeHearingRecord(id) {
  if(hearingAssistantState.id===id) hearingAssistantState={};
  hearingRecords.items=hearingRecords.items.filter(row=>row.id!==id);
  hearingSearch.items=hearingSearch.items.filter(row=>row.id!==id);
  if(readTabState(hearingTabSelectionKey)===id) saveTabState(hearingTabSelectionKey,null);
  if(hearingRecords.selected!==id) return;
  hearingDetailRequest++;
  Object.assign(hearingRecords,{selected:"",detail:null,detailError:""});
}

function confirmHearingDeletion(row) {
  if(!openIntakeModal("删除纪要",{kind:"delete-hearing",title:row.title})) modal("删除纪要",'<div class="hearing-delete-copy"><strong>'+esc(row.title)+'</strong>'+
    '<p>此纪要将从听记移除，并停止后续同步。已经创建的任务会继续保留在任务清单。</p></div>'+
    '<div class="modal-foot hearing-delete-foot"><button type="button" class="secondary" id="hearing-delete-cancel" autofocus>取消</button>'+
    '<button type="button" class="secondary danger" id="hearing-delete-confirm">删除纪要</button></div>');
  $("hearing-delete-cancel").onclick=()=>dialog.close();
  $("hearing-delete-cancel").focus();
  $("hearing-delete-confirm").onclick=event=>runCollabAction(event.currentTarget,async()=>{
    if(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()) {
      await collabApi("hearing/records/delete",{id:row.id,revision:row.revision});
      removeHearingRecord(row.id);
      dialog.close();
      await loadHearingRecords();
      toast("纪要已删除，已创建的任务已保留");
      return;
    }
    if(!isHearingRecordDeleted(row.id)) saveHearingDeletion(row.id,false);
    removeHearingRecord(row.id);
    dialog.close();
    render();
    await syncHearingDeletions();
    await loadHearingRecords();
    toast(data.hearingDeletedRecords?.[row.id]===true?"纪要已删除，已创建的任务已保留":"纪要已在本机移除，删除状态将在连接服务后同步");
  });
}

function hearingInline(value) {
  return esc(value).replace(/\*\*([^*\n]+)\*\*/g,"<strong>$1</strong>");
}

function hearingParagraph(value) {
  const lead=value.match(/^([^*：:]{1,18}：)(\S.*)$/);
  return lead?"<strong>"+esc(lead[1])+"</strong>"+hearingInline(lead[2]):hearingInline(value);
}

const hearingBullet=/^(?:[•●]\s*|[-*+]\s+)(.+)$/;
const hearingListeningNote=/^(?:回听位置|回听参考)[:：]/;
const hearingTimeRange=/^(?:\d{1,3}:)?\d{1,3}:\d{2}\s*[-–—－~～至]\s*(?:\d{1,3}:)?\d{1,3}:\d{2}$/;
const hearingConclusionTitle=/^(?:[一二三四五六七八九十百]+、\s*)?(?:(?:会议|关键|核心)?(?:结论|共识|决议|摘要)|结论与共识)[：:]?$/;

function hearingSummaryBlocks(lines) {
  const blocks=[];
  for(const line of lines) {
    const item=line.match(hearingBullet);
    if(item) {
      const previous=blocks.at(-1);
      if(previous?.items) previous.items.push(item[1]);
      else blocks.push({items:[item[1]]});
    } else {
      blocks.push({text:line});
    }
  }
  return blocks.map(block=>block.items
    ?'<ul>'+block.items.map(item=>'<li>'+hearingParagraph(item)+'</li>').join("")+'</ul>'
    :'<p'+(hearingListeningNote.test(block.text)?' class="hearing-listening-note"':"")+'>'+hearingParagraph(block.text)+'</p>').join("");
}

function hearingSections(summary) {
  let current={id:"hearing-summary-intro",title:"",lines:[]};
  const sections=[current];
  for(const raw of summary.split(/\r?\n/)) {
    const line=raw.trim();
    if(!line) continue;
    const heading=line.match(/^#{1,6}\s+(.+)$/)?.[1] ||
      (/^[一二三四五六七八九十百]+、\s*\S/.test(line)?line:"") ||
      (hearingConclusionTitle.test(line)||/^(?:会议概况|会议要点|讨论要点|后续事项|行动项|待确认事项)[：:]?$/.test(line)?line.replace(/[：:]$/,""):"");
    if(!heading) {
      current.lines.push(line);
      continue;
    }
    const suffix=heading.match(/\s*[（(]([^（）()]+)[）)]$/);
    const ranges=suffix?.[1].split(/\s*[、，,；;]\s*/).map(range=>range.trim())??[];
    const hasTimes=ranges.length>0&&ranges.every(range=>hearingTimeRange.test(range));
    current={
      id:"hearing-chapter-"+(sections.length-1),
      title:hasTimes?heading.slice(0,suffix.index).trimEnd():heading,
      ranges:hasTimes?ranges:[],
      lines:[]
    };
    sections.push(current);
  }
  return sections;
}

function hearingChapterTime(chapter) {
  return chapter.ranges.length?'<small class="hearing-chapter-time">'+icon("clock")+'<span>回听</span>'+
    '<span class="hearing-time-ranges">'+chapter.ranges.map(range=>'<span>'+esc(range)+'</span>').join("")+'</span></small>':"";
}

function hearingSummary([intro,...chapters]) {
  const outline=chapters.length>1
    ?'<nav class="hearing-outline" aria-labelledby="hearing-outline-title"><h4 id="hearing-outline-title">章节目录</h4><ul>'+
      chapters.map(chapter=>'<li><button type="button"'+attr("data-hearing-chapter",chapter.id)+
        attr("aria-controls",chapter.id)+'><span class="hearing-outline-item"><span class="hearing-outline-title">'+
        hearingInline(chapter.title)+'</span>'+hearingChapterTime(chapter)+'</span>'+icon("right")+'</button></li>').join("")+
      '</ul></nav>'
    :"";
  const sections=chapters.map(chapter=>'<section class="hearing-chapter"'+attr("id",chapter.id)+' tabindex="-1">'+
    '<header><h4>'+hearingInline(chapter.title)+'</h4>'+hearingChapterTime(chapter)+'</header>'+
    hearingSummaryBlocks(chapter.lines)+'</section>').join("");
  return '<div class="hearing-record-summary">'+outline+
    (intro.lines.length?'<div class="hearing-summary-intro" id="hearing-summary-intro" tabindex="-1">'+hearingSummaryBlocks(intro.lines)+'</div>':"")+sections+'</div>';
}

const hearingWordSegmenter=typeof Intl.Segmenter==="function"?new Intl.Segmenter("zh",{granularity:"word"}):null;
const hearingBillingTerms=["收费","计费","定价","费用","价格","报价","成本","买断","授权","坐席"];
const hearingQuestionSynonyms=[hearingBillingTerms,["责任人","负责人","分工","对接人"],["试用","试点","验证"]];
const hearingActionTitle=/后续|行动项|待办|下一步|跟进事项|待确认事项/;
let hearingAssistantState={};

function hearingAssistantFor(row) {
  if(hearingAssistantState.id!==row.id||hearingAssistantState.revision!==row.revision) {
    hearingAssistantState={id:row.id,revision:row.revision,draft:"",request:null};
  }
  return hearingAssistantState;
}

function hearingQuestionTerms(question) {
  const phrases=question.normalize("NFKC").toLowerCase().replace(
    /帮我|请问|请说说|本次|这次|有哪些|有啥|什么|怎么|如何|是否|有没有|谈到了|说了|提到|案例|亮点|情况|会议|纪要|项目|平台/g," "
  ).match(/[\p{L}\p{N}]+/gu)??[];
  return [...new Set(phrases.flatMap(phrase=>[phrase,...(hearingWordSegmenter
    ?[...hearingWordSegmenter.segment(phrase)].filter(word=>word.isWordLike).map(word=>word.segment):[])]))]
    .filter(term=>term.length>1);
}

function hearingAssistantEntries(row) {
  const excerpts=hearingSections(row.summary).flatMap(section=>section.lines.filter(line=>!hearingListeningNote.test(line))
    .map(line=>({id:section.id,title:section.title||"会议纪要",text:line.match(hearingBullet)?.[1]??line,
      action:hearingActionTitle.test(section.title)&&(hearingBullet.test(line)||!/^目前没有/.test(line))})));
  const tasks=[];
  for(const task of hearingLinkedTasks(row)) {
    const local=task.manualLocal??data.tasks.find(item=>item.id==="hearing-"+task.id);
    if(task.status==="cancelled"||(local?local.done||local.closedAt:task.status==="completed")) continue;
    const details=[task.assignee,(local?.date??task.dueDate)].filter(Boolean);
    tasks.push({id:"hearing-tasks",title:"会议待办",text:(local?.title??task.title)+(details.length?" · "+details.join(" · "):""),action:true});
  }
  return {excerpts,tasks};
}

function hearingAnswer(row,mode,question) {
  const {excerpts,tasks}=hearingAssistantEntries(row);
  if(mode==="summary") {
    const firstByChapter=new Map();
    for(const item of excerpts) {
      if(!firstByChapter.has(item.id)) firstByChapter.set(item.id,item);
    }
    const points=[...firstByChapter.values()];
    return {title:"重点提炼",items:(points.length>1?points:excerpts).slice(0,5)};
  }
  if(mode==="followups") {
    const next=excerpts.filter(item=>item.action);
    const related=excerpts.filter(item=>/后续|跟进|待确认|下一步/.test(item.text)&&!/^目前没有/.test(item.text));
    return {title:"后续事项",items:[...tasks,...(next.length?next:related)].slice(0,7)};
  }
  const words=hearingQuestionTerms(question);
  const terms=[...new Set(words.map(word=>hearingQuestionSynonyms.find(group=>group.includes(word))??word))];
  const entries=[...excerpts,...tasks].map(item=>{
    const source=(item.title+" "+item.text).normalize("NFKC").toLowerCase();
    const score=terms.reduce((sum,term)=>sum+(Array.isArray(term)
      ?Number(term.some(word=>source.includes(word))):source.includes(term)?Math.min(term.length,8):0),0);
    return {item,score};
  }).filter(entry=>entry.score>0).sort((a,b)=>b.score-a.score);
  return {title:"纪要依据",items:entries.slice(0,4).map(entry=>entry.item)};
}

function hearingEvidenceList(items) {
  return '<ul>'+items.map(item=>'<li><p>'+hearingParagraph(item.text)+'</p>'+
    '<button type="button" class="hearing-answer-source"'+attr("data-hearing-chapter",item.id)+
    attr("aria-controls",item.id)+'>'+icon("right")+'<span>'+hearingInline(item.title)+'</span></button></li>').join("")+'</ul>';
}

function hearingDeepGroups(row) {
  const {excerpts}=hearingAssistantEntries(row);
  const conclusions=excerpts.filter(item=>/结论|决定|共识/.test(item.title));
  return [
    ["结论与共识",conclusions.length?conclusions:excerpts.filter(item=>/已确认|一致同意|明确了|达成共识/.test(item.text))],
    ["风险与待确认",excerpts.filter(item=>/尚未|未定|待确认|风险|仍需|依赖|未形成|门槛/.test(item.text))],
    ["行动与跟进",hearingAnswer(row,"followups","").items]
  ].map(([title,items])=>[title,items.slice(0,5)]);
}

function hearingAnswerMarkup(row,request) {
  if(!request) return "";
  const {mode,question}=request;
  if(mode==="model") return '<h4>模型提炼 · '+esc(request.label)+'</h4>'+
    (request.text?'<p class="hearing-model-result">'+esc(request.text)+'</p>':
      '<p class="tool-empty">'+esc(request.error??"正在提炼，不会改写原纪要…")+'</p>');
  if(mode==="insights") return '<h4>深度洞察</h4><div class="hearing-insight-grid">'+hearingDeepGroups(row).map(([title,items])=>
    '<section><h5>'+esc(title)+'</h5>'+(items.length?hearingEvidenceList(items):'<p class="tool-empty">纪要暂无相关依据。</p>')+'</section>').join("")+'</div>';
  const {title,items}=hearingAnswer(row,mode,question);
  const empty={summary:"这条纪要暂无可提炼内容。",followups:"纪要和关联待办中暂无明确的后续事项。",
    question:"当前纪要未找到相关依据。可以换个关键词，或打开原文核对。"}[mode];
  return '<h4>'+esc(title)+'</h4>'+(mode==="question"?'<p class="hearing-answer-question">'+esc(question)+'</p>':"")+
    (items.length?hearingEvidenceList(items):'<p class="tool-empty">'+empty+'</p>');
}

function hearingAssistant(row) {
  const state=hearingAssistantFor(row);
  const feeQuestion="会议怎么谈授权和费用？";
  const presets=[["insights","深度洞察"],["summary","提炼重点"],["followups","后续要做哪些事？"]];
  if(hearingBillingTerms.some(word=>row.summary.includes(word))) presets.push(["question",feeQuestion,feeQuestion]);
  return '<section class="hearing-assistant" aria-labelledby="hearing-assistant-title"><div class="hearing-assistant-head">'+
    '<h3 id="hearing-assistant-title">提炼与问询</h3>'+
    '<button class="hearing-dismiss" type="button" id="hearing-dismiss"'+(state.request?"":" hidden")+
    ' aria-controls="hearing-answer">收起结果</button></div>'+
    '<div class="hearing-assistant-shortcuts">'+presets.map(([mode,label,question=""])=>'<button type="button"'+attr("data-hearing-assist",mode)+
      (question?attr("data-question",question):"")+attr("aria-pressed",String(state.request?.preset&&state.request.mode===mode&&state.request.question===question||false))+
      ' aria-controls="hearing-answer">'+esc(label)+'</button>').join("")+'</div>'+
    '<form id="hearing-question-form"><input id="hearing-question" name="question" required maxlength="200"'+
    ' aria-label="向当前听记提问" placeholder="向当前听记提问"'+attr("value",state.draft)+'>'+
    '<button class="primary" type="submit">提问</button></form>'+
    (row.aiSummary?'<div class="hearing-model-control"><button type="button" class="secondary" id="hearing-model-summary">用模型提炼</button>'+
      '<small>仅发送当前纪要标题与正文给 '+esc(row.aiSummary.label)+'，不修改原文。</small></div>':"")+
    '<div id="hearing-answer" role="status" aria-live="polite">'+hearingAnswerMarkup(row,state.request)+'</div></section>';
}

function showHearingAnswer(row,mode,question,preset=false) {
  const state=hearingAssistantFor(row);
  const selected=state.request;
  const samePreset=preset&&selected?.preset&&selected.mode===mode&&selected.question===question;
  state.request=mode&&!samePreset?{mode,question,preset}:null;
  if(!refreshMountedHearing()) $("hearing-answer").innerHTML=hearingAnswerMarkup(row,state.request);
  $("hearing-dismiss").hidden=!state.request;
  for(const button of document.querySelectorAll("[data-hearing-assist]")) {
    const active=Boolean(state.request?.preset&&state.request.mode===button.dataset.hearingAssist&&
      state.request.question===(button.dataset.question??""));
    button.setAttribute("aria-pressed",String(active));
  }
}

async function requestHearingModelSummary(row) {
  if(!row.aiSummary) return;
  const state=hearingAssistantFor(row);
  if(state.request?.mode==="model"&&!state.request.text&&!state.request.error) return;
  showHearingAnswer(row,"model","");
  const job=Object.assign(state.request,{label:row.aiSummary.label});
  if(!refreshMountedHearing()) $("hearing-answer").innerHTML=hearingAnswerMarkup(row,job);
  try {
    const answer=await collabApi("hearing/model-summary",{id:row.id,revision:row.revision??0,target:row.aiSummary.target},70000);
    if(typeof answer.text!=="string"||!answer.text.trim()) throw Error("模型未返回可用纪要摘要");
    job.text=answer.text;
  } catch(error) {job.error=error.message;}
  if(view==="hearing"&&hearingRecords.detail?.id===row.id&&hearingAssistantState===state&&state.request===job&&$("hearing-answer")) {
    if(!refreshMountedHearing()) $("hearing-answer").innerHTML=hearingAnswerMarkup(row,job);
  }
}

const clipHearingText=(text,max)=>text.length>max?text.slice(0,max)+"…":text;

// Imported tasks use a remote ID; manually entered tasks remain local and link by meeting ID.
function hearingLinkedTasks(row) {
  const remote=row.tasks??[];
  if(!row.id) return remote;
  const imported=new Set(remote.map(task=>"hearing-"+task.id));
  return [...remote,...data.tasks.filter(task=>task.hearingRecordId===row.id&&!imported.has(task.id))
    .map(task=>({id:task.id,title:task.title,manualLocal:task}))];
}
function hearingSourceForTask(task) {
  const remoteId=task.id?.startsWith("hearing-")?task.id.slice(8):"";
  const record=task.hearingRecordId
    ?[hearingRecords.detail,...hearingRecords.items].find(row=>row?.id===task.hearingRecordId)
    :remoteId&&[hearingRecords.detail,...hearingRecords.items].find(row=>row&&
      (row.taskIds?.includes(remoteId)||row.tasks?.some(item=>item.id===remoteId)));
  const id=task.hearingRecordId||record?.id;
  return id?{id,title:record?.title||task.hearingRecordTitle||"查看原听记",deleted:isHearingRecordDeleted(id)}:
    remoteId?{remoteId,title:"查找关联听记"}:null;
}
async function openTaskHearing(button) {
  let id=button.dataset.taskHearingRecord;
  if(button.disabled) return;
  button.disabled=true;
  try {
    if(!id) {
      const remoteId=button.dataset.taskHearingLookup,seen=new Set();
      let before;
      do {
        const {items,next}=await readHearingRecords(before);
        id=items.find(row=>row.taskIds?.includes(remoteId))?.id;
        if(id||!next||seen.has(next)) break;
        seen.add(next);
        before=next;
      } while(button.isConnected);
    }
    if(!button.isConnected) return;
    if(!id) return toast("未找到原听记，可能已删除或未同步");
    if(isHearingRecordDeleted(id)) return toast("原听记已删除");
    dialog.close();
    navigate("hearing");
    await showHearingRecord(id,true);
  } catch(error) {toast(error.status===401?"请先解锁 AI 听记，再查看原记录":"暂时无法读取关联听记，请稍后重试");}
  finally {button.disabled=false;}
}
function hearingTaskPresentation(remote,queue) {
  const local=remote.manualLocal??data.tasks.find(task=>task.id==="hearing-"+remote.id);
  const state=listState(listFor(local?.list));
  const canCreate=!remote.manualLocal&&missingHearingTask(remote);
  const status=local?(state==="trash"?"清单待恢复":state==="archived"?"已归档":local.closedAt?"已关闭":local.done?"已完成":"待完成"):
    ({completed:"已完成","restored-completed":"已完成",cancelled:"已取消"}[queue[remote.id]??remote.status]??(canCreate&&!remote.taskCreated?"待创建":"待同步"));
  return {local,state,canCreate,status,date:local?.date??remote.dueDate,title:local?.title??remote.title};
}

function hearingTaskList(row) {
  const tasks=hearingLinkedTasks(row);
  const queue=hearingQueue();
  const entries=tasks.map(remote=>{
    const {local,state,date,canCreate,status,title}=hearingTaskPresentation(remote,queue);
    const tone=status==="已完成"?"done":status==="待完成"?"open":canCreate?"create":"muted";
    const metadata=[remote.manualLocal&&"手动补充",local&&listName(local.list),local?.projectId&&projectName(local.projectId),
      remote.assignee&&"负责人 "+remote.assignee,date&&"截止 "+date].filter(Boolean).join(" · ");
    const control=local&&state!=="trash"?'<button type="button" class="hearing-task-action"'+attr("data-hearing-task",local.id)+' title="查看任务">查看任务'+icon("right")+'</button>':
      canCreate?'<button type="button" class="hearing-task-action"'+attr("data-hearing-create",remote.id)+'>'+(remote.taskCreated?"同步任务":"创建任务")+icon("plus")+'</button>':"";
    return '<li class="hearing-task-row"><span class="hearing-task-status"'+attr("data-tone",tone)+'>'+esc(status)+'</span>'+
      '<div class="hearing-task-label"><strong>'+esc(title)+'</strong>'+
      (metadata?'<small>'+esc(metadata)+'</small>':"")+'</div>'+control+'</li>';
  }).join("");
  return '<section class="hearing-detail-section hearing-actions-section" id="hearing-tasks" tabindex="-1">'+
    '<header class="hearing-task-section-head"><h3>会议待办 <small>'+tasks.length+'</small></h3>'+
    '<button type="button" class="secondary hearing-create-manual" id="hearing-manual-task">'+icon("plus")+'<span>手动创建任务</span></button></header>'+(entries?'<ul class="hearing-record-tasks">'+entries+'</ul>':'<p class="tool-empty">暂无会议待办</p>')+'</section>';
}

function hearingDetail() {
  const row=hearingRecords.detail;
  if(!row) {
    const message=hearingRecords.detailError||(hearingRecords.selected?"正在读取会议纪要…":"选择一条会议记录查看详情。");
    return '<p class="hearing-placeholder" role="status">'+esc(message)+'</p>';
  }
  const [intro,...sections]=hearingSections(row.summary);
  const chapters=sections.filter(chapter=>chapter.lines.length);
  const lead=chapters.find(chapter=>hearingConclusionTitle.test(chapter.title));
  const body=chapters.filter(chapter=>chapter!==lead);
  return '<header class="hearing-detail-head"><div class="hearing-detail-date">'+icon("calendar")+hearingTime(row.recordedAt)+'</div>'+
    '<h2>'+esc(row.title)+'</h2><div class="hearing-detail-actions">'+hearingSourceActions(row)+
    ((Number.isSafeInteger(row.revision)||typeof row.revision==="string"&&/^[0-9a-f]{64}$/.test(row.revision))?'<button type="button" class="hearing-control" id="hearing-edit">'+icon("edit")+'校对纪要</button>':"")+
    '<button type="button" class="hearing-control hearing-delete" id="hearing-delete">'+icon("trash")+'删除纪要</button>'+
    '<button type="button" class="primary hearing-control hearing-download" id="hearing-image">'+icon("download")+'纪要下载</button></div></header>'+
    (lead?'<section class="hearing-lead"'+attr("id",lead.id)+' tabindex="-1"><h3>'+hearingInline(lead.title)+'</h3>'+
      hearingChapterTime(lead)+hearingSummaryBlocks(lead.lines)+'</section>':"")+
    '<div class="hearing-document-grid"><aside class="hearing-document-side" aria-label="会议跟进">'+hearingTaskList(row)+hearingAssistant(row)+'</aside>'+
    (intro.lines.length||body.length?'<section class="hearing-detail-section hearing-minutes-body"><h3>纪要正文</h3>'+
      hearingSummary([intro,...body])+'</section>':"")+'</div>';
}
function hearingImageContent(row) {
  const {excerpts}=hearingAssistantEntries(row);
  const conclusionTitle=/结论|共识|决议|摘要/;
  const pendingTitle=/风险|待确认|待决/;
  const conclusions=excerpts.filter(item=>conclusionTitle.test(item.title)&&!pendingTitle.test(item.title));
  const intro=excerpts.find(item=>/^(会议纪要|会议概况|会议要点)$/.test(item.title)&&!hearingImagePoint(item.text).title);
  const lead=(conclusions.length?conclusions.slice(0,2):intro?[intro]:[]).map(item=>item.text);
  const normalize=value=>value.normalize("NFKC").replace(/^\s*[【\[]跟进引导[】\]]\s*/,"")
    .replace(/\s+/g,"").replace(/[。.!！?？]+$/,"").toLowerCase();
  const seen=new Set(lead.map(normalize));
  const queue=hearingQueue();
  const tasks=hearingLinkedTasks(row).map(remote=>({...hearingTaskPresentation(remote,queue),assignee:remote.assignee}));
  const taskTitles=new Set(tasks.map(task=>normalize(task.title)));
  const followups=[], pending=[], topics=new Map();
  for(const item of excerpts) {
    const key=normalize(item.text);
    if(seen.has(key)||taskTitles.has(key)||/^(?:暂无|目前没有|无新增)/.test(item.text)) continue;
    seen.add(key);
    if(pendingTitle.test(item.title)) pending.push(item.text);
    else if(conclusionTitle.test(item.title)) continue;
    else if(item.action) followups.push(item.text);
    else {
      if(!topics.has(item.title)) topics.set(item.title,[]);
      topics.get(item.title).push(item.text);
    }
  }
  return {lead,leadTitle:conclusions.length?"关键结论":"会议要点",tasks,followups,pending,topics};
}

function hearingImagePoint(value) {
  const labeled=value.match(/^\*\*([^*：:\n]{1,28})[：:]\*\*\s*(\S.*)$/u)
    ??value.match(/^\*\*([^*：:\n]{1,28})\*\*\s*[：:]\s*(\S.*)$/u)
    ??value.match(/^([^*：:\n，。！？；、]{1,28})[：:]\s*(\S.*)$/u);
  if(!labeled||!/\p{L}/u.test(labeled[1])||labeled[2].startsWith("//")||
    /\d$/.test(labeled[1])&&/^\d/.test(labeled[2])) return {title:"",detail:value};
  return {title:labeled[1].trim(),detail:labeled[2]};
}

function renderHearingMeetingImage(row) {
  const canvas=document.createElement("canvas"), context=canvas.getContext("2d");
  if(!context) return null;
  const colors={
    navy:"#132b50", ink:"#223954", body:"#38516c", muted:"#566881"
  };
  const tones={
    open:{icon:"clock",accent:"#1857cf",badge:"#dceaff",fill:"#ebf3ff",border:"#dbe8fd"},
    done:{icon:"check",accent:"#0c7250",badge:"#d9f1e5",fill:"#eff9f3",border:"#e0f0e7"},
    muted:{icon:"archive",accent:"#566881",badge:"#edf1f7",fill:"#f7f9fc",border:"#e9edf4"},
    lead:{icon:"flag",accent:"#1c619a",badge:"#deedfc",fill:"#f0f7ff",border:"#dfecf9"},
    risk:{icon:"warning",accent:"#8b5509",badge:"#fbe8bb",fill:"#fff7e6",border:"#f3e5c5"},
    topic:{icon:"discussion",accent:"#6352a2",badge:"#eee8fc",fill:"#f7f5fe",border:"#eee9f8"},
    followup:{icon:"arrow",accent:"#0d6870",badge:"#d9f0ed",fill:"#edf8f7",border:"#e0f0ee"}
  };
  const pointTones=[
    {accent:"#087c59",fill:"#f3faf7",border:"#e7f1ed"},
    {accent:"#215ed8",fill:"#f4f8fe",border:"#e9eff9"},
    {accent:"#6946c0",fill:"#f8f6fd",border:"#eeeaf7"}
  ];
  const backgrounds=[], shapes=[], labels=[];
  const font=(size,weight)=>weight+" "+size+'px -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  function rect(x,y,w,h,fill,radius=0,{border,layer=shapes}={}) {
    layer.push(()=>{
      context.fillStyle=fill;
      if(radius&&context.roundRect) {
        context.beginPath();
        context.roundRect(x,y,w,h,radius);
        context.fill();
        if(border) {
          context.strokeStyle=border;
          context.lineWidth=1;
          context.stroke();
        }
      } else context.fillRect(x,y,w,h);
    });
  }
  function measure(value,size,weight) {
    context.font=font(size,weight);
    return Math.ceil(context.measureText(value).width);
  }
  const textTokens=paragraph=>paragraph.match(/[a-z\d]+(?:[./_-][a-z\d]+)*|./giu)??[];
  function text(value,x,y,w,size,weight,fill,leading=1.5,tokenize=textTokens) {
    context.font=font(size,weight);
    const lines=[];
    for(const paragraph of value.replace(/\*\*/g,"").split("\n")) {
      let line="";
      const pieces=tokenize(paragraph).flatMap(token=>context.measureText(token).width>w?[...token]:[token]);
      for(const piece of pieces) {
        const measured=context.measureText(line+piece).width;
        const hanging=/^[，。；：！？、）】》」』…,.!?;:)]$/.test(piece)&&measured<=w+size;
        if(line&&measured>w&&!hanging) {
          const opening=/[（【《「『(]$/.test(line)&&line.length>1?line.slice(-1):"";
          lines.push((opening?line.slice(0,-1):line).trimEnd());
          line=opening;
        }
        if(line||piece.trim()) line+=piece;
      }
      lines.push(line.trimEnd());
    }
    const step=Math.ceil(size*leading);
    labels.push(()=>{
      context.font=font(size,weight);
      context.fillStyle=fill;
      lines.forEach((line,index)=>context.fillText(line,x,y+index*step));
    });
    return y+lines.length*step;
  }
  function pill(label,x,y,fill,ink) {
    const w=measure(label,16,600)+22;
    rect(x,y,w,27,fill,10);
    text(label,x+11,y+3,w-22,16,600,ink);
  }
  function bullet(value,x,y,w,ink) {
    rect(x,y+11,5,5,ink,2.5);
    return text(clipHearingText(value,220),x+15,y,w-15,19,400,colors.body,1.48)+6;
  }
  const glyphPaths={
    tasks:[[[8,5],[5,5],[5,21],[19,21],[19,5],[16,5]],[[8,3],[16,3],[16,7],[8,7],[8,3]],[[8,12],[16,12]],[[8,16],[14,16]]],
    clock:[[[12,7],[12,12],[16,12]]],
    check:[[[8,12],[11,15],[16,9]]],
    archive:[[[4,9],[20,9],[20,20],[4,20],[4,9]],[[3,5],[21,5],[21,9],[3,9],[3,5]],[[9,13],[15,13]]],
    flag:[[[6,21],[6,4],[19,4],[16,8],[19,12],[6,12]]],
    warning:[[[12,3],[22,20],[2,20],[12,3]],[[12,9],[12,13]],[[12,16],[12,16.3]]],
    discussion:[[[3,4],[21,4],[21,17],[11,17],[6,21],[6,17],[3,17],[3,4]],[[7,9],[17,9]],[[7,12],[14,12]]],
    arrow:[[[4,18],[4,13],[7,10],[20,10]],[[15,5],[20,10],[15,15]]]
  };
  function glyph(type,x,y,d,ink) {
    shapes.push(()=>{
      if(!context.save||!context.lineTo) return;
      context.save();
      context.translate(x,y);
      context.scale(d/24,d/24);
      context.lineWidth=1.7;
      context.strokeStyle=ink;
      context.lineCap=context.lineJoin="round";
      context.beginPath();
      if(type==="clock"||type==="check") {
        context.arc(12,12,9.2,0,Math.PI*2);
      }
      for(const [start,...points] of glyphPaths[type]) {
        context.moveTo(...start);
        for(const point of points) context.lineTo(...point);
      }
      context.stroke();
      context.restore();
    });
  }
  function iconTile(type,x,y,size,fill,ink) {
    rect(x,y,size,size,fill,9);
    const inset=(size-22)/2;
    glyph(type,x+inset,y+inset,22,ink);
  }

  const {lead,leadTitle,tasks,followups,pending,topics}=hearingImageContent(row);
  const taskDetail=task=>[task.assignee&&"负责人 "+task.assignee,task.date&&"截止 "+task.date].filter(Boolean).join(" · ");
  const openStatuses=new Set(["待完成","待创建","待同步"]);
  const open=tasks.filter(task=>openStatuses.has(task.status));
  const done=tasks.filter(task=>task.status==="已完成");
  const closed=tasks.filter(task=>!openStatuses.has(task.status)&&task.status!=="已完成");
  const topicCards=[...topics].slice(0,5).map(([topic,items])=>({
    title:topic==="会议纪要"||topic==="会议要点"?"讨论要点":topic.replace(/^[一二三四五六七八九十]+、\s*/,""),
    kind:"topic",items:items.slice(0,3).map(hearingImagePoint)
  }));
  const followupCards=followups.length?[{title:"后续事项",kind:"followup",items:followups.slice(0,5).map(hearingImagePoint)}]:[];
  const allCards=[...followupCards,...topicCards];
  const compactWidth=860, compactMargin=36;
  const readingWidth=compactWidth-compactMargin*2-78;
  const lineCount=(line,size,weight)=>Math.ceil(measure(line,size,weight)/readingWidth);
  const lengths=allCards.map(card=>card.items.reduce((sum,{title,detail})=>
    sum+lineCount(detail,18,400)+(title?lineCount(title,21,700):0),0));
  const totalLines=lengths.reduce((sum,count)=>sum+count,0);
  // Switch to two columns when enough cards carry a balanced amount of text.
  const wide=allCards.length>=4&&totalLines>=24&&Math.max(...lengths)<=totalLines*.55;
  const width=wide?1120:compactWidth, margin=wide?44:compactMargin, contentWidth=width-margin*2, gutter=wide?20:15;
  const sections=wide||topicCards.length<=1?allCards:
    [...followupCards,{title:"讨论要点",kind:"discussion",items:topicCards}];
  if(!wide) canvas.className="hearing-image-compact";

  const date=new Date(row.recordedAt);
  const prefix=row.title.match(/^(\d{1,2})[-/](\d{1,2})\s+(.+)$/s);
  const title=prefix&&Number(prefix[1])===date.getMonth()+1&&Number(prefix[2])===date.getDate()?prefix[3]:row.title;
  const tag="牛马罗盘  ·  会议纪要", tagY=wide?38:32;
  rect(margin,tagY,measure(tag,14,600)+36,24,tones.open.fill,12);
  rect(margin+10,tagY+9,5,5,tones.open.accent,2.5);
  text(tag,margin+21,tagY+1,210,14,600,tones.open.accent);
  const titleTokens=hearingWordSegmenter?paragraph=>Array.from(hearingWordSegmenter.segment(paragraph),part=>part.segment):textTokens;
  let y=text(title,margin,tagY+34,contentWidth,wide?50:43,700,colors.navy,1.14,titleTokens)+8;
  y=text(hearingDateFormat.format(date),margin,y,contentWidth,18,500,colors.muted,1.35)+19;

  function sectionHeading(title,x,top,w,tone,{icon=tone.icon,note=""}={}) {
    const noteWidth=note?measure(note,16,500)+14:0;
    iconTile(icon,x,top,34,tone.badge,tone.accent);
    if(note) text(note,x+w-noteWidth+14,top+7,noteWidth,16,500,colors.muted);
    const bottom=text(title,x+46,top+3,w-46-noteWidth,22,700,colors.navy,1.32);
    return Math.max(top+34,bottom)+12;
  }

  function metric(label,count,x,top,w,tone) {
    rect(x,top,w,90,tone.fill,12,{border:tone.border});
    text(label,x+15,top+10,w-70,16,600,tone.accent,1.24);
    text(String(count),x+15,top+33,w-70,38,700,tone.accent,1.1);
    iconTile(tone.icon,x+w-49,top+12,35,tone.badge,tone.accent);
  }

  if(tasks.length) {
    const top=y, x=margin+18, w=contentWidth-36;
    const total="共 "+tasks.length+(closed.length?" 项记录":" 项");
    y=sectionHeading("会议待办",x,top+16,w,tones.open,{icon:"tasks",note:total});
    const metricWidth=(w-12)/2;
    metric("未完成",open.length,x,y,metricWidth,tones.open);
    metric("已完成",done.length,x+metricWidth+12,y,metricWidth,tones.done);
    y+=102;
    const ordered=[...open,...done,...closed];
    for(const task of ordered.slice(0,10)) {
      const tone=openStatuses.has(task.status)?tones.open:task.status==="已完成"?tones.done:tones.muted;
      const rowY=y, labelWidth=measure(task.status,16,600)+22, detail=taskDetail(task);
      const titleEnd=text(task.title,x+17,rowY+10,w-labelWidth-45,20,600,colors.ink,1.38);
      const end=detail?text(detail,x+17,titleEnd+2,w-34,16,400,colors.muted,1.35):titleEnd;
      const rowHeight=Math.max(44,end+9-rowY);
      rect(x,rowY,w,rowHeight,"#fff",10,{border:tone.border});
      rect(x+5,rowY+9,3,rowHeight-18,tone.accent,1.5);
      pill(task.status,x+w-labelWidth-11,rowY+9,tone.fill,tone.accent);
      y+=rowHeight+6;
    }
    if(ordered.length>10) y=text("另有 "+(ordered.length-10)+" 项任务可在听记中查看",x+1,y+2,w-2,16,500,colors.muted,1.35);
    rect(margin,top,contentWidth,y+10-top,"#f9fbff",16,{border:"#dce8f9",layer:backgrounds});
    y+=10+gutter;
  }

  function callout(title,items,top,tone,asBullets) {
    const x=margin+18, w=contentWidth-36;
    let cursor=sectionHeading(title,x,top+14,w,tone)-4;
    for(const line of items) cursor=asBullets?bullet(line,x,cursor,w,tone.accent)
      :text(clipHearingText(line,290),x,cursor,w,20,400,colors.body,1.48)+5;
    const bottom=cursor+10;
    rect(margin,top,contentWidth,bottom-top,tone.fill,15,{border:tone.border,layer:backgrounds});
    return bottom+gutter;
  }
  if(lead.length) y=callout(leadTitle,lead,y,tones.lead,false);
  if(pending.length) y=callout("待确认与风险",pending.slice(0,4),y,tones.risk,true);

  function pointCards(items,x,top,w) {
    let y=top;
    for(const [index,{title,detail}] of items.entries()) {
      const tone=pointTones[index%pointTones.length], size=34, inset=19, contentX=x+inset+size+13;
      const contentWidth=x+w-inset-contentX, number=String(index+1);
      const titleY=y+16;
      const detailY=title?text(title,contentX,titleY,contentWidth,21,700,colors.navy,1.24)+4:titleY+2;
      const end=text(detail,contentX,detailY,contentWidth,18,400,colors.muted,1.52,titleTokens);
      const bottom=Math.max(y+64,end+15);
      rect(x,y,w,bottom-y,tone.fill,12,{border:tone.border,layer:backgrounds});
      rect(x+inset,y+15,size,size,tone.accent,size/2);
      text(number,x+inset+(size-measure(number,16,700))/2,y+21,size,16,700,"#fff",1.2);
      y=bottom+15;
    }
    return y;
  }

  function card(section,x,top,w) {
    const {kind,items}=section, innerX=x+18, innerW=w-36;
    const tone=kind==="followup"?tones.followup:tones.topic;
    let cursor=sectionHeading(section.title,innerX,top+8,innerW,tone);
    if(kind!=="discussion") return pointCards(items,innerX,cursor,innerW)-3;
    for(const group of items) {
      cursor=text(group.title,innerX,cursor+3,innerW,20,700,colors.navy,1.31)+7;
      cursor=pointCards(group.items,innerX,cursor,innerW)+8;
    }
    return cursor-11;
  }
  const columns=wide?2:1, cardWidth=(contentWidth-gutter*(columns-1))/columns;
  const bottoms=Array(columns).fill(y);
  for(const section of sections) {
    const column=bottoms.indexOf(Math.min(...bottoms));
    const x=margin+column*(cardWidth+gutter);
    bottoms[column]=card(section,x,bottoms[column],cardWidth)+gutter;
  }
  y=Math.max(...bottoms);

  const height=y+18;
  const density=Math.min(2,Math.sqrt(12_000_000/(width*height)));
  canvas.width=Math.ceil(width*density);
  canvas.height=Math.ceil(height*density);
  context.scale(density,density);
  context.fillStyle="#fff";
  context.fillRect(0,0,width,height);
  context.textBaseline="top";
  backgrounds.forEach(paint=>paint());
  shapes.forEach(paint=>paint());
  labels.forEach(paint=>paint());
  return canvas;
}

function downloadHearingImage(canvas,title) {
  canvas.toBlob(blob=>{
    if(blob) downloadBlob(blob,title.replace(/[\\/:*?"<>|]/g,"-").slice(0,90)+".png");
    else toast("图片生成失败，请重试");
  },"image/png");
}

function previewHearingMeetingImage(row) {
  const canvas=renderHearingMeetingImage(row);
  if(!canvas) return toast("当前浏览器无法生成图片");
  if(!openIntakeModal("纪要下载",{kind:"download",width:canvas.width,height:canvas.height})) modal("纪要下载",'<div class="hearing-image-preview" id="hearing-image-preview" tabindex="0" aria-label="图片预览"></div>'+
    '<div class="modal-foot hearing-download-foot"><span>PNG · '+canvas.width+' × '+canvas.height+'</span>'+
    '<button type="button" class="primary hearing-download" id="hearing-image-download">'+icon("download")+'下载 PNG</button></div>');
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label",row.title+"纪要预览");
  $("hearing-image-preview").append(canvas);
  $("hearing-image-download").onclick=()=>downloadHearingImage(canvas,row.title);
}

let hearingNarrowDetail=false, hearingListScrollTop=0;
const filteringHearingArchive=()=>Boolean(hearingSearch.query||hearingSearch.month);
function hearingArchiveMonths() {
  const archive=globalThis.NiumaBoardUI?.archiveMonths;
  if(archive)return archive(hearingRecords.months??[],[...hearingRecords.items,...hearingSearch.items].map(row=>row.recordedAt));
  const loaded=[...hearingRecords.items,...hearingSearch.items].map(row=>dateKey(new Date(row.recordedAt)).slice(0,7));
  return [...new Set([...(hearingRecords.months??[]),...loaded])].sort().reverse();
}
function hearingMeetingResults() {
  const searching=filteringHearingArchive();
  const {items,next,loading,error}=searching?hearingSearch:hearingRecords;
  const months=new Map();
  for(const row of items) {
    const month=hearingMonthFormat.format(new Date(row.recordedAt));
    if(!months.has(month)) months.set(month,[]);
    months.get(month).push(row);
  }
  const groups=[...months].map(([month,rows])=>'<section class="hearing-month" aria-label="'+esc(month)+'"><h4>'+esc(month)+'</h4>'+
    rows.map(row=>'<button type="button" class="hearing-record"'+attr("title",row.title)+attr("data-hearing-record",row.id)+
      attr("aria-pressed",String(hearingRecords.selected===row.id))+'><strong>'+esc(row.title)+'</strong><time class="hearing-record-meta"'+
      attr("datetime",row.recordedAt)+'>'+esc(hearingListTimeFormat.format(new Date(row.recordedAt)))+'</time>'+
      (row.match?'<span class="hearing-search-match"><b>'+esc(row.match.label)+'</b> '+esc(row.match.text)+'</span>':"")+'</button>').join("")+'</section>').join("");
  const summary=searching?'<div class="hearing-search-status"><span role="status">'+
    (error?"搜索失败，可重试":loading?"正在搜索历史会议…":items.length?"已找到 "+items.length+" 条":"没有匹配的会议")+
    '</span><button type="button" class="hearing-search-clear" id="hearing-search-clear">清除搜索</button></div>':"";
  const more=searching?Boolean(next||error):Boolean(next);
  return summary+'<div class="hearing-records">'+groups+'</div>'+
    (more?'<button type="button" class="secondary" id="hearing-more"'+(loading?' disabled':'')+'>'+
      (searching?(error?"重试搜索":"查看更多结果"):"加载更早的会议")+'</button>':"");
}

const hearingIntakeMounts=new WeakMap();
function unmountIntakePanel(node) {
  const mode=hearingIntakeMounts.get(node);
  if(!mode) return;
  const ui=globalThis.NiumaBoardUI;
  if(mode==="hearing") ui?.unmountHearingPanel?.(node);
  else ui?.unmountImInbox?.(node);
  hearingIntakeMounts.delete(node);
}
// Returns true only when Vue claims ownership of the panel.
function mountIntakePanel(mode,node) {
  const ui=globalThis.NiumaBoardUI;
  const method=mode==="hearing"?"renderHearingPanel":mode==="im"?"renderImInbox":"";
  if(!method||typeof ui?.[method]!=="function"||!node) return false;
  if(hearingIntakeMounts.get(node)&&hearingIntakeMounts.get(node)!==mode) unmountIntakePanel(node);
  if(!hearingIntakeMounts.has(node)) node.replaceChildren();
  ui[method](node,mode==="hearing"?hearingVueModel():imInboxVueModel());
  hearingIntakeMounts.set(node,mode);
  return true;
}
function refreshMountedHearing() {
  const panel=view==="hearing"?$("advanced-panel"):null;
  return Boolean(panel&&hearingIntakeMounts.get(panel)==="hearing"&&mountIntakePanel("hearing",panel));
}
function hearingVueAnswer(row,request) {
  if(!request) return;
  const {mode,question}=request;
  if(mode==="model") return {title:"模型提炼 · "+request.label,modelText:request.text,empty:request.error??"正在提炼，不会改写原纪要…"};
  if(mode==="insights") return {title:"深度洞察",groups:hearingDeepGroups(row).map(([title,items])=>({title,items}))};
  const {title,items}=hearingAnswer(row,mode,question);
  const empty={summary:"这条纪要暂无可提炼内容。",followups:"纪要和关联待办中暂无明确的后续事项。",
    question:"当前纪要未找到相关依据。可以换个关键词，或打开原文核对。"}[mode];
  return {title,items,question:mode==="question"?question:undefined,empty};
}
function hearingVueModel() {
  const {items,loading,error,selected}=hearingRecords;
  const hasTaskIds=items.every(r=>Array.isArray(r.taskIds));
  const taskIds=new Set(hasTaskIds?items.flatMap(r=>r.taskIds.map(id=>"hearing-"+id)):[]);
  const meetingIds=new Set(items.map(r=>r.id));
  const imported=hasTaskIds?activeTasks().filter(t=>taskIds.has(t.id)||meetingIds.has(t.hearingRecordId)):[];
  const open=imported.filter(t=>!t.done).length;
  const searching=filteringHearingArchive(), source=searching?hearingSearch:hearingRecords;
  const months=new Map();
  for(const row of source.items) {
    const date=new Date(row.recordedAt),month=globalThis.NiumaBoardUI?.archiveMonthLabel?.(globalThis.NiumaBoardUI.intakeMonth(row.recordedAt))??hearingMonthFormat.format(date);
    if(!months.has(month)) months.set(month,[]);
    months.get(month).push({id:row.id,title:row.title,datetime:row.recordedAt,stamp:hearingListTimeFormat.format(date),match:row.match});
  }
  const row=hearingRecords.detail;
  let detail;
  if(row) {
    const [intro,...sections]=hearingSections(row.summary),chapters=sections.filter(c=>c.lines.length);
    const lead=chapters.find(c=>hearingConclusionTitle.test(c.title));
    const upstream=hearingSourceUrl(row.sourceUrl),local=hearingSourceUrl(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()?null:data.hearingSourceLinks?.[row.id]);
    const queue=hearingQueue(),state=hearingAssistantFor(row);
    const presets=[["insights","深度洞察"],["summary","提炼重点"],["followups","后续要做哪些事？"]];
    const fee="会议怎么谈授权和费用？";
    if(hearingBillingTerms.some(w=>row.summary.includes(w))) presets.push(["question",fee,fee]);
    detail={title:row.title,stamp:hearingDateFormat.format(new Date(row.recordedAt)),datetime:row.recordedAt,
      url:upstream||local,sourceEdit:upstream&&!(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite())?"":hearingSourceAction(upstream||local),canEdit:(Number.isSafeInteger(row.revision)||typeof row.revision==="string"&&/^[0-9a-f]{64}$/.test(row.revision)),
      intro,lead,body:chapters.filter(c=>c!==lead),model:row.aiSummary?.label,draft:state.draft,
      localOnly:typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite()&&!row.aiSummary,
      answer:hearingVueAnswer(row,state.request),presets:presets.map(([mode,label,question=""])=>({mode,label,question,
        active:Boolean(state.request?.preset&&state.request.mode===mode&&state.request.question===question)})),
      tasks:hearingLinkedTasks(row).map(remote=>{
        const t=hearingTaskPresentation(remote,queue), l=t.local;
        return {id:remote.id,title:t.title,status:t.status,tone:t.status==="已完成"?"done":t.status==="待完成"?"open":t.canCreate?"create":"muted",
          meta:[remote.manualLocal&&"手动补充",l&&listName(l.list),l?.projectId&&projectName(l.projectId),remote.assignee&&"负责人 "+remote.assignee,t.date&&"截止 "+t.date].filter(Boolean).join(" · "),
          local:l&&t.state!=="trash"?l.id:undefined,create:t.canCreate?(remote.taskCreated?"同步任务":"创建任务"):undefined};
      })};
  }
  return {title:hearingModuleName,intro:"查看会议纪要和原始听记，跟进会议待办。",needsOwner:hearingRecords.needsOwner&&!isPersonalHearing(),
    notice:error||(!items.length?(loading?"正在读取听记…":"暂无听记记录"):""),
    countText:items.length+" 条已加载听记 · "+(hasTaskIds?open+" 条未完成待办 · "+(imported.length-open)+" 条已完成":loading?"正在统计待办…":"待办统计暂不可用"),
    narrow:Boolean(hearingNarrowDetail&&selected),search:hearingSearch.draft,month:hearingSearch.month,
    months:[["","全部月份"],...hearingArchiveMonths().map(month=>[month,month.slice(0,4)+" 年 "+Number(month.slice(5))+" 月"])],
    results:{selected,groups:[...months].map(([month,rows])=>({month,rows})),loading:source.loading,
      detailNotice:hearingRecords.detailError||(selected?"正在读取会议纪要…":"选择一条会议记录查看详情。"),
      searchStatus:searching?(source.error?"搜索失败，可重试":source.loading?"正在搜索历史会议…":source.items.length?"已找到 "+source.items.length+" 条":"没有匹配的会议"):"",
      more:source.next||searching&&source.error?searching?(source.error?"重试搜索":"查看更多结果"):"加载更早的会议":""},detail};
}

function hearingPanel() {
  const intro="查看会议纪要和原始听记，跟进会议待办。";
  if(hearingRecords.needsOwner&&!isPersonalHearing()) {
    return pageHeading(hearingModuleName,intro)+'<section class="tool-tile"><form class="collab-form" id="hearing-login">'+
      field("所有者口令",'<input name="key" type="password" required autocomplete="current-password">',true)+
      '<button class="primary">连接并查看听记</button></form></section>';
  }
  const {items,loading,error,selected}=hearingRecords;
  const hasTaskIds=items.every(row=>Array.isArray(row.taskIds));
  const taskIds=new Set(hasTaskIds?items.flatMap(row=>row.taskIds.map(id=>"hearing-"+id)):[]);
  const meetingIds=new Set(items.map(row=>row.id));
  const imported=hasTaskIds?activeTasks().filter(task=>taskIds.has(task.id)||meetingIds.has(task.hearingRecordId)):[];
  const open=imported.filter(task=>!task.done);
  const taskCounts=hasTaskIds
    ?open.length+' 条未完成待办 <span aria-hidden="true">·</span> '+(imported.length-open.length)+' 条已完成'
    :loading?"正在统计待办…":"待办统计暂不可用";
  const counts='<span class="hearing-counts" role="status">'+items.length+' 条已加载听记 <span aria-hidden="true">·</span> '+taskCounts+'</span>';
  const status=error||(!items.length?(loading?"正在读取听记…":"暂无听记记录"):"");
  return pageHeading(hearingModuleName,intro)+
    '<div class="hearing-toolbar">'+counts+'</div>'+
    (status?'<p class="hearing-notice" role="status">'+esc(status)+'</p>':"")+
    '<div class="hearing-layout'+(hearingNarrowDetail&&selected?' hearing-detail-current':'')+'"><section class="tool-tile hearing-meetings" aria-label="会议记录"><h3>会议记录</h3>'+
    '<form id="hearing-search-form" class="hearing-search"><div class="hearing-search-input"><input type="search" id="hearing-search" name="query" maxlength="120" aria-label="搜索会议内容" placeholder="搜索纪要、待办或标题"'+attr("value",hearingSearch.draft)+'>'+
    '<button type="submit" class="icon-btn" aria-label="搜索会议" title="搜索会议">'+icon("search")+'</button></div>'+
    '<select name="month" id="hearing-archive-month" aria-label="按会议月份筛选" data-control-icon="calendar">'+
    options([["","全部月份"],...hearingArchiveMonths().map(month=>[month,month.slice(0,4)+" 年 "+Number(month.slice(5))+" 月"])],hearingSearch.month)+'</select></form>'+
    '<div id="hearing-meeting-results">'+hearingMeetingResults()+'</div></section>'+
    '<button type="button" class="secondary hearing-list-back" id="hearing-list-back">'+icon("left")+'会议记录</button>'+
    '<section class="tool-tile hearing-detail" id="hearing-detail" aria-label="听记详情" tabindex="-1">'+hearingDetail()+'</section></div>';
}

function renderHearingSearchResults(resetScroll=false) {
  const list=view==="hearing"?$("hearing-meeting-results"):null;
  if(!list) return;
  const scrollTop=resetScroll?0:list.querySelector(".hearing-records")?.scrollTop??0;
  if(!refreshMountedHearing()) list.innerHTML=hearingMeetingResults();
  const records=list.querySelector(".hearing-records");
  if(records) records.scrollTop=scrollTop;
}

const normalizeHearingArchive=text=>(text??"").normalize("NFKC").replace(/\s+/g," ").trim().toLowerCase();
async function readLegacyHearingMatches(items,terms,from,until,request) {
  const candidates=items.filter(row=>!isHearingRecordDeleted(row.id)&&(!from||row.recordedAt>=from&&row.recordedAt<until));
  if(!terms.length) return candidates;
  const matches=[];
  for(let offset=0;offset<candidates.length&&request===hearingSearchRequest;offset+=6) {
    const batch=await Promise.all(candidates.slice(offset,offset+6).map(async row=>{
      const title=normalizeHearingArchive(row.title);
      if(terms.every(term=>title.includes(term))) return row;
      let detail;
      try {detail=await collabApi("hearing/records?id="+encodeURIComponent(row.id));}
      catch(error) {if(error.status===404||error.status===410) return null;throw error;}
      const fields=[["纪要",detail.summary],...(detail.tasks??[]).filter(task=>task.status!=="cancelled").flatMap(task=>[
        ["待办",task.title],["待办",task.notes],["负责人",task.assignee]
      ])].map(([label,value])=>({label,text:(value??"").normalize("NFKC").replace(/\s+/g," ").trim()}));
      const full=[title,...fields.map(field=>field.text.toLowerCase())];
      if(!terms.every(term=>full.some(text=>text.includes(term)))) return null;
      for(const {label,text} of fields) {
        const position=terms.map(term=>text.toLowerCase().indexOf(term)).find(index=>index>=0);
        if(position===undefined) continue;
        const start=Math.max(0,position-16),end=Math.min(text.length,start+86);
        return {...row,match:{label,text:(start?"…":"")+text.slice(start,end)+(end<text.length?"…":"")}};
      }
      return row;
    }));
    matches.push(...batch.filter(Boolean));
  }
  return matches;
}
async function searchHearingArchive(query,month,more=false) {
  const start=more?hearingSearch.next:null;
  if(more&&hearingSearch.loading) return;
  const request=++hearingSearchRequest;
  if(!more) Object.assign(hearingSearch,{query,draft:query,month,items:[],next:null});
  Object.assign(hearingSearch,{loading:filteringHearingArchive(),error:""});
  renderHearingSearchResults(!more);
  if(!filteringHearingArchive()) return;
  const words=normalizeHearingArchive(query).split(/[\s,，、]+/).filter(Boolean);
  const first=month?parseDate(month+"-01"):null;
  const from=first?.toISOString();
  if(first) first.setMonth(first.getMonth()+1);
  const until=first?.toISOString();
  const filter="?q="+encodeURIComponent(query)+(from?"&from="+encodeURIComponent(from)+"&until="+encodeURIComponent(until):"");
  const matches=new Map();
  const cursors=new Set();
  let next=start;
  try {
    do {
      cursors.add(next);
      const path="hearing/records"+filter+(next?"&before="+encodeURIComponent(next):"");
      const page=await collabApi(path);
      if(request!==hearingSearchRequest) return;
      const rows=page.archiveSearch?page.items:await readLegacyHearingMatches(page.items,words,from,until,request);
      if(request!==hearingSearchRequest) return;
      for(const row of rows) if(!isHearingRecordDeleted(row.id)) matches.set(row.id,row);
      next=page.next;
      if(next&&cursors.has(next)) throw Error("分页未前进");
    } while(next&&matches.size<hearingSearchPageSize);
    const existing=new Map(hearingSearch.items.map(row=>[row.id,row]));
    for(const [id,row] of matches) if(!isHearingRecordDeleted(id)) existing.set(id,row);
    Object.assign(hearingSearch,{items:[...existing.values()],next});
  } catch {
    if(request===hearingSearchRequest) hearingSearch.error="搜索失败";
  } finally {
    if(request===hearingSearchRequest) {
      hearingSearch.loading=false;
      renderHearingSearchResults();
    }
  }
}

async function readHearingRecords(before) {
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone??"UTC";
  const query="hearing/records?taskIds=1"+(before?"&before="+encodeURIComponent(before):"&months=1&tz="+encodeURIComponent(zone));
  const {items,next,months}=await collabApi(query);
  const records=items.filter(row=>!isHearingRecordDeleted(row.id));
  // Older servers only include task links in each meeting's details.
  const legacy=records.filter(row=>!Array.isArray(row.taskIds));
  const disappeared=new Set();
  for(let offset=0;offset<legacy.length;offset+=6) {
    await Promise.all(legacy.slice(offset,offset+6).map(async row=>{
      try {
        const detail=await collabApi("hearing/records?id="+encodeURIComponent(row.id),undefined,5000);
        if(Array.isArray(detail.tasks)) row.taskIds=detail.tasks.map(task=>task.id);
      } catch(error) {
        if(error.status===404||error.status===410) disappeared.add(row.id);
      }
    }));
  }
  return {items:records.filter(row=>!disappeared.has(row.id)),next,months};
}

async function loadHearingRecords(more=false) {
  if(hearingRecords.loading) return;
  const cursor=more?hearingRecords.next:null;
  if(more&&!cursor) return;
  hearingRecords.loading=true;
  hearingRecords.error="";
  if(view==="hearing") renderPanel();
  let loaded=false;
  try {
    if(!more) await syncHearingDeletions();
    const {items,next,months}=await readHearingRecords(cursor);
    const existing=more?new Map(hearingRecords.items.map(row=>[row.id,row])):new Map();
    for(const row of items) if(!isHearingRecordDeleted(row.id)) existing.set(row.id,row);
    const ordered=[...existing.values()].sort(hearingNewestFirst);
    Object.assign(hearingRecords,{items:ordered,next,needsOwner:false});
    if(!more) hearingRecords.months=Array.isArray(months)?months:null;
    loaded=true;
    if(!more&&!(typeof isWorkbenchSqlite==="function"&&isWorkbenchSqlite())) {
      try { await importHearingInbox(); }
      catch(error) { if(error.status!==404) hearingRecords.error="待办同步失败："+error.message; }
    }
  } catch(error) {
    if(error.status===401&&!isPersonalHearing()) {
      hearingDetailRequest++;
      Object.assign(hearingRecords,{needsOwner:true,items:[],months:null,next:null,selected:"",detail:null,detailError:""});
      void searchHearingArchive("","");
    } else if(error.status===401) hearingRecords.error="请重启本机听记工作台，再刷新此页。";
    else hearingRecords.error=error.message;
  } finally {
    hearingRecords.loading=false;
    const badge=$("task-nav").querySelector('[data-view="hearing"] small');
    if(badge) badge.textContent=String(hearingRecords.items.length);
    if(view==="hearing") renderPanel();
  }
  if(!loaded||view!=="hearing"||more&&hearingRecords.selected) return;
  const selected=hearingRecords.selected||readTabState(hearingTabSelectionKey);
  const id=typeof selected==="string"&&selected&&!isHearingRecordDeleted(selected)?selected:hearingRecords.items[0]?.id;
  if(id) await showHearingRecord(id);
}

async function showHearingRecord(id,fromClick=false) {
  if(isHearingRecordDeleted(id)) return;
  if(fromClick) {
    hearingListScrollTop=$("advanced-panel").querySelector(".hearing-records")?.scrollTop??0;
    hearingNarrowDetail=true;
  }
  const request=++hearingDetailRequest;
  if(hearingRecords.selected!==id) {
    hearingAssistantState={};
    hearingRecords.detail=null;
  }
  Object.assign(hearingRecords,{selected:id,detailError:""});
  const updatePanel=()=>{
    if(view!=="hearing") return;
    const focused=document.activeElement?.dataset?.hearingRecord===id;
    renderPanel();
    if(focused||fromClick&&!hearingRecords.detail) {
      [...$("advanced-panel").querySelectorAll("[data-hearing-record]")].find(b=>b.dataset.hearingRecord===id)?.focus({preventScroll:true});
    }
  };
  updatePanel();
  try {
    const row=await collabApi("hearing/records?id="+encodeURIComponent(id));
    if(request!==hearingDetailRequest||isHearingRecordDeleted(id)) return;
    hearingRecords.detail=row;
    const listed=hearingRecords.items.find(item=>item.id===id);
    const taskIds=row.taskIds??row.tasks?.map(task=>task.id)??[];
    if(listed) listed.taskIds=taskIds;
    else {
      hearingRecords.items.push({id,title:row.title,recordedAt:row.recordedAt,taskIds});
      hearingRecords.items.sort(hearingNewestFirst);
      if(view==="hearing") renderNav();
    }
    saveTabState(hearingTabSelectionKey,id);
    try {
      if(saveHearingTasks(row.tasks??[],row)) render();
    } catch(error) {
      toast(error.message);
    }
    void acknowledgeHearingTasks(row.tasks??[]).catch(()=>{});
  } catch(error) {
    if(request!==hearingDetailRequest) return;
    if(error.status===401) return loadHearingRecords();
    if(error.status===404||error.status===410) {
      removeHearingRecord(id);
      render();
      if(view==="hearing"&&hearingRecords.items.length) await showHearingRecord(hearingRecords.items[0].id);
      return;
    }
    hearingRecords.detail=null;
    hearingRecords.detailError=error.message;
  }
  updatePanel();
  if(fromClick&&hearingNarrowDetail&&view==="hearing"&&globalThis.matchMedia?.("(max-width: 920px)").matches) {
    $("hearing-detail").focus({preventScroll:true});
    $("hearing-detail").scrollIntoView({block:"start"});
  }
}

function locateHearingTask(id) {
  if(!data.tasks.some(task=>task.id===id)) return toast("找不到这条任务");
  return locateWorkspaceTask(id);
}

document.addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button) return;
  if(button.dataset.view==="hearing") void loadHearingRecords();
  if(button.id==="hearing-list-back") {
    hearingAssistantState={};
    hearingNarrowDetail=false;
    renderPanel();
    const list=$("advanced-panel").querySelector(".hearing-records");
    if(list) list.scrollTop=hearingListScrollTop;
    [...$("advanced-panel").querySelectorAll("[data-hearing-record]")].find(item=>item.dataset.hearingRecord===hearingRecords.selected)?.focus({preventScroll:true});
  }
  if(button.id==="hearing-model-summary"&&hearingRecords.detail) void requestHearingModelSummary(hearingRecords.detail);
  if(button.id==="hearing-image"&&hearingRecords.detail) previewHearingMeetingImage(hearingRecords.detail);
  if(button.id==="hearing-delete"&&hearingRecords.detail) confirmHearingDeletion(hearingRecords.detail);
  if(button.id==="hearing-more") {
    if(filteringHearingArchive()) void searchHearingArchive(hearingSearch.query,hearingSearch.month,true);
    else void loadHearingRecords(true);
  }
  if(button.id==="hearing-search-clear") {
    void searchHearingArchive("","");
    $("hearing-search").value="";
    $("hearing-archive-month").value="";
    $("hearing-archive-month").dispatchEvent(new Event("change",{bubbles:true}));
    $("hearing-search").focus();
  }
  if(button.id==="hearing-manual-task"&&hearingRecords.detail) {
    const record=hearingRecords.detail;
    if(isHearingRecordDeleted(record.id)) return toast("原听记已删除，无法创建关联任务");
    const created=Date.now(), assignment=hearingAssignment({title:""});
    taskEditor(null,{...assignment,...hearingTaskStart(created),created,
      hearingRecordId:record.id,hearingRecordTitle:record.title});
  }
  if(button.dataset.taskHearingRecord||button.dataset.taskHearingLookup) void openTaskHearing(button);
  if(button.dataset.hearingRecord) void showHearingRecord(button.dataset.hearingRecord,true);
  if(button.dataset.hearingAssist&&hearingRecords.detail) {
    showHearingAnswer(hearingRecords.detail,button.dataset.hearingAssist,button.dataset.question??"",true);
  }
  if(button.id==="hearing-dismiss"&&hearingRecords.detail) {
    showHearingAnswer(hearingRecords.detail);
    $("hearing-question").focus();
  }
  if(button.dataset.hearingCreate&&hearingRecords.detail) {
    const row=(hearingRecords.detail.tasks??[]).find(item=>item.id===button.dataset.hearingCreate);
    if(row) {
      try {
        if(saveHearingTasks([row],hearingRecords.detail)) {render();toast("任务已创建");}
        void acknowledgeHearingTasks([row]).catch(()=>{});
      } catch(error) {toast(error.message);}
    }
  }
  if(button.dataset.hearingTask) locateHearingTask(button.dataset.hearingTask);
  if(button.dataset.hearingChapter) {
    const section=$(button.dataset.hearingChapter);
    section?.focus({preventScroll:true});
    section?.scrollIntoView({block:"start"});
  }
  if(button.id==="hearing-source-edit"&&hearingRecords.detail) editHearingSource(hearingRecords.detail);
  if(button.id==="hearing-edit"&&hearingRecords.detail) editHearingRecord(hearingRecords.detail);
});
document.addEventListener("keydown",event=>{
  const row=hearingRecords.detail;
  if(event.key==="Escape"&&!event.defaultPrevented&&event.target.closest?.(".hearing-assistant")&&row&&hearingAssistantFor(row).request) {
    event.preventDefault();
    showHearingAnswer(row);
    $("hearing-question")?.focus();
  }
});
document.addEventListener("input",event=>{
  if(event.target.id==="hearing-search") hearingSearch.draft=event.target.value;
  if(event.target.id==="hearing-question"&&hearingRecords.detail) hearingAssistantFor(hearingRecords.detail).draft=event.target.value;
});
document.addEventListener("change",event=>{
  if(event.target.id==="hearing-archive-month"&&event.target.value!==hearingSearch.month) {
    void searchHearingArchive($("hearing-search").value.trim(),event.target.value);
  }
});
document.addEventListener("submit",event=>{
  const form=event.target;
  if(form.id==="hearing-search-form") {
    event.preventDefault();
    const query=form.elements.query.value.trim();
    form.elements.query.value=query;
    void searchHearingArchive(query,form.elements.month.value);
    return;
  }
  if(form.id==="hearing-question-form"&&hearingRecords.detail) {
    event.preventDefault();
    const input=form.elements.question;
    const question=input.value.trim();
    if(!question) return reportInput(input,"请输入问题");
    const mode=/^(?:请|帮我)?(?:提炼|总结|概括)(?:一下|下)?(?:会议|纪要|重点|内容)*[?？。]?$/.test(question)?"summary":
      /^(?:会议|接下来|后续|下一步)(?:还|需要|要)?做(?:哪些|什么)事?[?？。]?$/.test(question)?"followups":"question";
    showHearingAnswer(hearingRecords.detail,mode,question);
    return;
  }
  if(form.id!=="hearing-login") return;
  event.preventDefault();
  void runCollabAction(event.submitter,async()=>{
    await collabApi("owner/login",{key:form.elements.key.value});
    hearingRecords.needsOwner=false;
    await loadHearingRecords();
  });
});

// Pause previously enabled scheduling while leaving saved reviews and notes intact.
try {
  const echoKey="niuma-hearing-echo-v1";
  const archive=JSON.parse(localStorage.getItem(echoKey));
  if(archive?.automatic||archive?.desktopNotifications) {
    localStorage.setItem(echoKey,JSON.stringify({...archive,automatic:false,desktopNotifications:false}));
  }
} catch { /* The meeting workspace can still open without storage access. */ }

toolsNav.push(["hearing",hearingModuleName,"note"]);
advanced.hearingCount=()=>hearingRecords.items.length;
panels.hearing=hearingPanel;
if(isPersonalHearing()) {
  const sync=()=>{if(!["hearing-question","hearing-search"].includes(document.activeElement?.id)) void loadHearingRecords();};
  globalThis.addEventListener?.("focus",sync);
  setInterval(()=>{if(document.visibilityState==="visible") sync();},60000);
}
function initializeHearingView() {
  if(view==="hearing"||isPersonalHearing()&&globalThis.location) void loadHearingRecords();
}

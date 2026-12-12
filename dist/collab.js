"use strict";

const collaboration = {overview:null, taskId:"", error:"", loading:false};
const isPersonalHearing=()=>document.body?.dataset?.hearingPersonal==="true";
const collabApi = async (path, body, timeout=30000) => {
  const response = await fetch("/api/collab/"+path,{
    ...(typeof AbortSignal!=="undefined"&&AbortSignal.timeout?{signal:AbortSignal.timeout(timeout)}:{}),
    ...(body === undefined ? {} : {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    })
  });
  const result=await response.json().catch(()=>({error:"当前地址未启用协作服务"}));
  if(!response.ok) throw Object.assign(new Error(result.error??"协作服务暂时不可用"),{status:response.status});
  return result;
};
async function refreshCollab() {
  if(collaboration.loading) return;
  collaboration.loading=true;
  try {
    collaboration.overview=await collabApi("overview");
    collaboration.error="";
  } catch(error) {
    collaboration.overview=null;
    collaboration.error=error.status===401?"":error.message;
  } finally {collaboration.loading=false;}
  if(view==="collab") renderPanel();
  if(view==="reports"&&collaboration.overview?.features?.hearing) void syncReportHearingTasks();
}
function hearingAssignment(row) {
  const norm=value=>String(value??"").normalize("NFKC").replace(/\s+/g,"").toLowerCase();
  const title=norm(row.title);
  const unique=rows=>rows.length===1?rows[0]:null;
  const projectHint=norm(row.projectName);
  const prefix=norm(row.title.split(/[：:]/,1)[0]);
  const index=typeof projectAssignmentIndex==="function"?projectAssignmentIndex():[];
  const direct=index.length?findProjectMatches(row,index):[];
  // The related meeting is provenance, not enough by itself to assign each of its tasks.
  const hint=projectHint?index.filter(({project})=>norm(project.name)===projectHint):[];
  const project=projectHint?hint.length===1&&(!direct.length||direct.length===1&&direct[0]===hint[0])?hint[0].project:null:
    direct.length===1?direct[0].project:null;
  const listHint=norm(row.listName);
  const names=[
    [/投标|招标|标书|方案|产品资料/, "投标与方案"],
    [/poc|复测|测试|验收/, "POC 与测试"],
    [/周报|复盘|培训|知识沉淀/, "周报与知识沉淀"],
    [/客户|现场|川航|四川航空/, "客户项目"]
  ];
  const lists=activeLists();
  const listByName=name=>unique(lists.filter(l=>norm(l.name)===norm(name)));
  const list=listHint?listByName(listHint):
    unique(lists.filter(l=>norm(l.name)===prefix))??
      listByName(names.find(([rule])=>rule.test(title))?.[1]??(project?"客户项目":""));
  return {list:list?.id??"",projectId:project?.id??""};
}
const isHearingRecordDeleted=id=>Boolean(id&&Object.hasOwn(data.hearingDeletedRecords??{},id));
function missingHearingTask(row) {
  return !isHearingRecordDeleted(row.recordId)&&["pending","imported"].includes(row.status)&&
    !data.tasks.some(task=>task.id==="hearing-"+row.id)&&
    !["completed","cancelled","restored-completed"].includes(hearingQueue()[row.id])&&
    localStorage.getItem("niuma-cleared-hearing-pilot-"+row.id)!=="1";
}
function hearingTaskStart(created,dueDate="") {
  const date=new Date(created);
  if(!Number.isFinite(date.getTime())) return {};
  const local=new Date(date.getTime()+8*3600000).toISOString();
  const startDate=local.slice(0,10);
  if(dueDate&&dueDate<startDate) return {};
  const startTime=local.slice(11,16);
  return {startDate,startTime};
}
function saveHearingTasks(items,record) {
  const tasks=[];
  const ids=new Set();
  for(const row of items) {
    const id="hearing-"+row.id;
    if(ids.has(id)||!missingHearingTask(row)) continue;
    const {list,projectId}=hearingAssignment(row);
    const notes=[row.assignee&&"负责人："+row.assignee,row.sourceRef&&"听记来源："+row.sourceRef,row.notes].filter(Boolean).join("\n");
    const created=Date.parse(row.created),hearingRecordId=row.recordId??record?.id;
    const task={id,title:row.title,list,projectId,priority:"none",date:row.dueDate??"",time:"",tags:"",milestone:false,done:false,notes,completedDate:"",created,
      ...hearingTaskStart(created,row.dueDate),...(hearingRecordId?{hearingRecordId,hearingRecordTitle:row.recordTitle??record?.title??""}:{})};
    planner?.record(task,"从听记导入任务",{initial:true});
    tasks.push(task);
    ids.add(id);
  }
  if(!tasks.length) return 0;
  // Avoid overwriting a task edit or restore from another tab.
  if(localStorage.getItem(key)!==lastWorkspaceValue) throw Error("工作台数据刚刚更新，请刷新页面后重试");
  const next={...data,tasks:[...data.tasks,...tasks]};
  saveWorkspace(next);
  data=next;
  return tasks.length;
}
async function acknowledgeHearingTasks(items) {
  for(const row of items) {
    if(isHearingRecordDeleted(row.recordId)||row.status!=="pending"||Object.hasOwn(hearingQueue(),row.id)) continue;
    const task=data.tasks.find(t=>t.id==="hearing-"+row.id);
    if(task) await collabApi("hearing/status",{id:row.id,status:task.done?"completed":"imported"});
  }
}
// Incoming records become regular local tasks only in the owner's workspace.
let hearingInboxRequest;
function importHearingInbox(pilotId,timeout) {
  hearingInboxRequest??=pullHearingInbox(pilotId,timeout).finally(()=>{hearingInboxRequest=null;});
  return hearingInboxRequest;
}
async function pullHearingInbox(pilotId,timeout) {
  const {items,clearHearingPilot}=await collabApi("hearing/inbox",undefined,timeout);
  if(localStorage.getItem(key)!==lastWorkspaceValue) throw Error("工作台数据刚刚更新，请刷新页面后重试");
  clearPreparedHearingWorkspace(clearHearingPilot??pilotId);
  const count=saveHearingTasks(items);
  if(count&&view==="reports") {
    renderNav();
    refreshReportAfterHearingImport();
  } else if(count) render();
  await acknowledgeHearingTasks(items);
  await flushHearingStatus();
  return count;
}
const hearingQueueKey="niuma-hearing-status-v1";
let hearingFlushing=false;
function hearingQueue() {
  try {return JSON.parse(localStorage.getItem(hearingQueueKey)??"{}");} catch {return {};}
}
async function flushHearingStatus() {
  if(hearingFlushing) return;
  hearingFlushing=true;
  try {
    let entry;
    while((entry=Object.entries(hearingQueue())[0])) {
      const [id,queued]=entry;
      const status=queued==="restored-completed"?"completed":queued;
      const reopen=queued==="restored-completed"||queued==="imported";
      try {await collabApi("hearing/status",{id,status,reopen},8000);}
      catch(error) {if(error.status!==404) break;}
      const current=hearingQueue();
      if(current[id]===queued) {delete current[id];localStorage.setItem(hearingQueueKey,JSON.stringify(current));}
    }
  } finally {hearingFlushing=false;}
}
function recordHearingChanges(before,after) {
  const current=hearingQueue(), next=new Map(after.map(t=>[t.id,t]));
  let changed=false;
  for(const t of before) {
    if(!t.id.startsWith("hearing-")) continue;
    const live=next.get(t.id);
    if(live&&live.done===t.done) continue;
    current[t.id.slice(8)]=live?(live.done?"completed":"imported"):"cancelled";changed=true;
  }
  if(changed) {localStorage.setItem(hearingQueueKey,JSON.stringify(current));void flushHearingStatus();}
}
function restoreHearingTask(task) {
  if(!task.id.startsWith("hearing-")||localStorage.getItem(key)!==JSON.stringify(data)) return;
  const queue=hearingQueue();
  queue[task.id.slice(8)]=task.done?"restored-completed":"imported";
  localStorage.setItem(hearingQueueKey,JSON.stringify(queue));
  void flushHearingStatus();
}
globalThis.addEventListener?.("online",()=>void flushHearingStatus());
void flushHearingStatus();
function clearPreparedHearingWorkspace(sampleId) {
  if(!/^[a-f0-9-]{36}$/.test(sampleId))return;
  const marker="niuma-cleared-hearing-pilot-"+sampleId;
  if(localStorage.getItem(marker)==="1")return;
  const next={...data,tasks:data.tasks.filter(task=>task.sample!==true&&task.id!=="hearing-"+sampleId)};
  saveWorkspace(next);
  data=next;
  localStorage.setItem(marker,"1");
  render();
}
const collabState = {sent:"待回复",replied:"待写回",reviewed:"已处理"};
const memberLabel = m=>[m.name,m.project,m.role].join(" · ");
function rankCollaborators(people,value) {
  const query=value.trim().toLocaleLowerCase();
  return people.filter(m=>m.active).map(person=>{
    const words=[person.project,...person.role.split(/[,、，\s]+/)].map(v=>v.toLocaleLowerCase()).filter(Boolean);
    const name=person.name.toLocaleLowerCase();
    const hit=(word)=>word.includes(query)||query.includes(word);
    return {person,score:(hit(name)?5:0)+words.filter(hit).length*2};
  }).filter(result=>!query||result.score>0).sort((a,b)=>b.score-a.score).map(result=>result.person);
}
function collabPanel() {
  const head=pageHeading("按需协作","选择接收人和共享正文，处理结果后由你写回本地任务。")+
    operationSteps("按需协作操作步骤",[
      "远程协作从双方都能打开的 HTTPS 工作台开始。输入部署时设置的所有者口令，点击「连接协作服务」。在 Mac 本机试用时，可以从菜单栏「罗盘 → 复制所有者口令」获取口令。",
      "常用联系人点击「邀请成员」，填写姓名、项目和角色。把生成的链接与一次性校验码分别交给对方，请对方先验证加入。只协作一次时，可直接在请求中选择「临时参与者」。",
      "点击「发起协作」，关联本地任务，选接收人并填写共享正文。点击「预览请求」，核对后点击「创建请求并取链接」，把链接发给对方。临时参与者还需要校验码。",
      "对方提交结果后，点「刷新回复」，打开对应请求并核对内容，最后点「确认写回任务备注」。"
    ]);
  if(!collaboration.overview) {
    return head+'<section class="tool-tile"><form class="collab-form" id="collab-login">'+
      field("所有者口令",'<input id="collab-key" type="password" required autocomplete="current-password">',true)+
      '<button class="primary">连接协作服务</button></form><p class="tool-empty" role="status">'+esc(collaboration.error)+'</p></section>';
  }
  const {members,requests,features}=collaboration.overview;
  return head+'<section class="tool-tile collab-card"><div class="tool-controls">'+
    '<button class="primary" id="collab-compose">发起协作</button><button class="secondary" id="collab-add">邀请成员</button>'+
    '<button class="secondary" id="collab-refresh">刷新回复</button></div></section>'+
    '<section class="tool-tile collab-card"><h3>协作通讯录</h3>'+
    (members.map(m=>'<div class="collab-row"><span>'+esc(memberLabel(m))+'</span>'+
      '<small>'+ (m.feishuLinked?"已绑定飞书":m.active?"已加入":"待验证")+'</small>'+
      '<button class="secondary" data-collab-reinvite="'+esc(m.id)+'">生成邀请</button>'+
      (m.active?'<button class="secondary" data-collab-revoke="'+esc(m.id)+'">撤销访问</button>':"")+'</div>').join("")||
      '<p class="tool-empty">暂无成员，可以先邀请一位同事。</p>')+'</section>'+
    '<section class="tool-tile collab-card"><h3>协作请求</h3>'+
    (requests.map(r=>'<div class="collab-row"><button class="tile-open" data-collab-result="'+esc(r.id)+'"><strong>'+esc(r.title)+
      '</strong><small>'+esc(r.recipient)+' · '+collabState[r.status]+(r.feishu?" · 飞书已通知":"")+'</small></button>'+
      (r.status==="sent"?'<button class="secondary" data-collab-link="'+esc(r.id)+'">取链接</button>':"")+'</div>').join("")||
      '<p class="tool-empty">暂无协作请求。</p>')+'</section>'+
    '<p class="tool-empty">'+(features?.feishu?"已接入飞书，需由成员本人在协作收件箱绑定。":"飞书可由工作台服务端接入。")+'</p>';
}
function showCollabLink(info,title) {
  const url=new URL(info.path,location.origin).href;
  modal(title,'<div class="collab-form">'+
    field("参与链接",'<input readonly value="'+esc(url)+'" id="collab-link">',true)+
    (info.proof?field("单独转交的校验码",'<input readonly value="'+esc(info.proof)+'" id="collab-proof">',true)+
      '<p class="tool-empty">邀请三天内可用。请把链接和校验码分别转交给指定的人。</p>':
      '<p class="tool-empty">把链接交给对方。对方用验证过的浏览器打开即可查看请求。</p>')+
    '</div>');
  $("collab-link").focus();
  $("collab-link").select();
}
function showMemberInvite() {
  modal("邀请成员",'<form class="collab-form" id="collab-invite">'+
    field("姓名",'<input name="name" maxlength="80" required>',true)+
    field("项目",'<input name="project" maxlength="80" required>',true)+
    field("角色标签",'<input name="role" maxlength="80" placeholder="例如：网络，研发" required>',true)+
    '<button class="primary">生成邀请</button></form>');
}
function composeCollab() {
  if(!collaboration.overview) { $("collab-key")?.focus();return; }
  if(!data.tasks.length) { toast("请先创建一条本地任务");return; }
  const task=data.tasks.find(t=>t.id===collaboration.taskId)??data.tasks[0];
  modal("发起协作",'<form class="collab-form" id="collab-compose-form">'+
    field("关联本地任务",'<select name="taskId" id="collab-task-select">'+options(data.tasks.map(t=>[t.id,t.title]),task.id)+'</select>',true)+
    field("查找协作者",'<input type="search" id="collab-find" maxlength="150" placeholder="例如：找川航负责网络的同事">',true)+
    field("接收人",'<select name="memberId" id="collab-people"></select>',true)+
    field("临时参与者姓名",'<input name="guestName" id="collab-guest-name" maxlength="80" required>',true)+
    '<p class="tool-empty">对方可看到任务标题和下方正文。请先检查共享内容。</p>'+
    field("共享正文",'<textarea name="detail" required maxlength="3000" rows="7" placeholder="例如：请确认验证结果和当前卡点。"></textarea>',true)+
    '<div class="tool-controls"><button class="secondary" type="button" id="collab-template">模板起草</button>'+
    (collaboration.overview.features?.ai?'<button class="secondary" type="button" id="collab-ai">AI 起草</button>':"")+
    '<button class="primary">预览请求</button></div>'+
    (collaboration.overview.features?.ai?'<p class="tool-empty">点击 AI 起草会将所选任务标题和当前共享正文提交给已配置的模型。</p>':"")+
    '<p id="collab-draft-status" class="tool-empty" role="status"></p></form>');
  fillRecipients();
  const draft=mode=>event=>runCollabAction(event.currentTarget,async()=>{
    const form=$("collab-compose-form");
    const input=form.elements.detail;
    const previous=input.value;
    const task=data.tasks.find(t=>t.id===form.elements.taskId.value);
    const result=await collabApi("assist",{kind:"draft",mode,title:task?.title,source:previous});
    if(!input.isConnected||input.value!==previous||form.elements.taskId.value!==task?.id) return;
    input.value=result.text;
    $("collab-draft-status").textContent=result.mode==="model"?"AI 草稿已生成，请核对内容。":"模板已填入，可继续编辑。";
    input.focus();
  });
  $("collab-template").onclick=draft("template");
  if($("collab-ai")) $("collab-ai").onclick=draft("model");
}
function fillRecipients() {
  const select=$("collab-people");
  const value=select.value;
  const people=rankCollaborators(collaboration.overview.members,$("collab-find").value);
  select.innerHTML=options([["","临时参与者"],...people.map(m=>[m.id,memberLabel(m)])],value);
  $("collab-guest-name").closest("label").hidden=Boolean(select.value);
  $("collab-guest-name").disabled=Boolean(select.value);
}
function confirmCollab(body,returnTo) {
  const person=collaboration.overview.members.find(m=>m.id===body.memberId);
  modal("预览请求",'<form class="collab-form" id="collab-confirm">'+
    '<p>接收人 <strong>'+esc(person?memberLabel(person):body.guestName)+'</strong></p>'+
    '<p>共享标题 <strong>'+esc(body.title)+'</strong></p>'+
    '<p class="collab-message">'+esc(body.detail)+'</p>'+
    '<div class="tool-controls"><button class="secondary" type="button" id="collab-back">返回编辑</button><button class="primary">创建请求并取链接</button></div></form>');
  $("collab-back").onclick=()=>{
    composeCollab();
    const form=$("collab-compose-form");
    form.elements.taskId.value=body.taskId;
    form.elements.guestName.value=body.guestName;
    form.elements.detail.value=body.detail;
    $("collab-find").value=returnTo;
    fillRecipients();
    form.elements.memberId.value=body.memberId;
    fillRecipients();
  };
  $("collab-confirm").onsubmit=e=>{
    e.preventDefault();
    runCollabAction(e.submitter,async()=>{
      const result=await collabApi("requests",body);
      await refreshCollab();
      if(result.path) showCollabLink(result,"协作请求已创建");
      else {dialog.close();toast("请求已创建，可在请求列表取链接");}
    });
  };
}
function writeCollabResult(r, text=r.reply.text) {
  const task=data.tasks.find(t=>t.id===r.taskId);
  if(!task) throw Error("找不到关联的本地任务，请先恢复本地数据。");
  if(!text.trim()) throw Error("请填写要写回的内容");
  if(!(task.collabApplied??[]).includes(r.id)) {
    const notes=[task.notes,"【协作回填 · "+r.recipient+"】\n"+text.trim()].filter(Boolean).join("\n\n");
    if(notes.length>3000) throw Error("写回会超过任务备注上限，当前结果可复制。");
    const updated={...task,notes,collabApplied:[...(task.collabApplied??[]),r.id]};
    planner.record(updated,"写回协作结果");
    const next={...data,tasks:data.tasks.map(t=>t.id===task.id?updated:t)};
    saveWorkspace(next);
    data=next;
  }
}
function confirmNotify(r,person) {
  modal("确认发送飞书通知",'<p>将向 <strong>'+esc(memberLabel(person))+
    '</strong> 的已绑定飞书账号发送协作入口。</p><div class="modal-foot">'+
    '<button class="secondary" id="collab-notify-cancel">取消</button><button class="primary" id="collab-notify-confirm">发送飞书通知</button></div>');
  $("collab-notify-cancel").onclick=()=>collabResult(r);
  $("collab-notify-confirm").onclick=e=>runCollabAction(e.currentTarget,async()=>{
    await collabApi("requests/notify",{id:r.id});
    await refreshCollab();
    collabResult(collaboration.overview?.requests.find(x=>x.id===r.id)??r);
    toast("飞书通知已发送");
  });
}
function collabResult(r) {
  if(!r) return;
  const person=collaboration.overview?.members.find(m=>m.id===r.memberId&&m.active);
  const canNotify=r.status==="sent"&&!r.feishu&&person?.feishuLinked&&collaboration.overview.features?.feishu;
  modal("协作结果",'<div class="collab-form"><strong>'+esc(r.title)+'</strong><small>'+esc(r.recipient)+' · '+collabState[r.status]+
    (r.reply?.source==="feishu"?" · 飞书回复":"")+'</small><p class="collab-message">'+esc(r.reply?.text??"对方还未回复。")+'</p>'+
    (r.feishu?'<p class="tool-empty">已发送飞书通知</p>':"")+
    (canNotify?'<button class="secondary" id="collab-notify">发送飞书通知</button>':"")+
    (r.reply?field("写回内容",'<textarea id="collab-result-text" maxlength="2800" rows="6">'+esc(r.reply.text)+'</textarea>',true)+
      (collaboration.overview?.features?.ai?'<button class="secondary" id="collab-summary">AI 归纳回复</button>'+
        '<p class="tool-empty">点击 AI 归纳会将任务标题和对方原始回复提交给已配置的模型。</p>':"")+
      '<button class="primary" id="collab-writeback">确认写回任务备注</button>':"")+'</div>');
  if(canNotify) $("collab-notify").onclick=()=>confirmNotify(r,person);
  if($("collab-summary")) $("collab-summary").onclick=e=>runCollabAction(e.currentTarget,async()=>{
    const input=$("collab-result-text");
    const old=input.value;
    const result=await collabApi("assist",{kind:"summary",mode:"model",id:r.id});
    if(input.isConnected&&input.value===old) {
      input.value=result.text;
      input.focus();
      toast("已归纳，请核对后再写回");
    }
  });
  if(r.reply) $("collab-writeback").onclick=e=>runCollabAction(e.currentTarget,async()=>{
    writeCollabResult(r,$("collab-result-text").value);
    try { await collabApi("requests/review",{id:r.id}); }
    catch(error) {throw Error("任务已写回本地，协作状态更新失败。再次确认可重试同步状态。");}
    dialog.close();
    await refreshCollab();
    toast("已写回本地任务");
  });
}
async function runCollabAction(button,fn) {
  if(button?.disabled) return;
  if(button) button.disabled=true;
  try { await fn(); }
  catch(error) { toast(error.message); }
  finally {if(button) button.disabled=false;}
}
document.addEventListener("input",e=>{if(e.target.id==="collab-find") fillRecipients();});
document.addEventListener("change",e=>{
  if(e.target.id==="collab-people") {
    const hide=Boolean(e.target.value);
    $("collab-guest-name").closest("label").hidden=hide;
    $("collab-guest-name").disabled=hide;
  }
});
document.addEventListener("submit",e=>{
  const form=e.target;
  if(!["collab-login","collab-invite","collab-compose-form"].includes(form.id)) return;
  e.preventDefault();
  const values=form.elements;
  if(form.id==="collab-login") runCollabAction(e.submitter,async()=>{
    await collabApi("owner/login",{key:$("collab-key").value});
    await refreshCollab();
    if(collaboration.taskId) composeCollab();
  });
  if(form.id==="collab-invite") runCollabAction(e.submitter,async()=>{
    const info=await collabApi("members",{name:values.name.value,project:values.project.value,role:values.role.value});
    await refreshCollab();
    showCollabLink(info,"成员邀请已创建");
  });
  if(form.id==="collab-compose-form") {
    const t=data.tasks.find(t=>t.id===values.taskId.value);
    if(!t) return toast("请选择本地任务");
    confirmCollab({title:t.title,taskId:t.id,memberId:values.memberId.value,guestName:values.guestName.value,
      detail:values.detail.value,clientId:uid()},$("collab-find").value);
  }
});
document.addEventListener("click",e=>{
  const btn=e.target.closest("button");
  if(!btn) return;
  const a=btn.dataset;
  if(a.view==="collab") {collaboration.taskId="";refreshCollab();}
  if(a.collabTask) {
    collaboration.taskId=a.collabTask;
    dialog.close();
    navigate("collab");
    if(collaboration.overview) composeCollab();
    else refreshCollab().then(()=>{if(view==="collab"&&collaboration.overview) composeCollab();});
  }
  if(btn.id==="collab-add") showMemberInvite();
  if(btn.id==="collab-compose") composeCollab();
  if(btn.id==="collab-refresh") refreshCollab();
  if(a.collabReinvite) runCollabAction(btn,async()=>showCollabLink(await collabApi("members/invite",{id:a.collabReinvite}),"成员邀请"));
  if(a.collabRevoke) {
    const person=collaboration.overview.members.find(m=>m.id===a.collabRevoke);
    modal("撤销成员访问",'<p>确认撤销 '+esc(person.name)+' 的访问权限，并解除飞书绑定？</p><div class="modal-foot">'+
      '<button class="secondary" id="revoke-cancel">取消</button><button class="primary" id="revoke-confirm">确认撤销</button></div>');
    $("revoke-cancel").onclick=()=>dialog.close();
    $("revoke-confirm").onclick=event=>runCollabAction(event.currentTarget,async()=>{
      await collabApi("members/revoke",{id:person.id});
      dialog.close();
      await refreshCollab();
    });
  }
  if(a.collabResult) collabResult(collaboration.overview.requests.find(r=>r.id===a.collabResult));
  if(a.collabLink) runCollabAction(btn,async()=>{
    const r=collaboration.overview.requests.find(x=>x.id===a.collabLink);
    const info=r.memberId?{path:"/collaborate.html"}:await collabApi("requests/invite",{id:r.id});
    showCollabLink(info,"协作请求链接");
  });
});
if(document.body?.dataset?.hearingPersonal!=="true") toolsNav.push(["collab","按需协作","spark"]);
panels.collab=collabPanel;
render();

if(!isPersonalHearing()&&globalThis.location?.hostname==="127.0.0.1")void refreshCollab();

const imSources={weixin:"微信机器人",wechat:"微信粘贴",dingtalk:"钉钉单聊"};
const imDeviceKey="niuma-im-device-v1";
const imReceiverKey="niuma-im-receiver-v1";
const imGroups={tasks:"任务记录",inbox:"待确认",archive:"已归档"};
const imGroupIcons={inbox:"inbox",tasks:"checkcircle",archive:"archive"};
const imInbox={items:[],counts:null,status:"",error:"",canImport:false,group:"tasks",page:1,pages:1,total:0,search:"",searchInput:"",source:"",month:"",months:[],
  selected:"",showDetail:false};
let imNavCount,imNavRequest,imNavIssued=0,imNavApplied=0;
function setImNavCount(value,stamp) {
  if(stamp<imNavApplied) return;
  imNavApplied=stamp;
  imNavCount=Number.isSafeInteger(value)&&value>0?value:undefined;
  const badge=$("task-nav")?.querySelector("[data-im-nav-count]");
  if(badge) {
    badge.hidden=imNavCount===undefined;
    badge.textContent=imNavCount??"";
  }
}
function refreshImNavCount() {
  if(imNavRequest||view==="im") return imNavRequest;
  const stamp=++imNavIssued;
  imNavRequest=collabApi("im/inbox?group=inbox&page=1",undefined,8000)
    .then(result=>setImNavCount(result.counts?.inbox,stamp))
    .catch(()=>setImNavCount(undefined,stamp))
    .finally(()=>{imNavRequest=null;});
  return imNavRequest;
}
const imEdits=new Map();
const imDate=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
const imDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"});
const imTime=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit"});
let imImportRequest,imInboxRequest,imCompletionTimer,imCompletionRequest,imCompletionStamp="";
function imSourceId(task) {
  return imSources[task?.imSource]&&/^im-[a-f0-9-]{36}$/.test(task.id)?task.id.slice(3):"";
}
function setImTaskDeleted(task,deleted) {
  const id=imSourceId(task);
  if(!id) return;
  const known=new Set(data.imDeletedTaskIds??[]);
  if(deleted) known.add(id);else known.delete(id);
  data.imDeletedTaskIds=[...known];
}
function imTaskStates(tasks,deleted=[]) {
  const states=new Map();
  for(const id of deleted) states.set(id,{id,deleted:true});
  for(const task of tasks) {
    const id=imSourceId(task);
    if(id) states.set(id,{id,done:Boolean(task.done)});
  }
  return [...states.values()].sort((a,b)=>a.id.localeCompare(b.id));
}
function scheduleImCompletionSync(tasks) {
  if(!globalThis.location||!tasks.some(task=>imSourceId(task))&&!(data.imDeletedTaskIds??[]).length) return;
  clearTimeout(imCompletionTimer);
  imCompletionTimer=setTimeout(()=>{
    if(view==="im") void refreshImInbox(true);
    else syncImInBackground();
  },400);
}
async function syncImCompletion(device) {
  const states=imTaskStates(data.tasks,data.imDeletedTaskIds);
  const stamp=JSON.stringify(states);
  if(!states.length||stamp===imCompletionStamp) return 0;
  if(imCompletionRequest) return imCompletionRequest;
  imCompletionRequest=(async()=>{
    let changed=0;
    for(let i=0;i<states.length;i+=200) {
      const result=await collabApi("im/task-states",{device,items:states.slice(i,i+200)});
      changed+=result.changed;
    }
    imCompletionStamp=stamp;
    return changed;
  })().finally(()=>{imCompletionRequest=null;});
  return imCompletionRequest;
}
function imDevice() {
  let id=localStorage.getItem(imDeviceKey);
  if(!id) {id=uid();localStorage.setItem(imDeviceKey,id);}
  return id;
}
function imTaskFromRow(row) {
  const {title,date,time,remindAt}=row.draft;
  const source=imSources[row.source];
  const notes=source+"原文\n"+row.text+(row.draft.period&&!row.draft.time&&!row.draft.remindAt?"\n时段："+row.draft.period+"（未指定具体时间）":"");
  const project=isPrivateWorkspaceTask({title})?null:matchTaskProject({title,notes},projectAssignmentIndex());
  const list=project?activeLists().find(item=>item.id==="project")?.id??"":"";
  const task={...defaultRow(),id:"im-"+row.id,title,date,time,list,projectId:project?.id??"",notes,
    sample:false,tags:"",imSource:row.source,created:Date.parse(row.created)};
  if(remindAt) task.reminders=[{id:"im",kind:"at",at:remindAt}];
  planner.record(task,"从"+source+"记录任务",{initial:true});
  return task;
}
function importImInbox() {
  imImportRequest??=pullImInbox().finally(()=>{imImportRequest=null;});
  return imImportRequest;
}
async function pullImInbox() {
  const device=imDevice();
  let added=0;
  for(;;) {
    const {items,canImport,canSyncCompleted}=await collabApi("im/inbox?pending=1&device="+encodeURIComponent(device));
    if(!items.length) return added+(canImport&&canSyncCompleted?await syncImCompletion(device).catch(()=>0):0);
    if(localStorage.getItem(key)!==lastWorkspaceValue) throw Error("工作台刚刚在其他标签页更新，请刷新后再同步");
    const receipts=new Set(data.imImportReceipts??[]);
    const current=new Set(data.tasks.map(task=>task.id));
    const tasks=[];
    for(const row of items) {
      if(receipts.has(row.id)||data.imDeletedTaskIds?.includes(row.id)) continue;
      if(!current.has("im-"+row.id)) tasks.push(imTaskFromRow(row));
      receipts.add(row.id);
    }
    if(tasks.length||receipts.size!==(data.imImportReceipts?.length??0)) {
      const next={...data,tasks:[...data.tasks,...tasks],imImportReceipts:[...receipts]};
      saveWorkspace(next);
      data=next;
      added+=tasks.length;
      if(view==="reports") {
        renderNav();
        refreshReportAfterHearingImport();
      } else render();
    }
    for(const {id} of items) await collabApi("im/ack",{id,device});
    if(items.length<50) return added+(canImport&&canSyncCompleted?await syncImCompletion(device).catch(()=>0):0);
  }
}
function refreshImInbox(afterChange=false,background=false) {
  if(imInboxRequest) return afterChange?imInboxRequest.then(()=>refreshImInbox()):imInboxRequest;
  imInboxRequest=readImInbox(background).finally(()=>{imInboxRequest=null;});
  return imInboxRequest;
}
async function readImInbox(background) {
  let redraw=true,stamp=++imNavIssued;
  const {group,page,search,source,month}=imInbox;
  const current=()=>group===imInbox.group&&page===imInbox.page&&search===imInbox.search&&source===imInbox.source&&month===imInbox.month;
  try {
    const path="im/inbox?"+new URLSearchParams({device:imDevice(),group,page,q:search,source,month});
    let result=await collabApi(path);
    if(!result.counts) throw Object.assign(Error(),{status:404});
    if(result.canImport) {
      const count=await importImInbox();
      if(count||result.items.some(row=>row.status==="ready")) {
        stamp=++imNavIssued;
        result=await collabApi(path);
      }
    }
    setImNavCount(result.counts?.inbox,stamp);
    if(!current()) {redraw=false;return;}
    const {items,counts,pages,canImport,dingtalk}=result;
    const update={items,counts,pages,months:result.months??[],page:result.page,total:result.total??counts[group],canImport,
      status:dingtalk,weixin:result.weixin,autoCreate:result.autoCreate,autoAi:result.autoAi,canDeleteArchive:result.canDeleteArchive===true,canArchiveImported:result.canArchiveImported===true,aiConfigured:result.imAiConfigured===true,error:""};
    if(background&&Object.keys(update).every(key=>JSON.stringify(update[key])===JSON.stringify(imInbox[key]))) {
      redraw=false;
      return;
    }
    if(!items.some(row=>row.id===imInbox.selected)) {
      imInbox.selected=items[0]?.id??"";
      imInbox.showDetail=false;
    }
    Object.assign(imInbox,update);
  } catch(error) {
    setImNavCount(undefined,stamp);
    if(!current()) {redraw=false;return;}
    const outdated=error.status===404||error.status===401&&isPersonalHearing();
    const kind=outdated?"upgrade":error.status===401?"login":"unavailable";
    Object.assign(imInbox,{error:kind,items:[],counts:null,canImport:false,status:""});
    if(kind==="login") imEdits.clear();
  } finally {
    if(redraw&&view==="im") renderImPanel(background);
  }
}
function renderImPanel(preserveScroll=false) {
  const panel=$("advanced-panel");
  const scroll=preserveScroll?panel.querySelector(".im-rows")?.scrollTop:0;
  const previousSource=preserveScroll?panel.querySelector(".im-task-source[open]")?.dataset.sourceMessage:"";
  renderPanel();
  const source=previousSource?panel.querySelector(".im-task-source"):null;
  if(source&&source.dataset.sourceMessage===previousSource) source.open=true;
  const rows=panel.querySelector(".im-rows");
  if(rows&&scroll) rows.scrollTop=scroll;
}
function showImGroup(group,page=1,selected="") {
  if(group!==imInbox.group) imInbox.month="";
  Object.assign(imInbox,{group,page,selected,showDetail:Boolean(selected)});
  return refreshImInbox(true);
}
function imSourceMark(source) {
  const wechat=source==="wechat"||source==="weixin";
  return '<span class="im-mark '+(wechat?"im-wechat":"im-ding")+'" aria-hidden="true">'+icon(wechat?"chat":"bolt")+'</span>';
}
function imEmptyNotice(glyph,title,detail="",action="") {
  return '<section class="im-first"><span class="im-empty-icon" aria-hidden="true">'+glyph+
    '</span><div class="im-empty-copy" role="status"><h2>'+title+'</h2>'+(detail?'<p>'+detail+'</p>':"")+
    '</div>'+(action?'<div class="im-empty-action">'+action+'</div>':"")+'</section>';
}
function imEmptyState() {
  if(imInbox.search||imInbox.source||imInbox.month) {
    return imEmptyNotice(icon("search"),"没有匹配的消息","试试其他关键词、月份或消息来源。");
  }
  if(imInbox.group==="inbox") {
    const state=imInbox.weixin?.state;
    const needsBind=state==="unbound"||state==="expired";
    const intro=needsBind?"扫码后，发给微信 ClawBot 的消息会自动收进来。":
      state==="retrying"?"微信暂时断开，罗盘正在重连。":state?"收到需要核对的消息后，会在这里显示。":"重启罗盘服务后即可连接微信机器人。";
    return imEmptyNotice(icon("chat"),needsBind?"连接微信机器人":"暂时没有待确认消息",intro,
      needsBind?listButton(state==="expired"?"重新扫码":"扫码连接","im-weixin-welcome","chat",true):
        imInbox.counts?.archive?'<button type="button" class="secondary" data-im-group="archive">'+icon("archive")+'查看已归档</button>':"");
  }
  const archive=imInbox.group==="archive";
  return imEmptyNotice(icon(archive?"archive":"checkcircle"),archive?"还没有归档消息":"还没有任务记录",
    archive?"手动归档，以及完成或删除任务后的来源消息会保存在这里。":"消息转成任务后，可在这里查看任务进度和原文。",
    !archive&&imInbox.counts?.inbox?'<button type="button" class="secondary" data-im-group="inbox">'+icon("inbox")+'查看 '+imInbox.counts.inbox+' 条待确认</button>':
    !archive&&["unbound","expired"].includes(imInbox.weixin?.state)?listButton(imInbox.weixin.state==="expired"?"重新扫码":"扫码连接","im-weixin-welcome","chat",true):"");
}
function imMessageList() {
  const {items,page,pages,selected}=imInbox;
  const tasks=new Map(data.tasks.filter(task=>task.imSource).map(task=>[task.id,task]));
  let lastDay="";
  const rows=items.map(row=>{
    const task=tasks.get("im-"+row.id);
    const title=task?.title??row.draft.title;
    const date=new Date(row.created);
    const day=imDay.format(date);
    const header=day===lastDay?"":'<h3 class="im-day">'+esc(day)+'</h3>';
    lastDay=day;
    const meta=imSources[row.source]+(row.archiveReason==="task-completed"?" · 完成后归档":row.status==="ready"?" · 待同步":row.automatic?(row.automaticMethod==="ai"?" · AI 辅助创建":" · 自动创建"):"");
    return header+'<button type="button" class="im-row"'+attr("data-im-select",row.id)+' aria-pressed="'+(selected===row.id)+'">'+
      imSourceMark(row.source)+'<span class="im-copy"><strong>'+esc(title)+'</strong><span class="im-snippet">'+
      esc(meta)+'</span>'+(row.match?'<span class="hearing-search-match im-match"><b>'+esc(row.match.label)+'</b> '+esc(row.match.text)+'</span>':"")+
      '</span><time>'+esc(imTime.format(date))+'</time></button>';
  }).join("");
  return '<section class="im-list" aria-label="消息列表"><div class="im-rows">'+rows+'</div>'+
    (pages>1?'<div class="im-pagination"><button class="secondary" id="im-prev" aria-label="上一页"'+
    (page===1?' disabled':'')+'>'+icon("left")+'</button><span>第 '+page+' / '+pages+' 页</span>'+
    '<button class="secondary" id="im-next" aria-label="下一页"'+(page===pages?' disabled':'')+'>'+icon("right")+'</button></div>':"")+'</section>';
}
function imSearchForm() {
  const {source,month,months,searchInput,search,total}=imInbox;
  const filtering=Boolean(search||source||month);
  const monthOptions=[...new Set(month?[...months,month]:months)].sort().reverse();
  return '<form class="im-search" id="im-search-form" role="search" aria-label="搜索消息">'+
    '<div class="im-search-box"><label><input type="search" name="query" aria-label="搜索消息内容" '+
    'placeholder="搜索消息原文或任务标题" maxlength="120"'+attr("value",searchInput)+'></label>'+
    '<button class="icon-btn im-search-submit" type="submit" aria-label="搜索消息" title="搜索消息">'+icon("search")+'</button></div>'+
    '<select name="month" aria-label="消息月份" data-control-icon="calendar">'+
    options([["","全部月份"],...monthOptions.map(value=>[value,value.slice(0,4)+" 年 "+Number(value.slice(5))+" 月"])],month)+'</select>'+
    '<select name="source" aria-label="消息来源">'+options([["","全部来源"],["weixin",imSources.weixin],["dingtalk",imSources.dingtalk]],source)+'</select></form>'+
    (filtering?'<div class="hearing-search-status im-search-status"><span role="status">'+(total?"已找到 "+total+" 条":"没有匹配的消息")+
      '</span><button type="button" class="hearing-search-clear" data-im-clear>清除搜索</button></div>':"");
}
function imConversion(row) {
  const {title,date,time,remindAt}=imEdits.get(row.id)??row.draft;
  return '<form id="im-convert-form"'+attr("data-message",row.id)+'>'+
    '<div class="fields">'+
    field("任务名称",'<input name="title" maxlength="120" required'+attr("value",title)+'>',true)+
    field("截止日期",'<input type="date" name="date"'+attr("value",date)+'>')+
    field("截止时间",'<input type="time" name="time"'+attr("value",time)+'>')+
    field("提醒时间",'<input type="datetime-local" name="remindAt"'+attr("value",remindAt)+'>',true)+
    '</div><div class="im-actions"><button type="button" id="im-archive" class="secondary">'+icon("archive")+
    '归档</button><button type="submit" class="primary">'+icon("checkcircle")+'转成任务</button></div></form>';
}
function imDetail(row) {
  const task=data.tasks.find(item=>item.id==="im-"+row.id);
  let action;
  if(row.status==="review") {
    const outcomes={unconfigured:"尚未配置消息提取模型",unclear:"AI 补判后仍无法确定待办",evidence:"AI 补判结果缺少可核对的日期或行动",failed:"AI 模型调用失败"};
    const reason=outcomes[row.aiOutcome];
    action=(reason?'<p class="settings-note im-ai-outcome">'+icon("spark")+esc(reason)+' · 留待确认</p>':"")+imConversion(row);
  }
  else if(row.status==="archived") {
    const finished=row.archiveReason==="task-completed",deleted=row.archiveReason==="task-deleted";
    action='<div class="im-result im-archived-result">'+(finished?
      '<span class="im-task-status is-done">'+icon("checkcircle")+'任务完成 · 自动归档</span>':deleted?'<span class="im-task-status">'+icon("archive")+'任务已删除 · 自动归档</span>':"")+
      '<footer class="im-actions im-archive-actions">'+
      (finished?(task?'<button class="secondary" type="button" data-im-task-action="locate"'+attr("data-im-row",row.id)+'>查看已完成任务'+icon("right")+'</button>':
        '<button class="secondary" type="button" data-im-task-action="search"'+attr("data-im-row",row.id)+'>按标题查找任务</button>'):
        deleted?"":listButton(row.archivedFrom==="imported"?"恢复到任务记录":"恢复到待确认","im-restore","restore"))+
      (imInbox.canDeleteArchive?'<button type="button" class="im-archive-delete" id="im-delete-archive">'+icon("trash")+'删除消息</button>':"")+'</footer></div>';
  }
  else {
    const ready=row.status==="ready", canSync=ready&&imInbox.canImport;
    const caption=task?(task.done?"已完成":"待完成"):ready?"待同步":"当前工作区未找到任务";
    const context=task?listName(task.list)+(task.projectId?" · "+projectName(task.projectId):""):
      ready?(canSync?"任务已识别，可以同步到当前工作区。":"请在原接收设备打开牛马罗盘同步。"):
      "消息已转过任务。可在当前工作区按标题查找，或回原接收工作区查看。";
    const actionKind=task?"locate":canSync?"sync":ready?"settings":"search";
    const label=task?"跳转到任务":canSync?"同步并定位":ready?"查看接收设置":"按标题查找任务";
    const dates=task??row.draft;
    const due=dates.date?'<p class="im-task-due">'+icon("calendar")+'<span>截止 '+esc(dates.date.replaceAll("-","/")+
      (dates.time?" "+dates.time:row.draft.period&&dates.date===row.draft.date?" "+row.draft.period+"（未指定几点）":""))+'</span></p>':"";
    action='<div class="im-result"><h2>'+esc(task?.title??row.draft.title)+'</h2>'+
      '<p class="im-task-context">'+esc(context)+'</p>'+due+'<div class="im-actions im-task-footer">'+
      '<span class="im-task-status'+(task?.done?" is-done":ready?" is-pending":"")+'">'+icon(task?.done?"checkcircle":ready?"clock":task?"layers":"search")+caption+'</span>'+
      '<div class="im-task-buttons">'+
      (row.status==="imported"&&imInbox.canArchiveImported?listButton("归档消息","im-archive","archive"):"")+
      '<button class="'+(task||canSync?"primary":"secondary")+'" type="button"'+attr("data-im-task-action",actionKind)+
      attr("data-im-row",row.id)+'>'+icon(actionKind==="search"?"search":"right")+label+'</button></div></div></div>';
  }
  const showTaskFirst=row.status==="ready"||row.status==="imported";
  const original='<blockquote class="im-original">'+esc(row.text)+'</blockquote>';
  const content=showTaskFirst?action+'<details class="im-task-source"'+attr("data-source-message",row.id)+'><summary>'+
    icon("note")+'消息原文'+icon("down")+'</summary>'+original+'</details>':
    '<h2 class="im-original-title">消息原文</h2>'+original+action;
  return '<section class="im-detail" aria-label="消息详情"><button type="button" class="im-back secondary" id="im-back">'+icon("left")+
    '消息列表</button><div class="im-meta">'+imSourceMark(row.source)+imSources[row.source]+'<time>'+
    esc(imDate.format(new Date(row.created)))+'</time></div>'+content+'</section>';
}
function imInboxPanel() {
  const {group,counts,items,showDetail,error,selected}=imInbox;
  if(!counts) {
    const heading=pageHeading("消息收件箱");
    if(!error) return heading+'<p class="tool-empty" role="status">正在读取消息…</p>';
    const reason={
      upgrade:["收件服务需要更新","请在 Mac 上重启「牛马罗盘听记工作台」，再重新加载。"],
      login:["连接工作台","验证身份后即可查看和处理消息。"],
      unavailable:["暂时无法读取消息","请检查工作台连接后重试。"]
    }[error];
    return heading+imEmptyNotice(icon("inbox"),reason[0],reason[1],
      error==="login"?listButton("连接工作台","im-connect","",true):listButton("重新加载","im-refresh","",true));
  }
  const intro=imInbox.autoCreate===true?(imInbox.autoAi&&imInbox.aiConfigured?"先按规则建任务，必要时由 AI 补判，仍不明确的留待确认。":"明确的待办自动转任务，其余留在待确认。"):
    imInbox.autoCreate===false?"自动建任务已关闭，收到的消息先进入待确认。":"集中查看待确认消息、任务记录和已归档消息。";
  const heading=pageHeading("消息收件箱",intro,
    imInbox.weixin?.outbound?listButton("发到微信","im-weixin-compose","chat",true):"");
  const row=items.find(item=>item.id===selected)??items[0];
  return heading+'<div class="im-workbench"><div class="im-toolbar"><div class="im-tabs" role="group" aria-label="消息分类">'+
    Object.entries(imGroups).map(([id,label])=>'<button type="button"'+attr("data-im-group",id)+
      ' aria-pressed="'+(id===group)+'"><span class="im-tab-icon">'+icon(imGroupIcons[id])+'</span>'+
      '<span class="im-tab-label">'+label+'</span><small'+attr("data-empty",counts[id]===0?"true":null)+
      attr("data-attention",id==="inbox"&&counts[id]>0?"true":null)+'>'+counts[id]+'</small></button>').join("")+'</div>'+
    '<button class="icon-btn" id="im-refresh" aria-label="刷新消息" title="刷新消息">'+icon("restore")+'</button></div>'+
    (counts[group]||imInbox.search||imInbox.source||imInbox.month?imSearchForm():"")+(row?'<div class="im-columns'+(showDetail?" im-show-detail":"")+'">'+imMessageList()+imDetail(row)+'</div>':imEmptyState())+'</div>';
}
function openWeixinComposer(prefill="") {
  modal("发到我的微信",'<form class="collab-form" id="im-weixin-send"><p class="settings-note">只发送给当前绑定的本人微信，不发群、不发给联系人。</p>'+
    field("消息内容",'<textarea name="text" rows="4" maxlength="2000" disabled>'+esc(prefill)+'</textarea>',true)+
    '<p role="status" id="im-send-status" class="settings-note">正在检查微信连接…</p>'+
    '<div class="modal-foot"><button type="button" class="secondary" id="im-send-test" disabled>发送测试</button>'+
    '<button class="primary" type="submit" disabled>'+icon("chat")+'发送到微信</button></div></form>');
  const form=$("im-weixin-send"), notice=$("im-send-status"), input=form.elements.text;
  const test=$("im-send-test"), submit=form.querySelector('[type="submit"]');
  const active=()=>dialog.open&&form.isConnected;
  const availability={
    unbound:"请在「个人设置 → 消息与通知 → 消息接入」连接个人微信。",
    "needs-message":"请先用已绑定的微信给 ClawBot 发一条消息，再重新打开这里。",
    connecting:"微信正在连接，请稍后重试。"
  };
  const output={
    accepted:"微信接口已接收。请在 ClawBot 对话里查看。",
    unknown:"暂无法确认是否送达。请先查看微信，避免重复发送。",
    sending:"正在发送，请先在微信查看。",
    expired:"微信授权已失效，请在个人设置的「消息接入」重新扫码。",
    rejected:"微信拒绝了这次发送。请先在 ClawBot 对话发一条新消息，再重试。"
  };
  async function send(testOnly) {
    if(test.disabled||submit.disabled) return;
    const text=input.value.trim();
    if(!testOnly&&!text) return reportInput(input,"请输入消息内容");
    test.disabled=submit.disabled=input.disabled=true;
    notice.textContent="正在发送…";
    const id=uid();
    try {
      const result=await collabApi("im/weixin/send",testOnly?{id,test:true}:{id,text},16000);
      if(!active()) return;
      notice.textContent=output[result.status]??output.unknown;
      if(result.status==="accepted"&&!testOnly) input.value="";
      if(!["accepted","rejected"].includes(result.status)) return;
    } catch(error) {
      if(!active()) return;
      notice.textContent=error.status>=400&&error.status<500?error.message:output.unknown;
      return;
    }
    test.disabled=submit.disabled=input.disabled=false;
  }
  form.onsubmit=event=>{event.preventDefault();void send(false);};
  test.onclick=()=>void send(true);
  void collabApi("im/weixin/outbound",undefined,8000).then(result=>{
    if(!active()) return;
    if(result.outbound!=="ready") {
      notice.textContent=availability[result.outbound]??"当前版本暂未启用微信发送。";
      return;
    }
    notice.textContent=prefill?"确认下方内容后发送，不会附带任务备注或听记原文。":"可以先发一条不含工作内容的测试消息。";
    test.disabled=submit.disabled=input.disabled=false;
    input.focus();
  }).catch(()=>{if(active())notice.textContent="暂时无法读取微信连接，请稍后重试。";});
}
const wechatDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"});
let wechatReminderSource=false,wechatReminderSignature="",wechatReminderSync,needsWechatReminderSync=false;
function wechatReminderRows(workspace=data) {
  const todayChina=wechatDay.format(Date.now());
  return workspace.tasks.flatMap(task=>{
    const list=workspace.lists.find(item=>item.id===task.list);
    if(task.sample||isStarterReportTask(task)||list?.deletedAt||(list?.archivedAt&&!task.done)||
      (task.done&&task.completedDate!==todayChina)) return [];
    if(!task.title?.trim()||!task.id||task.id.length>240) return [];
    const personal=isPrivateWorkspaceTask(task,workspace);
    const touched=[task.created,...(task.activity??[]).map(entry=>entry.when)]
      .some(when=>Number.isFinite(when)&&when>0&&when<8640000000000000&&wechatDay.format(when)===todayChina);
    const work=!personal&&Boolean(list||workspace.projects?.some(project=>project.id===task.projectId));
    if(!work&&!task.date&&!task.startDate) return [];
    return [{id:task.id,title:task.title.trim().slice(0,240),date:task.date||"",start:task.startDate||"",
      completed:task.completedDate||"",time:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(task.time)?task.time:"",done:Boolean(task.done),work,touched}];
  });
}
async function enableWechatReminderSync() {
  const result=await collabApi("im/weixin/reminders?device="+encodeURIComponent(imDevice()),undefined,8000);
  wechatReminderSource=result.enabled===true&&result.source===true;
  if(wechatReminderSource) scheduleWechatReminderSync(); else wechatReminderSignature="";
  return result;
}
function scheduleWechatReminderSync(workspace=data) {
  if(!wechatReminderSource||localStorage.getItem(key)!==lastWorkspaceValue) return;
  if(wechatReminderSync) {needsWechatReminderSync=true;return;}
  const rows=wechatReminderRows(workspace);
  const signature=JSON.stringify([wechatDay.format(Date.now()),rows]);
  if(signature===wechatReminderSignature) return;
  wechatReminderSync=collabApi("im/weixin/reminders/sync",{device:imDevice(),rows},12000)
    .then(result=>{
      wechatReminderSource=result.enabled===true&&result.source===true;
      if(wechatReminderSource) wechatReminderSignature=signature;
    }).catch(()=>{}).finally(()=>{
      wechatReminderSync=null;
      if(needsWechatReminderSync) {needsWechatReminderSync=false;scheduleWechatReminderSync();}
    });
}
function openWechatReminders(back) {
  settingsSubpage("微信通知",'<div id="wechat-reminders-host"><p role="status" class="settings-note">正在读取通知设置…</p></div>');
  const host=$("wechat-reminders-host"), active=()=>dialog.open&&host.isConnected;
  const goBack=back?'<button type="button" class="secondary" id="wechat-notification-back">返回</button>':"";
  void enableWechatReminderSync().then(cfg=>{
    if(!active()) return;
    const checked=value=>value?" checked":"";
    const state={accepted:"微信已接收",unknown:"送达未确认，不自动重发",rejected:"微信拒绝发送",expired:"微信授权失效"};
    const recent=cfg.last?"最近一次："+imDate.format(cfg.last.at)+" · "+(state[cfg.last.status]??"状态待确认"):"还没有自动发送记录";
    const source=cfg.enabled?(cfg.source?"本浏览器是任务同步来源。":"自动通知正在使用另一台设备的数据；在这里保存将切换同步来源。"):"目前未开启自动发送。";
    host.innerHTML='<form id="wechat-reminders-form" class="collab-form">'+
      '<p class="settings-note">北京时间，只发到你已绑定的微信。关浏览器后仍可按已同步任务发送，Mac 需保持开机、联网，且罗盘服务在运行。</p>'+
      '<label class="toggle-field"><input type="checkbox" name="enabled"'+checked(cfg.enabled)+'>开启微信自动通知</label>'+
      '<label class="toggle-field"><input type="checkbox" name="deadline"'+checked(cfg.deadline)+'>任务截止提醒</label>'+
      '<div class="fields">'+field("第一次提前（小时）",'<input name="first" type="number" min="1" max="168" step="1" required'+attr("value",cfg.first)+'>')+
      field("第二次提前（小时）",'<input name="second" type="number" min="1" max="168" step="1" required'+attr("value",cfg.second)+'>')+'</div>'+
      '<p class="settings-note">仅提醒填写了截止日期和具体时间、且尚未完成的任务。</p>'+
      '<label class="toggle-field"><input type="checkbox" name="brief"'+checked(cfg.brief)+'>每日工作简报</label>'+
      field("每天发送时间",'<input name="clock" type="time" required'+attr("value",cfg.clock)+'>',true)+
      '<p class="settings-note">简报列今日完成、今日未完成和明日安排，只统计归入工作清单或项目的任务。不发送备注或听记。</p>'+
      '<p role="status" id="wechat-reminders-status" class="settings-note">'+esc(source+" "+recent)+'</p>'+
      '<div class="modal-foot">'+goBack+'<button class="primary" type="submit">保存通知设置</button></div></form>';
    if(back) $("wechat-notification-back").onclick=back;
    const form=$("wechat-reminders-form"), status=$("wechat-reminders-status");
    form.onsubmit=async event=>{
      event.preventDefault();
      const button=event.submitter, f=form.elements;
      if(localStorage.getItem(key)!==lastWorkspaceValue) {status.textContent="其他标签页刚更新了任务，请先刷新再保存。";return;}
      button.disabled=true;
      try {
        if(wechatReminderSync) await wechatReminderSync;
        const rows=f.enabled.checked?wechatReminderRows():[];
        const result=await collabApi("im/weixin/reminders",{device:imDevice(),enabled:f.enabled.checked,deadline:f.deadline.checked,
          brief:f.brief.checked,first:Number(f.first.value),second:Number(f.second.value),clock:f.clock.value,rows},15000);
        wechatReminderSource=result.enabled&&result.source;
        wechatReminderSignature="";
        if(active()) status.textContent=result.enabled?"已启用，任务已同步。不会补发开启前的通知。":"已关闭自动通知。";
      } catch(error) {
        if(active()) status.textContent=error.message;
      } finally {
        button.disabled=false;
      }
    };
  }).catch(()=>{
    if(!active()) return;
    host.innerHTML='<p class="settings-note">暂时无法读取通知设置，请确认罗盘服务已启动。</p>'+goBack;
    if(back) $("wechat-notification-back").onclick=back;
  });
}
function startWechatReminderSync() {
  if(!isPersonalHearing()&&localStorage.getItem(imReceiverKey)!=="1") return;
  const check=()=>void enableWechatReminderSync().catch(()=>{});
  check();
  setInterval(check,60000);
}
function weixinStatus() {
  const connection=imInbox.weixin;
  if(!connection) return "重启罗盘服务后可扫码连接";
  const labels={unbound:"扫码绑定微信 ClawBot",expired:"授权已失效",connecting:"正在连接",
    connected:"已连接，自动收件中",retrying:"正在重连"};
  const last=connection.lastReceived?" · 最近收件 "+imDate.format(new Date(connection.lastReceived)):"";
  return esc((labels[connection.state]??"暂不可用")+last);
}
function weixinButton() {
  if(!imInbox.weixin) return "";
  const state=imInbox.weixin.state;
  if(state==="unbound"||state==="expired") return listButton(state==="expired"?"重新扫码":"扫码连接","im-weixin-start","chat");
  return listButton("管理连接","im-weixin-manage","settings");
}
async function openWeixinBinding() {
  settingsSubpage("连接个人微信",'<div class="im-weixin" id="im-weixin-bind"><div id="im-qr"></div>'+
    '<p id="im-bind-status" role="status">正在向微信申请二维码…</p><div id="im-bind-action"></div></div>'+imChildBack());
  const panel=$("im-weixin-bind"),status=$("im-bind-status"),action=$("im-bind-action");
  const active=()=>dialog.open&&panel.isConnected;
  let id;
  const cancel=()=>{
    if(id) void collabApi("im/weixin/cancel",{id}).catch(()=>{});
  };
  const host=activeSettingsSubview();
  dialog.addEventListener("close",cancel,{once:true});
  host?.addEventListener("settings-subview-leave",cancel,{once:true});
  function stopWatching() {
    dialog.removeEventListener("close",cancel);
    host?.removeEventListener("settings-subview-leave",cancel);
  }
  function failed(message) {
    if(!active()) return;
    cancel();
    stopWatching();
    $("im-qr").innerHTML="";
    status.textContent=message;
    action.innerHTML=listButton("重新获取二维码","im-weixin-retry","restore");
  }
  async function poll(pin) {
    if(!active()) return;
    try {
      const result=await collabApi("im/weixin/poll",{id,pin},42000);
      if(!active()) return;
      if(result.status==="confirmed") {
        stopWatching();
        await finishImConnectionSettings();
        toast("微信已连接，可以发消息给 ClawBot 了");
        return;
      }
      if(result.status==="pin") {
        status.textContent=pin?"验证码未通过，请重新输入":"请输入微信手机端显示的验证码";
        action.innerHTML='<form id="im-pin"><input type="text" aria-label="微信验证码" inputmode="numeric" required maxlength="12" autocomplete="one-time-code">'+
          '<button class="primary" type="submit">验证</button></form>';
        const form=$("im-pin");
        form.elements[0].focus();
        form.onsubmit=event=>{
          event.preventDefault();
          const digits=form.elements[0].value.trim();
          if(!/^\d{1,12}$/.test(digits)) return toast("请填写数字验证码");
          action.innerHTML="";
          status.textContent="正在验证…";
          void poll(digits);
        };
        return;
      }
      if(result.status==="scanned") status.textContent="已扫码，请在微信中确认绑定";
      else if(result.status!=="wait") {
        const labels={expired:"二维码已过期",verify_code_blocked:"验证次数过多，请稍后重试",binded_redirect:"微信提示已绑定，请检查原有连接"};
        return failed(labels[result.status]??"微信绑定未完成");
      }
      setTimeout(()=>void poll(),800);
    } catch(error) {failed(error.message);}
  }
  try {
    const result=await collabApi("im/weixin/bind",{});
    id=result.id;
    if(!active()) return cancel();
    $("im-qr").innerHTML='<img alt="微信 ClawBot 绑定二维码"'+attr("src",result.image)+'>';
    status.textContent="用本人微信扫一扫，在手机上确认连接 ClawBot";
    void poll();
  } catch(error) {failed(error.message);}
}
let imConnectionsBack;
async function finishImConnectionSettings() {
  const inline=activeSettingsSubview();
  const current=inline?.firstElementChild;
  if(!inline) dialog.close();
  await refreshImInbox(true);
  if(inline&&activeSettingsSubview()===inline&&current?.isConnected) imConnections();
}
const imChildBackButton=()=>activeSettingsSubview()?listButton("返回消息接入","im-child-back","left"):"";
const imChildBack=()=>activeSettingsSubview()?'<div class="modal-foot">'+imChildBackButton()+'</div>':"";
const imConnectionsFooter=label=>'<div class="modal-foot"><button type="button" class="secondary" id="im-connections-back">'+label+'</button></div>';
async function openImConnections(back=null) {
  imConnectionsBack=back;
  settingsSubpage("消息接入",'<p id="im-connections-loading" class="settings-note" role="status">正在读取接入状态…</p>');
  const loading=$("im-connections-loading");
  await refreshImInbox(true);
  if(dialog.open&&loading?.isConnected) imConnections();
}
function imConnections() {
  const labels={connected:"已连接",connecting:"正在连接",disconnected:"已断开，正在重试",unconfigured:"未配置",
    "runtime-unavailable":"当前 Node.js 版本不支持长连接"};
  if(!imInbox.counts) {
    settingsSubpage("消息接入",'<div class="im-connections"><p class="settings-note">暂时无法读取接入状态。'+(imInbox.error==="login"?"请先验证所有者身份。":"请确认工作台服务已运行。")+'</p>'+
      (imInbox.error==="login"?listButton("连接工作台","im-connect",""):"")+'</div>'+
      (imConnectionsBack?imConnectionsFooter("返回个人设置"):""));
    return;
  }
  settingsSubpage("消息接入",'<div class="im-connections"><div>'+imSourceMark("wechat")+
    '<section><strong>个人微信</strong><p>'+weixinStatus()+'</p></section>'+weixinButton()+'</div><div>'+imSourceMark("dingtalk")+
    '<section><strong>企业钉钉</strong><p>'+esc(labels[imInbox.status]??"连接状态未知")+'</p></section>'+
    listButton("配置机器人","im-ding-settings","settings")+'</div><div>'+icon("panels")+
    '<section><strong>任务接收设备</strong><p>'+(imInbox.canImport?"本机接收并保存转换后的任务。":"转换后的任务将同步到指定设备。")+
    '</p></section>'+(imInbox.canImport?"":listButton("设为本机","im-use-device",""))+'</div>'+
    (imInbox.autoCreate===undefined?"":'<div>'+icon("checkcircle")+
    '<section><strong>自动建任务</strong><p>微信、钉钉单聊中行动明确的消息会自动转成任务。</p></section>'+
    '<button class="secondary im-auto-toggle" id="im-auto-toggle" role="switch" aria-label="自动建任务" aria-checked="'+imInbox.autoCreate+'">'+
    (imInbox.autoCreate?"已开启":"已关闭")+'</button></div>')+
    (imInbox.autoAi===undefined?"":'<div>'+icon("spark")+
      '<section><strong>AI 补判</strong><p>仅当规则未识别出疑似待办时，把该条新单聊消息提交给配置的模型。'+
      (imInbox.aiConfigured?"":"尚未配置模型。")+'</p></section>'+
      '<button class="secondary im-auto-toggle" id="im-auto-ai-toggle" role="switch" aria-label="AI 补判" aria-checked="'+imInbox.autoAi+'">'+
      (imInbox.autoAi?"已开启":"已关闭")+'</button></div>')+'</div>'+
    (imConnectionsBack?imConnectionsFooter("返回个人设置"):""));
}
async function openDingIntakeSettings() {
  const inline=activeSettingsSubview(), currentPage=inline?.firstElementChild;
  const current=await collabApi("im/settings");
  if(inline&&(activeSettingsSubview()!==inline||!currentPage?.isConnected)) return;
  settingsSubpage("钉钉接入设置",'<form class="collab-form" id="im-ding-form"><p class="tool-empty">在钉钉开放平台发布企业内部机器人，消息接收模式选择 Stream，应用可用范围选你自己。</p>'+
    '<div class="fields">'+field("Client ID",'<input name="clientId" maxlength="200" required'+attr("value",current.clientId)+'>')+
    field("Client Secret",'<input name="clientSecret" type="password" autocomplete="new-password" maxlength="1024"'+
      (current.hasSecret?' placeholder="已保存，留空沿用"':' required')+'>')+
    field("企业 Corp ID",'<input name="corpId" maxlength="200" required'+attr("value",current.corpId)+'>')+
    field("你的钉钉 User ID",'<input name="userId" maxlength="200" required'+attr("value",current.userId)+'>')+
    '</div><div class="modal-foot">'+imChildBackButton()+'<button class="primary">保存并连接</button></div></form>');
  $("im-ding-form").onsubmit=event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const {clientId,clientSecret,corpId,userId}=form.elements;
    void runCollabAction(event.submitter,async()=>{
      await collabApi("im/settings",{clientId:clientId.value,clientSecret:clientSecret.value,corpId:corpId.value,userId:userId.value});
      await finishImConnectionSettings();
    });
  };
}
function readImForm(form) {
  const {title,date,time,remindAt}=form.elements;
  return {title:title.value,date:date.value,time:time.value,remindAt:remindAt.value};
}
function keepImDraft(event) {
  const form=event.target.form;
  if(form?.id==="im-search-form"&&event.target.name==="query") imInbox.searchInput=event.target.value;
  if(form?.id==="im-convert-form") imEdits.set(form.dataset.message,readImForm(form));
}
document.addEventListener("input",keepImDraft);
document.addEventListener("change",event=>{
  keepImDraft(event);
  if(event.target.form?.id==="im-search-form"&&["source","month"].includes(event.target.name)) applyImSearch(event.target.form);
});
function applyImSearch(form) {
  const search=form.elements.query.value.trim();
  const source=form.elements.source.value;
  const month=source===imInbox.source?form.elements.month.value:"";
  Object.assign(imInbox,{search,searchInput:search,source,month});
  return showImGroup(imInbox.group);
}
document.addEventListener("submit",event=>{
  const form=event.target;
  if(form.id==="im-search-form") {
    event.preventDefault();
    void applyImSearch(form);
    return;
  }
  if(!["im-login","im-convert-form"].includes(form.id)) return;
  event.preventDefault();
  void runCollabAction(event.submitter,async()=>{
    if(form.id==="im-login") {
      await collabApi("owner/login",{key:form.elements.key.value});
      const back=form.dataset.imSettings==="true"?imConnectionsBack:null;
      if(back&&activeSettingsSubview()) await openImConnections(back);
      else {
        dialog.close();
        if(back) await openImConnections(back);
        else await refreshImInbox(true);
      }
      return;
    }
    if(form.id==="im-convert-form") {
      const id=form.dataset.message;
      const draft=readImForm(form);
      if(draft.time&&!draft.date) return toast("请先选择截止日期，或清除截止时间");
      await collabApi("im/confirm",{id,...draft});
      imEdits.delete(id);
      Object.assign(imInbox,{search:"",searchInput:"",source:"",month:""});
      await showImGroup("tasks",1,id);
      toast(data.tasks.some(task=>task.id==="im-"+id)?"已转成任务，可从这里跳转":"已保存，等待接收设备同步");
      return;
    }

  });
});
document.addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button) return;
  const configButton=/^im-(?:connect|connections-back|child-back|weixin-(?:start|retry|manage|stop)|auto-(?:ai-)?toggle|ding-settings|use-device)$/.test(button.id);
  if(view!=="im"&&!(dialog.open&&dialog.contains(button)&&configButton)) return;
  if(button.id==="im-child-back") return imConnections();
  if(button.id==="im-connections-back") {
    if(imConnectionsBack) imConnectionsBack();
    else dialog.close();
    return;
  }
  if(button.dataset.imTaskAction) {
    const row=imInbox.items.find(item=>item.id===button.dataset.imRow);
    if(!row) return;
    const id="im-"+row.id;
    if(button.dataset.imTaskAction==="locate") {
      if(!locateWorkspaceTask(id)&&!data.tasks.some(task=>task.id===id)) search(row.draft.title);
      return;
    }
    if(button.dataset.imTaskAction==="sync") return void runCollabAction(button,async()=>{
      await importImInbox();
      if(!locateWorkspaceTask(id)) {
        await refreshImInbox(true);
        toast("当前工作区尚未收到这条任务");
      }
    });
    if(button.dataset.imTaskAction==="settings") return void openImConnections();
    if(button.dataset.imTaskAction==="search") return search(row.draft.title);
    return;
  }
  if(button.dataset.imGroup) return void showImGroup(button.dataset.imGroup);
  if(button.dataset.imSelect||button.id==="im-back") {
    imInbox.showDetail=Boolean(button.dataset.imSelect);
    imInbox.selected=button.dataset.imSelect??imInbox.selected;
    renderImPanel(true);
    if(imInbox.showDetail) $("im-back")?.focus();
    return;
  }
  if(button.id==="im-next"||button.id==="im-prev") return void showImGroup(imInbox.group,imInbox.page+(button.id==="im-next"?1:-1));
  if(button.id==="im-clear-search"||button.hasAttribute("data-im-clear")) {
    Object.assign(imInbox,{search:"",searchInput:"",source:"",month:""});
    return void showImGroup(imInbox.group);
  }
  if(button.id==="im-refresh") return void refreshImInbox(true);
  if(button.id==="im-connect") {
    (button.closest(".im-connections")?settingsSubpage:modal)("连接工作台",'<form id="im-login" class="collab-form"'+attr("data-im-settings",button.closest(".im-connections")?"true":null)+'>'+
      field("所有者口令",'<input type="password" name="key" required autocomplete="current-password">',true)+
      '<div class="modal-foot"><button class="primary">连接工作台</button></div></form>');
  }
  if(button.id==="im-weixin-compose") return openWeixinComposer();
  if(button.id==="im-auto-ai-toggle") return void runCollabAction(button,async()=>{
    const {autoAi}=await collabApi("im/auto-ai",{enabled:!imInbox.autoAi});
    imInbox.autoAi=autoAi;
    button.setAttribute("aria-checked",String(autoAi));
    button.textContent=autoAi?"已开启":"已关闭";
  });
  if(button.id==="im-auto-toggle") return void runCollabAction(button,async()=>{
    const {autoCreate}=await collabApi("im/auto-create",{enabled:!imInbox.autoCreate});
    imInbox.autoCreate=autoCreate;
    button.setAttribute("aria-checked",String(autoCreate));
    button.textContent=autoCreate?"已开启":"已关闭";
  });
  if(["im-weixin-start","im-weixin-retry","im-weixin-welcome"].includes(button.id)) return void openWeixinBinding();
  if(button.id==="im-weixin-manage") {
    settingsSubpage("微信机器人",'<div class="im-weixin"><p>'+weixinStatus()+'</p>'+
      '<p>在微信里给 ClawBot 发文字，例如「明天提交川航方案」。开启自动建任务后，行动明确的消息会生成任务，其余留在待确认。</p>'+
      '<div class="modal-foot">'+imChildBackButton()+listButton("断开微信连接","im-weixin-stop","")+'</div></div>');
  }
  if(button.id==="im-weixin-stop") return void runCollabAction(button,async()=>{
    await collabApi("im/weixin/disconnect",{});
    await finishImConnectionSettings();
    toast("微信已断开，已收到的消息仍可查看");
  });
  if(button.id==="im-ding-settings") return void runCollabAction(button,openDingIntakeSettings);
  if(button.id==="im-use-device") return void runCollabAction(button,async()=>{
    await collabApi("im/device",{device:imDevice()});
    localStorage.setItem(imReceiverKey,"1");
    await finishImConnectionSettings();
  });
  if(button.id==="im-delete-archive") {
    const row=imInbox.items.find(item=>item.id===imInbox.selected&&item.status==="archived");
    if(!row||!imInbox.canDeleteArchive) return;
    modal("删除归档消息",'<p>删除后无法恢复。此操作只删除这条收件记录，不影响任务、周报或聊天原文。</p>'+
      '<div class="modal-foot"><button type="button" class="secondary" id="im-cancel-delete">取消</button>'+
      '<button type="button" class="secondary danger" id="im-confirm-delete">永久删除</button></div>');
    $("im-cancel-delete").onclick=()=>dialog.close();
    $("im-cancel-delete").focus();
    $("im-confirm-delete").onclick=e=>void runCollabAction(e.currentTarget,async()=>{
      await collabApi("im/delete",{id:row.id});
      imEdits.delete(row.id);
      dialog.close();
      await showImGroup("archive",imInbox.page);
      toast("已删除归档消息");
    });
    return;
  }
  if(button.id==="im-archive"||button.id==="im-restore") void runCollabAction(button,async()=>{
    const restore=button.id==="im-restore";
    const id=imInbox.selected;
    const row=await collabApi(restore?"im/restore":"im/archive",{id});
    imEdits.delete(id);
    await showImGroup(imInbox.group,imInbox.page);
    toast(restore?(row.status==="imported"?"已恢复到任务记录":"已恢复到待确认"):"消息已归档");
  });
});
function syncImInBackground() {
  if(!globalThis.location||dialog.open||view==="im"||!isPersonalHearing()&&localStorage.getItem(imReceiverKey)!=="1") return;
  void importImInbox().catch(()=>{});
}
toolsNav.push(["im","消息收件箱","chat"]);
panels.im=imInboxPanel;
advanced.imNavCount=()=>imNavCount;
function refreshVisibleImNavCount() {
  if(document.visibilityState==="visible") void refreshImNavCount();
}
document.addEventListener("visibilitychange",refreshVisibleImNavCount);
setInterval(()=>{
  if(document.visibilityState!=="visible") return;
  if(view==="im"&&!dialog.open&&!imEdits.has(imInbox.selected)&&!document.activeElement?.matches("input,textarea,select")) void refreshImInbox(false,true);
},5000);
setInterval(()=>{
  if(document.visibilityState==="visible") {
    syncImInBackground();
    refreshVisibleImNavCount();
  }
},45000);

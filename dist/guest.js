"use strict";

const byId=id=>document.getElementById(id);
const token=location.hash.slice(1);
const selectedId=new URLSearchParams(location.search).get("request");
async function api(path,body) {
  const response=await fetch("/api/collab/"+path,body===undefined?{}:{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
  });
  const result=await response.json();
  if(!response.ok) throw Error(result.error??"协作服务暂时不可用");
  return result;
}
function node(tag,text,css) {
  const el=document.createElement(tag);
  if(text!==undefined) el.textContent=text;
  if(css) el.className=css;
  return el;
}
async function submitGuestReply(id,text,submit) {
  submit.disabled=true;
  try {
    await api("reply",{id,text});
    await inbox();
  } catch(error) {
    byId("guest-status").textContent=error.message;
  } finally {
    if(submit.isConnected) submit.disabled=false;
  }
}
function displayRequest(r) {
  const card=node("section",undefined,"tool-tile");
  card.append(node("h3",r.title),node("p",r.detail,"collab-message"));
  if(r.reply) {
    card.append(node("p","已提交结果","tool-empty"),node("p",r.reply.text,"collab-message"));
    return card;
  }
  const form=node("form",undefined,"collab-form");
  const label=node("label",undefined,"field");
  const input=node("textarea");
  input.rows=5;
  input.required=true;
  input.maxLength=1600;
  label.append(node("span","你的验证结果"),input);
  const submit=node("button","提交结果","primary");
  form.append(label,submit);
  form.onsubmit=async e=>{
    e.preventDefault();
    await submitGuestReply(r.id,input.value,submit);
  };
  card.append(form);
  return card;
}
async function inbox() {
  try {
    const {requests}=await api("inbox");
    const ordered=[...requests.filter(r=>r.id===selectedId),...requests.filter(r=>r.id!==selectedId)];
    const target=byId("guest-requests");
    const ui=globalThis.NiumaBoardUI;
    if(typeof ui?.renderGuestRequests==="function") ui.renderGuestRequests(target,
      ordered.map(r=>({id:r.id,title:r.title,detail:r.detail,reply:r.reply?{text:r.reply.text}:undefined})),submitGuestReply);
    else target.replaceChildren(...ordered.map(displayRequest));
    byId("guest-status").textContent=requests.length?"":"暂无协作请求";
  } catch(error) {
    byId("guest-status").textContent=error.message;
  }
}
globalThis.NiumaBoardUI?.renderGuestAccess?.(byId("guest-access"));
if(token) {
  byId("invite-section").hidden=false;
  byId("invite-form").onsubmit=async e=>{
    e.preventDefault();
    e.submitter.disabled=true;
    try {
      await api("activate",{token,proof:byId("invite-proof").value});
      history.replaceState(null,"",location.pathname);
      byId("invite-section").hidden=true;
      await inbox();
      await feishuAccess();
    } catch(error) { byId("guest-status").textContent=error.message; }
    finally {e.submitter.disabled=false;}
  };
} else {
  inbox();
  feishuAccess();
}

async function feishuAccess() {
  let status;
  try { status=await api("feishu/status"); } catch { return; }
  if(!status.available) return;
  byId("guest-feishu").hidden=false;
  const button=byId("guest-feishu-start"), caption=byId("guest-feishu-status");
  const result=new URLSearchParams(location.search).get("feishu");
  if(result) {
    const query=new URLSearchParams(location.search);
    query.delete("feishu");
    history.replaceState(null,"",location.pathname+(query.size?"?"+query:""));
  }
  button.hidden=status.linked;
  button.textContent=status.member?"绑定飞书账号":"使用已绑定的飞书账号登录";
  caption.textContent=result==="failed"||result==="invalid"?"飞书授权未完成，请接受成员邀请或使用已绑定账号后重试。":
    status.linked?"已绑定飞书账号。":status.member?"绑定后可接收协作通知和发送结果。":"首次使用请先验证所有者发给你的邀请。";
  button.onclick=async()=>{
    button.disabled=true;
    try {
      const {url}=await api("feishu/start",{bind:status.member,request:selectedId});
      location.assign(url);
    } catch(error) {caption.textContent=error.message;button.disabled=false;}
  };
}

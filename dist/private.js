"use strict";

const syncKey=key+"-private-sync";
const privateSync={meta:{},busy:false,message:"",version:null,connected:false,timer:null,phase:"idle",role:"none",device:null,devices:[],pair:null};
const encoder=new TextEncoder();
const decoder=new TextDecoder();

function readSyncMeta() {
  try { return JSON.parse(localStorage.getItem(syncKey))??{}; }
  catch { return {}; }
}
function saveSyncMeta(patch) {
  const next={...readSyncMeta(),...patch};
  localStorage.setItem(syncKey,JSON.stringify(next));
  privateSync.meta=next;
}
async function bytesHash(bytes) {
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
}
const workspaceBytes=()=>JSON.stringify(data);
const workspaceHash=text=>bytesHash(encoder.encode(text));
const syncFiles=new Map();
function localChanged(clearFiles=false) {
  if(clearFiles) syncFiles.clear();
  if(!readSyncMeta().auto) return;
  clearTimeout(privateSync.timer);
  privateSync.timer=setTimeout(resumePrivateSync,2500);
}
async function privateBytes(hash, upload) {
  const response=await fetch("/api/collab/private/blob/"+hash,{
    ...(typeof AbortSignal!=="undefined"&&AbortSignal.timeout?{signal:AbortSignal.timeout(180000)}:{}),
    ...(upload===undefined?{}:{method:"PUT",headers:{"Content-Type":"application/octet-stream"},body:upload})
  });
  if(!response.ok) throw Object.assign(new Error(upload===undefined?"读取备份块失败":"上传备份块失败"),{status:response.status});
  if(upload===undefined) {
    const bytes=await response.arrayBuffer();
    if(await bytesHash(bytes)!==hash) throw Error("备份块校验失败");
    return bytes;
  }
}
async function pushWorkspace(baseVersion,text=workspaceBytes(),expected=null) {
  const storageBefore=localStorage.getItem(key);
  if(expected&&!expected()) throw Error("同步期间本机已有改动，请重新核对");
  if(storageBefore!==lastWorkspaceValue) throw Error("本机另一标签页已有改动，请刷新页面后同步");
  const snapshot=JSON.parse(text);
  const fields=[],files=[],chunks=new Map();
  for(const name of Object.keys(snapshot).sort()) {
    const bytes=encoder.encode(JSON.stringify(snapshot[name]));
    const hash=await bytesHash(bytes);
    fields.push([name,hash]);
    chunks.set(hash,bytes);
  }
  for(const id of [...planner.syncFiles(snapshot).keys()].sort()) {
    let hash=syncFiles.get(id);
    if(!hash) {
      const blob=await planner.syncReadFile(id);
      hash=await bytesHash(await blob.arrayBuffer());
      syncFiles.set(id,hash);
    }
    files.push([id,hash]);
    if(!chunks.has(hash)) chunks.set(hash,id);
  }
  const {hashes}=await collabApi("private/missing",{hashes:[...chunks.keys()]});
  for(const hash of hashes) {
    const chunk=chunks.get(hash);
    await privateBytes(hash,typeof chunk==="string"?await planner.syncReadFile(chunk):chunk);
  }
  if(localStorage.getItem(key)!==storageBefore&&workspaceBytes()===text) throw Error("当前浏览器的另一标签页修改了任务。请刷新页面后同步。");
  if(expected&&!expected()) throw Error("同步期间本机已有改动，请重新核对");
  const {version}=await collabApi("private/commit",{baseVersion,fields,files,device:readSyncMeta().device||"我的设备"});
  if(!expected) saveSyncMeta({base:version.id,fingerprint:await workspaceHash(text)});
  return version;
}
async function pullWorkspace(id, startingText, startingStored) {
  if(startingStored!==lastWorkspaceValue) throw Error("本机另一标签页已有改动，请刷新页面后恢复");
  const revision=await collabApi("private/revision?id="+encodeURIComponent(id));
  const fields=[];
  const prior=JSON.parse(startingText);
  for(const [name,hash] of revision.fields) {
    const existing=Object.hasOwn(prior,name)?JSON.stringify(prior[name]):undefined;
    const text=existing!==undefined&&await workspaceHash(existing)===hash
      ? existing : decoder.decode(await privateBytes(hash));
    fields.push([name,JSON.parse(text)]);
  }
  const restore=Object.fromEntries(fields);
  if(!validBackup(restore)||!advanced.validData(restore,new Map(revision.files))) throw Error("该版本的工作台数据格式无效");
  const expected=planner.syncFiles(restore);
  const downloads=[];
  for(const [fileId,hash] of revision.files) {
    const metadata=expected.get(fileId);
    let local;
    try { local=await planner.syncReadFile(fileId); } catch {}
    if(local&&local.size===metadata.size&&await bytesHash(await local.arrayBuffer())===hash) continue;
    const bytes=await privateBytes(hash);
    if(bytes.byteLength!==metadata.size) throw Error("备份中的附件大小不一致");
    if(local&&planner.syncFiles(data).has(fileId)) throw Error("本机附件与备份存在同名标识冲突，请先导出本机备份，再用独立浏览器恢复");
    downloads.push({id:fileId,blob:new Blob([bytes],{type:metadata.type})});
  }
  const stillCurrent=()=>workspaceBytes()===startingText&&localStorage.getItem(key)===startingStored;
  if(!stillCurrent()) throw Error("恢复期间本机有新修改，请重试");
  await planner.syncWriteFiles(downloads);
  if(!stillCurrent()) throw Error("恢复期间本机有新修改，请重试");
  const next={...restore,settings:{...defaults,...restore.settings}};
  saveWorkspace(next);
  data=next;
  advanced.afterImport();
  restoreReportDraft();
  syncFiles.clear();
  for(const [fileId,hash] of revision.files) syncFiles.set(fileId,hash);
  if(view.startsWith("list:")&&!listFor(view.slice(5))) navigate("today");
  else render();
  return id;
}
let privateSettingsBack;
function privateSettingsViewModel() {
  const localOnly=["127.0.0.1","localhost","[::1]"].includes(globalThis.location?.hostname);
  const ownerKeyHint=localOnly&&document.body?.dataset?.hearingPersonal==="true"
    ?document.body.dataset.niumaDesktop==="true"
      ?"在 Mac 顶部菜单栏选择「罗盘 → 复制所有者口令」，然后粘贴到下面。"
      :"在 Finder 按 ⌘⇧G，打开 ~/Library/Application Support/牛马罗盘/，从 pilot-owner-key.txt 复制口令。"
    :"";
  const {connected,role,device,version,phase,message,devices,versions,next}=privateSync;
  const meta=connected?readSyncMeta():{};
  const owner=role==="owner";
  const pair=owner&&privateSync.pair?.expires>Date.now()?{code:privateSync.pair.code}:null;
  const timestamp=date=>new Date(date).toLocaleString("zh-CN",{hour12:false});
  return {
    localOnly,remote:isRemoteSyncWorkspace(),ownerKeyHint,connected,owner,pair,deviceName:device?.name??"",
    editName:meta.device||"我的设备",auto:Boolean(meta.auto),conflict:phase==="conflict",hasVersion:Boolean(version),more:Boolean(next),
    status:message||(connected?(version?"已连接 · 最新版本由 "+version.device+" 保存于 "+timestamp(version.created):"已连接 · 还没有远端版本"):""),
    devices:devices.map(item=>({id:item.id,name:item.name,expires:new Date(item.expires).toLocaleDateString("zh-CN")})),
    versions:(versions??[]).map(item=>({id:item.id,device:item.device,created:timestamp(item.created)}))
  };
}
function renderPrivateSettings() {
  const renderer=globalThis.NiumaBoardUI;
  if(typeof renderer?.mountPrivateSettings==="function"&&typeof renderer?.unmountPersonalSettings==="function") {
    settingsSubpageView("私有同步",renderer,renderer.mountPrivateSettings,privateSettingsViewModel());
  } else settingsSubpage("私有同步",'<div id="private-settings-content" class="private-settings-content">'+privatePanel()+
    '</div><div class="modal-foot"><button type="button" class="secondary" id="private-settings-back">返回个人设置</button></div>');
  $("private-settings-back").onclick=privateSettingsBack;
}
function openPrivateSettings(back) {
  privateSettingsBack=back;
  renderPrivateSettings();
  void runPrivate(loadPrivateAccess,{quiet:true});
}
function showPrivateSync(message) {
  if(message!==undefined) privateSync.message=message;
  if(dialog.open&&$("private-settings-content")) renderPrivateSettings();
}
async function runPrivate(action,{quiet=false}={}) {
  if(privateSync.busy) return;
  privateSync.busy=true;
  if(!quiet) showPrivateSync("处理中…");
  try {
    if(!crypto.subtle) throw Error("私有同步需要 HTTPS 或本机地址");
    await action();
  } catch(error) {
    if(error.status===401) {
      privateSync.connected=false;
      privateSync.role="none";
      privateSync.pair=null;
      privateSync.versions=[];
    } else if(error.status===409) {
      try { await loadHead(); } catch {}
    }
    showPrivateSync(error.status===401?"请重新连接所有者存储。":error.message);
  } finally {
    privateSync.busy=false;
    showPrivateSync();
  }
}
function confirmPrivateDialog(title,description,action) {
  settingsSubpage(title,'<p class="settings-note">'+esc(description)+'</p><div class="modal-foot">'+
    '<button id="private-cancel" class="secondary">取消</button><button id="private-confirm" class="primary">'+esc(title)+'</button></div>');
  $("private-cancel").onclick=()=>renderPrivateSettings();
  $("private-confirm").onclick=()=>{renderPrivateSettings();action();};
}
async function loadPrivateAccess() {
  let access;
  try {access=await collabApi("private/access");}
  catch(error) {
    if(error.status===404) return loadHead();
    throw error;
  }
  privateSync.role=access.role??"none";
  privateSync.device=access.device??null;
  if(privateSync.role==="none") {
    privateSync.connected=false;
    privateSync.version=null;
    privateSync.pair=null;
    privateSync.devices=[];
    privateSync.versions=[];
    return null;
  }
  if(privateSync.role==="owner") {
    const {devices}=await collabApi("private/devices");
    privateSync.devices=devices;
  } else {
    privateSync.devices=[];
    privateSync.pair=null;
  }
  return loadHead();
}
async function loadHead() {
  const {version}=await collabApi("private/head");
  privateSync.version=version;
  privateSync.connected=true;
  return version;
}
function resumePrivateSync() {
  if(!readSyncMeta().auto||dialog.open||document.activeElement?.matches("input, textarea, select")||
    globalThis.navigator?.onLine===false||privateSync.message==="请重新连接所有者存储。") return;
  return syncCycle(true);
}
function syncCycle(quiet=false) {
  return runPrivate(async()=>{
    if(globalThis.navigator?.onLine===false) {
      privateSync.phase="offline";
      return showPrivateSync("当前离线。改动留在本机，恢复联网后继续同步。");
    }
    const remote=await loadHead();
    const {base,fingerprint}=readSyncMeta();
    const local=workspaceBytes();
    const stored=localStorage.getItem(key);
    const clean=Boolean(fingerprint&&fingerprint===await workspaceHash(local));
    if(remote&&base!==remote.id) {
      if(!base) {
        privateSync.phase="new-device";
        return showPrivateSync("已找到私有备份。新设备请先选择「恢复最新版本」。");
      }
      if(!clean) {
        privateSync.phase="conflict";
        return showPrivateSync("两端都有更新。可先尝试合并不同任务；同一任务或其它数据有冲突时，两端都不会被覆盖。");
      }
      if(quiet&&(dialog.open||document.activeElement?.matches("input, textarea, select"))) return;
      await pullWorkspace(remote.id,local,stored);
      saveSyncMeta({base:remote.id,fingerprint:await workspaceHash(workspaceBytes())});
      privateSync.phase="synced";
      return showPrivateSync("已同步另一设备的更新。");
    }
    if(clean&&remote) {privateSync.phase="synced";return showPrivateSync("本机与远端版本一致。");}
    if(!remote&&base) {
      privateSync.phase="missing";
      return showPrivateSync("存储中找不到本机原有版本。可选择「以本机为准」建立新备份。");
    }
    privateSync.version=await pushWorkspace(remote?.id??null);
    privateSync.phase="synced";
    showPrivateSync("本机更新已保存到私有存储。");
  },{quiet});
}
const samePrivateValue=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function mergePrivateTasks(base,local,remote) {
  const asMap=rows=>{
    if(!Array.isArray(rows)) throw Error("任务版本格式不正确");
    const result=new Map(rows.map(row=>[row?.id,row]));
    if(result.size!==rows.length||result.has(undefined)) throw Error("任务编号无效，未执行合并");
    return result;
  };
  const origin=asMap(base),here=asMap(local),there=asMap(remote);
  const keys=new Set([...here.keys(),...there.keys(),...origin.keys()]);
  const changed=[],conflicts=[];
  for(const id of keys) {
    const old=origin.get(id),left=here.get(id),right=there.get(id);
    if(samePrivateValue(left,right)||samePrivateValue(right,old)) {if(left)changed.push(left);continue;}
    if(samePrivateValue(left,old)) {if(right)changed.push(right);continue;}
    conflicts.push(left?.title??right?.title??old?.title??id);
  }
  return {tasks:changed,conflicts};
}
async function mergePrivateVersions() {
  const head=await loadHead();
  const {base}=readSyncMeta();
  if(!base||!head||head.id===base) throw Error("版本已变化，请先重新同步");
  const startingText=workspaceBytes(),stored=localStorage.getItem(key);
  if(stored!==lastWorkspaceValue) throw Error("本机另一标签页有改动，请刷新页面");
  const stillCurrent=()=>workspaceBytes()===startingText&&localStorage.getItem(key)===stored;
  const local=JSON.parse(startingText);
  const [prev,remote]=await Promise.all([base,head.id].map(id=>collabApi("private/revision?id="+encodeURIComponent(id))));
  const other=rev=>rev.fields.filter(([name])=>name!=="tasks").sort((a,b)=>a[0].localeCompare(b[0]));
  const localFields=await Promise.all(Object.keys(local).filter(k=>k!=="tasks").sort((a,b)=>a.localeCompare(b)).map(async k=>[k,await workspaceHash(JSON.stringify(local[k]))]));
  if(!samePrivateValue(other(prev),localFields)||!samePrivateValue(other(prev),other(remote))||!samePrivateValue(prev.files,remote.files)) {
    throw Error("两端的设置、报告、标签或附件有改动。暂不能自动合并，两个版本都保留。");
  }
  const readTasks=async revision=>{
    const hash=revision.fields.find(([name])=>name==="tasks")?.[1];
    if(!hash) throw Error("缺少任务版本，未执行合并");
    return JSON.parse(decoder.decode(await privateBytes(hash)));
  };
  const [baseline,remoteTasks]=await Promise.all([readTasks(prev),readTasks(remote)]);
  const net=mergePrivateTasks(baseline,local.tasks,remoteTasks);
  if(net.conflicts.length) {
    throw Error("同一任务在两端都有改动，未执行合并："+net.conflicts.slice(0,3).join("、")+(net.conflicts.length>3?" 等":""));
  }
  const expected=planner.syncFiles({...local,tasks:baseline});
  const localFiles=planner.syncFiles(local);
  if(localFiles.size!==expected.size||![...localFiles].every(([id,file])=>samePrivateValue(expected.get(id),file))||
    ![...expected.keys()].every(id=>prev.files.some(([key])=>key===id))) throw Error("附件或附件标识有改动，未执行合并。");
  // Both metadata and bytes must match the base before an automatic attachment-preserving merge.
  for(const [id,hash] of prev.files) {
    const blob=await planner.syncReadFile(id);
    if(await bytesHash(await blob.arrayBuffer())!==hash) throw Error("附件内容有改动，未执行合并。");
  }
  const next={...local,tasks:net.tasks};
  if(!validBackup(next)||!advanced.validData(next,new Map(prev.files))) throw Error("合并后的版本校验未通过，未写入。");
  const text=JSON.stringify(next);
  const fingerprint=await workspaceHash(text);
  const version=await pushWorkspace(head.id,text,stillCurrent);
  privateSync.version=version;
  if(!stillCurrent()) throw Error("远端已保存合并版，但本机又有新改动，已保留；请再点击同步。");
  saveWorkspace(next);
  data=next;
  saveSyncMeta({base:version.id,fingerprint});
  privateSync.phase="synced";
  render();
  showPrivateSync("已合并两台设备各自修改的任务，历史版本仍可查。");
}
function restoreVersion(id, latestVersion=false) {
  confirmPrivateDialog(latestVersion?"恢复最新版本":"恢复到本机","确认后会用此版本覆盖本机任务、资料库记录、报告草稿和设置。若需保留本机改动，请先在个人设置选择「导出备份」。",()=>{
    runPrivate(async()=>{
      const remote=await loadHead();
      const local=workspaceBytes(), stored=localStorage.getItem(key);
      await pullWorkspace(id,local,stored);
      const latest=id===remote?.id;
      privateSync.phase=latest?"synced":"idle";
      saveSyncMeta({base:latest?id:remote?.id??null,fingerprint:latest?await workspaceHash(workspaceBytes()):null,
        ...(latest?{}:{auto:false})});
      showPrivateSync(latest?"最新版本已恢复到本机。":"历史版本已恢复到本机，自动同步已暂停。需要将它设为远端版本时，可手动同步。");
    });
  });
}
function privatePanel() {
  const head='<p class="settings-note private-settings-intro">这是同一所有者的跨设备同步，不会邀请或共享给其他人。两台设备需打开同一个 HTTPS 工作台。</p>'+
    '<details class="private-sync-help"><summary>连接和恢复怎么操作？</summary>'+operationSteps("私有同步操作步骤",[
      "两台设备打开同一个私网 HTTPS 地址。127.0.0.1 只在当前设备可用，不需要把端口暴露到公网。",
      "主设备用所有者口令连接并同步一次，然后生成配对码。第二台在这个页面输入配对码，不需要所有者口令。",
      "第二台已有不同数据时先导出备份，再手动选「恢复最新版本」。配对不会自动恢复或覆盖数据。",
      "如果两台设备都改过任务，可先尝试合并不同任务。同一任务互有改动时，不自动覆盖；可以保留本机备份后再选择版本。"
    ])+'</details>';
  const localOnly=["127.0.0.1","localhost","[::1]"].includes(globalThis.location?.hostname);
  const address=localOnly?'<p class="settings-note private-sync-local">当前是本机地址。要配对另一台设备，需先在两台设备上打开同一个私网 HTTPS 地址。</p>':"";
  const ownerKeyHint=localOnly&&document.body?.dataset?.hearingPersonal==="true"
    ?document.body.dataset.niumaDesktop==="true"
      ?"在 Mac 顶部菜单栏选择「罗盘 → 复制所有者口令」，然后粘贴到下面。"
      :"在 Finder 按 ⌘⇧G，打开 ~/Library/Application Support/牛马罗盘/，从 pilot-owner-key.txt 复制口令。"
    :"";
  if(!privateSync.connected) {
    return head+address+'<section class="tool-tile"><form id="private-pair-login" class="collab-form">'+
      field("设备名称",'<input name="name" maxlength="80" required placeholder="例如：我的笔记本">',true)+
      field("一次性配对码",'<input name="code" maxlength="40" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="由主设备生成">',true)+
      '<button class="primary" type="submit">配对本设备</button></form>'+
      (isRemoteSyncWorkspace()?"":'<details class="private-sync-help"><summary>在主设备使用所有者口令</summary>'+
      (ownerKeyHint?'<p class="settings-note">'+esc(ownerKeyHint)+'</p>':"")+
      '<form id="private-login" class="collab-form">'+
      field("所有者口令",'<input name="secret" type="password" required autocomplete="current-password">',true)+
      '<button class="secondary" type="submit">连接所有者账户</button></form></details>')+
      '<p class="tool-empty" role="status">'+esc(privateSync.message)+'</p></section>';
  }
  const meta=readSyncMeta(), version=privateSync.version;
  const pair=privateSync.role==="owner"&&privateSync.pair?.expires>Date.now()?privateSync.pair:null;
  const ownerTools=privateSync.role==="owner"?'<section class="tool-tile collab-card private-device-card"><h3>本人设备</h3>'+
    '<p class="settings-note">配对码十分钟内有效，仅能使用一次。设备只可读写你的私有同步，不会取得所有者后台权限。</p>'+
    (pair?'<div class="private-pair-code">'+field("一次性配对码",'<input id="private-pair-code" readonly autocomplete="off"'+attr("value",pair.code)+'>',true)+
      '<button type="button" class="secondary" id="private-copy-code">复制配对码</button></div>':"")+
    '<div class="tool-controls"><button type="button" class="secondary" id="private-create-pair">'+(pair?"重新生成":"配对新设备")+'</button></div>'+
    (privateSync.devices.length?'<div class="private-device-list">'+privateSync.devices.map(item=>
      '<div class="collab-row"><span>'+esc(item.name)+'</span><small>到期 '+esc(new Date(item.expires).toLocaleDateString("zh-CN"))+'</small>'+
      '<button type="button" class="secondary"'+attr("data-private-device-revoke",item.id)+'>撤销</button></div>').join("")+'</div>':"")+'</section>':"";
  return head+address+(privateSync.device?'<p class="settings-note">当前设备：'+esc(privateSync.device.name)+' · 已配对</p>':"")+
    '<section class="tool-tile collab-card"><form id="private-settings" class="collab-form">'+
    field("设备名称",'<input name="device" maxlength="80"'+attr("value",meta.device||"我的设备")+'>',true)+
    '<label class="toggle-field"><input type="checkbox" name="auto"'+(meta.auto?" checked":"")+'>联网时自动同步</label>'+
    '<button class="secondary">保存同步设置</button></form>'+
    '<p class="tool-empty" role="status">'+esc(privateSync.message||(version?
      "已连接 · 最新版本由 "+version.device+" 保存于 "+new Date(version.created).toLocaleString("zh-CN",{hour12:false}):
      "已连接 · 还没有远端版本"))+'</p>'+
    '<div class="tool-controls"><button type="button" class="primary" id="private-sync">立即同步</button>'+
    (privateSync.phase==="conflict"?'<button type="button" class="secondary" id="private-merge">合并不冲突的任务</button>':"")+
    '<button type="button" class="secondary" id="private-history">查看版本记录</button></div>'+
    '<details class="private-sync-help"><summary>恢复或指定版本</summary><div class="tool-controls">'+
    (version?'<button type="button" class="secondary" id="private-restore">恢复最新版本</button>':"")+
    '<button type="button" class="secondary" id="private-force">以本机为准</button></div></details></section>'+ownerTools+
    (privateSync.versions?.length?'<section class="tool-tile collab-card"><h3>版本记录</h3>'+
      privateSync.versions.map(v=>'<div class="collab-row"><span>'+esc(v.device)+'</span><small>'+
        esc(new Date(v.created).toLocaleString("zh-CN",{hour12:false}))+'</small><button class="secondary" data-private-revision="'+
        esc(v.id)+'">恢复到本机</button></div>').join("")+
      (privateSync.next?'<button class="secondary" id="private-older">加载更早版本</button>':"")+'</section>':"");
}
async function listPrivateHistory(more) {
  const suffix=more&&privateSync.next?"?before="+encodeURIComponent(privateSync.next):"";
  const {versions,next}=await collabApi("private/history"+suffix);
  privateSync.versions=more?[...privateSync.versions,...versions]:versions;
  privateSync.next=next;
  if(!privateSync.versions.length) showPrivateSync("还没有保存过版本。");
}
document.addEventListener("submit",event=>{
  const form=event.target;
  if(!["private-login","private-pair-login","private-settings"].includes(form.id)) return;
  event.preventDefault();
  if(form.id==="private-login") {
    const secret=form.elements.secret.value;
    runPrivate(async()=>{
      await collabApi("owner/login",{key:secret});
      const version=await loadPrivateAccess();
      showPrivateSync(version?"已连接所有者账户。":"已连接所有者账户，点击「立即同步」保存首个版本。");
    });
  } else if(form.id==="private-pair-login") {
    const {name,code}=form.elements;
    const payload={name:name.value.trim(),code:code.value.trim()};
    runPrivate(async()=>{
      const {device}=await collabApi("private/pair/redeem",payload);
      saveSyncMeta({device:device.name,auto:false});
      const version=await loadPrivateAccess();
      showPrivateSync(version?"配对成功。自动同步未开启；请先核对本机数据，再决定是否恢复远端版本。":"配对成功。尚无远端版本，建议先从主设备上传。");
    });
  } else {
    saveSyncMeta({device:form.elements.device.value.trim()||"我的设备",auto:form.elements.auto.checked});
    showPrivateSync("同步设置已保存。");
    if(readSyncMeta().auto) syncCycle(true);
  }
});
document.addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button) return;
  if(button.id==="private-create-pair") return runPrivate(async()=>{
    privateSync.pair=await collabApi("private/pair/create",{});
    showPrivateSync("配对码只给你自己的第二台设备；无需发送给其他人。");
  });
  if(button.id==="private-copy-code") {
    const input=$("private-pair-code");
    if(!input||!privateSync.pair||privateSync.pair.expires<=Date.now()) return toast("配对码已过期，请重新生成");
    if(!globalThis.navigator?.clipboard) {input.select();return;}
    void navigator.clipboard.writeText(input.value).then(()=>toast("已复制配对码")).catch(()=>input.select());
    return;
  }
  if(button.dataset.privateDeviceRevoke) {
    const device=privateSync.devices.find(item=>item.id===button.dataset.privateDeviceRevoke);
    if(!device) return;
    return confirmPrivateDialog("撤销设备","「"+device.name+"」将不能继续同步，不会清除这台设备已有的数据。",()=>runPrivate(async()=>{
      await collabApi("private/device/revoke",{id:device.id});
      await loadPrivateAccess();
      showPrivateSync("设备已撤销。");
    }));
  }
  if(button.id==="private-sync") syncCycle();
  if(button.id==="private-merge"&&privateSync.phase==="conflict") runPrivate(mergePrivateVersions);
  if(button.id==="private-restore"&&privateSync.version) restoreVersion(privateSync.version.id,true);
  if(button.dataset.privateRevision) restoreVersion(button.dataset.privateRevision);
  if(button.id==="private-history"||button.id==="private-older") runPrivate(()=>listPrivateHistory(button.id==="private-older"));
  if(button.id==="private-force") {
    const displayed=privateSync.version?.id??null;
    confirmPrivateDialog("以本机为准","将本机数据保存成远端最新版本。已有远端版本可在版本记录中恢复。",()=>{
      runPrivate(async()=>{
        const latest=await loadHead();
        if((latest?.id??null)!==displayed) throw Error("远端版本已变化，请查看提示后重新确认");
        privateSync.version=await pushWorkspace(displayed);
        showPrivateSync("已将本机数据保存为最新版本。");
      });
    });
  }
});
setInterval(resumePrivateSync,60000);
globalThis.addEventListener?.("online",resumePrivateSync);
dialog.addEventListener?.("close",()=>{
  privateSync.pair=null;
  if(readSyncMeta().auto) {
    clearTimeout(privateSync.timer);
    privateSync.timer=setTimeout(resumePrivateSync,500);
  }
});
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible") resumePrivateSync();
});
if(typeof navigator!=="undefined"&&navigator.serviceWorker&&globalThis.isSecureContext) {
  navigator.serviceWorker.register("/offline.js").catch(()=>{});
}
restoreTabView();
if(isRemoteSyncWorkspace()) {
  void collabApi("private/access",undefined,8000).then(access=>{
    if(access.role==="none"&&!dialog.open) {
      settings(data.settings,"backup");
      $("open-private-sync").click();
    }
  }).catch(()=>{});
}
startWorkspaceIntake();
startWechatReminderSync();
if(typeof initializeHearingView==="function") initializeHearingView();
if(view==="reports") openReportWorkspace();
if(view==="im") void refreshImInbox();
else {
  syncImInBackground();
  refreshVisibleImNavCount();
}

'use strict';
const $=id=>document.getElementById(id);
const statuses={todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成',closed:'已关闭'};
const state={data:null,task:null,progress:null,reportDirty:false,reportRevision:0,busy:0,sequence:0};
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
$('day').value=today();
const tell=text=>{$('notice').textContent=text;};
const add=(parent,tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;parent.append(node);return node;};
const formData=form=>Object.fromEntries(new FormData(form));
function changeSession(authenticated) {
 $('login').hidden=authenticated;$('workspace').hidden=!authenticated;
 if(!authenticated){state.data=null;state.task=null;state.progress=null;state.reportDirty=false;$('edit').hidden=true;$('progress').hidden=true;$('tasks').replaceChildren();$('materials').replaceChildren();$('reviews').replaceChildren();$('report').elements.body.value='';}
}
async function api(path,body) {
 const response=await fetch('/api/'+path,{credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const value=await response.json().catch(()=>({}));
 if(!response.ok) throw Object.assign(new Error(value.error?.message??value.error??value.message??'本机服务暂时不可用'),{status:response.status});
 return value;
}
const protectedEdit=()=>state.task||state.progress||state.reportDirty||state.busy;
async function refresh({force=false,silent=false}={}) {
 if(!force&&(protectedEdit()||document.hidden||document.activeElement?.matches('input, textarea, select')))return;
 const token=++state.sequence;
 try{
  const p=new URLSearchParams({kind:$('kind').value,day:$('day').value||today()});
  const data=await api('workspace?'+p);
  if(token!==state.sequence||(!force&&protectedEdit()))return;
  state.data=data;changeSession(true);render();
  if(!silent)tell('已加载本机工作台。');
 }catch(e){
  if(token!==state.sequence)return;
  if(e.status===401){changeSession(false);if(!silent)tell('请输入本机工作台口令。');}
  else if(!silent||!state.data)tell(e.message);
 }
}
function options(){
 for(const select of document.querySelectorAll('[data-catalog]')){
  const selected=select.value;
  select.replaceChildren(new Option('未分配',''));
  for(const row of state.data[select.dataset.catalog]??[]) {
   if(!row.archivedAt&&!row.deletedAt&&row.status!=='archived')select.add(new Option(row.name,row.id));
  }
  select.value=selected;
  if(selected&&!select.value){select.add(new Option('原归属（已归档）',selected));select.value=selected;}
 }
}
function outputList(node,items,empty,summary){
 node.replaceChildren();
 for(const item of items??[])add(node,'li',summary(item));
 if(!node.childNodes.length)add(node,'li',empty);
}
function render(){
 options();renderTasks();
 const report=state.data.report??{};
 const materials=report.materials;
 $('period').textContent=materials?.periodStart?[materials.periodStart,materials.periodEnd].filter(Boolean).join(' 至 '):'';
 if(!state.reportDirty){
  $('report').elements.body.value=report.draft?.body??'';
  state.reportRevision=report.draft?.revision??0;
 }
 outputList($('materials'),materials?.items,'暂无工作素材。',item=>[item.number?'#'+item.number:'',item.title??item.label??item.detail??item.text??'工作记录',item.status?statuses[item.status]??item.status:''].filter(Boolean).join(' · '));
 outputList($('reviews'),state.data.reviews,'暂无复盘。',item=>[item.occurredOn,item.title??(typeof item.body==='string'?item.body:item.body?.summary)??'复盘记录'].filter(Boolean).join(' · '));
}
function action(parent,label,handler){const b=add(parent,'button',label);b.className='quiet';b.type='button';b.onclick=handler;}
function renderTasks(){
 const node=$('tasks');node.replaceChildren();
 const q=$('query').value.normalize('NFKC').trim().toLowerCase();
 const lookup=(group,id)=>(state.data[group]??[]).find(row=>row.id===id)?.name;
 const tasks=(state.data.tasks??[]).filter(t=>!t.deletedAt&&(!q||['#'+t.number,t.title,t.notes,lookup('projects',t.projectId),lookup('lists',t.listId)].some(v=>String(v??'').normalize('NFKC').toLowerCase().includes(q))));
 if(!tasks.length)add(node,'p',q?'没有匹配的任务。':'还没有任务。').className='muted';
 for(const task of tasks){
  const row=add(node,'article');row.className='task';
  const top=add(row,'div');top.className='heading';add(top,'h3','#'+task.number+' '+task.title);
  const badge=add(top,'span',statuses[task.status]??task.status);badge.className='badge badge-'+(Object.hasOwn(statuses,task.status)?task.status:'todo');
  const meta=[lookup('projects',task.projectId),lookup('lists',task.listId),task.dueDate?'截止 '+task.dueDate:'未设截止'].filter(Boolean);
  add(row,'p',meta.join(' · ')).className='muted';
  if(task.notes)add(row,'p',task.notes).className='notes';
  const buttons=add(row,'div');buttons.className='actions';
  if(!['done','closed'].includes(task.status)){
   action(buttons,'编辑',()=>beginEdit(task));
   action(buttons,'记进展',()=>beginProgress(task,'progress'));
   action(buttons,'完成并记录',()=>beginProgress(task,'complete'));
   action(buttons,'关闭并记录',()=>beginProgress(task,'close'));
  }else action(buttons,'重新打开',()=>transition(task,'reopen'));
 }
}
const taskFields=form=>{const r=formData(form);for(const key of ['projectId','listId','dueDate'])r[key]||=null;return r;};
function clearEditors(){
 state.task=null;state.progress=null;$('edit').hidden=true;$('progress').hidden=true;
}
function beginEdit(task){
 clearEditors();state.task=task;const f=$('edit');f.hidden=false;$('editing').textContent='编辑 #'+task.number;
 for(const field of ['title','notes','dueDate','projectId','listId','status']){
  const el=f.elements[field];const value=task[field]??'';
  if(el.tagName==='SELECT'&&value&&![...el.options].some(o=>o.value===value))el.add(new Option('原归属（已归档）',value));
  el.value=value;
 }
 f.elements.title.focus();
}
function beginProgress(task,mode){
 clearEditors();state.progress={task,mode};const f=$('progress');f.hidden=false;f.reset();
 $('progressSubmit').textContent=({progress:'保存进展',complete:'标为已完成',close:'关闭任务'})[mode];
 f.elements.text.required=mode==='progress';f.elements.text.focus();
}
async function mutation(path,body,onSuccess=()=>{},message='已保存。'){
 if(state.busy)return;
 state.busy++;state.sequence++;
 try {await api(path,body);onSuccess();await refresh({force:true,silent:true});if(state.data)tell(message);}
 catch(e){if(e.status===401){changeSession(false);tell('会话已过期，请重新连接。');}else tell(e.status===409?'数据已被更新，本次未覆盖。请先保留你的输入，再刷新或重新打开后编辑。':e.message);}
 finally{state.busy--;}
}
function transition(task,action,result,done=()=>{}){
 return mutation('tasks/transition',{id:task.id,expectedRevision:task.revision,action,...(result?{result}:{})},done);
}
function submit(id,handler){$(id).addEventListener('submit',e=>{e.preventDefault();handler(e.currentTarget);});}
submit('signin',async f=>{
 if(state.busy)return;state.busy++;state.sequence++;
 try{await api('session',formData(f));f.reset();await refresh({force:true});}catch(e){tell(e.message);}finally{state.busy--;}
});
submit('create',f=>mutation('tasks/create',taskFields(f),()=>f.reset(),'任务已创建。'));
submit('edit',f=>{if(state.task)void mutation('tasks/update',{id:state.task.id,expectedRevision:state.task.revision,patch:taskFields(f)},clearEditors);});
submit('progress',f=>{if(!state.progress)return;const {task,mode}=state.progress;
 const {text}=formData(f);
 if(mode==='progress')void mutation('tasks/progress',{id:task.id,expectedRevision:task.revision,text},clearEditors);
 else void transition(task,mode,text,clearEditors);
});
submit('addProject',f=>mutation('projects/create',formData(f),()=>f.reset(),'项目已创建。'));
submit('addList',f=>mutation('lists/create',formData(f),()=>f.reset(),'清单已创建。'));
submit('report',f=>mutation('reports/save',{kind:$('kind').value,day:$('day').value||today(),body:f.elements.body.value,expectedRevision:state.reportRevision},()=>{state.reportDirty=false;},'草稿已保存，未发送。'));
$('report').elements.body.addEventListener('input',()=>{state.reportDirty=true;});
$('reload').onclick=()=>{if(protectedEdit())tell('有编辑尚未结束。请先保存或取消，再刷新；报告草稿可用下方「放弃未保存编辑」。');else void refresh({force:true});};
$('editCancel').onclick=()=>{clearEditors();void refresh({force:true,silent:true});};
$('progressCancel').onclick=$('editCancel').onclick;
$('query').addEventListener('input',()=>{if(state.data)renderTasks();});
$('clear').onclick=()=>{$('query').value='';if(state.data)renderTasks();};
const discard=add($('report'),'button','放弃未保存编辑');discard.type='button';discard.className='quiet';
discard.onclick=()=>{state.reportDirty=false;void refresh({force:true});};
for(const id of ['day','kind'])$(id).onchange=()=>{
 if(state.reportDirty||state.busy){$(id).value=state.data?.[id]??(id==='kind'?'daily':today());tell('请先保存草稿或放弃未保存编辑，再切换周期。');return;}
 void refresh({force:true});
};
window.addEventListener('focus',()=>void refresh({silent:true}));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh({silent:true});});
setInterval(()=>{if(state.data)void refresh({silent:true});},10000);
void refresh({force:true});

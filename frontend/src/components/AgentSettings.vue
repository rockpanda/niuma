<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import UiButton from './UiButton.vue'
import {useConfirm} from './use-confirm'

type Grant={agent:string;write:boolean;reports:boolean;expiresAt:number}
const actions={create_task:'新建',record_progress:'记录进展',complete_task:'完成',close_task:'关闭'}
type Entry={at:number;agent:string;action:keyof typeof actions;number:number}
type Access={grants:Grant[];token?:string;writes:Entry[]}
const writes=ref<Entry[]>([])
const confirm=useConfirm()
const agent=ref(''),write=ref(false),reports=ref(false),busy=ref(false),error=ref('')
const grants=ref<Grant[]>([]),token=ref(''),issuedTo=ref('')
const port=location.port
const scope=(g:Pick<Grant,'write'|'reports'>)=>['读取全部任务、项目和清单',g.write&&'新建任务、记录进展、完成及关闭任务',g.reports&&'读取报告及素材'].filter(Boolean).join('，')
let timer:number|undefined
const controller=new AbortController()
async function refresh(body?:object){
  if(busy.value)return
  busy.value=true;error.value=''
  try{
    const data=await requestWorkspaceJson<Access>('/api/settings/agents',body,{signal:controller.signal})
    grants.value=data.grants;writes.value=data.writes
    token.value=data.token??''
    if(data.token){issuedTo.value=agent.value;agent.value='';write.value=false;reports.value=false}
  }catch(cause){error.value=cause instanceof Error?cause.message:'无法读取授权，请刷新。'}
  finally{busy.value=false}
}
async function grant(){
  const next={agent:agent.value,write:write.value,reports:reports.value}
  if(await confirm('允许 '+next.agent+' 在一小时内'+scope(next)+'？请仅授权可信客户端。'))await refresh({...next,action:'grant',confirmed:true})
}
async function revoke(id:string){
  if(await confirm('立即撤销 '+id+' 的工作台访问权限？'))await refresh({agent:id,action:'revoke',confirmed:true})
}
onMounted(()=>{
  void refresh()
  timer=window.setInterval(()=>{
    grants.value=grants.value.filter(g=>g.expiresAt>Date.now())
    if(!grants.value.some(g=>g.agent===issuedTo.value))token.value=''
  },10000)
})
onUnmounted(()=>{controller.abort();window.clearInterval(timer);token.value=''})
</script>
<template>
  <section class="agent-settings">
    <div class="section-heading"><h2>Agent 接入</h2><UiButton :disabled="busy" @click="refresh()">刷新授权</UiButton></div>
    <p class="muted">通过本机 MCP 连接，端口 {{port}}。授权一小时后或工作台服务重启后失效。工具不提供消息发送或报告发布。</p>
    <form @submit.prevent="grant">
      <label class="ui-field"><span>Agent 标识</span><input required v-model.trim="agent" :disabled="busy" maxlength="40" pattern="[a-z][a-z0-9_\-]{1,39}" placeholder="例如 project-helper" autocomplete="off"></label>
      <p class="muted">以小写字母开头，限 2 至 40 个小写字母、数字、下划线或短横线。每个客户端使用独立标识，续授权时沿用原标识。</p>
      <strong>访问权限</strong><p class="muted">默认可读取全部任务、项目和清单。按需开启以下权限。</p>
      <label class="settings-row"><span>允许新建、记录进展、完成及关闭任务</span><input type="checkbox" v-model="write" :disabled="busy"></label>
      <label class="settings-row"><span>允许读取报告和素材</span><input type="checkbox" v-model="reports" :disabled="busy"></label>
      <div class="form-footer"><UiButton type="submit" variant="primary" :disabled="busy||!agent||!!token">生成临时凭证</UiButton></div>
    </form>
    <p v-if="error" role="alert">{{error}}</p>
    <div v-if="token">
      <label class="ui-field"><span>{{issuedTo}} 的临时凭证</span><input readonly :value="token" @focus="($event.target as HTMLInputElement).select()" autocomplete="off"></label>
      <p class="muted">仅本次显示。请存入客户端的密钥配置，勿发送到聊天中。离开页面不会撤销授权。</p>
      <UiButton @click="token=''">隐藏凭证</UiButton>
    </div>
    <h3>当前授权（{{grants.length}}）</h3>
    <p v-if="!grants.length" class="muted">暂无有效授权。</p>
    <article class="settings-row" v-for="g in grants" :key="g.agent">
      <div><strong>{{g.agent}}</strong> · {{new Date(g.expiresAt).toLocaleTimeString()}} 到期<p class="muted">{{scope(g)}}</p></div>
      <UiButton :disabled="busy" @click="revoke(g.agent)">撤销授权</UiButton>
    </article>
    <template v-if="writes.length">
      <h3>最近的任务操作</h3>
      <p v-for="(entry,i) in writes" :key="i">{{entry.agent}} · {{actions[entry.action]}} #{{entry.number}} · {{new Date(entry.at).toLocaleString()}}</p>
    </template>
  </section>
</template>

<style scoped>
.agent-settings { display:grid; gap:12px; grid-template-columns:minmax(0,1fr); overflow-wrap:anywhere; }
.agent-settings .section-heading { margin-bottom:0; }
.agent-settings form { display:grid; gap:10px; grid-template-columns:minmax(0,1fr); }
.agent-settings .settings-row { gap:12px; padding-top:10px; line-height:1.5; }
.agent-settings label.settings-row { cursor:pointer; min-height:38px; }
.agent-settings .settings-row > div { min-width:0; }
.agent-settings .form-footer { margin-top:2px; }
.agent-settings h3 { border-top:1px solid var(--line); padding-top:12px; }
.agent-settings input[readonly] { font-family:ui-monospace,monospace; }
.agent-settings input[type=checkbox]{accent-color:var(--accent);width:16px;height:16px;flex:none}
.agent-settings article button{flex:none}
.agent-settings form strong{margin-top:4px;color:var(--aqua)}
.agent-settings form .form-footer{margin:0}
</style>

<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api/client'
import type { MessageRow, MessageDetail, MessagePage, MessageGroup, TaskInput } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { useIntakePage,queryString } from '../composables/useIntakePage'
import { archiveMonthLabel,groupIntakeRows } from '../composables/intake-archive'
import { formatDateTime } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import { useConfirm } from '../components/use-confirm'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import SourceTasks from '../components/SourceTasks.vue'
import TaskEditor from '../components/TaskEditor.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import {channelApi,wechatStates,dingStates,type ChannelConnections} from '../api/channel-commands'
import WechatSendForm from '../components/WechatSendForm.vue'

const route=useRoute(),store=useWorkspace()
const connections=ref<ChannelConnections|null>(null),composer=ref(false),sendDialog=ref<HTMLDialogElement>()
let channelEpoch=0
async function loadChannels(){
  const ticket=++channelEpoch
  try{const result=await channelApi.read();if(ticket===channelEpoch)connections.value=result}
  catch{if(ticket===channelEpoch)connections.value=null}
}
onMounted(loadChannels)
watch(()=>route.name,name=>{if(name==='messages')void loadChannels()})
onUnmounted(()=>{channelEpoch++;if(composer.value)store.editing=false})
async function openComposer(){
  if(store.busy||store.editing||connections.value?.wechat?.outbound!=='ready')return
  composer.value=true;store.editing=true
  await nextTick();sendDialog.value?.showModal()
}
function closeComposer(){
  if(store.busy)return
  sendDialog.value?.close();composer.value=false;store.editing=false;void loadChannels()
}
type VisibleGroup=Exclude<MessageGroup,'reconcile'>
const labels:Record<VisibleGroup,string>={task:'任务记录',pending:'待确认',archived:'已归档'}
const sourceName=(value:string)=>({weixin:'微信机器人',wechat:'微信',dingtalk:'企业钉钉',feishu:'飞书'} as Record<string,string>)[value]??value
const group=computed<VisibleGroup>(()=>Object.hasOwn(labels,queryString(route.query.group))?queryString(route.query.group) as VisibleGroup:'task')
const q=ref(queryString(route.query.q)),channel=ref(queryString(route.query.channel)),month=ref(queryString(route.query.month))
const {result,detail,selected,loading,error,change,load}=useIntakePage<MessageRow,MessageDetail,MessagePage>(
  ()=>api.messages({q:queryString(route.query.q),channel:queryString(route.query.channel),month:queryString(route.query.month),group:group.value,page:queryString(route.query.page,'1')}),
  api.message,
)
watch(()=>route.query,query=>{q.value=queryString(query.q);channel.value=queryString(query.channel);month.value=queryString(query.month)})
const channels=computed(()=>[{value:'',label:'全部来源'},...(result.value?.channels??[]).map(value=>({value,label:sourceName(value)}))])
const mobileDetail=computed(()=>Boolean(selected.value)&&queryString(route.query.id)===selected.value&&!error.value)
const months=computed(()=>[{value:'',label:'全部月份'},...(result.value?.months??[]).map(value=>({value,label:archiveMonthLabel(value)}))])
const timeFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false})
function formatMessagePart(value:number,formatter:Intl.DateTimeFormat){
  const d=new Date(value)
  return Number.isFinite(d.getTime())?formatter.format(d):'日期待核对'
}
const groupedMessages=computed(()=>groupIntakeRows(result.value?.items??[],row=>row.receivedAt,'day').map(group=>({day:group.label,rows:group.rows})))
const clearSearch=()=>change({q:undefined,channel:undefined,month:undefined,page:undefined,id:undefined})
const converting=ref(false),original=ref<MessageDetail|null>(null)
function search(){change({q:q.value.trim()||undefined,page:undefined,id:undefined})}
function start(){if(!detail.value||loading.value||detail.value.group!=='pending'||store.busy||store.editing)return;original.value=detail.value;converting.value=true;store.editing=true}
function close(){converting.value=false;original.value=null;store.editing=false}
async function convert(draft:TaskInput,attachments?:AttachmentDraft){
  const message=original.value
  if(message) await store.write(()=>api.convertMessage(message,draft,attachments),'任务已创建，消息已关联。',close)
}
async function archive(restore=false) {
  const message=detail.value
  if(message&&!loading.value) await store.write(()=>api.archiveMessage(message,restore),restore?'消息已恢复。':'消息已归档。')
}
const confirmAction=useConfirm()
async function removeArchived(){
  const message=detail.value
  if(!message||message.group!=='archived'||loading.value||store.busy||store.editing)return
  const text=Array.from(message.body.trim().replace(/\s+/g,' '))
  const excerpt=text.length?'「'+text.slice(0,48).join('')+(text.length>48?'…':'')+'」':'这条消息'
  if(!await confirmAction(`永久删除${excerpt}？本地收件箱中的原文将无法恢复，关联任务和来源平台上的消息不受影响。`,'永久删除'))return
  if(detail.value?.id!==message.id||group.value!=='archived'||store.busy||store.editing)return
  const removed=await store.write(()=>api.deleteArchivedMessage(message),'归档消息已删除。',()=>{detail.value=null})
  if(removed&&route.query.id===message.id)change({id:undefined})
}
</script>
<template>
  <section class="page">
    <PageHeading title="消息收件箱" glyph="chat" tone="success"/>
    <div v-if="connections?.mode==='local'" class="channel-strip">
      <nav class="sources" aria-label="消息渠道">
        <RouterLink v-if="connections.wechat" :data-state="connections.wechat.state" :to="{name:'settings',query:{section:'connections'}}">
          <span class="channel-mark">
            <svg viewBox="0 0 28 28" aria-hidden="true" fill="currentColor">
              <path d="M9 18 4 20l1-4a8 8 0 0 1-3-6c0-5 5-8 10-8 5 0 9 3 10 7-7-2-14 3-13 9Z"/>
              <path d="M18 10c5 0 9 3 9 7a7 7 0 0 1-3 5l1 4-5-2c-5 1-10-2-10-7 0-4 4-7 8-7Z" opacity=".8"/>
              <path d="M8 9h.1M14 9h.1M16 16h.1M21 16h.1" stroke="#19342f" stroke-width="2.4" stroke-linecap="round"/>
            </svg>
          </span>
          <span class="channel-copy">个人微信<small v-if="connections.wechat.state==='connected'"><span><span class="connected-label">已连接，</span>自动接收中</span></small><small v-else>{{ wechatStates[connections.wechat.state]??'待核对' }}</small></span>
          <WorkspaceIcon name="right"/>
        </RouterLink>
        <RouterLink v-if="connections.dingtalk" class="ding" :data-state="connections.dingtalk.dingtalk" :to="{name:'settings',query:{section:'connections'}}">
          <span class="channel-mark">
            <svg viewBox="0 0 28 28" aria-hidden="true" fill="currentColor">
              <path d="M2 3 26 9 14 26l1-8-7-3 9-3L5 9Z"/>
              <path d="m8 15 18-6-11 9Z" fill="#3985d5"/>
            </svg>
          </span>
          <span class="channel-copy">企业钉钉<small v-if="connections.dingtalk.dingtalk==='connected'"><span><span class="connected-label">已连接，</span>自动接收中</span></small><small v-else>{{ dingStates[connections.dingtalk.dingtalk]??'待核对' }}</small></span>
          <WorkspaceIcon name="right"/>
        </RouterLink>
      </nav>
      <div class="inbox-header-actions">
        <RouterLink class="ui-button" :to="{name:'settings',query:{section:'connections'}}"><WorkspaceIcon name="settings"/>接入管理</RouterLink>
        <UiButton v-if="connections.wechat?.outbound==='ready'" variant="primary" :disabled="store.editing||store.busy" @click="openComposer">发到微信</UiButton>
      </div>
    </div>
    <dialog v-if="composer" ref="sendDialog" class="classic-dialog" aria-label="发到微信" @cancel.prevent="closeComposer"><WechatSendForm @close="closeComposer"/></dialog>
    <section class="content-panel inbox-workbench" aria-label="消息收件箱">
      <div class="inbox-toolbar">
        <div class="inbox-tabs" role="group" aria-label="消息分类">
          <button v-for="(label,key) in labels" :key="key" type="button" :aria-pressed="group===key" :disabled="store.editing||store.busy" @click="change({group:key,month:undefined,page:undefined,id:undefined})">{{ label }} <b :class="{attention:key==='pending'&&(result?.counts[key]??0)>0}">{{ result?.counts[key]??0 }}</b></button>
        </div>
        <UiButton class="inbox-refresh" aria-label="刷新" title="刷新消息和渠道状态" :disabled="loading||store.editing||store.busy" @click="load();loadChannels()"><WorkspaceIcon name="review"/><span>刷新</span></UiButton>
      </div>
      <div :class="{ 'show-detail':mobileDetail }" class="inbox-body">
        <form v-if="!result||result.counts[group]||route.query.q||route.query.channel||route.query.month" class="inbox-search" role="search" aria-label="搜索消息" @submit.prevent="search">
          <div class="inbox-search-box"><input v-model="q" type="search" aria-label="搜索消息内容" placeholder="搜索消息原文或任务标题" maxlength="200" :disabled="store.editing||store.busy"><UiButton type="submit" :disabled="store.editing||store.busy">搜索</UiButton></div>
          <UiSelect label="消息月份" compact align-end v-model="month" :options="months" :disabled="store.editing||store.busy" @update:model-value="change({month:month||undefined,page:undefined,id:undefined})" />
          <UiSelect label="消息来源" compact align-end v-model="channel" :options="channels" :disabled="store.editing||store.busy" @update:model-value="change({channel:channel||undefined,page:undefined,id:undefined})" />
        </form>
        <div v-if="route.query.q||route.query.channel||route.query.month" class="inbox-search-status"><span class="muted" role="status">{{ loading?'正在搜索…':result?.total?'已找到 '+result.total+' 条':'没有匹配的消息' }}</span><button type="button" class="text-link" :disabled="store.editing||store.busy" @click="clearSearch">清除搜索</button></div>
        <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
        <div v-if="groupedMessages.length" class="inbox-columns">
          <section class="inbox-list" aria-label="消息列表">
            <div class="intake-list inbox-rows">
              <section v-for="cluster in groupedMessages" :key="cluster.day" class="inbox-day">
                <h3>{{ cluster.day }}</h3>
                <button v-for="row in cluster.rows" :key="row.id" type="button" class="intake-row" :class="{active:selected===row.id}" :aria-pressed="selected===row.id" :disabled="store.editing||store.busy" @click="change({id:row.id})">
                  <span class="inbox-source-mark" :class="row.channel" aria-hidden="true">{{ row.channel==='weixin'||row.channel==='wechat'?'微':row.channel==='dingtalk'?'钉':'信' }}</span>
                  <span class="inbox-row-copy"><strong>{{ row.group==='task'&&row.tasks[0]?.title||row.excerpt||'消息内容为空' }}</strong><span class="muted">{{ sourceName(row.channel) }}<template v-if="row.tasks.length"> · {{ row.tasks.length }} 项关联任务</template></span></span>
                  <time class="muted">{{ formatMessagePart(row.receivedAt,timeFormat) }}</time>
                </button>
              </section>
            </div>
            <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="change({page:String($event),id:undefined})" />
          </section>
          <section v-if="detail" class="inbox-detail" aria-label="消息详情">
            <UiButton v-if="mobileDetail" class="inbox-back" :disabled="store.editing||store.busy" @click="change({id:undefined})">‹ 消息列表</UiButton>
            <div class="inbox-meta"><strong>{{ sourceName(detail.channel) }}</strong><time class="muted">收到 {{ formatDateTime(detail.receivedAt) }}</time></div>
            <template v-if="detail.group==='task'">
              <SourceTasks :tasks="detail.tasks" :message-id="detail.id" heading="任务记录" />
              <details class="inbox-original"><summary>消息原文</summary><blockquote class="message-original">{{ detail.body||'消息内容为空' }}</blockquote></details>
            </template>
            <div v-else class="inbox-original"><h2>消息原文</h2><blockquote class="message-original">{{ detail.body||'消息内容为空' }}</blockquote></div>
            <p v-if="detail.reviewReason" class="muted">{{detail.reviewReason}}</p>
            <TaskEditor v-if="converting&&original" heading="确认任务" :initial="{title:original.body.slice(0,240),notes:original.body.slice(0,40000)}" @save="convert" @cancel="close" />
            <div v-else class="inbox-actions">
              <UiButton v-if="group==='archived'&&detail.group==='archived'" class="delete-message" variant="danger" :disabled="loading||store.editing||store.busy" @click="removeArchived">删除消息</UiButton>
              <UiButton v-if="detail.canArchive" :disabled="loading||store.editing||store.busy" @click="archive()">归档消息</UiButton>
              <UiButton v-if="detail.canRestore" :disabled="loading||store.editing||store.busy" @click="archive(true)">恢复消息</UiButton>
              <UiButton v-if="detail.group==='pending'" :disabled="loading||store.editing||store.busy" variant="primary" @click="start">转成任务</UiButton>
              <span v-if="detail.group==='archived'&&!detail.canRestore" class="muted">历史处理记录已保留，可查看关联任务。</span>
            </div>
            <SourceTasks v-if="detail.group!=='task'&&detail.tasks.length" :tasks="detail.tasks" :message-id="detail.id" />
          </section>
          <section v-else class="inbox-detail"><EmptyState title="选择一条消息" detail="查看原文及处理进度。" /></section>
        </div>
        <section v-else class="inbox-empty">
          <EmptyState :icon="group==='pending'?'clock':group==='task'?'chat':'archive'" :title="loading?'正在读取消息…':route.query.q||route.query.channel||route.query.month?'没有匹配的消息':group==='pending'?'暂时没有待确认消息':group==='task'?'还没有任务记录':'还没有归档消息'" :detail="!loading&&!route.query.q&&!route.query.channel&&group==='task'?'消息转成任务后，可在这里查看任务进度和原文。':undefined" />
          <UiButton v-if="group==='task'&&(result?.counts.pending??0)>0" @click="change({group:'pending',q:undefined,channel:undefined,page:undefined,id:undefined})">查看 {{ result?.counts.pending }} 条待确认</UiButton>
        </section>
      </div>
    </section>
  </section>
</template>
<style scoped>
.inbox-workbench{container-type:inline-size;min-width:0}
.inbox-toolbar,.inbox-search,.inbox-search-box,.inbox-search-status,.inbox-meta,.inbox-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.inbox-toolbar{margin-bottom:13px;flex-wrap:nowrap}
.inbox-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;flex:1;min-width:0;padding:4px;background:var(--bg);border:1px solid var(--line);border-radius:11px}
.inbox-tabs button{display:flex;align-items:center;justify-content:center;gap:5px;min-width:0;padding:7px 5px;min-height:34px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--muted);white-space:nowrap;font-size:13px}
.inbox-tabs button[aria-pressed=true]{background:#322849;border-color:#655585;color:#eee5ff}
.inbox-tabs b{font-size:11px;color:var(--accent);border-radius:5px;background:#292239;padding:2px 5px}
.inbox-tabs b.attention{color:#f5c18c;background:#533525}
.inbox-search{gap:8px;margin-bottom:12px}
.inbox-search :deep(.ui-popover){min-width:110px;max-width:180px}
.inbox-search :deep(.picker-trigger),.inbox-search-box input,.inbox-search-box :deep(.ui-button){height:36px;min-height:36px;font-size:13px}
@media(max-width:600px){.inbox-search :deep(.ui-popover){flex:1;max-width:none}}
.inbox-search-box{min-width:0;flex:1 1 190px;flex-wrap:nowrap}
.inbox-search-box input{flex:1;width:0;min-width:0;padding:8px 11px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:inherit}
.inbox-search-status{justify-content:space-between;margin-bottom:8px;font-size:12px}
.inbox-columns{display:grid;grid-template-columns:minmax(220px,.9fr) minmax(0,1.45fr);align-items:start;border:1px solid var(--line);border-radius:11px}
.inbox-list{min-width:0;padding:9px;border-inline-end:1px solid var(--line)}
.inbox-rows{gap:7px}
.inbox-day{display:grid;gap:3px;min-width:0}
.inbox-day h3{font-size:11px;color:var(--muted);margin:0;padding:4px 7px}
.inbox-day .intake-row{grid-template-columns:auto minmax(0,1fr) auto;align-items:start;background:transparent;border-color:transparent;gap:7px;padding:7px 6px}
.inbox-day .intake-row.active,.inbox-day .intake-row:hover{background:#302940;border-color:#655585}
.inbox-source-mark{border-radius:9px;background:#303455;color:#bfcafb;font-size:11px;font-weight:650;display:grid;place-items:center;width:28px;height:28px}
.inbox-source-mark.weixin,.inbox-source-mark.wechat{background:#244537;color:#c0f0cc}
.inbox-row-copy{min-width:0;display:grid;gap:3px}
.inbox-row-copy .muted,.inbox-day time{font-size:11px}
.inbox-detail{padding:18px;min-width:0;display:grid;gap:14px}
.inbox-meta{font-size:12px;justify-content:space-between}
.inbox-original{border:1px solid var(--line);border-radius:9px;padding:11px 13px;min-width:0}
.inbox-original h2,.inbox-original summary{font-size:14px;margin:0}
.inbox-original summary{cursor:pointer}
.inbox-original blockquote{margin:8px 0 0}
.inbox-actions{justify-content:flex-end}
.delete-message{margin-right:auto}
.inbox-empty{display:grid;place-items:center;gap:8px}
.inbox-detail .inbox-back{display:none}
@container (max-width:640px){
 .inbox-columns{display:block}
 .inbox-list{border-inline-end:0}
 .inbox-body:not(.show-detail) .inbox-detail,.inbox-body.show-detail :is(.inbox-list,.inbox-search,.inbox-search-status){display:none}
 .inbox-detail .inbox-back{display:inline-flex;justify-self:start}
}
@container (max-width:420px){
 .inbox-toolbar .inbox-refresh{padding:6px;min-width:32px}
 .inbox-refresh span{display:none}
 .inbox-tabs{gap:2px;padding:2px}
 .inbox-tabs button{font-size:12px;gap:3px;padding-inline:3px}
 .inbox-search-box{flex-basis:100%}
}
.channel-strip,.inbox-header-actions,.sources{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.channel-strip{justify-content:space-between;gap:14px}
.inbox-header-actions{margin-inline-start:auto}
.sources{flex:1 1 450px;max-width:580px;align-items:stretch}
.sources:empty{display:none}
.sources a{
  --tone:var(--green);--status:var(--muted);
  display:flex;gap:12px;align-items:center;flex:1 1 200px;min-width:0;max-width:300px;
  padding:12px 14px;border:1px solid var(--line);border-radius:12px;color:var(--text);text-decoration:none;
  background:linear-gradient(105deg,color-mix(in srgb,var(--tone) 8%,var(--surface)),var(--surface) 90%);
}
.sources .ding{--tone:#83bdff}
.sources a[data-state=connected]{--status:var(--green)}
.sources a:is([data-state=connecting],[data-state=retrying],[data-state=paused]){--status:var(--amber)}
.sources a:is([data-state=expired],[data-state=disconnected],[data-state=runtime-unavailable]){--status:#ffa4ac}
.sources a:hover,.sources a:focus-visible{border-color:var(--tone)}
.channel-mark{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;color:var(--tone);background:color-mix(in srgb,var(--tone) 13%,transparent)}
.channel-mark svg{width:25px;height:25px}
.channel-copy{display:grid;gap:4px;font-size:15px;font-weight:650}
.channel-copy small{display:flex;gap:6px;align-items:center;font-size:12px;font-weight:400;color:var(--status)}
.channel-copy small:before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
.sources a>svg{margin-left:auto;color:var(--muted);width:16px;height:16px;flex:none}
@media(max-width:720px){
  .sources,.sources a{max-width:none}
  .sources a{flex-basis:150px;padding:10px;gap:8px}
  .channel-mark{width:30px;height:30px;border-radius:9px}
  .channel-mark svg{width:20px;height:20px}
  .channel-copy{font-size:14px}
  .channel-copy small{line-height:1.45}
  .connected-label{display:none}
}
.inbox-toolbar{justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:10px}
.inbox-tabs{max-width:390px}
.inbox-tabs button[aria-pressed=true]{background:#23413e;border-color:#437769;color:#a1ebd9}
.inbox-tabs button[aria-pressed=true] b{color:#a1ebd9;background:#17302e}
.inbox-workbench :deep(.empty-state){background:radial-gradient(ellipse at 50% 30%,#61deba0c,transparent 68%);padding-block:38px}
.inbox-workbench :deep(.empty-mark){background:#66dfbd19;color:var(--green)}
@container (max-width:275px){
  .inbox-toolbar{gap:4px}
  .inbox-tabs button{flex-direction:column;white-space:normal;padding-inline:0}
}
</style>

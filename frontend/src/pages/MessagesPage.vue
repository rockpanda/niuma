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
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import SourceTasks from '../components/SourceTasks.vue'
import TaskEditor from '../components/TaskEditor.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import {channelApi,type ChannelConnections} from '../api/channel-commands'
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
</script>
<template>
  <section class="page">
    <PageHeading title="消息收件箱" summary="集中查看待确认消息、任务记录和已归档消息。" glyph="chat" tone="neutral"><div v-if="connections?.mode==='local'" class="inbox-header-actions"><UiButton v-if="connections.wechat?.outbound==='ready'" variant="primary" :disabled="store.editing||store.busy" @click="openComposer">发到微信</UiButton><RouterLink v-else class="ui-button" :to="{name:'settings',query:{section:'notify',view:'connections'}}">接入管理</RouterLink></div></PageHeading>
    <dialog v-if="composer" ref="sendDialog" class="classic-dialog" aria-label="发到微信" @cancel.prevent="closeComposer"><WechatSendForm @close="closeComposer"/></dialog>
    <section class="content-panel inbox-workbench" aria-label="消息收件箱">
      <div class="inbox-toolbar">
        <div class="inbox-tabs" role="group" aria-label="消息分类">
          <button v-for="(label,key) in labels" :key="key" type="button" :aria-pressed="group===key" :disabled="store.editing||store.busy" @click="change({group:key,month:undefined,page:undefined,id:undefined})">{{ label }} <b :class="{attention:key==='pending'&&(result?.counts[key]??0)>0}">{{ result?.counts[key]??0 }}</b></button>
        </div>
        <UiButton :disabled="loading||store.editing||store.busy" @click="load">刷新</UiButton>
      </div>
      <div :class="{ 'show-detail':mobileDetail }" class="inbox-body">
        <form v-if="!result||result.counts[group]||route.query.q||route.query.channel||route.query.month" class="inbox-search" role="search" aria-label="搜索消息" @submit.prevent="search">
          <div class="inbox-search-box"><input v-model="q" type="search" aria-label="搜索消息内容" placeholder="搜索消息原文或任务标题" maxlength="200" :disabled="store.editing||store.busy"><UiButton type="submit" :disabled="store.editing||store.busy">搜索</UiButton></div>
          <UiSelect label="消息月份" v-model="month" :options="months" :disabled="store.editing||store.busy" @update:model-value="change({month:month||undefined,page:undefined,id:undefined})" />
          <UiSelect label="消息来源" v-model="channel" :options="channels" :disabled="store.editing||store.busy" @update:model-value="change({channel:channel||undefined,page:undefined,id:undefined})" />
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
              <SourceTasks :tasks="detail.tasks" heading="任务记录" />
              <details class="inbox-original"><summary>消息原文</summary><blockquote class="message-original">{{ detail.body||'消息内容为空' }}</blockquote></details>
            </template>
            <div v-else class="inbox-original"><h2>消息原文</h2><blockquote class="message-original">{{ detail.body||'消息内容为空' }}</blockquote></div>
            <p v-if="detail.reviewReason" class="muted">{{detail.reviewReason}}</p>
            <TaskEditor v-if="converting&&original" heading="确认任务" :initial="{title:original.body.slice(0,240),notes:original.body.slice(0,40000)}" @save="convert" @cancel="close" />
            <div v-else class="inbox-actions">
              <UiButton v-if="detail.canArchive" :disabled="loading||store.editing||store.busy" @click="archive()">归档消息</UiButton>
              <UiButton v-if="detail.canRestore" :disabled="loading||store.editing||store.busy" @click="archive(true)">恢复消息</UiButton>
              <UiButton v-if="detail.group==='pending'" :disabled="loading||store.editing||store.busy" variant="primary" @click="start">转成任务</UiButton>
              <span v-if="detail.group==='archived'&&!detail.canRestore" class="muted">历史处理记录已保留，可查看关联任务。</span>
            </div>
            <SourceTasks v-if="detail.group!=='task'&&detail.tasks.length" :tasks="detail.tasks" />
          </section>
          <section v-else class="inbox-detail"><EmptyState title="选择一条消息" detail="查看原文及处理进度。" /></section>
        </div>
        <section v-else class="inbox-empty">
          <EmptyState :title="loading?'正在读取消息…':route.query.q||route.query.channel||route.query.month?'没有匹配的消息':group==='pending'?'暂时没有待确认消息':group==='task'?'还没有任务记录':'还没有归档消息'" :detail="!loading&&!route.query.q&&!route.query.channel&&group==='task'?'消息转成任务后，可在这里查看任务进度和原文。':undefined" />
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
.inbox-empty{display:grid;place-items:center;gap:8px}
.inbox-detail .inbox-back{display:none}
@container (max-width:640px){
 .inbox-columns{display:block}
 .inbox-list{border-inline-end:0}
 .inbox-body:not(.show-detail) .inbox-detail,.inbox-body.show-detail :is(.inbox-list,.inbox-search,.inbox-search-status){display:none}
 .inbox-detail .inbox-back{display:inline-flex;justify-self:start}
}
@container (max-width:420px){
 .inbox-toolbar{flex-wrap:wrap}
 .inbox-tabs{flex-basis:100%}
 .inbox-tabs button{font-size:12px;gap:3px;padding-inline:3px}
 .inbox-search-box{flex-basis:100%}
}
</style>

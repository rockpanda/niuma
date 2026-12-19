<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api/client'
import type { MessageRow, MessageDetail, MessagePage, MessageGroup, TaskInput } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { useIntakePage,queryString } from '../composables/useIntakePage'
import { formatDateTime } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import SourceTasks from '../components/SourceTasks.vue'
import TaskEditor from '../components/TaskEditor.vue'

const route=useRoute(),store=useWorkspace()
const labels:Record<MessageGroup,string>={pending:'待处理',task:'任务记录',archived:'已归档',reconcile:'待对账'}
const sourceName=(value:string)=>({weixin:'微信机器人',wechat:'微信',dingtalk:'企业钉钉',feishu:'飞书'} as Record<string,string>)[value]??value
const group=computed<MessageGroup>(()=>Object.hasOwn(labels,queryString(route.query.group))?queryString(route.query.group) as MessageGroup:'pending')
const q=ref(queryString(route.query.q)),channel=ref(queryString(route.query.channel))
const {result,detail,selected,loading,error,change}=useIntakePage<MessageRow,MessageDetail,MessagePage>(
  ()=>api.messages({q:queryString(route.query.q),channel:queryString(route.query.channel),group:group.value,page:queryString(route.query.page,'1')}),
  api.message,
)
watch(()=>route.query,query=>{q.value=queryString(query.q);channel.value=queryString(query.channel)})
const channels=computed(()=>[{value:'',label:'全部来源'},...(result.value?.channels??[]).map(value=>({value,label:sourceName(value)}))])
const converting=ref(false),original=ref<MessageDetail|null>(null)
function search(){change({q:q.value.trim()||undefined,page:undefined,id:undefined})}
function start(){if(!detail.value||loading.value||detail.value.group!=='pending'||store.busy||store.editing)return;original.value=detail.value;converting.value=true;store.editing=true}
function close(){converting.value=false;original.value=null;store.editing=false}
async function convert(draft:TaskInput){
  const message=original.value
  if(message) await store.write(()=>api.convertMessage(message,draft),'任务已创建，消息已关联。',close)
}
async function archive(restore=false) {
  const message=detail.value
  if(message&&!loading.value) await store.write(()=>api.archiveMessage(message,restore),restore?'消息已恢复。':'消息已归档。')
}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>消息收件箱</h1><p class="muted">查看消息、确认任务及处理记录</p></div></div>
    <div class="message-tabs" aria-label="消息状态">
      <button v-for="(label,key) in labels" :key="key" type="button" :aria-pressed="group===key" :class="{active:group===key}" :disabled="store.editing||store.busy" @click="change({group:key,page:undefined,id:undefined})">{{ label }} <b>{{ result?.counts[key]??0 }}</b></button>
    </div>
    <div class="intake-layout">
      <section class="content-panel intake-sidebar">
        <form class="intake-search" @submit.prevent="search"><UiField label="搜索消息"><input v-model="q" type="search" placeholder="搜索消息内容" maxlength="200" :disabled="store.editing||store.busy"></UiField><UiButton type="submit" :disabled="store.editing||store.busy">搜索</UiButton></form>
        <UiSelect label="消息来源" v-model="channel" :options="channels" :disabled="store.editing||store.busy" @update:model-value="change({channel:channel||undefined,page:undefined,id:undefined})" />
        <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
        <div class="intake-list">
          <button v-for="row in result?.items??[]" :key="row.id" type="button" class="intake-row" :class="{active:selected===row.id}" :disabled="store.editing||store.busy" @click="change({id:row.id})">
            <span class="intake-meta"><span>{{ sourceName(row.channel) }}</span><span>{{ formatDateTime(row.receivedAt) }}</span></span>
            <strong>{{ row.excerpt||'消息内容为空' }}</strong><span v-if="row.tasks.length" class="muted">{{ row.tasks.length }} 项关联任务</span>
          </button>
          <p v-if="!loading&&!result?.items.length" class="muted">没有匹配的消息。</p>
        </div>
        <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="change({page:String($event),id:undefined})" />
      </section>
      <div v-if="detail" class="intake-detail">
        <section class="content-panel message-detail">
          <div class="section-heading message-header"><h2>{{ sourceName(detail.channel) }}</h2><span class="muted">收到 {{ formatDateTime(detail.receivedAt) }}</span></div>
          <p class="message-original">{{ detail.body||'消息内容为空' }}</p>
          <p v-if="detail.group==='reconcile'" class="reconcile-note">旧版处理记录或任务投影待对账，请先核对历史数据。</p>
          <div class="meeting-actions">
            <UiButton v-if="detail.canArchive" :disabled="loading||store.editing||store.busy" @click="archive()">归档消息</UiButton>
            <UiButton v-if="detail.canRestore" :disabled="loading||store.editing||store.busy" @click="archive(true)">恢复消息</UiButton>
            <UiButton v-if="detail.group==='pending'" :disabled="loading||store.editing||store.busy" variant="primary" @click="start">转成任务</UiButton>
            <span v-if="detail.group==='archived'&&!detail.canRestore" class="muted">历史处理记录已保留，可查看关联任务。</span>
          </div>
        </section>
        <TaskEditor v-if="converting&&original" heading="确认任务" :initial="{title:original.body.slice(0,240),notes:original.body.slice(0,40000)}" @save="convert" @cancel="close" />
        <div v-if="detail.tasks.length" class="content-panel"><SourceTasks :tasks="detail.tasks" /></div>
      </div>
      <section v-else class="content-panel"><EmptyState :title="result?.total?'选择一条消息':'暂无'+labels[group]+'消息'" :detail="result?.total?'查看原文及处理进度。':undefined" /></section>
    </div>
  </section>
</template>

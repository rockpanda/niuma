<script setup lang="ts">
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { OperationsPage as OperationsResult } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import {operationLabel,operationReasons} from '../composables/operationLabels'
import { today,formatDateTime } from '../composables/dates'
import { queryString } from '../composables/useIntakePage'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import StatusBadge from '../components/StatusBadge.vue'
import UiButton from '../components/UiButton.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const kind=computed(()=>route.query.kind==='jobs'?'jobs':'notifications')
const result=ref<OperationsResult|null>(null),error=ref(''),loading=ref(false)
const labels:Record<string,string>={queued:'待执行',running:'执行中',succeeded:'成功',sent:'已发送',unknown:'送达未确认',failed:'失败',cancelled:'已取消'}
const history=computed(()=>result.value?.legacyWechat)
const hasHistory=computed(()=>Boolean(Object.keys(history.value?.commands??{}).length||Object.keys(history.value?.outbound??{}).length))
const legacyLabels:Record<string,string>={applied:'已核对',rejected:'未执行',pending:'待核对',orphan:'缺关联',superseded:'已有后续状态',conflict:'状态冲突',unsupported:'格式不支持',accepted:'微信已受理',unknown:'送达未确认',failed:'未发送成功'}
const due=computed(()=>(store.data?.tasks??[]).filter(t=>t.deletedAt===null&&t.dueDate&&!['done','closed'].includes(t.status)).sort((a,b)=>(a.dueDate??'').localeCompare(b.dueDate??'')))
let seq=0
async function load(){
  const ticket=++seq
  if(result.value?.kind!==kind.value)result.value=null
  loading.value=true;error.value=''
  try{const next=await api.operations(kind.value,queryString(route.query.page,'1'));if(ticket===seq){result.value=next;error.value=''}}
  catch(cause){if(ticket===seq)error.value=cause instanceof Error?cause.message:'运行记录读取失败'}
  finally{if(ticket===seq)loading.value=false}
}
watch([()=>route.fullPath,()=>store.generation],()=>void load(),{immediate:true})
onBeforeUnmount(()=>{seq++})
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>提醒与运行</h1><p class="muted">查看任务截止时间和后台执行回执</p></div><UiButton :disabled="loading" @click="load">{{ loading?'读取中…':'刷新记录' }}</UiButton></div>
    <section class="content-panel">
      <div class="section-heading"><h2>待完成任务的截止时间 <small>{{ due.length }} 项</small></h2></div>
      <EmptyState v-if="!due.length" title="暂无设置截止日期的待办" />
      <div class="operation-list"><article v-for="task in due" :key="task.id" class="source-task-row"><div><div class="task-title"><span class="task-number">#{{ task.number }}</span><strong>{{ task.title }}</strong></div><div class="task-meta"><StatusBadge :status="task.status"/><span class="date-label" :class="{'overdue-text':task.dueDate!<today()}">截止 {{ task.dueDate }} {{ task.dueTime??'' }}</span></div></div><RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+task.number}}">查看任务 ›</RouterLink></article></div>
    </section>
    <section v-if="hasHistory" class="content-panel">
      <div class="section-heading"><h2>旧版微信历史</h2></div>
      <p class="muted">已登记的旧指令和通知不会重放。送达未确认不代表未送达。</p>
      <div v-if="Object.keys(history?.commands??{}).length" class="operation-summary"><strong>任务指令</strong><span v-for="(count,state) in history?.commands" :key="state">{{ legacyLabels[state]??state }} <b>{{ count }}</b></span></div>
      <div v-if="Object.keys(history?.outbound??{}).length" class="operation-summary"><strong>发送凭证</strong><span v-for="(count,state) in history?.outbound" :key="state">{{ legacyLabels[state]??state }} <b>{{ count }}</b></span></div>
    </section>
    <section class="content-panel">
      <div class="message-tabs"><button type="button" :class="{active:kind==='notifications'}" @click="router.replace({query:{kind:'notifications'}})">通知回执</button><button type="button" :class="{active:kind==='jobs'}" @click="router.replace({query:{kind:'jobs'}})">自动化作业</button></div>
      <div class="operation-summary"><span v-for="(count,state) in result?.counts??{}" :key="state">{{ labels[state]??state }} <b>{{ count }}</b></span></div>
      <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
      <p v-else-if="loading&&!result" class="muted" role="status">正在读取运行记录…</p>
      <EmptyState v-else-if="result&&!result.items.length" :title="kind==='jobs'?'暂无自动化作业':'暂无通知回执'" detail="真实渠道发送与调度配置仍待正式联调。" />
      <div class="operation-list"><article v-for="row in result?.items??[]" :key="row.id" class="source-task-row"><div><strong>{{ operationLabel(row) }}</strong><div class="task-meta"><span>{{ row.channel==='simulation'&&row.state==='sent'?'模拟受理':labels[row.state]??row.state }}</span><span>尝试 {{ row.attempt }} 次</span><span v-if="row.attemptedAt||row.runAfter">{{ formatDateTime(row.attemptedAt??row.runAfter) }}</span></div></div><span v-if="row.failureCode" class="muted">{{ operationReasons[row.failureCode]??row.failureCode }}</span></article></div>
      <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" @change="router.replace({query:{kind,page:String($event)}})" />
    </section>
  </section>
</template>

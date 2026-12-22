<script setup lang="ts">
import {useConfirm} from '../components/use-confirm'
import {modelFeatures} from '../api/model-commands'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { OperationsPage as OperationsResult } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import {operationLabel,operationReasons,operationStates as labels,operationState,reportPlanStatus,pushPlanStatus,reportRunLabels,reportScheduleLabel,deadlinePlanLabel,briefPlanLabel} from '../composables/operationLabels'
import { formatDateTime } from '../composables/dates'
import { queryString } from '../composables/useIntakePage'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import UiButton from '../components/UiButton.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const kind=computed(()=>route.query.kind==='jobs'?'jobs':'notifications')
const result=ref<OperationsResult|null>(null),error=ref(''),loading=ref(false)
const confirmAction=useConfirm()
const featureNames:Record<string,string>={...modelFeatures,test:'连接测试'}
const results:Record<string,string>={ok:'成功',cancelled:'已取消',limited:'达到调用限制，请稍后重试',timeout:'响应超时，请检查网络',failed:'失败，请检查模型配置'}
const lanes:Record<string,string>={reports:'报告',reminders:'提醒',ai:'自动归类与消息补判'}
const undoNotice=ref('')
async function undo(batchId:string){
  if(!await confirmAction('撤回这批归类？之后修改过的任务会跳过。'))return
  const ok=await store.write(async()=>{
    const row=await api.undoBoardAssignment(batchId)
    undoNotice.value='已撤回 '+row.undone+' 项，跳过 '+row.skipped+' 项。'
  },'归类记录已更新。')
  if(ok)await load()
}
const showRead=ref(false),reminderLimit=ref(8)
const reminders=computed(()=>result.value?.reminders??[])
const pending=computed(()=>reminders.value.filter(r=>r.readAt===null))
const displayedReminders=computed(()=>showRead.value?reminders.value:pending.value)
async function mark(id:string){await store.write(()=>api.markReminder(id),'提醒已标记为已读。');await load()}
const history=computed(()=>result.value?.legacyWechat)
const hasHistory=computed(()=>Boolean(Object.keys(history.value?.commands??{}).length||Object.keys(history.value?.outbound??{}).length))
const legacyLabels:Record<string,string>={applied:'已核对',rejected:'未执行',pending:'待核对',orphan:'缺关联',superseded:'已有后续状态',conflict:'状态冲突',unsupported:'格式不支持',accepted:'微信已受理',unknown:'送达未确认',failed:'未发送成功'}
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
    <PageHeading title="提醒与运行" summary="计划时间均为北京时间" glyph="clock" tone="planning"><UiButton :disabled="loading" @click="load">{{ loading?'读取中…':'刷新记录' }}</UiButton></PageHeading>
    <div v-if="result?.notificationPlan||result?.reportPlan" class="operation-plan">
      <section v-if="result.notificationPlan" class="plan">
        <header><WorkspaceIcon name="bell"/><h2>当前提醒计划</h2><RouterLink :to="{name:'settings',query:{section:'notify'}}">设置提醒 <WorkspaceIcon name="right"/></RouterLink></header>
        <p>{{pushPlanStatus(result)}}</p>
        <dl>
          <div><dt>每日任务简报</dt><dd>{{briefPlanLabel(result)}}</dd></div>
          <div><dt>任务截止提醒</dt><dd>{{deadlinePlanLabel(result.notificationPlan)}}</dd></div>
        </dl>
      </section>
      <section v-if="result.reportPlan" class="plan reports">
        <header><WorkspaceIcon name="report"/><h2>报告发布计划</h2><RouterLink :to="{name:'settings',query:{section:'reports'}}">设置报告 <WorkspaceIcon name="right"/></RouterLink></header>
        <p>{{reportPlanStatus(result.reportPlan)}}</p>
        <dl><div v-for="item in result.reportPlan.plans" :key="item.kind"><dt>{{item.kind==='daily'?'日报':'周报'}}</dt>
          <dd>{{reportScheduleLabel(item)}}
            <small v-if="item.nextAt">下次 {{formatDateTime(item.nextAt)}}</small>
            <small v-if="item.last">{{formatDateTime(item.last.at)}} · {{reportRunLabels[item.last.state]??'未完成'}}<template v-if="item.last.code"> · {{operationReasons[item.last.code]??'请检查报告配置和工作素材'}}</template></small>
          </dd>
        </div></dl>
      </section>
    </div>
    <section v-if="reminders.length" class="content-panel">
      <div class="section-heading"><h2>任务与子任务提醒 <small>{{ pending.length }} 条未读</small></h2><UiButton v-if="reminders.length>pending.length" @click="showRead=!showRead">{{ showRead?'只看未读':'包含已读' }}</UiButton></div>
      <EmptyState v-if="!displayedReminders.length" title="暂无未读提醒"/>
      <article v-for="row in displayedReminders.slice(0,reminderLimit)" :key="row.id" class="source-task-row"><div><RouterLink :to="{name:'tasks',query:{q:'#'+row.number}}">#{{ row.number }} {{ row.title }}</RouterLink><div class="task-meta">{{ row.kind==='step'?'子任务提醒':'任务提醒' }} · {{ row.readAt===null?'未读':'已读' }} · {{ formatDateTime(row.at) }}</div></div><UiButton v-if="row.readAt===null" :disabled="store.busy||store.editing" @click="mark(row.id)">标为已读</UiButton></article>
      <UiButton v-if="displayedReminders.length>reminderLimit" @click="reminderLimit+=8">显示更多</UiButton>
    </section>
    <p v-for="failure in result?.workerFailures" :key="failure.name" role="alert">{{lanes[failure.name]}}检查失败，请检查授权或连接。{{formatDateTime(failure.lastAt)}}</p>
    <details class="content-panel" v-if="result?.modelRuns?.length">
      <summary>AI 调用记录 · 最近 {{result.modelRuns.length}} 次</summary>
      <p class="muted">最多保留 30 天、500 条。模型用代号显示，未返回的用量不估算。</p>
      <article v-for="(run,i) in result.modelRuns" :key="i" class="source-task-row">
        <div><strong>{{featureNames[run.feature]}} · {{results[run.state]}}</strong>
          <p class="muted">{{formatDateTime(run.startedAt)}} · {{run.model}} · {{run.elapsedMs}} ms</p>
          <small>输入 {{run.inputTokens??'—'}} / 输出 {{run.outputTokens??'—'}} Token</small>
        </div>
      </article>
    </details>
    <p v-if="undoNotice" role="status">{{undoNotice}}</p>
    <details class="content-panel" v-if="result?.assignments?.length">
      <summary>近期项目归类</summary>
      <article v-for="batch in result.assignments" :key="batch.batchId" class="source-task-row">
        <span>{{formatDateTime(batch.at)}} · {{batch.count}} 项</span>
        <UiButton :disabled="store.busy" @click="undo(batch.batchId)">撤回归类</UiButton>
      </article>
    </details>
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
      <EmptyState v-else-if="result&&!result.items.length" :title="kind==='jobs'?'暂无自动化作业':'暂无通知回执'" :detail="result.schedulerMode==='local'?'计划运行后将在此展示执行结果。':'独立测试环境不发送真实通知。'" />
      <div class="operation-list"><article v-for="row in result?.items??[]" :key="row.id" class="source-task-row"><div><strong>{{ operationLabel(row) }}</strong><div class="task-meta"><span>{{ operationState(row) }}</span><span>尝试 {{ row.attempt }} 次</span><span v-if="row.attemptedAt||row.runAfter">{{ formatDateTime(row.attemptedAt??row.runAfter) }}</span></div></div><span v-if="row.failureCode" class="muted">{{ operationReasons[row.failureCode]??'请核对配置和运行状态' }}</span></article></div>
      <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" @change="router.replace({query:{kind,page:String($event)}})" />
    </section>
  </section>
</template>

<style scoped>
.operation-plan{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:14px}
.plan{--tone:var(--amber);background:linear-gradient(120deg,color-mix(in srgb,var(--tone) 7%,var(--surface)),var(--surface) 75%);padding:16px 18px;border-radius:12px;border:1px solid var(--line)}
.reports{--tone:var(--aqua)}
.plan header,.plan a,.plan dl div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.plan header>svg,.plan a{color:var(--tone)}
.plan header>svg{width:20px;height:20px}
.plan a{margin-left:auto;gap:2px;font-size:13px;text-decoration:none;padding-block:5px}
.plan a:hover{text-decoration:underline}
.plan p,.plan dt,.plan small{color:var(--muted);font-size:12px}
.plan p{margin:6px 0 14px}
.plan dl{margin:0}
.plan dl div{border-top:1px solid var(--line);padding:10px 0;align-items:baseline}
.plan dl div:last-child{padding-bottom:0}
.plan dd{margin:0 0 0 auto;text-align:right;font-size:13px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.plan small{display:block;margin-top:5px}
@media(max-width:480px){.plan{padding:12px}.plan h2{font-size:14px}}
</style>

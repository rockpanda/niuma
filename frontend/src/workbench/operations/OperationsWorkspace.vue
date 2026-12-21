<script setup lang="ts">
import PageHeading from "../core/PageHeading.vue"
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { OperationsPage } from '../../api/types'
import EmptyState from '../../components/EmptyState.vue'
import {operationLabel,operationReasons as reasons,operationStates as labels,operationState,reportPlanStatus,pushPlanStatus,reportRunLabels,reportScheduleLabel,deadlinePlanLabel,briefPlanLabel} from '../../composables/operationLabels'
import {formatDateTime} from '../../composables/dates'
const props=defineProps<{load:(kind:'notifications'|'jobs',page:number)=>Promise<OperationsPage>;mark?:(id:string)=>Promise<unknown>;localDesktop?:boolean}>()
const kind=ref<'notifications'|'jobs'>('notifications'), page=ref(1), result=ref<OperationsPage|null>(null), error=ref(''), loading=ref(false)
const historic:Record<string,string>={applied:'已核对',rejected:'未执行',pending:'待核对',orphan:'缺关联',superseded:'已有后续状态',conflict:'状态冲突',unsupported:'格式不支持',accepted:'微信已受理',unknown:'送达未确认',failed:'未发送成功'}
const history=computed(()=>result.value?.legacyWechat)
const plan=computed(()=>result.value?.notificationPlan)
const reportPlan=computed(()=>result.value?.reportPlan)
const reportState=computed(()=>reportPlanStatus(reportPlan.value))
const pushStatus=computed(()=>pushPlanStatus(result.value))
const showRead=ref(false), reminderLimit=ref(8), saving=ref(""), markError=ref("")
const reminders=computed(()=>result.value?.reminders??[])
const pending=computed(()=>reminders.value.filter(row=>row.readAt===null))
const visibleReminders=computed(()=>showRead.value?reminders.value:pending.value)
const beijing=(ms:number)=>new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(ms)
const records=ref<HTMLElement|null>(null)
function jumpToRecords(){records.value?.scrollIntoView({block:'start'});records.value?.focus({preventScroll:true})}
let sequence=0,timer:ReturnType<typeof setInterval>|undefined
async function refresh(){
  const ticket=++sequence;loading.value=true;error.value=''
  try{const response=await props.load(kind.value,page.value);if(ticket===sequence)result.value=response}
  catch(cause){if(ticket===sequence)error.value=cause instanceof Error?cause.message:'读取失败'}
  finally{if(ticket===sequence)loading.value=false}
}
async function mark(id:string) {
  if(saving.value||!props.mark)return;
  saving.value=id;markError.value='';
  try{await props.mark(id);await refresh()}catch(cause){markError.value=cause instanceof Error?cause.message:'标记已读失败'}
  finally{saving.value=''}
}
function choose(next:'notifications'|'jobs'){if(next===kind.value)return;kind.value=next;page.value=1;result.value=null;void refresh()}
function move(next:number){page.value=next;void refresh()}
onMounted(()=>{void refresh();timer=setInterval(()=>{if(!document.hidden&&!loading.value)void refresh()},15000)})
onBeforeUnmount(()=>{sequence++;clearInterval(timer)})
</script>
<template>
  <div class="operations-workspace">
    <PageHeading title="提醒与运行"  :summary="props.localDesktop ? '看提醒什么时候发、微信是否受理' : '查看任务提醒、通知回执与自动化作业'" glyph="clock" tone="planning"><button type="button" class="secondary" v-if="!props.localDesktop" id="view-run-records" @click="jumpToRecords">查看运行记录</button><button type="button" class="secondary" :disabled="loading" @click="refresh">{{ loading?'读取中…':'刷新记录' }}</button></PageHeading>
    <section v-if="props.localDesktop && plan" class="operations-panel operations-plan">
      <header class="operations-heading"><h2>当前提醒计划 <small>北京时间</small></h2></header>
      <dl class="operations-plan-details">
        <div><dt>推送状态</dt><dd>{{ pushStatus }}</dd></div>
        <div><dt>每日任务简报</dt><dd>{{ briefPlanLabel(result!) }}</dd></div>
        <div><dt>任务截止提醒</dt><dd>{{ deadlinePlanLabel(plan) }}</dd></div>
      </dl>
      <template v-if="reportPlan">
        <header class="operations-heading report-plan-heading"><h2>报告发布计划</h2><small class="muted">{{ reportState }}</small></header>
        <dl class="operations-plan-details report-run-details">
          <div v-for="row in reportPlan.plans" :key="row.kind"><dt>{{ row.kind==='daily'?'日报':'周报' }}</dt><dd>{{ reportScheduleLabel(row) }}<small v-if="row.nextAt">下次 {{ beijing(row.nextAt) }}</small><small v-if="row.last">{{ beijing(row.last.at) }} · {{ reportRunLabels[row.last.state]??'未完成' }}<template v-if="row.last.code"> · {{ reasons[row.last.code]??'请检查报告配置和工作素材' }}</template></small></dd></div>
        </dl>
      </template>
    </section>
    <section v-if="result?.reminders && (!props.localDesktop || reminders.length)" class="operations-panel">
      <header class="operations-heading"><h2>任务与子任务提醒 <small>{{ pending.length }} 条未读</small></h2><button v-if="reminders.length>pending.length" class="secondary" type="button" @click="showRead=!showRead">{{ showRead?'只看未读':'包含已读' }}</button></header>
      <p v-if="props.localDesktop && !visibleReminders.length" class="muted">没有未读的任务提醒。</p><EmptyState v-else-if="!visibleReminders.length" title="暂无未读提醒" detail="任务和子任务的提醒会显示在这里。"/>
      <p v-if="markError" class="operations-error" role="alert">{{ markError }}</p>
      <div v-for="row in visibleReminders.slice(0,reminderLimit)" :key="row.id" class="operations-reminder-row">
      <button class="operations-task" type="button" :data-task="row.taskId">
        <span class="task-title"><span class="task-number">#{{ row.number }}</span><strong>{{ row.title }}</strong></span>
        <span class="task-meta">{{ row.kind==='step'?'子任务提醒':'任务提醒' }} · {{ row.readAt!==null?'已读':row.at<=Date.now()?'已到期':'待提醒' }}<time :datetime="new Date(row.at).toISOString()">{{ beijing(row.at) }}</time></span>
      </button>
      <button v-if="props.mark&&row.readAt===null&&row.at<=Date.now()" type="button" class="secondary" :aria-label="'标为已读：'+row.title" :disabled="Boolean(saving)" @click="mark(row.id)">标为已读</button>
      </div>
      <button v-if="visibleReminders.length>reminderLimit" type="button" class="secondary operations-more" @click="reminderLimit+=8">再显示 {{ Math.min(visibleReminders.length-reminderLimit,8) }} 条</button>
    </section>
    <section ref="records" id="operation-run-records" tabindex="-1" aria-label="运行记录" class="operations-panel">
      <header class="operations-heading"><h2>{{ props.localDesktop ? '通知回执' : '运行记录' }}</h2><span v-if="result" class="muted">{{ result.total }} 项</span></header>
      <p v-if="result?.schedulerMode==='simulation'" class="muted">后台模拟运行中，只写入本机模拟回执，不发微信或钉钉。</p>
      <p v-if="props.localDesktop" class="muted operations-receipt-note">这里记录提醒、简报、日报周报和微信指令回复的处理结果，不列未来计划。「送达未确认」不代表发送失败。</p>
      <div v-if="!props.localDesktop" class="control-segment" role="group" aria-label="运行记录类型"><button type="button" :aria-pressed="kind==='notifications'" @click="choose('notifications')">通知回执</button><button type="button" :aria-pressed="kind==='jobs'" @click="choose('jobs')">自动化作业</button></div>
      <div v-if="result" class="operations-counts"><span v-for="(count,state) in result.counts" :key="state">{{ result.schedulerMode==='simulation'&&kind==='notifications'&&state==='sent'?'模拟受理':labels[state]??state }} <b>{{ count }}</b></span></div>
      <p v-if="error" role="alert" class="operations-error">读取运行记录失败：{{ error }}<span v-if="result">（下方为上次结果）</span></p>
      <p v-else-if="loading&&!result" role="status" class="muted">正在读取运行记录…</p>
      <p v-else-if="props.localDesktop&&result&&!result.items.length" class="muted">还没有通知回执。</p><EmptyState v-else-if="result&&!result.items.length" :title="kind==='jobs'?'暂无自动化作业':'暂无通知回执'" detail="通知执行后，会在这里留下记录。"/>
      <article v-for="row in result?.items??[]" :key="row.id" class="operations-record"><div><strong>{{ operationLabel(row) }}</strong><div class="task-meta"><span class="operation-state" :data-state="row.state">{{ operationState(row) }}</span><span>尝试 {{ row.attempt }} 次</span><time v-if="row.attemptedAt||row.runAfter">{{ formatDateTime(row.attemptedAt??row.runAfter) }}</time></div></div><span v-if="row.failureCode" class="muted">{{ reasons[row.failureCode]??row.failureCode }}</span></article>
      <footer v-if="result&&result.pages>1" class="operations-pagination"><button class="secondary" :disabled="loading||result.page<=1" @click="move(result.page-1)">上一页</button><span>{{ result.page }} / {{ result.pages }}</span><button class="secondary" :disabled="loading||result.page>=result.pages" @click="move(result.page+1)">下一页</button></footer>
    </section>
    <section v-if="history&&(Object.keys(history.commands).length||Object.keys(history.outbound).length)" class="operations-panel"><h2>旧版微信历史</h2><p class="muted">历史回执仅供核对，不会重复发送。</p><div v-for="[name,counts] in ([['任务指令',history.commands],['发送凭证',history.outbound]] as const)" :key="name" class="operations-counts"><strong>{{ name }}</strong><span v-for="(count,state) in counts" :key="state">{{ historic[state]??state }} <b>{{ count }}</b></span></div></section>
  </div>
</template>

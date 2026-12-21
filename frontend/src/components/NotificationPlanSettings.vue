<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {notificationPlanApi,type NotificationPlanSettings} from '../api/notification-commands'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiTime from './UiTime.vue'
import UiSelect from './UiSelect.vue'
const emit=defineEmits<{dirty:[boolean]}>()
const store=useWorkspace()
const baseline=ref<NotificationPlanSettings|null>(null),draft=ref<NotificationPlanSettings|null>(null)
const loading=ref(false),feedback=ref(''),failed=ref(false)
const weekdays=['周日','周一','周二','周三','周四','周五','周六'].map((label,index)=>({label,value:String(index)}))
const dirty=computed(()=>!!baseline.value&&JSON.stringify(draft.value)!==JSON.stringify(baseline.value))
const local=computed(()=>draft.value?.reportDeliveryMode==='local')
const authorization=computed(()=>baseline.value?.reportAuthorization)
const push=computed(()=>baseline.value?.livePush)
const authReason=computed(()=>({WECHAT_UNCONFIGURED:'请先绑定微信',MODEL_UNCONFIGURED:'请在个人设置配置写作模型',SCHEDULE_DISABLED:'尚未启用日报或周报计划',SETTINGS_INVALID:'配置无法读取'} as Record<string,string>)[authorization.value?.reason??'']??'尚未授权')
const pushLabels={off:'未启用实际推送',waiting:'已授权，等待微信连接',live:'实时推送已开启',unavailable:'连接已变化，需要重新授权'}
watch(dirty,value=>emit('dirty',value),{flush:'sync'})
let alive=true
onUnmounted(()=>{alive=false;emit('dirty',false)})
function useResult(next:NotificationPlanSettings){baseline.value=next;draft.value=JSON.parse(JSON.stringify(next))}
async function load(){
  if(loading.value||store.busy)return
  loading.value=true;feedback.value='';failed.value=false
  try{const result=await notificationPlanApi.read();if(alive)useResult(result)}
  catch(cause){if(alive){feedback.value=cause instanceof Error?cause.message:'通知设置暂不可读。';failed.value=true}}
  finally{loading.value=false}
}
function cancel(){if(baseline.value)useResult(baseline.value);feedback.value='';failed.value=false}
async function save(){
  if(!draft.value||store.busy||!dirty.value)return
  const current=draft.value
  feedback.value='';failed.value=false
  let next:NotificationPlanSettings|undefined
  const ok=await store.write(async()=>{next=await notificationPlanApi.save(current.settings,current.reports)},'通知计划已保存。',()=>{if(next&&alive)useResult(next)})
  if(!alive)return
  feedback.value=ok?'计划已保存。':store.notice||'未保存，请检查设置后重试。';failed.value=!ok
}
async function changeAuthorization(kind:'push'|'report',enable:boolean){
  if(!local.value||dirty.value||store.busy||loading.value)return
  const signature=authorization.value?.signature
  const prompt=kind==='push'?(enable?'确认向当前绑定的本人微信自动发送任务提醒和每日简报？':'确认关闭微信定时推送？'):
    enable?'确认按已保存的时间和模板，将报告工作素材发送至上方模型润色，并将生成的报告发送给当前绑定的本人微信？':'确认撤销自动报告发送授权？'
  if(!await confirmAction(prompt))return
  const ok=await store.write(async()=>{
    if(kind==='push')await notificationPlanApi.push(enable,true)
    else await notificationPlanApi.authorize(enable?'authorize':'revoke',true,signature)
  },'发送授权已更新。')
  if(!alive)return
  if(ok){await load();if(alive&&!failed.value)feedback.value='发送授权已更新。'}
  else{feedback.value=store.notice||'发送授权未更新。';failed.value=true}
}
onMounted(load)
</script>
<template>
  <div class="notice-settings">
    <h2>消息与通知</h2>
    <p v-if="draft" class="muted">{{ local?'实际发送状态请在提醒与运行查看；授权与渠道管理独立处理。':draft.mode==='simulation'?'当前仅模拟运行，不会发往真实渠道。':'当前仅保存本工作区的计划，不会自动发送。' }}</p>
    <p v-if="loading" role="status">正在读取计划…</p>
    <template v-if="draft">
      <form class="notice-form" @submit.prevent="save">
        <section class="notice-card">
          <label class="notice-toggle"><span>通知规则</span><input v-model="draft.settings.enabled" type="checkbox" :disabled="store.busy"></label>
          <label class="notice-toggle"><span>任务截止提醒</span><input v-model="draft.settings.deadline" type="checkbox" :disabled="store.busy"></label>
          <div class="form-grid"><label class="ui-field"><span>第一次提前（小时）</span><input type="number" min="1" max="168" step="1" v-model.number="draft.settings.first" required :disabled="store.busy"></label><label class="ui-field"><span>第二次提前（小时）</span><input type="number" min="1" max="168" step="1" v-model.number="draft.settings.second" required :disabled="store.busy"></label></div>
          <label class="notice-toggle"><span>每日任务简报</span><input v-model="draft.settings.brief" type="checkbox" :disabled="store.busy"></label>
          <UiTime label="发送时间（北京时间）" v-model="draft.settings.clock" :clearable="false" :disabled="store.busy"/>
        </section>
        <section class="notice-card">
          <h3>报告发布计划</h3>
          <label class="notice-toggle"><span>自动日报</span><input v-model="draft.reports.daily" type="checkbox" :disabled="store.busy"></label>
          <UiTime label="日报时间" v-model="draft.reports.dailyClock" :clearable="false" :disabled="store.busy"/>
          <details><summary>日报模板</summary>
            <label class="ui-field"><span>日报模板</span><textarea v-model="draft.reports.dailyTemplate" rows="5" maxlength="4000" :disabled="store.busy"/></label>
          </details>
          <label class="notice-toggle"><span>自动周报</span><input v-model="draft.reports.weekly" type="checkbox" :disabled="store.busy"></label>
          <div class="form-grid"><UiSelect label="每周" :model-value="String(draft.reports.weeklyDay)" :options="weekdays" @update:model-value="draft.reports.weeklyDay=Number($event)" :disabled="store.busy"/><UiTime label="周报时间" v-model="draft.reports.weeklyClock" :clearable="false" :disabled="store.busy"/></div>
          <details><summary>周报模板</summary>
            <label class="ui-field"><span>周报模板</span><textarea v-model="draft.reports.weeklyTemplate" rows="5" maxlength="4000" :disabled="store.busy"/></label>
          </details>
        </section>
        <div class="form-footer"><UiButton :disabled="!dirty||store.busy" @click="cancel">取消修改</UiButton><UiButton variant="primary" type="submit" :disabled="!dirty||store.busy">保存计划</UiButton></div>
      </form>
      <section v-if="local&&push" class="notice-card">
        <div class="section-heading"><h3>微信提醒推送</h3><small>{{ pushLabels[push.state] }}</small></div>
        <p v-if="!push.bound" class="muted">请先在消息接入绑定微信。</p>
        <div class="form-footer"><UiButton v-if="push.enabled" :disabled="dirty||store.busy||loading" @click="changeAuthorization('push',false)">关闭推送</UiButton><UiButton v-if="!push.enabled||push.state==='unavailable'" :disabled="dirty||store.busy||loading||!push.bound" @click="changeAuthorization('push',true)">授权推送</UiButton></div>
      </section>
      <section v-if="local&&authorization" class="notice-card">
        <div class="section-heading"><h3>自动报告发送</h3><small>{{ authorization.enabled?(authorization.connected?'已授权，连接就绪':'已授权，等待连接'):authorization.ready?'待本人授权':authReason }}</small></div>
        <div v-for="report in authorization.reports??[]" :key="report.kind" class="authorization-report"><strong>{{ report.kind==='daily'?'日报':'周报' }} · {{ report.kind==='weekly'?weekdays.find(v=>Number(v.value)===report.weekday)?.label+' ':'' }}{{ report.time }}（北京时间）</strong><small>写作模型：{{ report.destination }} · {{ report.host }}</small><small>收件方：当前绑定的本人微信</small></div>
        <p v-if="draft.briefSuppressed" class="muted">已授权的同一时段日报将代替每日任务简报。</p>
        <p v-if="dirty" class="muted">保存计划后重新核对发送授权。</p>
        <div class="form-footer"><UiButton v-if="authorization.enabled" :disabled="dirty||store.busy||loading" @click="changeAuthorization('report',false)">撤销自动发送</UiButton><UiButton v-else :disabled="dirty||store.busy||loading||!authorization.ready||!authorization.signature" @click="changeAuthorization('report',true)">确认并授权发送</UiButton></div>
      </section>
    </template>
    <UiButton v-else-if="!loading" @click="load">重新读取</UiButton>
    <p v-if="feedback" :role="failed?'alert':'status'" class="muted">{{ feedback }}</p>
  </div>
</template>
<style scoped>
.notice-settings,.notice-form,.notice-card{display:grid;gap:12px;min-width:0}
summary{cursor:pointer;color:var(--accent);padding:6px 0}
.notice-card{border:1px solid var(--line);border-radius:8px;padding:12px}
.notice-toggle{display:flex;align-items:center;justify-content:space-between;gap:10px}
.authorization-report{display:grid;gap:5px;overflow-wrap:anywhere}.authorization-report small{color:var(--muted)}
.notice-toggle input{width:16px;height:16px;accent-color:var(--accent)}
</style>

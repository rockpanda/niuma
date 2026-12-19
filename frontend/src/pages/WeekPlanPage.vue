<script setup lang="ts">
import { computed,onMounted,onUnmounted,ref } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { useWorkspace } from '../stores/workspace'
import { today,validDay,parseDay,shiftDay } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
const route=useRoute(),router=useRouter(),store=useWorkspace()
const localDay=ref(today())
let timer: ReturnType<typeof setInterval>
function refreshDay(){localDay.value=today()}
onMounted(()=>{timer=setInterval(refreshDay,30000);window.addEventListener('focus',refreshDay)})
onUnmounted(()=>{clearInterval(timer);window.removeEventListener('focus',refreshDay)})
const monday=(day:string)=>shiftDay(day,-((parseDay(day).getUTCDay()+6)%7))
const first=computed(()=>monday(validDay(route.query.week)?route.query.week:localDay.value))
const days=computed(()=>Array.from({length:7},(_,i)=>shiftDay(first.value,i)))
const current=computed(()=>days.value.includes(localDay.value)?localDay.value:first.value)
const selected=computed(()=>validDay(route.query.day)&&days.value.includes(route.query.day)?route.query.day:current.value)
const rows=computed(()=>days.value.map(day=>{
  const tasks=(store.data?.tasks??[]).filter(t=>{
    if(t.deletedAt!==null||t.status==='closed')return false
    const start=t.startDate??t.dueDate,end=t.dueDate??t.startDate
    return Boolean(start&&end&&start<=day&&(day<end||day===end&&(day===start||t.dueTime!=='00:00')))
  }).sort((a,b)=>(a.dueDate??'9999').localeCompare(b.dueDate??'9999')||a.number-b.number)
  return {day,tasks}
}))
const entries=computed(()=>rows.value.find(row=>row.day===selected.value)?.tasks??[])
function select(day:string) {
  if(validDay(day))void router.replace({query:{...route.query,week:monday(day),day}})
}
function move(offset:number){select(shiftDay(first.value,7*offset))}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>周计划</h1><p class="muted">{{ first }} 至 {{ days[6] }} · 北京时间</p></div><div class="week-controls"><UiButton @click="move(-1)">‹ 上周</UiButton><UiButton @click="select(localDay)">本周</UiButton><UiButton @click="move(1)">下周 ›</UiButton><UiDate label="跳转日期" :model-value="selected" :clearable="false" @update:model-value="select" /></div></div>
    <div class="content-panel week-days" role="group" aria-label="一周日期">
      <button v-for="(row,i) in rows" :key="row.day" type="button" :aria-current="row.day===localDay?'date':undefined" :aria-pressed="row.day===selected"
        :aria-label="row.day+' '+row.tasks.length+'项任务'" @click="select(row.day)">
        <span>周{{ '一二三四五六日'[i] }}</span><time :datetime="row.day">{{ Number(row.day.slice(8)) }} 日</time><small>{{ row.tasks.length }} 项</small>
      </button>
    </div>
    <section class="content-panel week-agenda">
      <div class="section-heading"><div><h2>{{ selected }}{{ selected===localDay?' · 今天':'' }}</h2><p class="muted">{{ entries.length }} 项任务 · {{ entries.filter(t=>t.status==='done').length }} 项完成</p></div>
        <RouterLink class="ui-button ui-button--primary" :to="{name:'tasks',query:{create:'1',day:selected}}">＋ 新建任务</RouterLink></div>
      <EmptyState v-if="!entries.length" title="当天暂无任务" />
      <article v-for="task in entries" :key="task.id" class="source-task-row">
        <div><strong>{{ task.title }}</strong><div class="task-meta"><StatusBadge :status="task.status" /><span v-if="task.startDate===selected">开始 {{ task.startTime }}</span><span v-if="task.dueDate===selected">截止 {{ task.dueTime }}</span><span v-if="task.startDate!==selected && task.dueDate!==selected">跨日任务</span></div></div>
        <RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+task.number}}">查看 ›</RouterLink>
      </article>
    </section>
  </section>
</template>
<style scoped>
.week-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.week-days{display:grid;grid-template-columns:repeat(7,minmax(62px,1fr));gap:8px;overflow-x:auto}.week-days button{display:grid;gap:4px;justify-items:center;padding:10px 3px;border:1px solid #aebdb680;border-radius:10px;background:transparent;color:inherit;font:inherit;cursor:pointer}.week-days button[aria-pressed=true]{border-color:#4c9578;background:#d2eae873}.week-days time{font-weight:700}.week-days small{opacity:.8}.week-agenda{margin-top:12px}
</style>

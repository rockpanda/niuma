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
    <section class="week-agenda">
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
.week-controls{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.week-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;padding:8px;background:#19191f;border:1px solid var(--line);border-radius:13px}.week-days button{display:grid;gap:3px;min-width:0;justify-items:center;padding:10px 3px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit}.week-days button:hover{background:#242230}.week-days button[aria-pressed=true]{border-color:#6c5a99;background:#302747}.week-days time{font-size:clamp(17px,2.4vw,26px);font-weight:650;font-variant-numeric:tabular-nums}.week-days small,.week-days button>span{color:var(--muted);font-size:12px;white-space:nowrap}.week-days button[aria-current=date] time,.week-days button[aria-pressed=true] small{color:#ccbcff}.week-agenda{margin-top:22px;border:1px solid var(--line);border-radius:13px;background:var(--surface);padding:0}.week-agenda-head{padding:18px 22px;margin:0;border-bottom:1px solid var(--line)}.week-agenda-head h2{font-size:19px}.week-today{padding:2px 7px;border-radius:5px;background:#302747;color:#d6c7ff;font-size:11px}.week-agenda .source-task-row{margin:0;padding:13px 22px;min-height:62px}.week-agenda :deep(.empty-state){min-height:166px}@media(max-width:600px){.week-days{gap:3px;padding:4px}.week-days button{padding:6px 1px}.week-days small{font-size:10px}}
</style>

<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed,onMounted,onUnmounted,ref } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { useWorkspace } from '../stores/workspace'
import { today,validDay,parseDay,shiftDay } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { taskViewFields } from '../composables/task-views'
import { taskOnCalendarDay } from '../composables/task-scope'
import EmptyState from '../components/EmptyState.vue'
const route=useRoute(),router=useRouter(),store=useWorkspace()
const localDay=ref(today())
let timer: ReturnType<typeof setInterval>
function refreshDay(){localDay.value=today()}
onMounted(()=>{timer=setInterval(refreshDay,30000);window.addEventListener('focus',refreshDay)})
onUnmounted(()=>{clearInterval(timer);window.removeEventListener('focus',refreshDay)})
const monday=(day:string)=>shiftDay(day,-((parseDay(day).getUTCDay()+6)%7))
const dateInBounds=(day:unknown):day is string=>validDay(day)&&day>='1900-01-01'&&day<='9999-12-31'
const first=computed(()=>monday(dateInBounds(route.query.week)?route.query.week:dateInBounds(route.query.day)?route.query.day:localDay.value))
const days=computed(()=>Array.from({length:7},(_,i)=>shiftDay(first.value,i)))
const current=computed(()=>days.value.includes(localDay.value)?localDay.value:first.value)
const selected=computed(()=>dateInBounds(route.query.day)&&days.value.includes(route.query.day)?route.query.day:current.value)
const dateText=(day:string,includeYear=false)=>(includeYear?day.slice(0,4)+' 年 ':'')+Number(day.slice(5,7))+' 月 '+Number(day.slice(8))+' 日'
const range=computed(()=>{
  const end=days.value.filter(dateInBounds).at(-1)??first.value
  return dateText(first.value,true)+' 至 '+dateText(end,first.value.slice(0,4)!==end.slice(0,4))
})
const selectedLabel=computed(()=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(parseDay(selected.value)))
const activeListIds=computed(()=>new Set((store.data?.lists??[]).filter(list=>!list.archivedAt&&!list.deletedAt).map(list=>list.id)))
const rows=computed(()=>days.value.map(day=>{
  const tasks=(store.data?.tasks??[]).filter(t=>{
    if(!dateInBounds(day)||t.deletedAt!==null||t.status==='closed'||t.listId&&!activeListIds.value.has(t.listId))return false
    return taskOnCalendarDay(taskViewFields(t),day)
  }).sort((a,b)=>(a.dueDate??'9999').localeCompare(b.dueDate??'9999')||a.number-b.number)
  return {day,tasks}
}))
const entries=computed(()=>rows.value.find(row=>row.day===selected.value)?.tasks??[])
function select(day:string) {
  if(dateInBounds(day))void router.replace({query:{...route.query,week:monday(day),day}})
}
function move(offset:number){select(shiftDay(selected.value,7*offset))}
function reset(){void router.replace({query:{...route.query,week:undefined,day:undefined}})}
</script>
<template>
  <section class="page">
    <PageHeading title="周计划" :summary="range" glyph="calendar" tone="planning"><div class="week-controls" role="group" aria-label="切换周次"><UiButton aria-label="上周" title="上周" @click="move(-1)">‹</UiButton><UiButton @click="reset">本周</UiButton><UiButton aria-label="下周" title="下周" @click="move(1)">›</UiButton></div></PageHeading>
    <div class="content-panel week-days" role="group" aria-label="一周日期">
      <button v-for="(row,i) in rows" :key="row.day" type="button" :aria-current="row.day===localDay?'date':undefined" :aria-pressed="row.day===selected"
        :aria-label="row.day+' '+row.tasks.length+' 项任务'" :disabled="!dateInBounds(row.day)" @click="select(row.day)">
        <span>周{{ '一二三四五六日'[i] }}</span><time :datetime="row.day">{{ row.day.slice(8) }}</time><small>{{ row.tasks.length ? row.tasks.length + ' 项' : '' }}</small>
      </button>
    </div>
    <section class="week-agenda" aria-labelledby="week-agenda-title">
      <header class="section-heading week-agenda-head"><div><h2 id="week-agenda-title">{{ selectedLabel }}<span v-if="selected===localDay" class="week-today">今天</span></h2><p v-if="entries.length" class="muted">{{ entries.length }} 项任务 · {{ entries.filter(t=>t.status==='done').length }} 项已完成</p></div>
        <RouterLink class="ui-button ui-button--primary" :to="{name:'tasks',query:{create:'1',day:selected}}">＋ 新建任务</RouterLink></header>
      <EmptyState v-if="!entries.length" title="当天暂无任务" />
      <article v-for="task in entries" :key="task.id" class="source-task-row">
        <div><RouterLink :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}"><strong>{{ task.title }}</strong></RouterLink><div class="task-meta"><StatusBadge :status="task.status" /><span v-if="task.startDate===selected">开始 {{ task.startTime }}</span><span v-if="task.dueDate===selected">截止 {{ task.dueTime }}</span><span v-if="task.startDate!==selected && task.dueDate!==selected">跨日任务</span></div></div>
        <RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">查看 ›</RouterLink>
      </article>
    </section>
  </section>
</template>
<style scoped>
.week-controls{display:flex;align-items:center;gap:3px;padding:3px;border-radius:9px;background:var(--surface-raised)}.week-controls :deep(button){border-color:transparent;background:transparent}.week-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;padding:8px;background:#19191f;border:1px solid var(--line);border-radius:13px}.week-days button{display:grid;gap:3px;min-width:0;justify-items:center;padding:10px 3px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit}.week-days button:hover{background:#242230}.week-days button[aria-pressed=true]{border-color:#6c5a99;background:#302747}.week-days time{font-size:clamp(17px,2.4vw,26px);font-weight:650;font-variant-numeric:tabular-nums}.week-days small,.week-days button>span{color:var(--muted);font-size:12px;white-space:nowrap}.week-days small{min-height:1.5em}.week-days button[aria-current=date] time,.week-days button[aria-pressed=true] small{color:#ccbcff}.week-agenda{margin-top:22px;border:1px solid var(--line);border-radius:13px;background:var(--surface);padding:0}.week-agenda-head{padding:18px 22px;margin:0;border-bottom:1px solid var(--line)}.week-agenda-head h2{display:flex;align-items:center;gap:8px;font-size:19px}.week-agenda-head p{margin-top:6px}.week-today{padding:2px 7px;border-radius:5px;background:#302747;color:#d6c7ff;font-size:11px}.week-agenda .source-task-row{margin:0;padding:13px 22px;min-height:62px}.week-agenda :deep(.empty-state){min-height:166px}@media(max-width:600px){.week-days{gap:3px;padding:4px}.week-days button{padding:6px 1px}.week-days small{font-size:10px}}
</style>

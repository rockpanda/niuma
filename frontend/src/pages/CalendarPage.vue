<script setup lang="ts">
import {computed} from 'vue'
import {RouterLink,useRoute,useRouter} from 'vue-router'
import {useWorkspace} from '../stores/workspace'
import {today,validDay,monthDays,monthLabel,shiftMonth,shiftDay} from '../composables/dates'
import type {Task} from '../api/types'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import StatusBadge from '../components/StatusBadge.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const selected=computed(()=>validDay(route.query.day)?route.query.day:today())
const month=computed(()=>selected.value.slice(0,7))
const days=computed(()=>monthDays(month.value))
const timeline=computed(()=>route.query.mode==='timeline')
const scope=computed(()=>typeof route.query.list==='string'?route.query.list:'*')
const listOptions=computed(()=>[{value:'*',label:'全部清单'},{value:'',label:'收集箱'},...(store.data?.lists??[]).filter(x=>!x.archivedAt&&!x.deletedAt).map(x=>({value:x.id,label:x.name}))])
const active=computed(()=>(store.data?.tasks??[]).filter(t=>t.deletedAt===null&&t.status!=='closed'&&(scope.value==='*'||(t.listId??'')===scope.value)))
function scheduled(t:Task,day:string){
  const first=t.startDate??t.dueDate, last=t.dueDate??t.startDate
  return Boolean(first&&last&&day>=first&&(day<last||day===last&&(day===first||t.dueTime!=='00:00')))
}
function scheduleLabel(t:Task) {
  if(t.startDate&&t.dueDate&&t.startDate!==t.dueDate)return (t.startDate.slice(5)+' '+(t.startTime??'')+' 至 '+t.dueDate.slice(5)+' '+(t.dueTime??'')).trim()
  if(t.startTime&&t.dueTime) return t.startTime+'–'+t.dueTime
  return t.startTime||t.dueTime||'全天'
}
const taskMap=computed(()=>new Map([...new Set([...days.value,selected.value])].map(day=>[day,active.value.filter(t=>scheduled(t,day)).sort((a,b)=>Number(a.status==='done')-Number(b.status==='done')||(a.startTime??a.dueTime??'').localeCompare(b.startTime??b.dueTime??'')||a.number-b.number)])))
const entries=computed(()=>taskMap.value.get(selected.value)??[])
const timed=computed(()=>entries.value.filter(t=>t.startTime||t.dueTime))
function change(changes:Record<string,string|undefined>){void router.replace({query:{...route.query,...changes}})}
function select(day:string){if(validDay(day))change({day})}
function move(offset:number){select(timeline.value?shiftDay(selected.value,offset):shiftMonth(month.value,offset)+'-01')}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>{{ timeline?'日历时间轴':'日历月视图' }}</h1><p class="muted">{{ timeline?selected:monthLabel(month) }}</p></div><div class="planner-controls"><UiButton @click="move(-1)">‹ {{ timeline?'上一天':'上个月' }}</UiButton><UiButton @click="select(today())">今天</UiButton><UiButton @click="move(1)">{{ timeline?'下一天':'下个月' }} ›</UiButton><UiDate label="跳转日期" :model-value="selected" :clearable="false" @update:model-value="select" /></div></div>
    <div class="planner-controls planner-secondary">
      <div class="planner-tabs" role="group" aria-label="切换日历视图"><UiButton :aria-pressed="!timeline" @click="change({mode:undefined})">月视图</UiButton><UiButton :aria-pressed="timeline" @click="change({mode:'timeline'})">时间轴</UiButton></div>
      <UiSelect label="筛选清单" :model-value="scope" :options="listOptions" @update:model-value="change({list:$event==='*'?undefined:$event})" />
    </div>
    <div v-if="!timeline" class="month-frame"><div class="month-grid">
      <span v-for="day in ['周一','周二','周三','周四','周五','周六','周日']" :key="day" class="month-weekday">{{ day }}</span>
      <div v-for="day in days" :key="day" class="month-cell" :class="{outside:!day.startsWith(month),selectedCell:day===selected,todayCell:day===today()}">
        <button type="button" class="month-day" :aria-label="day+' '+(taskMap.get(day)?.length??0)+'项任务'" :aria-pressed="day===selected" @click="select(day)"><span>{{ Number(day.slice(8)) }}</span><small>{{ taskMap.get(day)?.length||'' }}</small></button>
        <div class="month-items">
          <RouterLink v-for="task in (taskMap.get(day)??[]).slice(0,3)" :key="task.id" class="month-task" :class="{done:task.status==='done'}" :title="task.title+' · '+scheduleLabel(task)" :to="{name:'tasks',query:{q:'#'+task.number}}">
            <i aria-hidden="true"></i><strong>{{ task.title }}</strong>
          </RouterLink>
          <button v-if="(taskMap.get(day)?.length??0)>3" type="button" class="month-more" @click="select(day)">另有 {{ (taskMap.get(day)?.length??0)-3 }} 项</button>
        </div>
      </div>
    </div></div>
    <section v-else class="content-panel planner-timeline">
      <div class="section-heading"><h2>当日时段</h2><span class="muted">北京时间</span></div>
      <EmptyState v-if="!timed.length" title="当天没有设置时间的任务" />
      <article v-for="task in timed" :key="task.id" class="source-task-row"><time>{{ scheduleLabel(task) }}</time><RouterLink :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink></article>
    </section>
    <section class="content-panel planner-agenda">
      <div class="section-heading"><div><h2>{{ selected }}</h2><span class="muted">{{ entries.length }} 项任务</span></div><RouterLink class="ui-button" :to="{name:'tasks',query:{create:'1',day:selected}}">＋ 新建任务</RouterLink></div>
      <EmptyState v-if="!entries.length" title="这个日期没有符合筛选的任务。" />
      <article v-for="task in entries" :key="task.id" class="source-task-row"><div class="agenda-label"><time>{{ scheduleLabel(task) }}</time><strong>{{ task.title }}</strong></div><div class="task-meta"><StatusBadge :status="task.status" /><RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+task.number}}">查看 ›</RouterLink></div></article>
    </section>
  </section>
</template>
<style scoped>
.planner-controls,.planner-tabs,.agenda-label{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.planner-secondary{margin-bottom:12px}.planner-tabs [aria-pressed=true]{color:var(--accent);border-color:var(--accent)}.month-frame{overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.month-grid{display:grid;grid-template-columns:repeat(7,minmax(78px,1fr))}.month-weekday{text-align:center;padding:7px 4px;color:var(--muted);font-size:12px;border-bottom:1px solid var(--line)}.month-cell{min-width:0;min-height:94px;padding:4px;border:1px solid var(--line);border-top:0;border-left:0}.month-cell.outside{opacity:.58}.month-cell.selectedCell{background:#302747}.month-cell.todayCell .month-day{color:var(--accent)}.month-day,.month-more{border:0;color:inherit;background:none;font:inherit;text-align:left;padding:2px 5px}.month-day{display:flex;justify-content:space-between;width:100%;font-size:13px}.month-day small{color:var(--muted)}.month-items{display:grid;gap:3px}.month-task{display:flex;gap:5px;align-items:center;min-width:0;color:inherit;padding:2px 4px;border-radius:4px;background:#242230;font-size:11px}.month-task strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.month-task i{width:5px;height:5px;flex:none;border-radius:50%;background:var(--accent)}.month-task.done{opacity:.68}.month-more{font-size:10px;color:var(--accent)}.planner-agenda{margin-top:12px}.agenda-label time,.planner-timeline time{color:var(--muted);font-size:12px}.planner-timeline .source-task-row,.planner-agenda .source-task-row{min-height:38px}
</style>

<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import {computed,nextTick,onMounted,onUnmounted,ref,watch} from 'vue'
import {RouterLink,useRoute,useRouter} from 'vue-router'
import {useWorkspace} from '../stores/workspace'
import {today,validDay,monthDays,monthLabel,shiftMonth,shiftDay,parseDay} from '../composables/dates'
import type {Task} from '../api/types'
import { taskViewFields } from '../composables/task-views'
import { taskOnCalendarDay } from '../composables/task-scope'
import { calendarInterval,placeCalendarIntervals,calendarRuleMatches } from '../workbench/planning/schedule-model'
import { filterEntries, resolveFilter } from '../workbench/planning/filter-model'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import StatusBadge from '../components/StatusBadge.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const current=ref(today())
const calendarDay=(value:unknown):value is string=>validDay(value)&&value>='1900-01-01'&&value<='9999-12-31'
const selected=computed(()=>calendarDay(route.query.day)?route.query.day:current.value)
const dayLabel=(day:string)=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(parseDay(day))
function refreshDate(){current.value=today()}
let timer:ReturnType<typeof setInterval>
onMounted(()=>{timer=setInterval(refreshDate,30000);window.addEventListener('focus',refreshDate)})
onUnmounted(()=>{clearInterval(timer);window.removeEventListener('focus',refreshDate)})
const month=computed(()=>selected.value.slice(0,7))
const days=computed(()=>monthDays(month.value))
const timeline=computed(()=>route.query.mode==='timeline')
const filter=computed(()=>typeof route.query.filter==='string'?route.query.filter:
  typeof route.query.list==='string'?route.query.list?'list:'+route.query.list:'inbox':'all')
const lists=computed(()=>store.data?.lists??[])
const tones=computed(()=>new Map(lists.value.map(list=>[list.id,list.color])))
const tone=(task:Task)=>tones.value.get(task.listId??'')||'#a5a1b6'
const activeLists=computed(()=>lists.value.filter(list=>!list.archivedAt&&!list.deletedAt))
const activeListIds=computed(()=>new Set(activeLists.value.map(list=>list.id)))
const filterOptions=computed(()=>[
  ...filterEntries(store.data?.savedFilters??[],true,'all'),
  {value:'inbox',label:'收集箱'},...activeLists.value.map(list=>({value:'list:'+list.id,label:'清单 · '+list.name})),
])
const effectiveFilter=computed(()=>filterOptions.value.some(o=>o.value===filter.value)?filter.value:filterOptions.value.some(o=>o.value==='preset:'+filter.value)?'preset:'+filter.value:'all')
const attachmentIds=computed(()=>new Set((store.data?.taskAttachments??[]).map(a=>a.taskId)))
function matchesFilter(t:Task){
  const mode=effectiveFilter.value
  const rule=mode.startsWith('list:')||mode==='inbox'?{list:mode}:resolveFilter(store.data?.savedFilters??[],mode)
  return calendarRuleMatches({...taskViewFields(t),attachments:attachmentIds.value.has(t.id)?[true]:t.attachments},rule,current.value,lists.value.find(l=>l.id===t.listId)?.name)
}
const active=computed(()=>(store.data?.tasks??[]).filter(t=>t.deletedAt===null&&t.status!=='closed'&&(!t.listId||activeListIds.value.has(t.listId))&&matchesFilter(t)))
function scheduled(t:Task,day:string){
  return taskOnCalendarDay(taskViewFields(t),day)
}
function scheduleLabel(t:Task) {
  if(t.startDate&&t.dueDate&&t.startDate!==t.dueDate)return (t.startDate.slice(5)+' '+(t.startTime??'')+' 至 '+t.dueDate.slice(5)+' '+(t.dueTime??'')).trim()
  if(t.startTime&&t.dueTime) return t.startTime+'–'+t.dueTime
  return t.startTime||t.dueTime||'全天'
}
const clock=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0')
function interval(t:Task,day:string){return calendarInterval(taskViewFields(t),day)}
const taskMap=computed(()=>new Map([...new Set([...days.value,selected.value])].map(day=>[day,calendarDay(day)?active.value.filter(t=>scheduled(t,day)).sort((a,b)=>
  Number(a.status==='done')-Number(b.status==='done')||(interval(a,day)?.start??-1)-(interval(b,day)?.start??-1)||a.number-b.number):[]])))
const entries=computed(()=>taskMap.value.get(selected.value)??[])
const allDay=computed(()=>entries.value.filter(task=>!interval(task,selected.value)))
const timelineData=computed(()=>{
  const byId=new Map(entries.value.map(task=>[task.id,task])),result=placeCalendarIntervals(entries.value.map(taskViewFields),selected.value)
  return {laneCount:result.laneCount,events:result.events.map(({t,start,end,point,lane})=>({task:byId.get(t.id)!,start,end,lane,label:point?t.startTime||t.time||'':clock(start)+'–'+clock(end)}))}
})
const timelineScroll=ref<HTMLElement|null>(null)
watch([selected,timeline],async()=>{
  await nextTick()
  // Stable day timeline opens at 00:00 so earlier tasks remain visible.
  if(timelineScroll.value)timelineScroll.value.scrollTop=0
})
function change(changes:Record<string,string|undefined>){void router.replace({query:{...route.query,...changes}})}
function select(day:string){if(calendarDay(day))change({day})}
function move(offset:number){
  if(timeline.value){select(shiftDay(selected.value,offset));return}
  const next=shiftMonth(month.value,offset)
  if(!/^\d{4}-\d{2}$/.test(next))return
  const dates=monthDays(next).filter(day=>day.startsWith(next+'-'))
  const last=dates.at(-1)
  if(!last)return
  select(next+'-'+String(Math.min(Number(selected.value.slice(8)),Number(last.slice(8)))).padStart(2,'0'))
}
function hourTarget(hour:number){
  const day=hour===23?shiftDay(selected.value,1):selected.value
  return calendarDay(day)?{name:'tasks',query:{create:'1',day,startDate:selected.value,startTime:clock(hour*60),dueTime:clock((hour+1)%24*60)}}:null
}
</script>
<template>
  <section class="page">
    <PageHeading class="calendar-heading" :title="timeline?'日历时间轴':'日历月视图'" :summary="timeline?dayLabel(selected):monthLabel(month)" glyph="calendar" tone="planning"><div class="planner-controls"><UiButton @click="move(-1)">‹ {{ timeline?'上一天':'上个月' }}</UiButton><UiButton @click="select(current)">今天</UiButton><UiButton @click="move(1)">{{ timeline?'下一天':'下个月' }} ›</UiButton><UiDate label="跳转日期" :model-value="selected" :clearable="false" @update:model-value="select" /></div></PageHeading>
    <div class="planner-controls planner-secondary">
      <div class="planner-tabs" role="group" aria-label="切换日历视图"><UiButton :aria-pressed="!timeline" @click="change({mode:undefined})">月视图</UiButton><UiButton :aria-pressed="timeline" @click="change({mode:'timeline'})">时间轴</UiButton></div>
      <UiSelect label="筛选器" :model-value="effectiveFilter" :options="filterOptions" @update:model-value="change({filter:$event==='all'?undefined:$event,list:undefined})" />
    </div>
    <div v-if="!timeline" class="month-frame"><div class="month-grid">
      <span v-for="day in ['周一','周二','周三','周四','周五','周六','周日']" :key="day" class="month-weekday">{{ day }}</span>
      <div v-for="day in days" :key="day" class="month-cell" :class="{outside:!day.startsWith(month),selectedCell:day===selected,todayCell:day===current}">
        <button v-if="calendarDay(day)" type="button" class="month-day" :aria-label="dayLabel(day)+'，'+(taskMap.get(day)?.length??0)+' 项任务'" :aria-current="day===current ? 'date' : undefined" :aria-pressed="day===selected" @click="select(day)"><span>{{ Number(day.slice(8)) }}</span><small>{{ taskMap.get(day)?.length||'' }}</small></button>
        <div class="month-items">
          <RouterLink v-for="task in (taskMap.get(day)??[]).slice(0,3)" :key="task.id" class="month-task" :class="{done:task.status==='done'}" :title="task.title+' · '+scheduleLabel(task)" :style="{'--task-tone':tone(task)}" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">
            <i aria-hidden="true"></i><strong>{{ task.title }}</strong>
          </RouterLink>
          <button v-if="(taskMap.get(day)?.length??0)>3" type="button" class="month-more" @click="select(day)">另有 {{ (taskMap.get(day)?.length??0)-3 }} 项</button>
        </div>
      </div>
    </div></div>
    <template v-else>
      <section class="content-panel all-day">
        <h3>全天</h3>
        <p v-if="!allDay.length" class="muted">暂无全天任务</p>
        <RouterLink v-for="task in allDay" :key="task.id" class="all-day-task" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">{{ task.title }}</RouterLink>
      </section>
      <div ref="timelineScroll" class="timeline-scroll" aria-label="当天 24 小时时间轴">
        <div class="timeline-grid" :style="{'--timeline-width':Math.max(330,110*timelineData.laneCount+58)+'px'}">
          <div v-for="(_,hour) in 24" :key="hour" class="timeline-hour" :style="{top:(hour/24*100)+'%'}">
            <RouterLink v-if="hourTarget(hour)" class="timeline-slot" :aria-label="'在 '+clock(hour*60)+' 新建任务'" :to="hourTarget(hour)!">{{ clock(hour*60) }}</RouterLink>
            <span v-else class="timeline-slot">{{ clock(hour*60) }}</span>
          </div>
          <div class="timeline-events">
            <RouterLink v-for="event in timelineData.events" :key="event.task.id" class="timeline-event" :class="{done:event.task.status==='done'}"
              :title="event.task.title+' · '+event.label" :aria-label="event.task.title+'，'+event.label"
              :style="{'--task-tone':tone(event.task),top:(event.start/1440*100)+'%',height:((event.end-event.start)/1440*100)+'%',left:(event.lane/timelineData.laneCount*100)+'%',width:'calc('+(100/timelineData.laneCount)+'% - 3px)'}"
              :to="{name:'tasks',query:{q:'#'+event.task.number,edit:'1'}}"><strong>{{ event.task.title }}</strong><small>{{ event.label }}</small></RouterLink>
          </div>
        </div>
      </div>
    </template>
    <section class="content-panel planner-agenda">
      <div class="section-heading"><div><h2>{{ dayLabel(selected) }}</h2><span class="muted">{{ entries.length }} 项任务</span></div><RouterLink class="ui-button" :to="{name:'tasks',query:{create:'1',day:selected}}">＋ 新建任务</RouterLink></div>
      <EmptyState v-if="!entries.length" title="这个日期没有符合筛选的任务。" />
      <article v-for="task in entries" :key="task.id" class="source-task-row"><div class="agenda-label"><time>{{ scheduleLabel(task) }}</time><strong :title="task.title">{{ task.title }}</strong></div><div class="task-meta"><StatusBadge :status="task.status" /><RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">查看 ›</RouterLink></div></article>
    </section>
  </section>
</template>
<style scoped>
.planner-controls,.planner-tabs,.agenda-label{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.planner-controls{align-items:end}.planner-secondary{margin-bottom:12px}.planner-controls :deep(.picker-trigger){height:36px}.planner-tabs [aria-pressed=true]{color:var(--accent);border-color:var(--accent)}.month-frame{overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.month-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.month-weekday{text-align:center;padding:7px 4px;color:var(--muted);font-size:12px;border-bottom:1px solid var(--line)}.month-cell{min-width:0;min-height:112px;padding:4px;border:1px solid var(--line);border-top:0;border-left:0}.month-cell.outside{opacity:.58}.month-cell.selectedCell{background:#302747}.month-cell.todayCell .month-day{color:var(--accent)}.month-day,.month-more{border:0;color:inherit;background:none;font:inherit;text-align:left;padding:2px 5px}.month-day{display:flex;justify-content:space-between;width:100%;font-size:13px}.month-day small{color:var(--muted)}.month-items{display:grid;gap:3px}.month-task{display:flex;gap:5px;align-items:center;min-width:0;color:inherit;padding:2px 4px;border-radius:4px;background:#242230;font-size:11px}.month-task strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.month-task i{width:5px;height:5px;flex:none;border-radius:50%;background:var(--task-tone)}.month-task.done{opacity:.68}.month-more{font-size:10px;color:var(--accent)}.planner-agenda{margin-top:12px}.agenda-label time,.planner-timeline time{color:var(--muted);font-size:12px}.planner-timeline .source-task-row,.planner-agenda .source-task-row{min-height:38px}

.agenda-label { flex:1; min-width:0; }
.agenda-label strong { min-width:0; max-width:100%; overflow-wrap:anywhere; }
.planner-agenda .task-meta { flex:none; }
.month-items { grid-template-columns:minmax(0,1fr); }
@media(max-width:640px) {
  .planner-agenda .source-task-row { flex-direction:column; gap:4px; }
  .month-day { flex-wrap:wrap; padding-inline:1px; }
  .month-more { overflow-wrap:anywhere; padding-inline:1px; }
}
.all-day { display:grid; gap:4px; }
.all-day-task { display:block; overflow-wrap:anywhere; }
.timeline-scroll { max-height:650px; overflow:auto; border:1px solid var(--line); border-radius:11px; background:var(--surface); }
.timeline-grid { height:1380px; position:relative; min-width:var(--timeline-width); margin:8px 6px 22px; }
.timeline-hour { position:absolute; left:0; right:0; border-top:1px solid var(--line); }
.timeline-slot { display:inline-block; font:11px ui-monospace,monospace; color:var(--muted); padding:5px 4px; }
a.timeline-slot:hover { color:var(--accent); }
.timeline-events { position:absolute; inset:0 0 0 48px; pointer-events:none; }
.timeline-event { position:absolute; min-height:20px; overflow:hidden; display:flex; flex-direction:column; align-items:flex-start; padding:1px 5px; border:1px solid var(--line); border-left:3px solid var(--accent); border-radius:5px; background:#362a49; color:#f2eaff; pointer-events:auto; }
.timeline-event:hover,.timeline-event:focus-visible { background:#514064; z-index:2; }
.timeline-event strong,.timeline-event small { max-width:100%; flex-shrink:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; }
.timeline-event small { font-size:10px; color:#cfc0e8; }
.timeline-event.done { opacity:.72; }
@media(max-width:640px) {
  .calendar-heading :deep(.page-heading-actions){width:100%}
  .planner-controls{display:grid;width:100%;grid-template-columns:auto auto auto minmax(0,1fr);gap:6px}
  .planner-controls :deep(.ui-button){padding-inline:8px}
  .planner-secondary{grid-template-columns:auto minmax(0,1fr);margin-bottom:0}
  .planner-controls :deep(.picker-trigger){padding-inline:8px;gap:4px}
  .month-cell{min-height:48px;padding:0}
  .month-weekday{font-size:11px}
  .month-cell:nth-child(7n){border-right:0}
  .month-day{display:grid;justify-items:center;justify-content:center;align-content:start;gap:2px;height:100%;min-height:48px;padding-block:6px;line-height:17px;font-variant-numeric:tabular-nums}
  .month-day small:not(:empty){font-size:10px;line-height:15px;border-radius:6px;min-width:19px;padding-inline:4px;color:#d9cfff;background:#332c49}
  .selectedCell .month-day{box-shadow:inset 0 0 0 1px var(--accent)}
  .selectedCell .month-day small:not(:empty){background:var(--accent);color:var(--ink)}
  .month-day:focus-visible{outline-offset:-2px}
  /* The selected day's full task links remain available in the agenda below. */
  .month-items{display:none}
  .planner-agenda{margin-top:0}
  .planner-agenda .agenda-label{display:grid;grid-template-columns:1fr;gap:3px}
  .planner-agenda .agenda-label strong{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;line-height:1.5}
  .planner-agenda .task-meta{margin-top:0}
  .planner-agenda .source-task-row{gap:7px}
}
@media(max-width:359px){
  .planner-controls:not(.planner-secondary){grid-template-columns:repeat(3,minmax(0,1fr))}
  .planner-controls:not(.planner-secondary) :deep(.ui-popover){grid-column:1/-1}
}
.month-cell{font-variant-numeric:tabular-nums}
.month-weekday,.month-cell.outside{background:var(--surface-subtle)}
.month-cell.todayCell .month-day{font-weight:750;color:var(--focus)}
.month-cell.selectedCell{box-shadow:inset 0 2px var(--accent)}
.month-cell:not(.selectedCell):hover,.month-task:focus-visible,.month-task:hover{background:var(--surface-raised)}
.month-task:focus-visible{outline-offset:-2px}
</style>

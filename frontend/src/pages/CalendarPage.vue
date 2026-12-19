<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,ref,watch} from 'vue'
import {RouterLink,useRoute,useRouter} from 'vue-router'
import {useWorkspace} from '../stores/workspace'
import {today,validDay,monthDays,monthLabel,shiftMonth,shiftDay,parseDay} from '../composables/dates'
import type {Task} from '../api/types'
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
  {value:'all',label:'全部任务'},{value:'open',label:'待完成'},{value:'high',label:'高优先级待办'},
  {value:'late',label:'已逾期'},{value:'week',label:'未来 7 天'},{value:'done',label:'已完成'},
  {value:'inbox',label:'收集箱'},...activeLists.value.map(list=>({value:'list:'+list.id,label:'清单 · '+list.name})),
])
function matchesFilter(t:Task){
  const mode=filter.value
  if(mode==='open')return t.status!=='done'
  if(mode==='high')return t.status!=='done'&&t.priority==='high'
  if(mode==='late')return t.status!=='done'&&Boolean(t.dueDate&&t.dueDate<current.value)
  if(mode==='week')return Boolean((t.dueDate??t.startDate??'')>=current.value&&(t.startDate??t.dueDate??'')<=shiftDay(current.value,6))
  if(mode==='done')return t.status==='done'
  if(mode==='inbox')return !t.listId
  if(mode.startsWith('list:'))return t.listId===mode.slice(5)
  return true
}
const active=computed(()=>(store.data?.tasks??[]).filter(t=>t.deletedAt===null&&t.status!=='closed'&&(!t.listId||activeListIds.value.has(t.listId))&&matchesFilter(t)))
function scheduled(t:Task,day:string){
  const first=t.startDate??t.dueDate, last=t.dueDate??t.startDate
  return Boolean(first&&last&&day>=first&&(day<last||day===last&&(day===first||t.dueTime!=='00:00')))
}
function scheduleLabel(t:Task) {
  if(t.startDate&&t.dueDate&&t.startDate!==t.dueDate)return (t.startDate.slice(5)+' '+(t.startTime??'')+' 至 '+t.dueDate.slice(5)+' '+(t.dueTime??'')).trim()
  if(t.startTime&&t.dueTime) return t.startTime+'–'+t.dueTime
  return t.startTime||t.dueTime||'全天'
}
const minute=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3,5))
const clock=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0')
function interval(t:Task,day:string) {
  const time=t.startTime??t.dueTime
  if(!time||!scheduled(t,day))return null
  if(!t.startDate||!t.dueDate||t.startDate===t.dueDate&&(!t.startTime||!t.dueTime)){
    const start=minute(time)
    return {start,end:Math.min(start+20,1440),label:time}
  }
  const start=day===t.startDate&&t.startTime?minute(t.startTime):0
  const end=day===t.dueDate&&t.dueTime?minute(t.dueTime):1440
  return {start,end,label:clock(start)+'–'+clock(end)}
}
const taskMap=computed(()=>new Map([...new Set([...days.value,selected.value])].map(day=>[day,calendarDay(day)?active.value.filter(t=>scheduled(t,day)).sort((a,b)=>
  Number(a.status==='done')-Number(b.status==='done')||(interval(a,day)?.start??-1)-(interval(b,day)?.start??-1)||a.number-b.number):[]])))
const entries=computed(()=>taskMap.value.get(selected.value)??[])
const allDay=computed(()=>entries.value.filter(task=>!interval(task,selected.value)))
const timelineData=computed(()=>{
  const lanes:number[]=[]
  const events=entries.value.flatMap(task=>{
    const span=interval(task,selected.value)
    return span?[{task,...span,lane:0}]:[]
  }).sort((a,b)=>a.start-b.start||b.end-a.end)
  for(const event of events){
    const free=lanes.findIndex(end=>end<=event.start)
    event.lane=free<0?lanes.length:free
    lanes[event.lane]=Math.max(event.start+25,event.end)
  }
  return {events,laneCount:Math.max(1,lanes.length)}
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
    <div class="page-heading"><div><h1>{{ timeline?'日历时间轴':'日历月视图' }}</h1><p class="muted">{{ timeline?dayLabel(selected):monthLabel(month) }}</p></div><div class="planner-controls"><UiButton @click="move(-1)">‹ {{ timeline?'上一天':'上个月' }}</UiButton><UiButton @click="select(current)">今天</UiButton><UiButton @click="move(1)">{{ timeline?'下一天':'下个月' }} ›</UiButton><UiDate label="跳转日期" :model-value="selected" :clearable="false" @update:model-value="select" /></div></div>
    <div class="planner-controls planner-secondary">
      <div class="planner-tabs" role="group" aria-label="切换日历视图"><UiButton :aria-pressed="!timeline" @click="change({mode:undefined})">月视图</UiButton><UiButton :aria-pressed="timeline" @click="change({mode:'timeline'})">时间轴</UiButton></div>
      <UiSelect label="筛选器" :model-value="filter" :options="filterOptions" @update:model-value="change({filter:$event==='all'?undefined:$event,list:undefined})" />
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
      <article v-for="task in entries" :key="task.id" class="source-task-row"><div class="agenda-label"><time>{{ scheduleLabel(task) }}</time><strong>{{ task.title }}</strong></div><div class="task-meta"><StatusBadge :status="task.status" /><RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}">查看 ›</RouterLink></div></article>
    </section>
  </section>
</template>
<style scoped>
.planner-controls,.planner-tabs,.agenda-label{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.planner-secondary{margin-bottom:12px}.planner-tabs [aria-pressed=true]{color:var(--accent);border-color:var(--accent)}.month-frame{overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface)}.month-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.month-weekday{text-align:center;padding:7px 4px;color:var(--muted);font-size:12px;border-bottom:1px solid var(--line)}.month-cell{min-width:0;min-height:112px;padding:4px;border:1px solid var(--line);border-top:0;border-left:0}.month-cell.outside{opacity:.58}.month-cell.selectedCell{background:#302747}.month-cell.todayCell .month-day{color:var(--accent)}.month-day,.month-more{border:0;color:inherit;background:none;font:inherit;text-align:left;padding:2px 5px}.month-day{display:flex;justify-content:space-between;width:100%;font-size:13px}.month-day small{color:var(--muted)}.month-items{display:grid;gap:3px}.month-task{display:flex;gap:5px;align-items:center;min-width:0;color:inherit;padding:2px 4px;border-radius:4px;background:#242230;font-size:11px}.month-task strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.month-task i{width:5px;height:5px;flex:none;border-radius:50%;background:var(--task-tone)}.month-task.done{opacity:.68}.month-more{font-size:10px;color:var(--accent)}.planner-agenda{margin-top:12px}.agenda-label time,.planner-timeline time{color:var(--muted);font-size:12px}.planner-timeline .source-task-row,.planner-agenda .source-task-row{min-height:38px}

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
@media(max-width:640px) { .month-cell { min-height:86px; padding:2px; } .month-weekday { font-size:10px; } .month-task { gap:2px;padding-inline:2px; } }
</style>

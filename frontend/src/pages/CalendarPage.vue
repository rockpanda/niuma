<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { useWorkspace } from '../stores/workspace'
import { today,validDay,monthDays,monthLabel,shiftMonth } from '../composables/dates'
import type { Task } from '../api/types'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import EmptyState from '../components/EmptyState.vue'
import StatusBadge from '../components/StatusBadge.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const selected=ref(validDay(route.query.day)?route.query.day:today())
watch(()=>route.query.day,value=>{if(validDay(value))selected.value=value})
const month=computed(()=>selected.value.slice(0,7))
const days=computed(()=>monthDays(month.value))
const calendarTasks=computed(()=>{
  const map=new Map<string,{task:Task;label:string}[]>()
  for(const task of store.data?.tasks??[]) {
    if(task.deletedAt!==null||task.status==='closed')continue
    for(const [day,label] of [[task.startDate,'开始'],[task.dueDate,'截止']] as const){
      if(!day)continue
      const rows=map.get(day)??[]
      const same=rows.find(row=>row.task.id===task.id)
      if(same)same.label='开始 / 截止'
      else rows.push({task,label})
      map.set(day,rows)
    }
  }
  return map
})
const entries=computed(()=>calendarTasks.value.get(selected.value)??[])
function select(day:string){if(validDay(day)){selected.value=day;void router.replace({query:{day}})}}
function move(offset:number){select(shiftMonth(month.value,offset)+'-01')}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>日历月视图</h1><p class="muted">{{ monthLabel(month) }}</p></div><div class="calendar-controls"><UiButton @click="move(-1)">‹ 上个月</UiButton><UiButton @click="select(today())">今天</UiButton><UiButton @click="move(1)">下个月 ›</UiButton><UiDate label="跳转日期" :model-value="selected" :clearable="false" @update:model-value="select" /></div></div>
    <div class="calendar-layout">
      <section class="content-panel calendar-panel">
        <div class="calendar-week"><span v-for="day in ['周一','周二','周三','周四','周五','周六','周日']" :key="day">{{ day }}</span></div>
        <div class="calendar-grid">
          <button v-for="day in days" :key="day" type="button" class="calendar-cell" :class="{mutedCell:!day.startsWith(month),selectedDay:day===selected,todayCell:day===today()}" :aria-label="day+' '+(calendarTasks.get(day)?.length??0)+'项任务'" :aria-pressed="day===selected" @click="select(day)">
            <span class="calendar-number">{{ Number(day.slice(8)) }}</span>
            <span v-for="row in (calendarTasks.get(day)??[]).slice(0,2)" :key="row.task.id" class="calendar-task" :class="{'calendar-done':row.task.status==='done'}">{{ row.label }} {{ row.task.title }}</span>
            <span v-if="(calendarTasks.get(day)?.length??0)>2" class="calendar-more">+{{ (calendarTasks.get(day)?.length??0)-2 }} 项</span>
          </button>
        </div>
      </section>
      <section class="content-panel calendar-agenda">
        <div class="section-heading"><h2>{{ selected.replaceAll('-','/') }}</h2><span class="muted">{{ entries.length }} 项</span></div>
        <RouterLink class="ui-button ui-button--primary" :to="{name:'tasks',query:{create:'1',day:selected}}">＋ 新建任务</RouterLink>
        <EmptyState v-if="!entries.length" title="当天暂无排期" />
        <article v-for="row in entries" :key="row.task.id" class="source-task-row"><div><strong>{{ row.task.title }}</strong><div class="task-meta"><span>{{ row.label }} {{ row.task.dueDate===selected?row.task.dueTime:row.task.startTime }}</span><StatusBadge :status="row.task.status" /></div></div><RouterLink class="text-link" :to="{name:'tasks',query:{q:'#'+row.task.number}}">查看 ›</RouterLink></article>
      </section>
    </div>
  </section>
</template>

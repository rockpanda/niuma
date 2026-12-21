<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from 'vue'
import {RouterLink} from 'vue-router'
import {useWorkspace} from '../stores/workspace'
import {today,monthDays,shiftMonth,monthLabel} from '../composables/dates'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { scopeTask, taskIsOpen, taskViewFields } from '../composables/task-views'
import { taskOnCalendarDay } from '../composables/task-scope'

const workspace=useWorkspace()
const day=ref(today()),month=ref(day.value.slice(0,7))
const refreshDate=()=>{const next=today();if(next!==day.value&&month.value===day.value.slice(0,7))month.value=next.slice(0,7);day.value=next}
let timer:ReturnType<typeof setInterval>
onMounted(()=>{timer=setInterval(refreshDate,30000);window.addEventListener('focus',refreshDate)})
onUnmounted(()=>{clearInterval(timer);window.removeEventListener('focus',refreshDate)})
const openTasks=computed(()=>{
 const lists=new Map((workspace.data?.lists??[]).map(list=>[list.id,list]))
 return (workspace.data?.tasks??[]).filter(t=>taskIsOpen(t)&&scopeTask(t,'all',day.value,day.value,lists.get(t.listId??'')))
})
const marks=computed(()=>{
 const scheduled=openTasks.value.filter(t=>t.startDate||t.dueDate)
 return new Set(monthDays(month.value).filter(date=>scheduled.some(task=>taskOnCalendarDay(taskViewFields(task),date))))
})
const milestones=computed(()=>openTasks.value.filter(t=>t.milestone&&t.dueDate).sort((a,b)=>a.dueDate!.localeCompare(b.dueDate!)||(a.dueTime??'').localeCompare(b.dueTime??'')||a.number-b.number))
</script>
<template>
  <aside class="classic-right" aria-label="日历和交付节点">
    <section class="classic-panel">
      <header class="classic-panel-title"><h2><WorkspaceIcon name="calendar"/>日历</h2><button class="classic-icon" aria-label="回到今天" type="button" @click="month=day.slice(0,7)"><WorkspaceIcon name="target"/></button></header>
      <div class="classic-month"><strong>{{ monthLabel(month) }}</strong><span><button class="classic-icon" type="button" aria-label="上个月" @click="month=shiftMonth(month,-1)"><WorkspaceIcon name="left"/></button><button class="classic-icon" type="button" aria-label="下个月" @click="month=shiftMonth(month,1)"><WorkspaceIcon name="right"/></button></span></div>
      <div class="classic-calendar">
        <span v-for="weekDay in '一二三四五六日'" :key="weekDay" class="muted">{{ weekDay }}</span>
        <RouterLink v-for="date in monthDays(month)" :key="date" :aria-label="date" :aria-current="date===day?'date':undefined" :class="{outside:date.slice(0,7)!==month, today:date===day, scheduled:marks.has(date)}" :to="{name:'tasks',query:{day:date,scheduled:'1'}}">{{ Number(date.slice(8)) }}</RouterLink>
      </div>
      <footer class="classic-panel-foot"><RouterLink :to="{name:'calendar',query:{day:month===day.slice(0,7)?day:month+'-01'}}">打开完整日历</RouterLink></footer>
    </section>
    <section class="classic-panel">
      <header class="classic-panel-title"><h2><WorkspaceIcon name="flag"/>近期交付节点</h2></header>
      <p v-if="!milestones.length" class="muted">为带截止日期的任务标记交付节点后即可在这里查看。</p>
      <RouterLink v-for="task in milestones.slice(0,4)" :key="task.id" class="classic-milestone" :to="{name:'tasks',query:{q:'#'+task.number,edit:'1'}}"><i aria-hidden="true"/><span><strong>{{ task.title }}</strong><small>{{ workspace.data?.lists.find(x=>x.id===task.listId)?.name??'收集箱' }}</small></span><time :datetime="task.dueDate!">{{ task.dueDate!.slice(5).replace('-','/') }}</time></RouterLink>
    </section>
  </aside>
</template>

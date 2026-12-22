<script setup lang="ts">
import type { SourceTask } from '../api/types'
import { RouterLink } from 'vue-router'
import StatusBadge from './StatusBadge.vue'
import EmptyState from './EmptyState.vue'
withDefaults(defineProps<{tasks:SourceTask[];meetingId?:string;messageId?:string;heading?:string;emptyTitle?:string}>(),{heading:'关联任务',emptyTitle:'暂无关联任务'})
</script>
<template>
  <section class="source-tasks">
    <div class="section-heading"><h2>{{ heading }} <small>{{ tasks.filter(t=>t.deletedAt===null).length }} 项</small></h2><slot name="actions" /></div>
    <EmptyState v-if="!tasks.length" :title="emptyTitle" />
    <article v-for="task in tasks" :key="task.id" class="source-task-row">
      <div><div class="task-title"><span class="task-number">#{{ task.number }}</span><strong>{{ task.title }}</strong></div><div class="task-meta"><span v-if="task.deletedAt!==null">已删除</span><StatusBadge v-else :status="task.status" /><span v-if="task.dueDate">截止 {{ task.dueDate }}</span></div></div>
      <RouterLink v-if="task.deletedAt===null" class="text-link" :to="{name:'tasks',query:meetingId?{meeting:meetingId,focus:String(task.number)}:messageId?{message:messageId,focus:String(task.number)}:{q:'#'+task.number}}">查看任务 ›</RouterLink>
    </article>
  </section>
</template>

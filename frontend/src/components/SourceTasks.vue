<script setup lang="ts">
import type { SourceTask } from '../api/types'
import { RouterLink } from 'vue-router'
import StatusBadge from './StatusBadge.vue'
import EmptyState from './EmptyState.vue'
defineProps<{tasks:SourceTask[]}>()
</script>
<template>
  <section class="source-tasks">
    <div class="section-heading"><h2>关联任务 <small>{{ tasks.filter(t=>t.deletedAt===null).length }} 项</small></h2></div>
    <EmptyState v-if="!tasks.length" title="暂无关联任务" />
    <article v-for="task in tasks" :key="task.id" class="source-task-row">
      <div><div class="task-title"><span class="task-number">#{{ task.number }}</span><strong>{{ task.title }}</strong></div><div class="task-meta"><span v-if="task.deletedAt!==null">已删除</span><StatusBadge v-else :status="task.status" /><span v-if="task.dueDate">截止 {{ task.dueDate }}</span></div></div>
      <RouterLink v-if="task.deletedAt===null" class="text-link" :to="{name:'tasks',query:{q:'#'+task.number}}">查看任务 ›</RouterLink>
    </article>
  </section>
</template>

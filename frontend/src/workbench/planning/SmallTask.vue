<script setup lang="ts">
import type {PlanningTask} from './model'
defineProps<{task:PlanningTask}>()
</script>
<template>
  <button class="tile-open" :data-task="task.id">
    <strong>{{ task.title }}</strong><small>{{ task.list }}{{ task.dueLabel ? ' · '+task.dueLabel : '' }}</small>
  </button>
</template>

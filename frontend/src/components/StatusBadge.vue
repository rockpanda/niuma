<script setup lang="ts">
import type { TaskStatus } from '../api/types'
const statusLabels = {todo:'待处理',doing:'进行中',waiting:'等反馈',done:'已完成',closed:'已关闭'}
defineProps<{ status: TaskStatus }>()
</script>

<template>
  <span class="status-badge" :class="'status-' + status"><span class="status-dot"></span>{{ statusLabels[status] ?? status }}</span>
</template>

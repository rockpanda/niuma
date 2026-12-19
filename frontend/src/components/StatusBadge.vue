<script setup lang="ts">
import type { TaskStatus } from '../api/types'
import { statusLabels } from '../stores/workspace'
defineProps<{ status: TaskStatus }>()
</script>

<template>
  <span class="status-badge" :class="'status-' + status"><span class="status-dot"></span>{{ statusLabels[status] ?? status }}</span>
</template>

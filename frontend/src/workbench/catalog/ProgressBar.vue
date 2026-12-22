<script setup lang="ts">
import type { Progress } from './types'
defineProps<{model:Progress}>()
</script>
<template><div class="workspace-progress"><span>任务进度 <strong>{{ model.done }}/{{ model.total }}</strong></span><span>{{ model.percent }}%</span><progress max="100" :value="model.percent" aria-label="项目任务完成比例"/></div></template>

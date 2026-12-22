<script setup lang="ts">
import type { ProjectReviewModel } from './types'
import ReportingIcon from './ReportingIcon.vue'
import ReviewHistory from './ReviewHistory.vue'
defineProps<{model:ProjectReviewModel}>()
</script>
<template>
  <section class="tool-tile project-section project-review-section">
    <div class="task-editor-section-head"><h3 class="visual-section-title"><span class="visual-mark visual-mark-section" data-visual-tone="knowledge" aria-hidden="true"><ReportingIcon name="review"/></span>项目复盘 <small>{{ model.history.total }}</small></h3>
      <button type="button" class="secondary" id="project-review-add" :disabled="model.disabled"><ReportingIcon :name="model.existingToday?'edit':'plus'"/>{{ model.existingToday?'编辑项目复盘':'新建项目复盘' }}</button></div>
    <div v-if="model.history.total" class="review-history-results"><ReviewHistory :model="model.history"/></div>
    <p v-else class="tool-empty">{{ model.status||"记录阶段成果、风险和后续计划。" }}</p>
  </section>
</template>

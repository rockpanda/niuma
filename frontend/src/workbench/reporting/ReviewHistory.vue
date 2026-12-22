<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { ReviewHistoryModel } from './types'
defineProps<{model:ReviewHistoryModel}>()
</script>
<template>
  <EmptyState v-if="!model.rows.length" title="暂无符合条件的复盘"/>
  <details v-for="record in model.rows" :key="record.id" class="review-history-row">
    <summary v-if="model.projectId"><span class="review-record-heading"><time :datetime="record.day">{{ record.day }}</time><small v-if="record.preview" class="review-record-preview">{{ record.preview }}</small></span></summary>
    <summary v-else>
      <span class="review-record-heading"><strong>{{ record.name }}</strong><time :datetime="record.day">{{ record.day }}</time></span>
      <span class="review-record-meta"><span>{{ record.project?'项目复盘':'每日记录' }}</span><span v-if="record.metric">{{ record.metric }}</span></span>
      <small v-if="record.preview" class="review-record-preview">{{ record.preview }}</small>
    </summary>
    <div class="review-record-content">
      <section v-for="field in record.fields" :key="field.key"><h4>{{ field.label }}</h4><p>{{ field.text }}</p></section>
      <button v-if="record.project&&record.editable" type="button" class="secondary" :data-open-project-review="record.id">编辑项目复盘</button>
      <button v-else-if="!record.project" type="button" class="secondary" :data-open-daily-review="record.day">打开当日复盘</button>
    </div>
  </details>
  <footer v-if="model.pages>1" class="review-pagination">
    <button type="button" class="secondary" :data-review-page="model.page-1" :data-review-project="model.projectId" :disabled="model.page===1">上一页</button>
    <span tabindex="-1" class="review-page-label" aria-live="polite">第 {{ model.page }} / {{ model.pages }} 页 · {{ model.first }}–{{ model.last }} 条</span>
    <button type="button" class="secondary" :data-review-page="model.page+1" :data-review-project="model.projectId" :disabled="model.page===model.pages">下一页</button>
  </footer>
</template>

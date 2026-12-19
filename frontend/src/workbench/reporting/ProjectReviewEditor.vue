<script setup lang="ts">
import type { ProjectReviewEditorModel } from './types'
import ReviewFieldSet from './ReviewFieldSet.vue'
defineProps<{model:ProjectReviewEditorModel}>()
</script>
<template>
  <form id="project-review-form" class="review-form">
    <p>{{ model.name }}{{ model.metric?' · '+model.metric:'' }}</p>
    <label class="field"><span>复盘日期</span><input type="date" name="day" min="1900-01-01" max="9999-12-31" required :value="model.day" :readonly="model.existing"></label>
    <ReviewFieldSet :values="model.values" :readonly="!model.editable"/>
    <div v-if="model.editable" class="modal-foot"><button class="primary">保存项目复盘</button></div>
  </form>
</template>

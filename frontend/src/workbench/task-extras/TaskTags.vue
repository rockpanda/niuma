<script setup lang="ts">
import CoreIcon from '../core/CoreIcon.vue'
defineProps<{ suggestions: { name: string; create: boolean }[]; active: number }>()
</script>
<template>
  <template v-if="suggestions.length">
    <button v-for="(tag,index) in suggestions" :id="'task-tag-option-'+index" :key="tag.name"
      type="button" tabindex="-1" role="option" :aria-selected="active===index" :data-tag-option="index">
      <CoreIcon v-if="tag.create" name="plus" />
      <span v-else class="task-tag-option-dot" aria-hidden="true"></span>
      <span>{{ (tag.create?'新建标签：':'')+tag.name }}</span>
    </button>
  </template>
  <div v-else class="task-tag-empty" role="option" aria-disabled="true">输入名称，保存任务时新建标签</div>
</template>

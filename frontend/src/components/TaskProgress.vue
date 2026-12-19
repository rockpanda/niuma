<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useWorkspace } from '../stores/workspace'
import type { Task } from '../api/types'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'

const props = defineProps<{ task: Task; mode: 'progress' | 'complete' | 'close' }>()
const emit = defineEmits<{ save: [string]; cancel: [] }>()
const store = useWorkspace()
const input = ref<HTMLTextAreaElement>()
const text = ref('')
const labels = computed(() => ({
  progress: ['记录进展', '进展内容', '保存进展'],
  complete: ['完成任务', '处理结果（选填）', '标为已完成'],
  close: ['关闭任务', '关闭原因（选填）', '关闭任务'],
})[props.mode])
onMounted(() => input.value?.focus())
</script>

<template>
  <form class="editor-panel" @submit.prevent="emit('save', text)">
    <div class="section-heading"><h2>{{ labels[0] }}</h2><UiButton :disabled="store.busy" @click="emit('cancel')">取消</UiButton></div>
    <p class="muted">#{{ task.number }} {{ task.title }}</p>
    <UiField :label="labels[1]"><textarea ref="input" v-model="text" :disabled="store.busy" rows="5" :required="mode === 'progress'" maxlength="40000"></textarea></UiField>
    <footer class="form-footer"><UiButton :variant="mode === 'close' ? 'danger' : 'primary'" type="submit" :disabled="store.busy || (mode === 'progress' && !text.trim())">{{ labels[2] }}</UiButton></footer>
  </form>
</template>

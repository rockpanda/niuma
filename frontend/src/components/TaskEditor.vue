<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Task, TaskInput, CatalogEntry, TaskStatus } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'

const props = defineProps<{ task?: Task; projectId?: string; listId?: string }>()
const emit = defineEmits<{ save: [TaskInput]; cancel: [] }>()
const store = useWorkspace()
const titleInput = ref<HTMLInputElement>()
const auto = '__auto__'
const values = ref({
  title: props.task?.title ?? '',
  notes: props.task?.notes ?? '',
  projectId: props.task ? props.task.projectId ?? '' : props.projectId ?? auto,
  listId: props.task ? props.task.listId ?? '' : props.listId ?? auto,
  status: (props.task?.status ?? 'todo') as TaskStatus,
  startDate: props.task?.startDate ?? '',
  startTime: props.task?.startTime ?? '',
  dueDate: props.task?.dueDate ?? '',
  dueTime: props.task?.dueTime ?? '',
})
function entries(rows: CatalogEntry[] = [], current: string) {
  if (current && current !== auto && !rows.some(row => row.id === current)) {
    return [...rows, { id: current, name: '原归属（已归档）' }]
  }
  return rows
}
const projects = computed(() => entries(store.data?.projects, values.value.projectId))
const lists = computed(() => entries(store.data?.lists, values.value.listId))
function submit() {
  const form = values.value
  emit('save', {
    title: form.title.trim(), notes: form.notes,
    ...(form.projectId === auto ? {} : { projectId: form.projectId || null }),
    ...(form.listId === auto ? {} : { listId: form.listId || null }),
    ...(props.task ? { status: form.status } : {}),
    startDate: form.startDate || null,
    startTime: form.startDate && form.startTime || null,
    dueDate: form.dueDate || null,
    dueTime: form.dueDate && form.dueTime || null,
  })
}
onMounted(() => titleInput.value?.focus())
</script>

<template>
  <form class="editor-panel" @submit.prevent="submit">
    <div class="section-heading"><h2>{{ task ? '编辑 #' + task.number : '新建任务' }}</h2><UiButton :disabled="store.busy" @click="emit('cancel')">取消</UiButton></div>
    <UiField label="任务名称"><input ref="titleInput" v-model="values.title" :disabled="store.busy" required maxlength="240"></UiField>
    <UiField label="描述"><textarea v-model="values.notes" :disabled="store.busy" rows="3" maxlength="40000"></textarea></UiField>
    <div class="form-grid">
      <UiField label="项目">
        <select v-model="values.projectId" :disabled="store.busy"><option v-if="!task" :value="auto">自动匹配</option><option value="">未分配项目</option><option v-for="project in projects" :key="project.id" :value="project.id">{{ project.name }}</option></select>
      </UiField>
      <UiField label="清单">
        <select v-model="values.listId" :disabled="store.busy"><option v-if="!task" :value="auto">自动匹配</option><option value="">收集箱</option><option v-for="list in lists" :key="list.id" :value="list.id">{{ list.name }}</option></select>
      </UiField>
      <UiField label="开始日期"><input v-model="values.startDate" :disabled="store.busy" type="date"></UiField>
      <UiField label="开始时间"><input v-model="values.startTime" type="time" :disabled="store.busy || !values.startDate"></UiField>
      <UiField label="截止日期"><input v-model="values.dueDate" :disabled="store.busy" type="date"></UiField>
      <UiField label="截止时间"><input v-model="values.dueTime" type="time" :disabled="store.busy || !values.dueDate"></UiField>
      <UiField v-if="task" label="任务状态"><select v-model="values.status" :disabled="store.busy"><option value="todo">待处理</option><option value="doing">进行中</option><option value="waiting">等反馈</option></select></UiField>
    </div>
    <footer class="form-footer"><UiButton variant="primary" type="submit" :disabled="store.busy || !values.title.trim()">{{ task ? '保存任务' : '创建任务' }}</UiButton></footer>
  </form>
</template>

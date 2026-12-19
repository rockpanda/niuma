<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Task, TaskInput, CatalogEntry, TaskStatus } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'
import UiSelect from './UiSelect.vue'
import UiDate from './UiDate.vue'
import UiTime from './UiTime.vue'

const props = defineProps<{ task?: Task; projectId?: string; listId?: string; initial?: Partial<TaskInput>; heading?: string }>()
const emit = defineEmits<{ save: [TaskInput]; cancel: [] }>()
const store = useWorkspace()
const titleInput = ref<HTMLInputElement>()
const auto = '__auto__'
const priorities = [{value:'none',label:'无优先级'},{value:'low',label:'低'},{value:'medium',label:'中'},{value:'high',label:'高'}]
const initialPriority = props.task?.priority || props.initial?.priority || 'none'
const priorityOptions = priorities.some(item=>item.value===initialPriority) ? priorities : [...priorities, {value:initialPriority,label:'原优先级（'+initialPriority+'）'}]
const values = ref({
  priority: initialPriority,
  title: props.task?.title ?? props.initial?.title ?? '',
  notes: props.task?.notes ?? props.initial?.notes ?? '',
  projectId: props.task ? props.task.projectId ?? '' : props.projectId ?? auto,
  listId: props.task ? props.task.listId ?? '' : props.listId ?? auto,
  status: (props.task?.status ?? 'todo') as TaskStatus,
  startDate: props.task?.startDate ?? '',
  startTime: props.task?.startTime ?? '',
  dueDate: props.task?.dueDate ?? props.initial?.dueDate ?? '',
  dueTime: props.task?.dueTime ?? '',
})
watch(()=>values.value.startDate,value=>{if(!value)values.value.startTime=''})
watch(()=>values.value.dueDate,value=>{if(!value)values.value.dueTime=''})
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
    priority: form.priority,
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
    <div class="section-heading"><h2>{{ task ? '编辑 #' + task.number : heading || '新建任务' }}</h2><UiButton :disabled="store.busy" @click="emit('cancel')">取消</UiButton></div>
    <UiField label="任务名称"><input ref="titleInput" v-model="values.title" :disabled="store.busy" required maxlength="240"></UiField>
    <UiField label="描述"><textarea v-model="values.notes" :disabled="store.busy" rows="3" maxlength="40000"></textarea></UiField>
    <div class="form-grid">
      <UiSelect label="项目" v-model="values.projectId" :disabled="store.busy" :options="[...(!task?[{value:auto,label:'自动匹配'}]:[]),{value:'',label:'未分配项目'},...projects.map(p=>({value:p.id,label:p.name}))]" />
      <UiSelect label="清单" v-model="values.listId" :disabled="store.busy" :options="[...(!task?[{value:auto,label:'自动匹配'}]:[]),{value:'',label:'收集箱'},...lists.map(p=>({value:p.id,label:p.name}))]" />
      <UiSelect label="优先级" v-model="values.priority" :disabled="store.busy" :options="priorityOptions" />
      <UiDate label="开始日期" v-model="values.startDate" :disabled="store.busy" />
      <UiTime label="开始时间" v-model="values.startTime" :disabled="store.busy || !values.startDate" />
      <UiDate label="截止日期" v-model="values.dueDate" :disabled="store.busy" />
      <UiTime label="截止时间" v-model="values.dueTime" :disabled="store.busy || !values.dueDate" />
      <UiSelect v-if="task" label="任务状态" v-model="values.status" :disabled="store.busy" :options="[{value:'todo',label:'待处理'},{value:'doing',label:'进行中'},{value:'waiting',label:'等反馈'}]" />
    </div>
    <footer class="form-footer"><UiButton variant="primary" type="submit" :disabled="store.busy || !values.title.trim()">{{ task ? '保存任务' : '创建任务' }}</UiButton></footer>
  </form>
</template>

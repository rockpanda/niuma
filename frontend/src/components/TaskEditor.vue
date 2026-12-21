<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Task, TaskInput, CatalogEntry, TaskStatus } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'
import UiSelect from './UiSelect.vue'
import UiDate from './UiDate.vue'
import UiTime from './UiTime.vue'
import TaskExtrasFields from './TaskExtrasFields.vue'
import TaskAttachmentsField from './TaskAttachmentsField.vue'
import TaskActivityList from './TaskActivityList.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import {taskExtras,taskExtrasPayload} from '../workbench/core/task-extras-model'

const props = defineProps<{ task?: Task; projectId?: string; listId?: string; initial?: Partial<TaskInput>; heading?: string }>()
const emit = defineEmits<{ save: [TaskInput, AttachmentDraft?]; cancel: [] }>()
const store = useWorkspace()
const readOnly=computed(()=>props.task?.status==='done'||props.task?.status==='closed')
const titleInput = ref<HTMLInputElement>()
const extras=ref(taskExtras(props.task,props.initial))
const error=ref('')
const files=(store.data?.taskAttachments??[]).filter(f=>f.taskId===props.task?.id)
const attachmentDraft=ref<AttachmentDraft>({keep:files.map(f=>f.id),files:[]})
const activity=computed(()=>(store.data?.taskActivities??[]).filter(row=>row.taskId===props.task?.id))
const attachmentChanged=computed(()=>attachmentDraft.value.files.length>0||attachmentDraft.value.keep.length!==files.length)
const auto = '__auto__'
const priorities = [{value:'none',label:'无优先级'},{value:'low',label:'低'},{value:'medium',label:'中'},{value:'high',label:'高'}]
const initialPriority = props.task?.priority || props.initial?.priority || 'none'
const priorityOptions = priorities.some(item=>item.value===initialPriority) ? priorities : [...priorities, {value:initialPriority,label:'原优先级（'+initialPriority+'）'}]
const values = ref({
  priority: initialPriority,
  milestone: props.task?.milestone??props.initial?.milestone??false,
  title: props.task?.title ?? props.initial?.title ?? '',
  notes: props.task?.notes ?? props.initial?.notes ?? '',
  projectId: props.task ? props.task.projectId ?? '' : props.projectId ?? auto,
  listId: props.task ? props.task.listId ?? '' : props.listId ?? auto,
  status: (props.task?.status ?? 'todo') as TaskStatus,
  startDate: props.task?.startDate ?? props.initial?.startDate ?? '',
  startTime: props.task?.startTime ?? props.initial?.startTime ?? '',
  dueDate: props.task?.dueDate ?? props.initial?.dueDate ?? '',
  dueTime: props.task?.dueTime ?? props.initial?.dueTime ?? '',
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
const lists = computed(() => entries((store.data?.lists??[]).filter(row=>!row.deletedAt&&(!row.archivedAt||row.id===values.value.listId))
  .map(row=>row.archivedAt?{...row,name:row.name+'（已归档）'}:row),values.value.listId))
function submit() {
  if(readOnly.value) return
  const form = values.value
  let extraFields:ReturnType<typeof taskExtrasPayload>
  try{extraFields=taskExtrasPayload(extras.value,form.startDate,form.dueDate);error.value=''}catch(cause){error.value=cause instanceof Error?cause.message:'请检查任务信息';return}
  emit('save', {
    ...extraFields,
    title: form.title.trim(), notes: form.notes,
    priority: form.priority,milestone:form.milestone,
    ...(form.projectId === auto ? {} : { projectId: form.projectId || null }),
    ...(form.listId === auto ? {} : { listId: form.listId || null }),
    ...(props.task ? { status: form.status } : {}),
    startDate: form.startDate || null,
    startTime: form.startDate && form.startTime || null,
    dueDate: form.dueDate || null,
    dueTime: form.dueDate && form.dueTime || null,
  },attachmentChanged.value?attachmentDraft.value:undefined)
}
onMounted(() => titleInput.value?.focus())
</script>

<template>
  <form class="editor-panel" @submit.prevent="submit">
    <div class="section-heading"><h2>{{ task ? (readOnly?'任务详情 #':'编辑 #') + task.number : heading || '新建任务' }}</h2><UiButton :disabled="store.busy" @click="emit('cancel')">{{ readOnly?'关闭详情':'取消' }}</UiButton></div>
    <fieldset class="task-editor-fields" :disabled="readOnly">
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
      <p v-if="readOnly" class="muted">状态：{{ task?.status==='done'?'已完成':'已关闭' }}</p>
      <UiSelect v-else-if="task" label="任务状态" v-model="values.status" :disabled="store.busy" :options="[{value:'todo',label:'待处理'},{value:'doing',label:'进行中'},{value:'waiting',label:'等反馈'}]" />
    </div>
    <label class="task-milestone-field"><input v-model="values.milestone" type="checkbox" :disabled="store.busy">标记为交付节点</label>
    <TaskExtrasFields v-model="extras" :disabled="store.busy" :read-only="readOnly"/>
    </fieldset>
    <TaskAttachmentsField v-model="attachmentDraft" :files="files" :enabled="!!store.data?.attachmentFiles" :read-only="readOnly" :disabled="store.busy"/>
    <TaskActivityList v-if="task" :rows="activity"/>
    <p v-if="error || store.error" role="alert" class="is-error">{{ error || store.notice }}</p>
    <footer v-if="!readOnly" class="form-footer"><UiButton variant="primary" type="submit" :disabled="store.busy || !values.title.trim()">{{ task ? '保存任务' : '创建任务' }}</UiButton></footer>
  </form>
</template>

<style scoped>.task-editor-fields{border:0;padding:0;margin:0;min-width:0;display:grid;gap:10px}.task-milestone-field{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)}.task-milestone-field input{width:16px;height:16px;margin:0;accent-color:var(--accent)}</style>

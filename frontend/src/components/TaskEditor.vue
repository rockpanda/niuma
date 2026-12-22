<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { Task, TaskInput, CatalogEntry, TaskStatus } from '../api/types'
import { useRouter } from 'vue-router'
import { useWorkspace } from '../stores/workspace'
import { useConfirm } from './use-confirm'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'
import UiSelect from './UiSelect.vue'
import UiDate from './UiDate.vue'
import UiTime from './UiTime.vue'
import TaskExtrasFields from './TaskExtrasFields.vue'
import TaskAttachmentsField from './TaskAttachmentsField.vue'
import TaskActivityList from './TaskActivityList.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import {taskExtras,taskExtrasPayload,taskRepeatOptions} from '../workbench/core/task-extras-model'

const props = defineProps<{ task?: Task; projectId?: string; listId?: string; initial?: Partial<TaskInput>; heading?: string }>()
const emit = defineEmits<{ save: [TaskInput, AttachmentDraft?]; cancel: [] }>()
const store = useWorkspace()
const readOnly=computed(()=>props.task?.status==='done'||props.task?.status==='closed')
const titleInput = ref<HTMLInputElement>()
const extras=ref(taskExtras(props.task,props.initial))
const error=ref('')
const files=(store.data?.taskAttachments??[]).filter(f=>f.taskId===props.task?.id)
const attachmentDraft=ref<AttachmentDraft>({keep:files.map(f=>f.id),files:[]})
const router=useRouter()
const origins=computed(()=>(store.data?.taskOrigins??[]).filter(row=>row.taskId===props.task?.id))
const messages=computed(()=>(store.data?.messageOrigins??[]).filter(row=>row.taskId===props.task?.id))
async function openMessage(id:string,group:string,page:number){
  if(store.busy||dirty.value&&!await confirm('任务有未保存的修改，放弃修改并打开来源消息？'))return
  emit('cancel')
  await router.push({name:'messages',query:{id,group,page:String(page)}})
}
async function openMeeting(id:string){
  if(store.busy||dirty.value&&!await confirm('任务有未保存的修改，放弃修改并打开听记？'))return
  emit('cancel')
  await router.push({name:'meetings',query:{id}})
}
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
const confirm = useConfirm()
const snapshot = () => JSON.stringify([values.value, extras.value])
const initial = snapshot()
const dirty = computed(() => !readOnly.value && (attachmentChanged.value || snapshot() !== initial))
const touched = ref(false)
const scheduleError = computed(() => {
  const {startDate, dueDate, startTime, dueTime} = values.value
  if (!startDate || !dueDate) return ''
  if (startDate > dueDate) return '截止日期不能早于开始日期'
  return startDate === dueDate && startTime && dueTime && startTime > dueTime ? '同一天的截止时间不能早于开始时间' : ''
})
async function requestCancel() {
  if (store.busy) return
  if (!dirty.value || await confirm('任务有未保存的修改，确认放弃这些修改？')) emit('cancel')
}
defineExpose({requestCancel})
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
function revealInvalid(event:Event) {
  const group=(event.target as HTMLElement).closest('details')
  if(group)group.open=true
}
function submit() {
  if(readOnly.value || store.busy || scheduleError.value || !values.value.title.trim()) return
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
onMounted(() => nextTick(() => titleInput.value?.focus({preventScroll:true})))
</script>

<template>
  <form class="editor-panel task-editor" @invalid.capture="revealInvalid" @submit.prevent="submit">
    <div class="section-heading"><h2>{{ task ? (readOnly?'任务详情 #':'编辑 #') + task.number : heading || '新建任务' }}<small v-if="dirty" class="dirty-mark">未保存</small></h2><UiButton :disabled="store.busy" @click="requestCancel">{{ readOnly?'关闭详情':'取消' }}</UiButton></div>
    <button v-for="origin in origins" :key="origin.hearingRecordId" type="button" class="text-link task-hearing" :disabled="store.busy" @click="openMeeting(origin.hearingRecordId)">关联听记 · {{ origin.hearingRecordTitle }} ›</button>
    <button v-for="link in messages" :key="link.messageId" type="button" class="text-link task-message" :disabled="store.busy" @click="openMessage(link.messageId,link.inboxGroup,link.page)">来源消息 · {{ ['weixin','wechat'].includes(link.channel)?'微信':link.channel==='dingtalk'?'钉钉':link.channel==='feishu'?'飞书':link.channel }} ›</button>
    <fieldset class="task-editor-fields" :disabled="readOnly">
    <UiField label="任务名称"><input ref="titleInput" autofocus @blur="touched=true" :aria-invalid="touched && !values.title.trim()" v-model="values.title" :disabled="store.busy" required maxlength="240"></UiField>
    <span v-if="touched && !values.title.trim()" role="alert" class="field-error">请输入任务名称</span>
    <div class="task-columns">
      <div class="task-column">
        <details open class="editor-group"><summary>基础信息</summary>
          <div class="form-grid">
            <UiSelect label="项目" v-model="values.projectId" :disabled="store.busy" :options="[...(!task?[{value:auto,label:'自动匹配'}]:[]),{value:'',label:'未分配项目'},...projects.map(p=>({value:p.id,label:p.name}))]" />
            <UiSelect label="清单" v-model="values.listId" :disabled="store.busy" :options="[...(!task?[{value:auto,label:'自动匹配'}]:[]),{value:'',label:'收集箱'},...lists.map(p=>({value:p.id,label:p.name}))]" />
            <UiSelect label="优先级" v-model="values.priority" :disabled="store.busy" :options="priorityOptions" />
          <UiField label="标签"><input v-model="extras.tags" maxlength="100" placeholder="输入标签，逗号分隔" :disabled="store.busy||readOnly"></UiField>
          </div>
          <UiField label="描述"><textarea v-model="values.notes" :disabled="store.busy" rows="3" maxlength="40000"></textarea></UiField>
        </details>
        <TaskExtrasFields section="steps" v-model="extras" :disabled="store.busy" :read-only="readOnly"/>
        <TaskAttachmentsField v-model="attachmentDraft" :files="files" :enabled="!!store.data?.attachmentFiles" :read-only="readOnly" :disabled="store.busy"/>
      </div>
      <div class="task-column">
        <details open class="editor-group"><summary>时间安排</summary>
          <div class="form-grid task-schedule">
            <UiDate label="开始日期" v-model="values.startDate" :disabled="store.busy" />
            <UiTime label="开始时间" v-model="values.startTime" :disabled="store.busy || !values.startDate" />
            <UiDate label="截止日期" v-model="values.dueDate" :disabled="store.busy" />
            <UiTime label="截止时间" v-model="values.dueTime" :disabled="store.busy || !values.dueDate" />
            <p v-if="readOnly" class="muted">状态：{{ task?.status==='done'?'已完成':'已关闭' }}</p>
            <UiSelect v-else-if="task" label="任务状态" v-model="values.status" :disabled="store.busy" :options="[{value:'todo',label:'待处理'},{value:'doing',label:'进行中'},{value:'waiting',label:'等反馈'}]" />
            <UiSelect label="重复" v-model="extras.repeat" :options="taskRepeatOptions" :disabled="store.busy||readOnly"/>
          </div>
          <label class="task-milestone-field"><input v-model="values.milestone" type="checkbox" :disabled="store.busy">标记为交付节点</label>
        </details>
        <TaskExtrasFields section="reminders" v-model="extras" :disabled="store.busy" :read-only="readOnly"/>
        <TaskActivityList v-if="task" :rows="activity"/>
      </div>
    </div>
    </fieldset>
    <p v-if="error || store.error" role="alert" class="is-error">{{ error || store.notice }}</p>
    <footer v-if="!readOnly" class="form-footer"><span v-if="scheduleError" class="field-error" role="alert">{{ scheduleError }}</span><UiButton variant="primary" type="submit" :loading="store.busy" :disabled="!!scheduleError || !values.title.trim()">{{ task ? '保存任务' : '创建任务' }}</UiButton></footer>
  </form>
</template>

<style scoped>
.task-hearing{justify-self:start;text-align:left;white-space:normal;overflow-wrap:anywhere;color:var(--focus);background:var(--active);padding:6px 10px;border:0;border-radius:6px;margin:0}
.task-editor-fields{border:0;padding:0;margin:0;min-width:0;display:grid;gap:10px}.task-milestone-field{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)}.task-milestone-field input{width:16px;height:16px;margin:0;accent-color:var(--accent)}
@media (min-width:360px) {
  .task-schedule { grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); gap:10px; }
}
@media (min-width:520px) {
  .task-editor-fields .form-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
.task-columns,.task-column{display:grid;min-width:0;align-content:start;gap:12px}
.task-editor{container:task-editor / inline-size}
.task-column :deep(.section-heading){margin-bottom:0}
.task-column :deep(.section-heading .ui-button){min-height:30px;padding:4px 9px;font-size:12px}
.task-column :deep(.ui-field){min-width:0;gap:4px}
.task-column :deep(.form-grid){gap:10px}
@container task-editor (min-width:740px){
  .task-columns{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:20px}
  .task-column + .task-column{border-left:1px solid var(--line);padding-left:20px}
  .task-column :deep(.picker-trigger),.task-column :deep(input:not([type=checkbox],[type=file])){height:36px;min-height:36px;font-size:13px}
}
</style>

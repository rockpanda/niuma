<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import type { Task, TaskInput, TaskStatus } from '../api/types'
import { usePreferences } from '../stores/preferences'
import { shiftDay, today, validDay } from '../composables/dates'
import { quadrantForTask, scopeTask, type TaskView } from '../composables/task-views'
import { statusLabels, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import TaskEditor from '../components/TaskEditor.vue'
import TaskProgress from '../components/TaskProgress.vue'
import TaskChecklist from '../components/TaskChecklist.vue'

const props = defineProps<{ scope?: TaskView }>()
const day = ref(today())
let dateTimer: ReturnType<typeof setInterval> | undefined
const viewCopy = computed(() => props.scope === 'today' ? ['今日', day.value + ' · 北京时间，包括逾期、今日安排和今日完成。'] :
  props.scope === 'inbox' ? ['收集箱', '尚未放入清单的任务。已归项目但未归清单的任务也在此。'] :
  props.scope === 'upcoming' ? ['最近 7 天', day.value + ' 至 ' + shiftDay(day.value,6) + ' · 北京时间'] :
  props.scope === 'quadrants' ? ['四象限', '高优先级为重要，今天到期或逾期为紧急。'] : ['任务清单', '统一管理任务与进展'])
const store = useWorkspace()
const preferences=usePreferences()
const initialDue=ref('')
const route = useRoute()
const router = useRouter()
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const status = ref(typeof route.query.status === 'string' ? route.query.status : 'all')
const projectId = computed(() => typeof route.query.project === 'string' ? route.query.project : '')
const listId = computed(() => typeof route.query.list === 'string' ? route.query.list : '')
const editor = ref<{ mode: 'create' } | { mode: 'edit' | 'progress' | 'complete' | 'close'; task: Task } | null>(null)
const through = computed(() => shiftDay(day.value,6))
const tasks = computed(() => store.data?.tasks.filter(task => scopeTask(task, props.scope, day.value, through.value)) ?? [])
const lookup = (kind: 'projects' | 'lists', id: string | null) => store.data?.[kind].find(item => item.id === id)?.name
const normalized = (value: unknown) => String(value ?? '').normalize('NFKC').trim().toLowerCase()
const scoped = computed(() => tasks.value.filter(task =>
  (!projectId.value || task.projectId === projectId.value) && (!listId.value || task.listId === listId.value)))
const pending = computed(() => scoped.value.filter(task => !['done', 'closed'].includes(task.status)).length)
const complete = computed(() => scoped.value.filter(task => task.status === 'done').length)
const visible = computed(() => scoped.value.filter(task => {
  const matches = status.value === 'all' || status.value === 'open' && !['done', 'closed'].includes(task.status) || task.status === status.value
  const query = normalized(search.value)
  if (/^#\d+$/.test(query)) return matches && '#' + task.number === query
  return matches && (!query || ['#' + task.number, task.title, task.notes, ...(task.steps ?? []).map(step => step.title), lookup('projects', task.projectId), lookup('lists', task.listId)].some(value => normalized(value).includes(query)))
}))
const groups = computed(() => {
  if (props.scope === 'quadrants') return [
    ['urgent-important', '立即处理', '重要 · 紧急'], ['important', '安排执行', '重要 · 不紧急'],
    ['urgent', '尽快协调', '不重要 · 紧急'], ['later', '有空再做', '不重要 · 不紧急'],
  ].map(([key, title, detail]) => ({ key, title, detail, tasks: visible.value.filter(task => quadrantForTask(task, day.value) === key)
    .sort((a,b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.number - b.number) }))
  if (props.scope === 'today') return [
    {key:'overdue',title:'已逾期',detail:'',tasks:visible.value.filter(task => task.status !== 'done' && task.dueDate && task.dueDate < day.value)
      .sort((a,b) => a.dueDate!.localeCompare(b.dueDate!) || a.number - b.number)},
    {key:'planned',title:'今日安排',detail:'',tasks:visible.value.filter(task => task.status !== 'done' && (!task.dueDate || task.dueDate >= day.value))},
    {key:'done',title:'今日完成',detail:'',tasks:visible.value.filter(task => task.status === 'done')},
  ].filter(group => group.tasks.length)
  return (['todo','doing','waiting','done','closed'] as TaskStatus[]).map(key => ({
    key, title: statusLabels[key], detail: '', tasks: visible.value.filter(task => task.status === key),
  })).filter(group => group.tasks.length)
})
watch(() => route.query, query => {
  search.value = typeof query.q === 'string' ? query.q : ''
  status.value = typeof query.status === 'string' ? query.status : 'all'
})
function filters() {
  void router.replace({ query: { ...route.query, q: search.value || undefined, status: status.value === 'all' ? undefined : status.value } })
}
function clearScope() {
  void router.replace({ query: { q: search.value || undefined, status: status.value === 'all' ? undefined : status.value } })
}
function edit(mode: 'create' | 'edit' | 'progress' | 'complete' | 'close', task?: Task) {
  if (store.busy || store.editing) return
  if (mode === 'create' && props.scope === 'today' && !initialDue.value) initialDue.value=day.value
  editor.value = mode === 'create' ? { mode } : { mode, task: task! }
  store.editing = true
}
function close() {
  initialDue.value=''
  editor.value = null
  store.editing = false
}
function cancel() {
  close()
  void store.refresh(true, true)
}
async function saveTask(input: TaskInput) {
  const selected = editor.value
  if (!selected) return
  if (selected.mode === 'create') await store.write(() => api.createTask(input), '任务已创建。', close)
  else if (selected.mode === 'edit') await store.write(() => api.updateTask(selected.task, input), '任务已保存。', close)
}
async function saveProgress(text: string) {
  const selected = editor.value
  if (!selected || selected.mode === 'create' || selected.mode === 'edit') return
  const { mode, task } = selected
  if (mode === 'progress') await store.write(() => api.progress(task, text), '进展已记录。', close)
  else await store.write(() => api.transition(task, mode, text), mode === 'complete' ? '任务已完成。' : '任务已关闭。', close)
}
let onUnmountCleanup: (()=>void) | undefined
onMounted(async()=>{
  const refreshDate=()=>{ day.value=today() }
  refreshDate()
  dateTimer=setInterval(refreshDate,1000)
  window.addEventListener("focus",refreshDate)
  onUnmountCleanup=()=>window.removeEventListener("focus",refreshDate)
  if(route.query.create==='1'&&validDay(route.query.day)) {
    const day=route.query.day
    await router.replace({query:{...route.query,create:undefined,day:undefined}})
    initialDue.value=day
    edit('create')
  }
})
onUnmounted(()=>{ if(dateTimer!==undefined) clearInterval(dateTimer); onUnmountCleanup?.() })
async function setStep(task: Task, stepId: string, done: boolean) {
  if (store.editing || store.busy) return
  const saved = await store.write(() => api.setTaskStep(task, stepId, done), '子任务已更新。')
  if (!saved && store.authenticated) void store.refresh(true, true)
}
async function reopen(task: Task) {
  await store.write(() => api.transition(task, 'reopen'), '任务已重新打开。')
}
</script>

<template>
  <section class="page">
    <div class="page-heading"><div><h1>{{ viewCopy[0] }}</h1><p class="muted">{{ viewCopy[1] }}</p></div><UiButton variant="primary" :disabled="store.editing || store.busy" @click="edit('create')">＋ 新建任务</UiButton></div>
    <div v-if="preferences.settings.showStats" class="task-summary">
      <button class="metric" :class="{ selected: status === 'all' }" :disabled="store.editing || store.busy" @click="status='all'; filters()"><span>全部任务</span><strong>{{ scoped.length }}</strong></button>
      <button class="metric metric-open" :class="{ selected: status === 'open' }" :disabled="store.editing || store.busy" @click="status='open'; filters()"><span>待完成</span><strong>{{ pending }}</strong></button>
      <button class="metric metric-done" :class="{ selected: status === 'done' }" :disabled="store.editing || store.busy" @click="status='done'; filters()"><span>已完成</span><strong>{{ complete }}</strong></button>
    </div>
    <div class="task-layout" :class="{ 'with-editor': editor }">
      <section class="content-panel task-list-panel">
        <div class="section-heading"><h2>任务 <small>{{ visible.length }} 项</small></h2><UiButton v-if="projectId || listId" :disabled="store.editing || store.busy" @click="clearScope">清除归属筛选</UiButton></div>
        <p v-if="projectId || listId" class="scope-label">{{ lookup('projects', projectId) || lookup('lists', listId) || '指定归属' }}</p>
        <div class="filter-row">
          <UiField label="搜索"><input v-model="search" type="search" placeholder="任务名称、编号、描述" :disabled="store.editing || store.busy" @change="filters"></UiField>
          <UiSelect label="状态" v-model="status" :disabled="store.editing || store.busy" :options="[{value:'all',label:'全部状态'},{value:'open',label:'待完成'},...Object.entries(statusLabels).map(([value,label])=>({value,label}))]" @update:model-value="filters" />
        </div>
        <EmptyState v-if="!visible.length && props.scope!=='quadrants'" :title="search || status !== 'all' ? '没有匹配的任务' : props.scope === 'inbox' ? '收集箱没有任务' : props.scope === 'today' ? '今天没有安排' : '没有匹配的任务'" detail="可以调整筛选，或新建任务。" />
        <div :class="{ 'quadrant-grid': props.scope === 'quadrants' }">
        <section v-for="group in groups" :key="group.key" class="task-group" :class="props.scope==='quadrants' ? 'quadrant-card' : undefined" :data-quadrant="props.scope==='quadrants' ? group.key : undefined">
          <h3 class="group-heading">{{ group.title }} <small>{{ group.tasks.length }}</small></h3>
          <p v-if="group.detail" class="muted quadrant-detail">{{ group.detail }}</p>
          <p v-if="!group.tasks.length" class="muted quadrant-detail">暂无任务</p>
          <article v-for="task in group.tasks" :key="task.id" class="task-row">
            <div class="task-main">
              <div class="task-title"><span class="task-number">#{{ task.number }}</span><strong>{{ task.title }}</strong><StatusBadge :status="task.status" /></div>
              <div class="task-meta">
                <span>{{ lookup('projects', task.projectId) || (task.projectId ? '已归档项目' : '未分配项目') }}</span>
                <span>{{ lookup('lists', task.listId) || (task.listId ? '已归档清单' : '收集箱') }}</span>
                <span v-if="task.dueDate" class="date-label">截止 {{ task.dueDate.slice(5).replace('-', '/') }}{{ task.dueTime ? ' ' + task.dueTime : '' }}</span>
                <span v-if="task.completedDate">完成于 {{ task.completedDate }}</span>
              </div>
              <p v-if="task.notes" class="task-notes">{{ task.notes }}</p>
              <TaskChecklist :task="task" :disabled="store.editing || store.busy" @toggle="(id, done) => setStep(task, id, done)" />
            </div>
            <div class="task-actions">
              <template v-if="!['done','closed'].includes(task.status)">
                <UiButton :disabled="store.editing || store.busy" @click="edit('edit',task)">编辑</UiButton>
                <UiButton :disabled="store.editing || store.busy" @click="edit('progress',task)">记进展</UiButton>
                <UiButton :disabled="store.editing || store.busy" @click="edit('complete',task)">完成</UiButton>
                <UiButton :disabled="store.editing || store.busy" @click="edit('close',task)">关闭</UiButton>
              </template>
              <UiButton v-else :disabled="store.editing || store.busy" @click="reopen(task)">重新打开</UiButton>
            </div>
          </article>
        </section>
        </div>
      </section>
      <TaskEditor v-if="editor?.mode === 'create' || editor?.mode === 'edit'" :key="editor.mode === 'edit' ? editor.task.id : 'create'" :task="editor.mode === 'edit' ? editor.task : undefined" :project-id="projectId || undefined" :list-id="props.scope === 'inbox' ? '' : listId || undefined" :initial="{dueDate:initialDue||null}" @save="saveTask" @cancel="cancel" />
      <TaskProgress v-else-if="editor" :key="editor.task.id + editor.mode" :task="editor.task" :mode="editor.mode" @save="saveProgress" @cancel="cancel" />
    </div>
  </section>
</template>


<style scoped>
.quadrant-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.quadrant-card{min-width:0;margin:0;border:1px solid var(--line,#30303b);border-radius:10px;padding:4px 10px 10px}
.quadrant-grid .quadrant-card + .quadrant-card{margin-top:0}
.quadrant-card .task-row{display:flex;flex-wrap:wrap;min-width:0}
.quadrant-card .task-main,.quadrant-card .task-actions{min-width:0;max-width:100%}
.quadrant-card .task-title,.quadrant-card .task-actions{flex-wrap:wrap;overflow-wrap:anywhere}
.quadrant-detail{padding-inline:3px;font-size:12px;margin:0 0 7px}
@media(max-width:760px){.quadrant-grid{grid-template-columns:minmax(0,1fr)}}
.task-layout.with-editor .quadrant-grid{grid-template-columns:minmax(0,1fr)}
</style>

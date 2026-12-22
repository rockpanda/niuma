<script setup lang="ts">
import {inToday,overdueAt,paused} from '../composables/task-focus'
import TaskBatch from '../components/TaskBatch.vue'
import { matchesTaskSearch, normalizeSearch } from '../composables/task-search'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import type { Task, TaskInput } from '../api/types'
import { usePreferences } from '../stores/preferences'
import { shiftDay, validDay } from '../composables/dates'
import { quadrantForTask, scopeTask, taskViewFields, type TaskView } from '../composables/task-views'
import { statusLabels, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import TaskEditor from '../components/TaskEditor.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import TaskProgress from '../components/TaskProgress.vue'
import TaskChecklist from '../components/TaskChecklist.vue'
import UiPopover from '../components/UiPopover.vue'
import UiSelect from '../components/UiSelect.vue'
import FilterManager from '../components/FilterManager.vue'
import { resolveFilter } from '../workbench/planning/filter-model'
import { calendarRuleMatches } from '../workbench/planning/schedule-model'
import PaginationBar from '../components/PaginationBar.vue'
import { buildCompletedArchive } from '../workbench/core/completed-model'
import { taskOnCalendarDay } from '../composables/task-scope'
import { buildTaskListGroups } from '../workbench/core/task-list-model'

const props = defineProps<{ scope?: TaskView }>()
const store = useWorkspace()
const minute=computed(()=>store.minute)
const day=computed(()=>minute.value.slice(0,10))
const batching=ref(false)
const selected=ref<string[]>([])
function stopBatch(){batching.value=false;selected.value=[]}
async function cancelSnooze(t:Task){
  await store.write(()=>api.batchTasks([{id:t.id,expectedRevision:t.revision,patch:{snoozeUntil:null}}]),'已取消稍后处理')
}
const viewCopy = computed(() => props.scope === 'today' ? ['今日', day.value + ' · 北京时间，包括逾期、今日安排和今日完成。'] :
  props.scope === 'inbox' ? ['收集箱', '尚未放入清单的任务。已归项目但未归清单的任务也在此。'] :
  props.scope === 'upcoming' ? ['最近 7 天', day.value + ' 至 ' + shiftDay(day.value,6) + ' · 北京时间'] :
  props.scope === 'quadrants' ? ['四象限', '高优先级为重要，今天到期或逾期为紧急。'] : ['任务清单', '统一管理任务与进展'])
const preferences=usePreferences()
const initialDue=ref('')
const initialSchedule=ref<Partial<TaskInput>>({})
const taskDialog=ref<HTMLDialogElement>()
const route = useRoute()
const router = useRouter()
const filterMode=computed(()=>route.query.filters==='1'&&!props.scope)
const filterValue=computed({get:()=>typeof route.query.filter==='string'?route.query.filter:'',set:(value:string)=>{void router.replace({query:{...route.query,filter:value||undefined}})}})
const attachmentIds=computed(()=>new Set((store.data?.taskAttachments??[]).map(a=>a.taskId)))
const filterRule=computed(()=>filterMode.value?resolveFilter(store.data?.savedFilters??[],filterValue.value):undefined)
const scheduledDay=computed(()=>route.query.scheduled==='1' && validDay(route.query.day)?route.query.day:'')
const scheduledLabel=computed(()=>scheduledDay.value?new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date(scheduledDay.value+'T00:00:00Z')):'')
function onSelectedDay(t:Task) {
  return taskOnCalendarDay(taskViewFields(t),scheduledDay.value)
}
const quickTitle=ref('')
const collapsed=ref<Record<string,boolean>>({})
const limits=ref<Record<string,number>>({})
const completeOnly=computed(()=>!props.scope && route.query.status==='done')
const sort=computed({get:()=>preferences.settings.taskSort,set:preferences.setTaskSort})
const completedMode=ref<'project'|'list'>('project')
const completedPeriod=ref('all')
const completedGroup=ref<string|null>(null)
const completedPage=ref(1)
const completion=computed(()=>buildCompletedArchive(completeOnly.value?visible.value.map(taskViewFields):[],store.data?.lists??[],store.data?.projects??[],
  {mode:completedMode.value,period:completedPeriod.value,group:completedGroup.value,page:completedPage.value},day.value))
const statusOptions=computed(()=>[
  {value:'all',label:'全部状态'},{value:'open',label:'待完成'},{value:'high',label:'高优先级'},
  ...(props.scope==='today'?[{value:'scheduled',label:'今日安排'}]:[]),
  {value:'overdue',label:props.scope==='today'?'待补逾期':'逾期任务'},{value:'milestones',label:'交付节点'},
  ...(projectId.value?[{value:'risk',label:'风险与待跟进'}]:[]),
  {value:'completed-inline',label:'已完成'},...Object.entries(statusLabels).filter(([value])=>value!=='done').map(([value,label])=>({value,label}))
])
const sortOptions=[{value:'priority' as const,label:'按优先级'},{value:'date' as const,label:'按截止日期'},{value:'newest' as const,label:'最新创建'}]
const completedPeriods=[{value:'all',label:'全部时间'},{value:'week',label:'本周完成'},{value:'month',label:'本月完成'}]

const pageSize=20
const metrics=computed(()=>props.scope==='today'?[
  {id:'scheduled',label:'今日安排',icon:'calendar',tone:'var(--work-pending)',count:scoped.value.filter(t=>isOpen(t)&&!overdue(t)).length},
  {id:'overdue',label:'已逾期',icon:'alert',tone:'var(--work-risk)',count:scoped.value.filter(overdue).length},
  {id:'done',label:'今日完成',icon:'checkcircle',tone:'var(--work-done)',count:complete.value},
]:[
  {id:'open',label:'待完成',icon:'layers',tone:'var(--work-pending)',count:pending.value},
  {id:'high',label:'高优先级',icon:'flag',tone:'var(--work-risk)',count:scoped.value.filter(t=>isOpen(t)&&t.priority==='high').length},
  {id:'done',label:'已完成',icon:'checkcircle',tone:'var(--work-done)',count:complete.value},
])
const formattedToday=computed(()=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date(day.value+'T00:00:00Z')))
const isOpen=(task: Task)=>!['done','closed'].includes(task.status)
const overdue=(task: Task)=>overdueAt(task,minute.value)
function taskSchedule(task:Task) {
  const {startDate,startTime,dueDate,dueTime}=task
  const label=(date:string,time?:string|null)=>(date===day.value?'今天':date.slice(5).replace('-','/'))+(time?' '+time:'')
  if(startDate&&dueDate&&(startDate!==dueDate||startTime&&dueTime)) return '日程 '+label(startDate,startTime)+' 至 '+(startDate===dueDate&&dueTime?dueTime:label(dueDate,dueTime))
  if(dueDate) return '截止 '+label(dueDate,dueTime)
  return startDate?'开始 '+label(startDate,startTime):''
}
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
const status = ref(typeof route.query.status === 'string' ? route.query.status : 'all')
const projectId = computed(() => typeof route.query.project === 'string' ? route.query.project : '')
const listId = computed(() => typeof route.query.list === 'string' ? route.query.list : '')
const editor = ref<{ mode: 'create' } | { mode: 'edit' | 'progress' | 'complete' | 'close'; task: Task } | null>(null)
const through = computed(() => shiftDay(day.value,6))
const listIndex=computed(()=>new Map((store.data?.lists??[]).map(list=>[list.id,list])))
const archivedList=computed(()=>Boolean(listIndex.value.get(listId.value)?.archivedAt))
const meetingId=computed(()=>route.name==='tasks'&&typeof route.query.meeting==='string'?route.query.meeting:'')
const messageId=computed(()=>!meetingId.value&&route.name==='tasks'&&typeof route.query.message==='string'?route.query.message:'')
const sourceId=computed(()=>meetingId.value||messageId.value)
const messageLinks=computed(()=>store.data?.messageOrigins?.filter(row=>row.messageId===messageId.value)??[])
const messageLink=computed(()=>messageLinks.value[0])
const origins=computed(()=>new Map(store.data?.taskOrigins?.map(row=>[row.taskId,row])))
const meetingTasks=computed(()=>new Set(store.data?.taskOrigins?.filter(row=>row.hearingRecordId===meetingId.value).map(row=>row.taskId)))
const meetingTitle=computed(()=>store.data?.taskOrigins?.find(row=>row.hearingRecordId===meetingId.value)?.hearingRecordTitle)
const tasks = computed(() => {
  if(messageId.value){
    const ids=new Set(messageLinks.value.map(link=>link.taskId))
    return store.data?.tasks.filter(task=>task.deletedAt===null&&ids.has(task.id))??[]
  }
  if(meetingId.value)return store.data?.tasks.filter(task=>task.deletedAt===null&&meetingTasks.value.has(task.id))??[]
  const scope=filterMode.value?'filters':completeOnly.value?'done':props.scope??(scheduledDay.value?'date':listId.value?'list:'+listId.value:'all')
  return store.data?.tasks.filter(task=>{
    const list=listIndex.value.get(task.listId??'')
    const included=scopeTask(task,scope,day.value,through.value,list,scheduledDay.value)
    if(scope==='today'&&(task.snoozeUntil||task.dueTime))return scopeTask(task,'all',day.value,through.value,list)&&inToday(task,included,minute.value)
    return included
  })??[]
})
const lookup = (kind: 'projects' | 'lists', id: string | null) => store.data?.[kind].find(item => item.id === id)?.name
const searchTerm=computed(()=>normalizeSearch(search.value))
const scoped = computed(() => tasks.value.filter(task =>
  calendarRuleMatches({...taskViewFields(task),attachments:attachmentIds.value.has(task.id)?[true]:task.attachments},filterRule.value,minute.value,lookup('lists',task.listId))&&(!scheduledDay.value||onSelectedDay(task))&&(!projectId.value || task.projectId === projectId.value) && (!listId.value || task.listId === listId.value)))
const pending = computed(() => scoped.value.filter(task => !['done', 'closed'].includes(task.status)).length)
const complete = computed(() => scoped.value.filter(task => task.status === 'done').length)
const visible = computed(() => scoped.value.filter(task => {
  const matches = status.value === 'risk' ? overdue(task)||task.status==='waiting' : status.value === 'all' || status.value === 'open' && isOpen(task) || status.value === 'high' && isOpen(task)&&task.priority==='high' || (status.value==='completed-inline'&&task.status==='done') || status.value === 'scheduled' && isOpen(task)&&!overdue(task) || status.value === 'overdue' && overdue(task) || status.value==='milestones'&&!!task.milestone&&task.status!=='closed' || task.status === status.value
  return matches && (!searchTerm.value || matchesTaskSearch(task,searchTerm.value,lookup('projects',task.projectId),lookup('lists',task.listId)))
}))
watch([completedMode,completedPeriod,completedGroup],()=>{completedPage.value=1;limits.value={};collapsed.value={}})
watch(()=>completion.value.group,group=>{if(group!==completedGroup.value)completedGroup.value=group})
watch(()=>completion.value.model.page,page=>{if(page!==completedPage.value)completedPage.value=page})
const groups = computed(() => {
  if(completeOnly.value) {
    const byId=new Map(visible.value.map(task=>[task.id,task]))
    return [...completion.value.days].map(([key,rows])=>({key,title:key||'未记录完成日期',detail:'',tasks:rows.map(row=>byId.get(row.id)!)}))
  }
  if (props.scope === 'quadrants') return [
    ['urgent-important', '立即处理', '重要 · 紧急'], ['important', '安排执行', '重要 · 不紧急'],
    ['urgent', '尽快协调', '不重要 · 紧急'], ['later', '有空再做', '不重要 · 不紧急'],
  ].map(([key, title, detail]) => ({ key, title, detail, tasks: visible.value.filter(task => quadrantForTask(task, day.value) === key)
    .sort((a,b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.number - b.number) }))
  const rows=visible.value.map(task=>({...taskViewFields(task),priority:task.priority||'none',milestone:task.milestone,overdue:overdue(task),source:task}))
  return buildTaskListGroups(rows,{view:props.scope??'all',today:day.value,filter:'any',sort:sort.value,priorityOrder:['high','medium','low','none']})
    .filter(([, ,items])=>items.length).map(([key,title,items])=>({key,title,detail:'',tasks:items.map(item=>item.source)}))
})
const selectable=computed(()=>groups.value.flatMap(g=>collapsed.value[g.key]?[]:g.tasks.slice(0,limits.value[g.key]??pageSize).filter(isOpen)))
watch(selectable,rows=>{
  const ids=new Set(rows.map(t=>t.id))
  selected.value=selected.value.filter(id=>ids.has(id))
})
watch([()=>route.path,sourceId,listId,projectId,completeOnly,filterMode],()=>{stopBatch();collapsed.value={};limits.value={}})
watch([sourceId,()=>route.query.focus,()=>sourceId.value?groups.value.some(group=>group.tasks.some(task=>String(task.number)===route.query.focus)):false],async ([id,focus,ready])=>{
  if(!id||!ready||typeof focus!=='string')return
  for(const group of groups.value){
    const index=group.tasks.findIndex(t=>String(t.number)===focus)
    if(index<0)continue
    collapsed.value[group.key]=false
    limits.value[group.key]=Math.max(pageSize,index+1)
    await nextTick()
    document.querySelector('.legacy-task-row.from-meeting')?.scrollIntoView({block:'nearest'})
    break
  }
},{immediate:true})
watch(() => route.query, query => {
  search.value = typeof query.q === 'string' ? query.q : ''
  status.value = typeof query.status === 'string' ? query.status : 'all'
})
function filters() {
  void router.replace({ query: { ...route.query, q: search.value || undefined, status: completeOnly.value ? 'done' : status.value === 'all' ? undefined : status.value==='done' ? 'completed-inline' : status.value } })
}
function clearScope() {
  if(status.value==='risk')status.value='all'
  void router.replace({ query: { ...route.query, project:undefined, list:undefined, q: search.value || undefined, status: completeOnly.value ? 'done' : status.value === 'all' ? undefined : status.value==='done' ? 'completed-inline' : status.value } })
}
async function quickCreate() {
  const title=quickTitle.value.trim()
  if(!title||store.busy||store.editing||archivedList.value) return
  const draft:TaskInput={title,notes:'',startDate:null,startTime:null,dueDate:scheduledDay.value||(['today','upcoming'].includes(props.scope??'')?day.value:null),dueTime:null,
    ...(projectId.value?{projectId:projectId.value}:{}),
    ...(props.scope==='inbox'?{listId:null}:listId.value?{listId:listId.value}:{})}
  const raw=quickTitle.value
  await store.write(()=>api.createTask(draft),'任务已创建。',()=>{if(quickTitle.value===raw)quickTitle.value=''})
}
function detailedCreate(){
  initialSchedule.value={title:quickTitle.value.trim()}
  if(props.scope==='upcoming')initialDue.value=scheduledDay.value||day.value
  edit('create')
}
function toggleMetric(id:string){
  const key=id==='done'?'completed-inline':id
  status.value=status.value===key?'all':key
  filters()
}
function edit(mode: 'create' | 'edit' | 'progress' | 'complete' | 'close', task?: Task) {
  if (store.busy || store.editing) return
  if(mode==='create'&&archivedList.value){initialDue.value='';initialSchedule.value={};store.tell('清单已归档，请先恢复清单。',true);return}
  if(mode==='create'&&!initialDue.value) initialDue.value=scheduledDay.value||(props.scope==='today'?day.value:'')
  editor.value = mode === 'create' ? { mode } : { mode, task: task! }
  store.editing = true
  void nextTick(()=>{if(editor.value&&!taskDialog.value?.open){
    taskDialog.value?.showModal()
    if(mode==='create') taskDialog.value?.querySelector<HTMLInputElement>('input[required]')?.focus()
  }})
}
function close() {
  initialDue.value=''
  initialSchedule.value={}
  taskDialog.value?.close()
  editor.value = null
  store.editing = false
}
function cancel() {
  close()
  void store.refresh(true, true)
}
async function saveTask(input:TaskInput,attachments?:AttachmentDraft) {
  const selected = editor.value
  if (!selected) return
  if (selected.mode === 'create') await store.write(() => api.createTask(input,attachments), '任务已创建。', ()=>{
    if(initialSchedule.value.title!==undefined)quickTitle.value=''
    close()
  })
  else if (selected.mode === 'edit') await store.write(() => api.updateTask(selected.task, input,attachments), '任务已保存。', close)
}
async function saveProgress(text: string) {
  const selected = editor.value
  if (!selected || selected.mode === 'create' || selected.mode === 'edit') return
  const { mode, task } = selected
  if (mode === 'progress') await store.write(() => api.progress(task, text), '进展已记录。', close)
  else await store.write(() => api.transition(task, mode, text), mode === 'complete' ? '任务已完成。' : '任务已关闭。', close)
}
const validTime=(value:unknown):value is string=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
let handlingTaskRoute=false
watch([()=>route.fullPath,()=>store.data,()=>store.busy,()=>store.editing],async ([_path,data,busy,editing])=>{
  const before=route.query
  const name=route.name
  const editingLink=name==='tasks'&&before.edit==='1'
  if((!editingLink&&before.create!=='1')||!data||busy||editing||handlingTaskRoute) return
  const query={...before}
  handlingTaskRoute=true
  try {
    if(editingLink) {
      const number=before.q
      const target=typeof number==='string'&&/^#[1-9]\d*$/.test(number)
        ? data.tasks.find(task=>task.deletedAt===null&&'#'+task.number===number) : undefined
      delete query.edit
      const failure=await router.replace({query})
      if(failure||route.name!==name||route.query.q!==number||route.query.edit!==undefined) return
      if(target) edit('edit',target)
      else store.tell('没有找到该任务。',true)
      return
    }
    const due=validDay(before.day)?before.day:''
    const start=validDay(before.startDate)?before.startDate:''
    const startTime=validTime(before.startTime)?before.startTime:''
    const dueTime=validTime(before.dueTime)?before.dueTime:''
    const timed=Boolean(due&&start&&startTime&&dueTime&&(start<due||start===due&&startTime<dueTime))
    for(const key of ['create','startDate','startTime','dueTime']) delete query[key]
    if(before.scheduled!=='1') delete query.day
    const failure=await router.replace({query})
    if(failure||route.name!==name||route.query.create!==undefined) return
    initialDue.value=due
    initialSchedule.value=timed?{startDate:start,startTime,dueTime}:{}
    edit('create')
  } finally {handlingTaskRoute=false}
},{immediate:true})

async function setStep(task: Task, stepId: string, done: boolean) {
  if (store.editing || store.busy) return
  const saved = await store.write(() => api.setTaskStep(task, stepId, done), '子任务已更新。')
  if (!saved && store.authenticated) void store.refresh(true, true)
}
async function reopen(task: Task) {
  await store.write(() => api.transition(task, 'reopen'), '任务已重新打开。')
}
const taskEditor = ref<InstanceType<typeof TaskEditor>>()
</script>

<template>
  <section class="page legacy-task-page">
    <div class="task-intro" :class="{'day-cover':props.scope==='today'}">
      <svg v-if="props.scope==='today'" class="sunrise" aria-hidden="true" viewBox="0 0 510 160" preserveAspectRatio="xMaxYMid slice">
        <defs>
          <linearGradient id="morning168" x2=".24" y2="1">
            <stop stop-color="#46447a"/><stop offset=".52" stop-color="#b57690"/><stop offset="1" stop-color="#ffc183"/>
          </linearGradient>
          <linearGradient id="lake168" x2="0" y2="1"><stop stop-color="#aa839c"/><stop offset="1" stop-color="#444670"/></linearGradient>
        </defs>
        <path d="M0 0H510V160H0Z" fill="url(#morning168)"/>
        <circle cx="379" cy="69" r="44" fill="#ffd49d" opacity=".18"/>
        <circle cx="379" cy="69" r="29" fill="#ffdfa8"/>
        <path d="M0 100 119 55 151 68 228 43 300 82 332 76 399 96 470 48 510 61V120H0Z" fill="#76618a"/>
        <path d="M0 100 127 63 208 85 233 77 345 107H0M377 106 453 79 467 81 510 58V110Z" fill="#514f7d"/>
        <path d="M0 106H510V160H0Z" fill="url(#lake168)"/>
        <path d="M351 109h55m-40 5h27m-17 6h32m-59 5h33m-16 8h27m-11 7h30" stroke="#ffd4a8" stroke-width="2" opacity=".65" stroke-linecap="round"/>
        <path d="M0 52 207 89 244 101 310 112 232 120 355 160H0M510 89 429 117 476 122 400 160H510Z" fill="#333358"/>
        <path d="M289 40q5 -3 10 2q3 -6 9 -6m9 -10q4 -1 7 2q2 -5 7 -5" fill="none" stroke="#f4c9cd" stroke-width="1.6"/>
      </svg>
      <PageHeading :title="props.scope==='today'?'今日任务':completeOnly?'已完成':filterMode?'筛选器':scheduledLabel||viewCopy[0]" :summary="props.scope==='today'||completeOnly?'':filterMode?'选择常用筛选，或保存自定义条件供日历复用。':viewCopy[1]" :date="props.scope==='today'?formattedToday:''" :glyph="props.scope==='today'?'sun':completeOnly?'checkcircle':filterMode?'filter':props.scope==='inbox'?'inbox':props.scope==='upcoming'?'calendar':props.scope==='quadrants'?'grid':'layers'" :tone="completeOnly?'success':props.scope==='today'?'planning':'neutral'"/>
      <div v-if="!filterMode && preferences.settings.showStats && !completeOnly && props.scope!=='quadrants'"
        :class="props.scope==='today'?'day-stats':'legacy-task-metrics'" role="group" aria-label="按任务统计筛选">
        <button v-for="m in metrics" :key="m.id" type="button" :class="props.scope==='today'?'day-stat':'legacy-task-metric'"
          :style="{ '--metric-tone':m.tone }" :aria-pressed="status===m.id || m.id==='done'&&status==='completed-inline'"
          :disabled="store.editing || store.busy" @click="toggleMetric(m.id)">
          <template v-if="props.scope==='today'">
            <WorkspaceIcon :name="m.icon" aria-hidden="true"/><span>{{ m.label }}</span><strong>{{ m.count }}</strong>
          </template>
          <template v-else>
            <span class="legacy-metric-icon" aria-hidden="true"><WorkspaceIcon :name="m.icon"/></span><span><strong>{{ m.count }}</strong><small>{{ m.label }}</small></span>
          </template>
        </button>
      </div>
    </div>
    <FilterManager v-if="filterMode" v-model="filterValue" />
    <div class="task-layout">
      <section class="legacy-task-list">
        <div class="legacy-task-toolbar">
          <div v-if="completeOnly" class="archive-controls">
            <div class="archive-mode" role="group" aria-label="完成任务分组">
              <button type="button" :aria-pressed="completedMode==='project'" @click="completedMode='project'"><WorkspaceIcon name="folder"/>按项目</button>
              <button type="button" :aria-pressed="completedMode==='list'" @click="completedMode='list'"><WorkspaceIcon name="layers"/>按清单</button>
            </div>
            <UiSelect label="完成时间范围" compact disable-search v-model="completedPeriod" :options="completedPeriods" :disabled="store.editing || store.busy"/>
          </div>
          <div v-else class="task-list-title">
            <h2>任务清单 <small>{{ visible.length }} 项</small></h2>
            <UiButton v-if="pending||batching" :aria-pressed="batching" :disabled="store.busy||store.editing" @click="batching?stopBatch():batching=true">
              <WorkspaceIcon name="checkcircle"/>{{ batching?'退出批量':'批量处理' }}
            </UiButton>
          </div>
          <div class="legacy-task-filters" :class="{'archive-search':completeOnly}">
            <WorkspaceIcon v-if="completeOnly" name="search"/>
            <input v-model="search" type="search" aria-label="搜索任务" placeholder="搜索任务" :disabled="store.editing || store.busy" @change="filters">
            <UiSelect v-if="!completeOnly" label="筛选任务" compact align-end disable-search v-model="status" :options="statusOptions" :disabled="store.editing || store.busy" @update:model-value="filters"/>
            <UiSelect v-if="!completeOnly" label="排序方式" compact align-end v-model="sort" :options="sortOptions" :disabled="store.editing || store.busy"/>
          </div>
        </div>
        <div v-if="completeOnly && completion.model.groups.length" class="legacy-distribution" role="group" :aria-label="completedMode==='project'?'按项目筛选':'按清单筛选'">
          <button v-for="g in completion.model.groups" :key="g.id" type="button" :aria-pressed="g.pressed" :disabled="store.editing || store.busy" @click="completedGroup=g.id==='*'?null:g.id.slice(2)">
            <span>{{ g.id==='*'?'全部':g.label }}</span>
            <strong>{{ g.count }}</strong>
          </button>
        </div>
        <div v-if="messageId" class="meeting-scope">
          <RouterLink class="text-link" :to="{name:'messages',query:messageLink?{id:messageId,group:messageLink.inboxGroup,page:String(messageLink.page)}:{}}">‹ 返回消息收件箱</RouterLink>
          <RouterLink class="text-link" :to="{name:'tasks'}">查看全部任务</RouterLink>
        </div>
        <div v-else-if="meetingId" class="meeting-scope">
          <RouterLink class="text-link" :to="{name:'meetings',query:{id:meetingId}}"><WorkspaceIcon name="mic"/>返回听记 · {{ meetingTitle || '原会议' }}</RouterLink>
          <RouterLink class="text-link" :to="{name:'tasks'}">查看全部任务</RouterLink>
        </div>
        <p v-if="projectId || listId" class="legacy-task-scope">{{ lookup('projects', projectId) || lookup('lists', listId) || '指定归属' }}<span v-if="archivedList">（已归档）</span> <UiButton :disabled="store.editing || store.busy" @click="clearScope">清除归属筛选</UiButton></p>
        <TaskBatch v-if="batching" v-model="selected" :available="selectable" @close="stopBatch"/>
        <form v-if="!batching && !sourceId && !filterMode && !completeOnly && props.scope!=='quadrants' && !archivedList" class="legacy-quick-task" @submit.prevent="quickCreate">
          <span aria-hidden="true">＋</span><input v-model="quickTitle" aria-label="快速新建任务" placeholder="快速新建任务，回车保存" maxlength="120" required :disabled="store.editing || store.busy"><UiButton type="submit" variant="primary" :disabled="store.editing || store.busy || !quickTitle.trim()">添加</UiButton>
          <UiButton class="detailed-create" :disabled="store.editing||store.busy" title="设置日期、优先级和附件" @click="detailedCreate">详细新建</UiButton>
        </form>
        <EmptyState v-if="!(completeOnly ? groups.length : visible.length) && props.scope!=='quadrants'" :title="filterMode || search || status !== 'all' && !completeOnly ? '没有匹配的任务' : completeOnly ? '暂无完成的任务' : props.scope === 'today' ? '今天还没有安排' : '这里还没有任务'" :icon="completeOnly?'review':'panels'">
          <UiButton v-if="!sourceId && !completeOnly && !filterMode && !search && status==='all'" :disabled="store.busy || store.editing" @click="edit('create')">＋ 新建任务</UiButton>
        </EmptyState>
        <div :class="{ 'quadrant-grid': props.scope === 'quadrants' }">
          <section v-for="group in groups" :key="group.key" class="legacy-task-group" :class="props.scope==='quadrants' ? 'quadrant-card' : undefined" :data-quadrant="props.scope==='quadrants' ? group.key : undefined">
            <button v-if="props.scope!=='quadrants'" type="button" class="legacy-group-heading" :aria-expanded="!collapsed[group.key]" @click="collapsed[group.key]=!collapsed[group.key]">{{ collapsed[group.key]?'›':'⌄' }} {{ group.title }} <small>{{ group.tasks.length }}</small></button>
            <header v-else class="legacy-group-heading"><h3>{{ group.title }} <small>{{ group.tasks.length }}</small></h3><p class="muted">{{ group.detail }}</p></header>
            <p v-if="!group.tasks.length" class="muted quadrant-detail">暂无任务</p>
            <div v-show="!collapsed[group.key]" class="legacy-task-cards">
              <article v-for="task in group.tasks.slice(0,limits[group.key]??pageSize)" :key="task.id" class="legacy-task-row" :data-task-number="task.number" :class="{ 'legacy-task-done':task.status==='done','from-meeting':sourceId&&route.query.focus===String(task.number) }">
                <label v-if="batching" class="select-task">
                  <input v-if="isOpen(task)" type="checkbox" v-model="selected" :value="task.id" :aria-label="'选择任务 #'+task.number">
                </label>
                <button v-else type="button" class="legacy-task-complete" :data-priority="task.priority" :aria-label="task.status==='done'?'重新打开任务':task.status==='closed'?'重新打开已关闭任务':'完成任务'" :disabled="store.editing || store.busy" @click="isOpen(task)?edit('complete',task):reopen(task)"><span>{{ task.status==='done'?'✓':task.status==='closed'?'−':'' }}</span></button>
                <div class="legacy-task-main">
                  <button class="legacy-task-open" type="button" :disabled="store.editing || store.busy" @click="edit('edit',task)"><span class="task-title"><span class="task-number">#{{ task.number }}</span><strong>{{ task.title }}</strong></span>
                    <span class="legacy-task-meta">
                      <StatusBadge :status="task.status" />
                      <span v-if="paused(task,minute)" class="wake">稍后 · {{ task.snoozeUntil?.slice(5).replace('T',' ') }}</span>
                      <span v-if="!meetingId&&origins.has(task.id)" class="meeting-origin"><WorkspaceIcon name="mic"/>{{ origins.get(task.id)?.hearingRecordTitle }}</span>
                      <span>{{ lookup('lists',task.listId) || (task.listId?'已归档清单':'收集箱') }}</span>
                      <span v-if="task.projectId">{{ lookup('projects',task.projectId) || '已归档项目' }}</span>
                      <span v-if="task.dueDate || task.startDate" class="legacy-task-date" :class="{ late:overdue(task) }">{{ taskSchedule(task) }}</span>

                    </span>
                  </button>
                  <TaskChecklist :task="task" :disabled="store.editing || store.busy" @toggle="(id,done)=>setStep(task,id,done)" />
                </div>
                <UiPopover v-if="isOpen(task)&&!batching" class="legacy-task-more" compact align-end display="⋯" :label="'更多任务操作 #'+task.number" :disabled="store.editing || store.busy">
                  <template #chevron><span hidden/></template>
                  <template #default="{close}">
                    <div class="task-action-menu">
                      <UiButton data-initial-focus :disabled="store.editing || store.busy" @click="close();edit('progress',task)">记进展</UiButton>
                      <UiButton v-if="paused(task,minute)" :disabled="store.editing || store.busy" @click="close();cancelSnooze(task)">取消稍后处理</UiButton>
                      <UiButton :disabled="store.editing || store.busy" @click="close();edit('close',task)">关闭</UiButton>
                    </div>
                  </template>
                </UiPopover>
              </article>
            </div>
            <UiButton v-if="!completeOnly && !collapsed[group.key] && group.tasks.length>(limits[group.key]??pageSize)" class="legacy-show-more" @click="limits[group.key]=(limits[group.key]??pageSize)+pageSize">再显示 {{ Math.min(group.tasks.length-(limits[group.key]??pageSize),pageSize) }} 项</UiButton>
          </section>
        </div>
        <PaginationBar v-if="completeOnly" :page="completion.model.page" :pages="completion.model.pages" :total="completion.model.totalChosen" :disabled="store.editing || store.busy" @change="completedPage=$event;collapsed={}"/>
      </section>
      <dialog ref="taskDialog" class="classic-dialog legacy-task-dialog" aria-label="任务详情" @cancel.prevent="taskEditor ? taskEditor.requestCancel() : !store.busy&&cancel()">
      <TaskEditor ref="taskEditor" v-if="editor?.mode === 'create' || editor?.mode === 'edit'" :key="editor.mode === 'edit' ? editor.task.id : 'create'" :task="editor.mode === 'edit' ? editor.task : undefined" :project-id="projectId || undefined" :list-id="props.scope === 'inbox' ? '' : listId || undefined" :initial="{...initialSchedule,dueDate:initialDue||null}" @save="saveTask" @cancel="cancel" />
      <TaskProgress v-else-if="editor" :key="editor.task.id + editor.mode" :task="editor.task" :mode="editor.mode" @save="saveProgress" @cancel="cancel" />
      </dialog>
    </div>
  </section>
</template>

<style scoped>
.legacy-task-hero{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin:0 0 13px}
.legacy-task-hero h1{font-size:25px;margin:0;font-weight:700;line-height:1.3}
.legacy-task-hero p{font-size:12px;margin:4px 0 0}
.legacy-date{font-size:12px;color:#c9b8ec;font-weight:650;margin:0 0 5px}
.legacy-task-metrics{width:min(100%,510px);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--metric-gap);margin:0}
.legacy-task-metric{display:flex;align-items:center;text-align:left;gap:var(--metric-gap);background:var(--surface-subtle);border:1px solid var(--line);border-radius:var(--metric-radius);padding:8px 10px;min-width:0;color:inherit}
.legacy-task-metric:hover,.legacy-task-metric[aria-pressed=true]{border-color:color-mix(in srgb,var(--metric-tone) 55%,var(--line));background:color-mix(in srgb,var(--metric-tone) 9%,var(--panel))}
.legacy-metric-icon{width:var(--metric-mark);height:var(--metric-mark);border-radius:var(--nav-control-radius);background:color-mix(in srgb,var(--metric-tone) 14%,transparent);color:var(--metric-tone);display:grid;place-items:center;flex:none;font-weight:700}
.legacy-task-metric{position:relative}
.legacy-task-metric::after{content:"";position:absolute;inset:0 0 0 auto;width:32%;border-radius:inherit;background:radial-gradient(circle,var(--metric-tone) 1px,transparent 1.3px) center/8px 8px;mask-image:linear-gradient(110deg,transparent 12%,#000);opacity:.26;pointer-events:none}
@media(max-width:760px){.legacy-task-metric::after{display:none}}
.legacy-task-metric:not(:first-child) strong{color:var(--metric-tone)}
.legacy-task-metric strong{font-size:17px;line-height:1;display:block}.legacy-task-metric small{font-size:11px;display:block;color:var(--muted,#9b99ad);margin-top:4px}
.legacy-task-toolbar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:7px;margin-bottom:11px}.legacy-task-toolbar h2{font-size:16px;margin:0}.legacy-task-toolbar small{font-size:11px;color:var(--muted,#9b99ad);margin-left:6px}
.legacy-task-filters{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.legacy-task-filters input,.legacy-task-filters select{width:auto;min-width:0;font-size:12px;padding:5px 7px;border-color:var(--line,#2b2b35)}.legacy-task-filters input{width:115px;min-height:var(--control-height);height:var(--control-height)}
.archive-controls,.archive-mode,.archive-mode button,.legacy-distribution,.legacy-distribution button{display:flex;align-items:center}
.archive-controls{gap:10px;flex-wrap:wrap}
.archive-mode{padding:3px;background:var(--surface-subtle);border:1px solid var(--line);border-radius:9px}
.archive-mode button{gap:6px;min-height:28px;border:0;border-radius:6px;padding:4px 11px;font-size:13px;color:var(--muted);background:none;cursor:pointer}
.archive-mode svg,.archive-search svg{width:15px;height:15px}
.archive-mode button:hover,.legacy-distribution button:hover{color:var(--text)}
.archive-mode button[aria-pressed=true]{background:var(--control-selected);color:#e2daff;font-weight:600}
.archive-controls :deep(.picker-trigger){height:36px;font-size:13px}
.archive-search{position:relative;width:clamp(180px,18vw,260px)}
.archive-search svg{position:absolute;left:10px;color:var(--muted);pointer-events:none}
.legacy-task-filters.archive-search input{width:100%;height:36px;padding-left:32px;font-size:13px}
.legacy-distribution{flex-wrap:wrap;gap:4px 20px;margin:0 0 12px;border-bottom:1px solid var(--line)}
.legacy-distribution button{max-width:100%;gap:7px;padding:8px 2px 10px;border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);cursor:pointer;font-size:13px;text-align:left}
.legacy-distribution span{overflow-wrap:anywhere}
.legacy-distribution strong{font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;background:var(--surface-raised);min-width:21px;padding:2px 6px;text-align:center;border-radius:6px}
.legacy-distribution button[aria-pressed=true]{color:var(--green);border-color:currentColor;font-weight:600}
.legacy-distribution button[aria-pressed=true] strong{background:color-mix(in srgb,var(--green) 14%,transparent)}
@media(max-width:640px){
  .archive-search{width:100%}
  .archive-controls{width:100%;justify-content:space-between;gap:5px}
  .archive-mode button{padding-inline:7px;gap:4px;font-size:12px}
  .archive-controls :deep(.picker-trigger){padding-inline:7px;font-size:12px}
  .legacy-distribution{gap:2px 13px}
}
.meeting-scope{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;margin-bottom:12px;border-radius:8px;background:var(--active)}
.meeting-scope a,.meeting-origin{display:inline-flex;align-items:center;gap:5px;overflow-wrap:anywhere;white-space:normal}
.meeting-origin{color:var(--orchid)}
.meeting-scope svg,.meeting-origin svg{width:14px;height:14px;flex:none}
.legacy-task-row.from-meeting{background:#302944;box-shadow:inset 3px 0 var(--accent)}
.legacy-task-scope{margin:0 0 8px;font-size:12px}
.legacy-quick-task{display:flex;align-items:center;gap:8px;color:var(--accent,#a99aff);min-height:41px;padding:6px 10px;border:1px dashed #494055;border-radius:8px;background:#1a1822;margin-bottom:15px}.legacy-quick-task input{min-height:32px;height:32px;min-width:0;flex:1;color:var(--text,#f1eff9);background:none;border:0;outline:none;padding:3px 0}.legacy-quick-task :deep(button){min-height:32px;padding:4px 13px;font-size:12px}
.legacy-task-group+.legacy-task-group{margin-top:12px}
.legacy-group-heading{display:flex;align-items:center;gap:7px;color:#c6c2d6;padding:5px 2px 7px;font-weight:650;font-size:12px;width:100%;text-align:left;background:none;border:0}
.legacy-group-heading h3,.legacy-group-heading p{font-size:12px;margin:0}.legacy-group-heading small{color:var(--muted,#9b99ad);font-weight:500}
.legacy-task-cards{border:1px solid var(--line,#2b2b35);background:var(--panel,#1b1b22);border-radius:10px}
.legacy-task-cards:empty{display:none}
.legacy-task-row{display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:start;min-height:52px}
.legacy-task-row:focus-within,.legacy-task-row:hover{background:var(--surface-raised);box-shadow:inset 2px 0 var(--accent)}
.legacy-task-metric strong{font-variant-numeric:tabular-nums}
.legacy-task-open .task-title strong{font-size:var(--body-size);font-weight:600;line-height:1.55}
.legacy-task-row+.legacy-task-row{border-top:1px solid var(--line,#2b2b35)}
.legacy-task-complete{width:26px;height:32px;padding:0;margin:10px 0 0 6px;display:grid;place-items:center;border:0;background:none}.legacy-task-complete span{width:16px;height:16px;line-height:15px;border:1px solid #777386;border-radius:4px;font-size:12px;color:#cbbfff}.legacy-task-complete[data-priority=high] span{border-color:#f48da3}.legacy-task-complete[data-priority=medium] span{border-color:#efbd80}.legacy-task-complete[data-priority=low] span{border-color:#9db2ff}
.legacy-task-main{min-width:0;padding-bottom:5px}.legacy-task-main :deep(.checklist){font-size:11px;margin-top:0;padding-bottom:3px}
.legacy-task-open{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:7px 8px 2px 0;font-size:13px;text-align:left;width:100%;background:none;border:0;color:inherit;overflow-wrap:anywhere}.legacy-task-done .legacy-task-open strong{color:var(--muted,#9b99ad);text-decoration:line-through}
.legacy-task-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--muted,#9b99ad);font-size:11px}.legacy-task-date{color:var(--muted);padding:1px 0;font-variant-numeric:tabular-nums}.legacy-task-date.late{color:#ffc0cb;background:#49303c;border-radius:4px;padding-inline:5px}
.legacy-task-cards .legacy-task-row:first-child{border-top-left-radius:inherit;border-top-right-radius:inherit}
.legacy-task-cards .legacy-task-row:last-child{border-bottom-left-radius:inherit;border-bottom-right-radius:inherit}
.task-list-title,.select-task{display:flex;align-items:center}
.task-list-title{gap:12px}
.task-list-title .ui-button{font-size:12px;padding:4px 9px;gap:6px;min-height:30px}
.task-list-title svg{width:14px;height:14px}
.wake{color:var(--blue)}
.select-task{justify-content:center;height:46px;cursor:pointer}
.select-task input{width:17px;height:17px;accent-color:var(--accent)}
.legacy-task-row:has(.select-task input:checked){background:var(--active)}
.legacy-task-more{padding:7px 7px 0 0;align-self:start}
.legacy-task-more :deep(.picker-trigger){width:36px;justify-content:center;padding:0;font-size:19px;border-color:transparent;background:transparent;color:var(--muted)}
.task-action-menu{display:grid;gap:3px}
.task-action-menu :deep(.ui-button){justify-content:flex-start;background:none;border-color:transparent;font-weight:500}
.task-action-menu :deep(.ui-button:hover),.task-action-menu :deep(.ui-button:focus-visible){background:var(--control-hover);color:var(--text);outline-offset:-2px}
.legacy-show-more{margin-top:5px}
@media(max-width:640px){.legacy-task-metrics{gap:5px;margin:9px 0 17px}.legacy-task-metric{padding:6px;gap:4px}.legacy-metric-icon{width:24px;height:27px}.legacy-task-metric strong{font-size:16px}.legacy-task-metric small{font-size:10px}}

.quadrant-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}
.quadrant-grid .quadrant-card{--tone:var(--muted);background:var(--surface-subtle);padding:0;min-height:118px}
.quadrant-card[data-quadrant=urgent-important]{--tone:var(--red)}
.quadrant-card[data-quadrant=important]{--tone:var(--blue)}
.quadrant-card[data-quadrant=urgent]{--tone:var(--amber)}
.quadrant-card[data-quadrant=later]{--tone:var(--green)}
.quadrant-card .legacy-group-heading{padding:12px 14px;color:var(--tone);background:color-mix(in srgb,var(--tone) 6%,transparent);border-radius:10px 10px 0 0}
.quadrant-card .legacy-group-heading h3{font-size:14px}
.quadrant-card .legacy-group-heading small{color:inherit;margin-inline-start:5px;font-variant-numeric:tabular-nums}
.quadrant-card .legacy-group-heading p{margin-left:auto;font-weight:400}
.quadrant-card .legacy-task-cards{border:0;background:none}
.quadrant-card .quadrant-detail{padding:18px 14px;text-align:center}
.quadrant-card .legacy-task-row{min-height:54px}
.quadrant-card .legacy-show-more{margin:8px}

.quadrant-card{min-width:0;margin:0;border:1px solid var(--line,#30303b);border-radius:10px;padding:4px 10px 10px}
.quadrant-grid .quadrant-card + .quadrant-card{margin-top:0}
.quadrant-card .task-row{display:flex;flex-wrap:wrap;min-width:0}
.quadrant-card .task-main,.quadrant-card .task-actions{min-width:0;max-width:100%}
.quadrant-card .task-title,.quadrant-card .task-actions{flex-wrap:wrap;overflow-wrap:anywhere}
.quadrant-detail{padding-inline:3px;font-size:12px;margin:0 0 7px}
@media(max-width:760px){.quadrant-grid{grid-template-columns:minmax(0,1fr)}}
.task-layout.with-editor .quadrant-grid{grid-template-columns:minmax(0,1fr)}
.legacy-task-dialog{width:min(720px,calc(100vw - 28px));padding:0}.legacy-task-dialog :deep(.editor-panel){position:static;border:0;background:none}
.legacy-quick-task:focus-within{border-color:var(--accent);border-style:solid}
@media(max-width:640px){
  .legacy-task-open .task-title{flex-wrap:nowrap;max-width:100%}
  .legacy-task-open .task-number{flex:none}
  .legacy-task-open .task-title strong{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;line-height:1.5}
  .legacy-task-toolbar>.legacy-task-filters:has(.ui-popover){
    width:100%;display:grid;grid-template-columns:minmax(0,1fr) repeat(2,minmax(0,105px));
  }
  .legacy-task-toolbar .legacy-task-filters input{width:100%}
  .legacy-task-toolbar .legacy-task-filters :deep(.picker-trigger){padding-inline:8px;gap:5px}
}
@media(max-width:370px){
  .legacy-task-toolbar>.legacy-task-filters:has(.ui-popover){grid-template-columns:repeat(2,minmax(0,1fr))}
  .legacy-task-toolbar .legacy-task-filters input{grid-column:1/-1}
}
@media(min-width:641px){
  .legacy-task-open .task-title{flex-wrap:nowrap;max-width:100%;line-height:1.5}
  .legacy-task-open .task-number{min-width:3ch;flex:none}
  .legacy-task-open .task-title strong{min-width:0}
  .legacy-task-meta{padding-left:calc(3ch + 8px)}
  .legacy-task-more :deep(.picker-trigger){color:var(--muted)}
}
.legacy-task-page{container:tasks / inline-size}
.task-intro{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;min-width:0}
.task-intro :deep(.workbench-page-heading){margin:0}
.task-intro.day-cover{display:grid;position:relative;grid-template-columns:minmax(0,1fr);isolation:isolate;overflow:hidden;border-radius:14px;padding:17px 20px;background:linear-gradient(110deg,#242138,#423356)}
.sunrise{height:100%;width:min(66%,510px);position:absolute;right:0;top:0;z-index:-1;mask-image:linear-gradient(90deg,transparent,#000 72%)}
.day-cover :deep(.visual-mark){color:var(--amber);background:#f7bb7020;border-color:#f7bb7040}
.day-cover :deep(.hero-date){color:#e6d9fc}
.day-stats{display:flex;align-items:center;gap:24px;justify-self:start;margin-left:-8px}
.day-stat{display:flex;align-items:center;justify-content:center;gap:7px;position:relative;min-height:38px;padding:4px 8px;border:0;border-radius:8px;background:transparent;color:#ebe7f7;font-size:13px;cursor:pointer}
.day-stat+.day-stat::before{content:"";position:absolute;left:-13px;width:1px;height:17px;background:#ffffff38}
.day-stat svg{height:17px;width:17px}
.day-stat svg,.day-stat strong{color:var(--metric-tone)}
.day-stat strong{font-size:21px;font-variant-numeric:tabular-nums;line-height:1.15;margin-left:2px}
.day-stat:hover{background:#ffffff10}
.day-stat[aria-pressed=true]{background:color-mix(in srgb,var(--metric-tone) 13%,transparent);box-shadow:inset 0 -2px var(--metric-tone)}
.day-stat:focus-visible{outline:2px solid var(--metric-tone);outline-offset:2px}
@container tasks (max-width:700px){
  .sunrise{mask-image:linear-gradient(0deg,transparent 3%,#000 65%),linear-gradient(90deg,transparent,#000 75%);mask-composite:intersect}
}
@container tasks (max-width:475px){
  .day-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));justify-self:stretch;margin:0;gap:6px}
  .day-stat{padding:4px 1px;gap:4px;font-size:12px;flex-wrap:wrap}
  .day-stat strong{font-size:18px;margin:0}
  .day-stat+.day-stat::before{left:-4px}
  .day-stat svg{display:none}
}
.legacy-quick-task .detailed-create{background:transparent;border-color:transparent;color:var(--accent);padding-inline:5px}
.legacy-quick-task .detailed-create:hover{background:var(--surface)}
@container tasks (max-width:650px){
  .task-intro .legacy-task-metrics{margin:0;width:100%}
  .task-intro.day-cover{padding:12px;grid-template-columns:minmax(0,1fr)}
  .sunrise{width:80%;right:-28px}
}
@container tasks (max-width:380px){
  .legacy-quick-task{gap:4px;padding-inline:6px}
  .legacy-quick-task>span{display:none}
  .legacy-quick-task input{font-size:12px}
}
</style>

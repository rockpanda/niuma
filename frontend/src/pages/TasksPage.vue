<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import type { Task, TaskInput } from '../api/types'
import { usePreferences } from '../stores/preferences'
import { shiftDay, today, validDay } from '../composables/dates'
import { quadrantForTask, scopeTask, type TaskView } from '../composables/task-views'
import { statusLabels, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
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
const initialSchedule=ref<Partial<TaskInput>>({})
const taskDialog=ref<HTMLDialogElement>()
const route = useRoute()
const router = useRouter()
const scheduledDay=computed(()=>route.query.scheduled==='1' && validDay(route.query.day)?route.query.day:'')
const scheduledLabel=computed(()=>scheduledDay.value?new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date(scheduledDay.value+'T00:00:00Z')):'')
function onSelectedDay(t:Task) {
  const first=t.startDate??t.dueDate,last=t.dueDate??t.startDate
  return Boolean(first&&last&&first<=scheduledDay.value&&last>=scheduledDay.value)
}
const quickTitle=ref('')
const collapsed=ref<Record<string,boolean>>({})
const limits=ref<Record<string,number>>({})
const completeOnly=computed(()=>!props.scope && route.query.status==='done')
const sort=computed({get:()=>preferences.settings.taskSort,set:preferences.setTaskSort})
const completedMode=ref<'projects'|'lists'>('projects')
const completedPeriod=ref('all')
const completedGroup=ref<string|null>(null)
const completionId=(task:Task)=>(completedMode.value==='projects'?task.projectId:task.listId)??''
const completedRows=computed(()=>{
  const monday=shiftDay(day.value,-((new Date(day.value+'T00:00:00Z').getUTCDay()+6)%7))
  const from=completedPeriod.value==='week'?monday:day.value.slice(0,7)+'-01'
  return visible.value.filter(task=>completedPeriod.value==='all'||Boolean(task.completedDate&&task.completedDate>=from&&task.completedDate<=day.value))
})
const completionGroups=computed(()=>{
  const groups=new Map<string,{id:string,name:string,count:number}>()
  for(const task of completedRows.value) {
    const id=completionId(task)
    const name=lookup(completedMode.value,id)||(id?(completedMode.value==='projects'?'已归档项目':'已归档清单'):(completedMode.value==='projects'?'未分配项目':'收集箱'))
    const item=groups.get(id)??{id,name,count:0}
    item.count++
    groups.set(id,item)
  }
  return [...groups.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))
})
watch([completedMode,completedPeriod],()=>{completedGroup.value=null;limits.value={};collapsed.value={}})

const pageSize=20
const metrics=computed(()=>props.scope==='today'?[
  {id:'scheduled',label:'今日安排',icon:'▦',tone:'#b6a4ff',count:scoped.value.filter(t=>isOpen(t)&&!overdue(t)).length},
  {id:'overdue',label:'待补逾期',icon:'!',tone:'#f3a2a9',count:scoped.value.filter(overdue).length},
  {id:'done',label:'今日完成',icon:'✓',tone:'#87d6b6',count:complete.value},
]:[
  {id:'open',label:'待完成',icon:'▤',tone:'#b6a4ff',count:pending.value},
  {id:'high',label:'高优先级',icon:'⚑',tone:'#f3a2a9',count:scoped.value.filter(t=>isOpen(t)&&t.priority==='high').length},
  {id:'done',label:'已完成',icon:'✓',tone:'#87d6b6',count:complete.value},
])
const formattedToday=computed(()=>new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date(day.value+'T00:00:00Z')))
const isOpen=(task: Task)=>!['done','closed'].includes(task.status)
const overdue=(task: Task)=>isOpen(task)&&Boolean(task.dueDate&&task.dueDate<day.value)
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
const tasks = computed(() => store.data?.tasks.filter(task => scopeTask(task, props.scope, day.value, through.value)) ?? [])
const lookup = (kind: 'projects' | 'lists', id: string | null) => store.data?.[kind].find(item => item.id === id)?.name
const normalized = (value: unknown) => String(value ?? '').normalize('NFKC').trim().toLowerCase()
const scoped = computed(() => tasks.value.filter(task =>
  (!scheduledDay.value||onSelectedDay(task))&&(!projectId.value || task.projectId === projectId.value) && (!listId.value || task.listId === listId.value)))
const pending = computed(() => scoped.value.filter(task => !['done', 'closed'].includes(task.status)).length)
const complete = computed(() => scoped.value.filter(task => task.status === 'done').length)
const visible = computed(() => scoped.value.filter(task => {
  const matches = status.value === 'all' || status.value === 'open' && isOpen(task) || status.value === 'high' && isOpen(task)&&task.priority==='high' || (status.value==='completed-inline'&&task.status==='done') || status.value === 'scheduled' && isOpen(task)&&!overdue(task) || status.value === 'overdue' && overdue(task) || task.status === status.value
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
  const sorted=[...visible.value].sort((a,b)=>{
    const date=()=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')||(a.dueTime||'99:99').localeCompare(b.dueTime||'99:99')
    const rank=(t:Task)=>({high:3,medium:2,low:1}[t.priority as 'high'|'medium'|'low']??0)
    return sort.value==='newest'? b.number-a.number : sort.value==='date'?date()||b.number-a.number : rank(b)-rank(a)||date()||b.number-a.number
  })
  if(completeOnly.value) {
    const days=new Map<string,Task[]>()
    for(const task of completedRows.value.filter(task=>completedGroup.value===null||completionId(task)===completedGroup.value)) {
      const key=task.completedDate||''
      if(!days.has(key)) days.set(key,[])
      days.get(key)!.push(task)
    }
    return [...days].sort(([a],[b])=>b.localeCompare(a)).map(([key,tasks])=>({key,title:key||'未记录完成日期',detail:'',tasks}))
  }
  return [
    {key:'overdue',title:'已逾期',detail:'',tasks:sorted.filter(overdue)},
    {key:'open',title:props.scope==='today'?'今日安排':'待完成',detail:'',tasks:sorted.filter(task => isOpen(task)&&!overdue(task))},
    {key:'done',title:'已完成',detail:'',tasks:sorted.filter(task => task.status==='done')},
    {key:'closed',title:'已关闭',detail:'',tasks:sorted.filter(task => task.status==='closed')},
  ].filter(group=>group.tasks.length)
})
watch(() => route.query, query => {
  search.value = typeof query.q === 'string' ? query.q : ''
  status.value = typeof query.status === 'string' ? query.status : 'all'
})
function filters() {
  void router.replace({ query: { ...route.query, q: search.value || undefined, status: completeOnly.value ? 'done' : status.value === 'all' ? undefined : status.value==='done' ? 'completed-inline' : status.value } })
}
function clearScope() {
  void router.replace({ query: { ...route.query, project:undefined, list:undefined, q: search.value || undefined, status: completeOnly.value ? 'done' : status.value === 'all' ? undefined : status.value==='done' ? 'completed-inline' : status.value } })
}
async function quickCreate() {
  const title=quickTitle.value.trim()
  if(!title||store.busy||store.editing) return
  const draft:TaskInput={title,notes:'',startDate:null,startTime:null,dueDate:scheduledDay.value||(['today','upcoming'].includes(props.scope??'')?day.value:null),dueTime:null,
    ...(projectId.value?{projectId:projectId.value}:{}),
    ...(props.scope==='inbox'?{listId:null}:listId.value?{listId:listId.value}:{})}
  await store.write(()=>api.createTask(draft),'任务已创建。',()=>{quickTitle.value=''})
}
function edit(mode: 'create' | 'edit' | 'progress' | 'complete' | 'close', task?: Task) {
  if (store.busy || store.editing) return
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
})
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
  <section class="page legacy-task-page">
    <header class="legacy-task-hero">
      <div><div v-if="props.scope==='today'" class="legacy-date">▦ {{ formattedToday }}</div>
      <h1>{{ props.scope==='today'?'今日任务':completeOnly?'已完成':scheduledLabel||viewCopy[0] }}</h1>
      <p v-if="!['today'].includes(props.scope??'') && !completeOnly" class="muted">{{ viewCopy[1] }}</p></div>
    </header>
    <div v-if="preferences.settings.showStats && !completeOnly && props.scope!=='quadrants'" class="legacy-task-metrics">
      <button v-for="m in metrics" :key="m.id" type="button" class="legacy-task-metric" :style="{ '--metric-tone':m.tone }" :aria-pressed="status===m.id || m.id==='done'&&status==='completed-inline'" :disabled="store.editing || store.busy" @click="status=m.id; filters()">
        <span class="legacy-metric-icon" aria-hidden="true">{{ m.icon }}</span><span><strong>{{ m.count }}</strong><small>{{ m.label }}</small></span>
      </button>
    </div>
    <div class="task-layout">
      <section class="legacy-task-list">
        <div class="legacy-task-toolbar">
          <h2>{{ completeOnly?'完成明细':'任务列表' }} <small>{{ completeOnly?groups.reduce((n,g)=>n+g.tasks.length,0):visible.length }} 项</small></h2>
          <div class="legacy-task-filters">
            <input v-model="search" type="search" aria-label="搜索任务" placeholder="搜索任务" :disabled="store.editing || store.busy" @change="filters">
            <select v-if="!completeOnly" aria-label="筛选任务" v-model="status" :disabled="store.editing || store.busy" @change="filters">
              <option value="all">全部状态</option><option value="open">待完成</option><option value="high">高优先级</option>
              <option v-if="props.scope==='today'" value="scheduled">今日安排</option><option v-if="props.scope==='today'" value="overdue">待补逾期</option>
              <option value="completed-inline">已完成</option><option v-for="(label,value) in statusLabels" v-show="value!=='done'" :key="value" :value="value">{{ label }}</option>
            </select>
            <select v-if="!completeOnly" aria-label="排序方式" v-model="sort" :disabled="store.editing || store.busy">
              <option value="priority">按优先级</option><option value="date">按截止日期</option><option value="newest">最新创建</option>
            </select>
          </div>
        </div>
        <section v-if="completeOnly" class="legacy-completion-controls">
          <div class="legacy-task-filters">
            <UiButton :aria-pressed="completedMode==='projects'" @click="completedMode='projects'">按项目</UiButton>
            <UiButton :aria-pressed="completedMode==='lists'" @click="completedMode='lists'">按清单</UiButton>
            <select aria-label="完成时间范围" v-model="completedPeriod"><option value="all">全部时间</option><option value="week">本周完成</option><option value="month">本月完成</option></select>
          </div>
          <div v-if="completionGroups.length" class="legacy-distribution">
            <button v-for="g in completionGroups" :key="g.id" type="button" :aria-pressed="completedGroup===g.id" @click="completedGroup=completedGroup===g.id?null:g.id">{{ g.name }} <strong>{{ g.count }}</strong></button>
          </div>
        </section>
        <p v-if="projectId || listId" class="legacy-task-scope">{{ lookup('projects', projectId) || lookup('lists', listId) || '指定归属' }} <UiButton :disabled="store.editing || store.busy" @click="clearScope">清除归属筛选</UiButton></p>
        <form v-if="!completeOnly && props.scope!=='quadrants'" class="legacy-quick-task" @submit.prevent="quickCreate">
          <span aria-hidden="true">＋</span><input v-model="quickTitle" aria-label="快速新建任务" placeholder="快速新建任务，按 Enter 保存" maxlength="120" required :disabled="store.editing || store.busy"><UiButton type="submit" variant="primary" :disabled="store.editing || store.busy || !quickTitle.trim()">添加</UiButton>
        </form>
        <EmptyState v-if="!(completeOnly ? groups.length : visible.length) && props.scope!=='quadrants'" :title="search || status !== 'all' && !completeOnly ? '没有匹配的任务' : completeOnly ? '暂无完成的任务' : props.scope === 'today' ? '今天还没有安排' : '这里还没有任务'" />
        <div :class="{ 'quadrant-grid': props.scope === 'quadrants' }">
          <section v-for="group in groups" :key="group.key" class="legacy-task-group" :class="props.scope==='quadrants' ? 'quadrant-card' : undefined" :data-quadrant="props.scope==='quadrants' ? group.key : undefined">
            <button v-if="props.scope!=='quadrants'" type="button" class="legacy-group-heading" :aria-expanded="!collapsed[group.key]" @click="collapsed[group.key]=!collapsed[group.key]">{{ collapsed[group.key]?'›':'⌄' }} {{ group.title }} <small>{{ group.tasks.length }}</small></button>
            <header v-else class="legacy-group-heading"><h3>{{ group.title }} <small>{{ group.tasks.length }}</small></h3><p class="muted">{{ group.detail }}</p></header>
            <p v-if="!group.tasks.length" class="muted quadrant-detail">暂无任务</p>
            <div v-show="!collapsed[group.key]" class="legacy-task-cards">
              <article v-for="task in group.tasks.slice(0,limits[group.key]??pageSize)" :key="task.id" class="legacy-task-row" :data-task-number="task.number" :class="{ 'legacy-task-done':task.status==='done' }">
                <button type="button" class="legacy-task-complete" :data-priority="task.priority" :aria-label="task.status==='done'?'重新打开任务':task.status==='closed'?'重新打开已关闭任务':'完成任务'" :disabled="store.editing || store.busy" @click="isOpen(task)?edit('complete',task):reopen(task)"><span>{{ task.status==='done'?'✓':task.status==='closed'?'−':'' }}</span></button>
                <div class="legacy-task-main">
                  <button class="legacy-task-open" type="button" :disabled="store.editing || store.busy" @click="edit('edit',task)"><span class="task-title"><span class="task-number">#{{ task.number }}</span><strong>{{ task.title }}</strong></span>
                    <span class="legacy-task-meta">
                      <StatusBadge :status="task.status" />
                      <span>{{ lookup('lists',task.listId) || (task.listId?'已归档清单':'收集箱') }}</span>
                      <span v-if="task.projectId">{{ lookup('projects',task.projectId) || '已归档项目' }}</span>
                      <span v-if="task.dueDate || task.startDate" class="legacy-task-date" :class="{ late:overdue(task) }">{{ taskSchedule(task) }}</span>

                    </span>
                  </button>
                  <TaskChecklist :task="task" :disabled="store.editing || store.busy" @toggle="(id,done)=>setStep(task,id,done)" />
                </div>
                <details v-if="isOpen(task)" class="legacy-task-more"><summary aria-label="更多任务操作">⋯</summary><div>
                  <UiButton :disabled="store.editing || store.busy" @click="edit('progress',task)">记进展</UiButton>
                  <UiButton :disabled="store.editing || store.busy" @click="edit('close',task)">关闭</UiButton>
                </div></details>
              </article>
            </div>
            <UiButton v-if="!collapsed[group.key] && group.tasks.length>(limits[group.key]??pageSize)" class="legacy-show-more" @click="limits[group.key]=(limits[group.key]??pageSize)+pageSize">再显示 {{ Math.min(group.tasks.length-(limits[group.key]??pageSize),pageSize) }} 项</UiButton>
          </section>
        </div>
      </section>
      <dialog ref="taskDialog" class="classic-dialog legacy-task-dialog" aria-label="任务详情" @cancel.prevent="!store.busy&&cancel()">
      <TaskEditor v-if="editor?.mode === 'create' || editor?.mode === 'edit'" :key="editor.mode === 'edit' ? editor.task.id : 'create'" :task="editor.mode === 'edit' ? editor.task : undefined" :project-id="projectId || undefined" :list-id="props.scope === 'inbox' ? '' : listId || undefined" :initial="{...initialSchedule,dueDate:initialDue||null}" @save="saveTask" @cancel="cancel" />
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
.legacy-task-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px;margin:14px 0 25px}
.legacy-task-metric{display:flex;align-items:center;text-align:left;gap:11px;background:var(--panel,#1b1b22);border:1px solid var(--line,#2b2b35);border-radius:10px;padding:11px;min-width:0;color:inherit}
.legacy-task-metric:hover,.legacy-task-metric[aria-pressed=true]{border-color:#645482;background:#242132}
.legacy-metric-icon{width:35px;height:35px;border-radius:9px;background:color-mix(in srgb,var(--metric-tone) 14%,transparent);color:var(--metric-tone);display:grid;place-items:center;flex:none;font-weight:700}
.legacy-task-metric strong{font-size:19px;line-height:1;display:block}.legacy-task-metric small{font-size:11px;display:block;color:var(--muted,#9b99ad);margin-top:4px}
.legacy-task-toolbar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:7px;margin-bottom:11px}.legacy-task-toolbar h2{font-size:17px;margin:0}.legacy-task-toolbar small{font-size:11px;color:var(--muted,#9b99ad);margin-left:6px}
.legacy-task-filters{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.legacy-task-filters input,.legacy-task-filters select{width:auto;min-width:0;font-size:12px;padding:5px 7px;border-color:var(--line,#2b2b35)}.legacy-task-filters input{width:115px}
.legacy-completion-controls{border:1px solid var(--line,#2b2b35);background:var(--panel,#1b1b22);border-radius:10px;padding:10px;margin-bottom:13px}
.legacy-completion-controls button[aria-pressed=true],.legacy-distribution button[aria-pressed=true]{color:#e5dfff;background:#332950;border-color:#75619c}
.legacy-distribution{display:flex;flex-wrap:wrap;gap:7px;margin-top:8px}
.legacy-distribution button{color:inherit;background:#242132;border:1px solid var(--line,#2b2b35);border-radius:7px;padding:5px 8px;font-size:12px}
.legacy-distribution strong{margin-left:4px;color:#cbbfff}
.legacy-task-scope{margin:0 0 8px;font-size:12px}
.legacy-quick-task{display:flex;align-items:center;gap:8px;color:var(--accent,#a99aff);min-height:41px;padding:6px 10px;border:1px dashed #494055;border-radius:8px;background:#1a1822;margin-bottom:15px}.legacy-quick-task input{min-width:0;flex:1;color:var(--text,#f1eff9);background:none;border:0;outline:none;padding:3px 0}.legacy-quick-task :deep(button){min-height:26px;padding:4px 9px;font-size:12px}
.legacy-task-group+.legacy-task-group{margin-top:12px}
.legacy-group-heading{display:flex;align-items:center;gap:7px;color:#c6c2d6;padding:5px 2px 7px;font-weight:650;font-size:12px;width:100%;text-align:left;background:none;border:0}
.legacy-group-heading h3,.legacy-group-heading p{font-size:12px;margin:0}.legacy-group-heading small{color:var(--muted,#9b99ad);font-weight:500}
.legacy-task-cards{border:1px solid var(--line,#2b2b35);background:var(--panel,#1b1b22);border-radius:10px}
.legacy-task-cards:empty{display:none}
.legacy-task-row{display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:start;min-height:52px}
.legacy-task-row:hover{background:#22212c}.legacy-task-row+.legacy-task-row{border-top:1px solid var(--line,#2b2b35)}
.legacy-task-complete{width:26px;height:32px;padding:0;margin:10px 0 0 6px;display:grid;place-items:center;border:0;background:none}.legacy-task-complete span{width:16px;height:16px;line-height:15px;border:1px solid #777386;border-radius:4px;font-size:12px;color:#cbbfff}.legacy-task-complete[data-priority=high] span{border-color:#f48da3}.legacy-task-complete[data-priority=medium] span{border-color:#efbd80}.legacy-task-complete[data-priority=low] span{border-color:#9db2ff}
.legacy-task-main{min-width:0;padding-bottom:5px}.legacy-task-main :deep(.checklist){font-size:11px;margin-top:0;padding-bottom:3px}
.legacy-task-open{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:7px 8px 2px 0;font-size:13px;text-align:left;width:100%;background:none;border:0;color:inherit;overflow-wrap:anywhere}.legacy-task-done .legacy-task-open strong{color:var(--muted,#9b99ad);text-decoration:line-through}
.legacy-task-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--muted,#9b99ad);font-size:11px}.legacy-task-date{color:var(--muted);padding:1px 0;font-variant-numeric:tabular-nums}.legacy-task-date.late{color:#ffc0cb;background:#49303c}
.legacy-task-more{padding:7px 7px 0 0}.legacy-task-more summary{list-style:none;cursor:pointer;padding:3px 5px;font-size:16px}.legacy-task-more div{display:flex;flex-wrap:wrap;gap:4px}.legacy-task-more :deep(button){min-height:26px;font-size:11px;padding:3px 6px}
.legacy-show-more{margin-top:5px}
@media(max-width:640px){.legacy-task-metrics{gap:5px;margin:9px 0 17px}.legacy-task-metric{padding:6px;gap:4px}.legacy-metric-icon{width:24px;height:27px}.legacy-task-metric strong{font-size:16px}.legacy-task-metric small{font-size:10px}.legacy-task-more[open]{grid-column:2/4;padding-bottom:6px}}

.quadrant-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.quadrant-card{min-width:0;margin:0;border:1px solid var(--line,#30303b);border-radius:10px;padding:4px 10px 10px}
.quadrant-grid .quadrant-card + .quadrant-card{margin-top:0}
.quadrant-card .task-row{display:flex;flex-wrap:wrap;min-width:0}
.quadrant-card .task-main,.quadrant-card .task-actions{min-width:0;max-width:100%}
.quadrant-card .task-title,.quadrant-card .task-actions{flex-wrap:wrap;overflow-wrap:anywhere}
.quadrant-detail{padding-inline:3px;font-size:12px;margin:0 0 7px}
@media(max-width:760px){.quadrant-grid{grid-template-columns:minmax(0,1fr)}}
.task-layout.with-editor .quadrant-grid{grid-template-columns:minmax(0,1fr)}
.legacy-task-dialog{width:min(720px,calc(100vw - 28px));padding:0}.legacy-task-dialog :deep(.editor-panel){position:static;border:0;background:none}</style>

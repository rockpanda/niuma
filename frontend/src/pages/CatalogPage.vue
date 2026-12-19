<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { CatalogEntry, CatalogKind, ProjectInput } from '../api/types'
import { today,useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiSelect from '../components/UiSelect.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'
import ProjectEditor from '../components/ProjectEditor.vue'

const props = defineProps<{ kind: CatalogKind }>()
const store = useWorkspace(),route=useRoute(),router=useRouter()
const projectStates={planned:'待启动',active:'进行中',paused:'已暂停',completed:'已完成'}
const statusOptions=[{value:'all',label:'全部状态'},...Object.entries(projectStates).map(([value,label])=>({value,label}))]
const filter=ref('all')
const showLate=ref(false)
const live=computed(()=>(store.data?.tasks??[]).filter(t=>t.deletedAt===null&&t.status!=='closed'))
const lateTasks=computed(()=>live.value.filter(t=>t.projectId&&t.status!=='done'&&t.dueDate&&t.dueDate<today()))
const unassigned=computed(()=>live.value.filter(t=>!t.projectId).length)
const stats=computed(()=>[{key:'all',label:'全部项目',count:rows.value.length},{key:'active',label:'进行中',count:rows.value.filter(p=>p.status==='active').length},{key:'completed',label:'已完成',count:rows.value.filter(p=>p.status==='completed').length},{key:'late',label:'项目逾期任务',count:lateTasks.value.length}])
const scope=computed(()=>rows.value.find(row=>row.id===route.query.project))
const shown=computed(()=>rows.value.filter(row=>!isProject.value||filter.value==='all'||row.status===filter.value))
function detail(id?:string){void router.replace({query:id?{project:id}:{}})}
const name = ref('')
const open = ref(false)
const editingProject=ref<CatalogEntry>()
const projectError=ref('')
const isProject = computed(() => props.kind === 'projects')
const title = computed(() => isProject.value ? '项目' : '清单')
const rows = computed(() => (store.data?.[props.kind] ?? []).map(entry => {
  const tasks = live.value.filter(task => (isProject.value ? task.projectId : task.listId) === entry.id)
  const completed = tasks.filter(task => task.status === 'done').length
  const pending = tasks.filter(task => !['done','closed'].includes(task.status)).length
  return { ...entry, late:tasks.filter(t=>t.status!=='done'&&t.dueDate&&t.dueDate<today()).length, total: tasks.length, completed, pending, ratio: tasks.length ? Math.round(completed / tasks.length * 100) : 0 }
}))
function start(project?:CatalogEntry) {
  if(store.busy||store.editing)return
  editingProject.value=project
  projectError.value=''
  open.value = true; store.editing = true
}
watch(()=>route.query.create,async flag=>{
  if(flag!=='1'||store.editing||store.busy)return
  await router.replace({query:{...route.query,create:undefined}})
  start()
},{immediate:true})
function cancel() { open.value = false; name.value = ''; editingProject.value=undefined; store.editing = false }
onBeforeUnmount(()=>{if(open.value)cancel()})
async function create() {
  await store.write(() => api.createCatalog(props.kind, name.value.trim()), title.value + '已创建。', cancel)
}
async function saveProject(input:ProjectInput){
  const previous=editingProject.value
  projectError.value=''
  if(rows.value.some(row=>row.id!==previous?.id&&row.name.toLocaleLowerCase()===input.name.toLocaleLowerCase())){
    projectError.value='项目名称已存在';return
  }
  let id=previous?.id,assigned=0
  const message=previous?'已保存项目':'已新建项目'
  const saved=await store.write(async()=>{
    try {
      const result=await(previous?api.updateProject(previous.id,input):api.createProject(input))
      id=result.project.id;assigned=result.assigned??0
    }catch(cause){
      projectError.value=cause instanceof Error?cause.message:'无法保存项目'
      throw cause
    }
  },message,cancel)
  if(saved&&id){detail(id);if(assigned&&store.online)store.tell(message+'，已归入 '+assigned+' 项任务。')}
}
</script>

<template>
  <section class="page">
    <UiButton v-if="isProject&&scope" @click="detail()">‹ 项目总览</UiButton>
    <div class="page-heading"><div><h1>{{ scope?.name || (isProject ? '项目总览' : '清单管理') }}</h1><p v-if="!scope" class="muted">{{ isProject ? '按项目查看进度、风险和交付节点。' : rows.length+' 个清单' }}</p></div><div class="catalog-controls"><template v-if="isProject&&scope"><UiButton :disabled="store.editing || store.busy" @click="start(scope)">编辑项目</UiButton><RouterLink class="ui-button" :to="{path:'/board',query:{project:scope.id}}">项目看板</RouterLink><RouterLink class="ui-button primary" :to="{name:'tasks',query:{project:scope.id,create:'1'}}">＋ 新建任务</RouterLink></template><template v-else><UiSelect v-if="isProject" v-model="filter" label="项目状态" :options="statusOptions" /><UiButton variant="primary" :disabled="store.editing || store.busy" @click="start()">＋ 新建{{ title }}</UiButton></template></div></div>
    <ProjectEditor v-if="open&&isProject" :project="editingProject" :busy="store.busy" @save="saveProject" @cancel="cancel"><template v-if="projectError" #error>{{ projectError }}</template></ProjectEditor>
    <form v-if="open&&!isProject" class="content-panel catalog-form" @submit.prevent="create"><UiField :label="title + '名称'"><input v-model="name" :disabled="store.busy" required maxlength="60" autofocus></UiField><UiButton variant="primary" type="submit" :disabled="store.busy || !name.trim()">创建{{ title }}</UiButton><UiButton :disabled="store.busy" @click="cancel">取消</UiButton></form>
    <EmptyState v-if="!rows.length" :title="'还没有' + title" :detail="'创建' + title + '后可在任务中分配归属。'" />
    <div v-if="isProject&&!scope" class="legacy-project-stats">
      <button v-for="item in stats" :key="item.key" type="button" class="content-panel stat-card" :aria-pressed="item.key==='late'?showLate:filter===item.key" @click="item.key==='late'?showLate=!showLate:(filter=item.key,showLate=false)"><span>{{ item.label }}</span><strong>{{ item.count }}</strong></button>
    </div>
    <section v-if="isProject&&!scope&&showLate" class="content-panel legacy-project-late"><div class="section-heading"><h2>项目逾期任务</h2><UiButton @click="showLate=false">收起明细</UiButton></div><EmptyState v-if="!lateTasks.length" title="暂无项目逾期任务" /><article v-for="task in lateTasks" :key="task.id" class="source-task-row"><RouterLink :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink><time>{{ task.dueDate }}</time></article></section>
    <div class="catalog-grid">
      <article v-for="row in (isProject&&scope?[scope]:shown)" :key="row.id" class="catalog-card">
        <div class="section-heading"><h2><button v-if="isProject&&!scope" type="button" class="project-name" @click="detail(row.id)">▣ {{ row.name }}</button><template v-else>{{ isProject?'项目概要':row.name }}</template></h2><span v-if="isProject" class="project-status">{{ projectStates[row.status as keyof typeof projectStates]||'进行中' }}</span><span v-else class="catalog-mark" aria-hidden="true">▱</span></div>
        <template v-if="isProject&&scope"><dl class="project-facts"><div><dt>负责人</dt><dd>{{ row.owner||'未设置' }}</dd></div><div><dt>计划开始</dt><dd>{{ row.startDate||'未设置' }}</dd></div><div><dt>计划完成</dt><dd>{{ row.dueDate||'未设置' }}</dd></div></dl><p v-if="row.summary" class="project-summary">{{ row.summary }}</p></template>
        <div v-if="!isProject||scope" class="catalog-metrics"><div><span>待完成</span><strong>{{ row.pending }}</strong></div><div><span>已完成</span><strong>{{ row.completed }}</strong></div><div><span>全部</span><strong>{{ row.total }}</strong></div></div>
        <div class="progress-label"><span>任务进度 {{ row.completed }}/{{ row.total }}</span><strong>{{ row.ratio }}%</strong></div><progress :value="row.ratio" max="100">{{ row.ratio }}%</progress>
        <div v-if="isProject" class="legacy-project-meta" :class="{isLate:row.late}"><span>逾期 {{ row.late }} 项</span></div>
        <RouterLink v-if="!isProject||scope" class="card-link" :to="{ name: 'tasks', query: { [isProject ? 'project' : 'list']: row.id } }">查看任务 <span aria-hidden="true">›</span></RouterLink>
        <RouterLink v-if="isProject&&scope" class="card-link" :to="{name:'reviews',query:{kind:'project',projectId:row.id}}">项目复盘 <span aria-hidden="true">›</span></RouterLink>
      </article>
    </div>
    <RouterLink v-if="isProject&&!scope&&unassigned" class="ui-button unassigned" :to="{path:'/board',query:{project:''}}">查看 {{ unassigned }} 项未分配项目的任务</RouterLink>
  </section>
</template>
<style scoped>
.project-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:8px;margin:10px 0}.project-facts dt{font-size:11px;color:var(--muted)}.project-facts dd{margin:3px 0 0;overflow-wrap:anywhere}.project-summary{white-space:pre-wrap;overflow-wrap:anywhere}
.catalog-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.legacy-project-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-bottom:12px}.legacy-project-stats button{min-width:0;display:grid;gap:6px;text-align:left;padding:10px 12px;color:inherit;font:inherit}.legacy-project-stats strong{font-size:19px}.legacy-project-stats [aria-pressed=true]{border-color:var(--accent);background:#302747}.legacy-project-late{margin-bottom:12px}.project-status{padding:2px 6px;border-radius:6px;background:#302747;color:#ccbcff;font-size:11px;flex:none}.legacy-project-meta{display:flex;justify-content:space-between;gap:7px;color:var(--muted);font-size:11px;margin-top:7px}.legacy-project-meta.isLate{color:#ffa5a9}.project-name{background:none;color:inherit;font:inherit;font-weight:650;border:0;padding:0;text-align:left}.project-name:hover{text-decoration:underline}.unassigned{margin-top:12px}@media(max-width:650px){.legacy-project-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>

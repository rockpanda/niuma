<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { CatalogEntry, CatalogKind, ProjectInput } from '../api/types'
import { catalogTasks,catalogOverviewModel,projectTaskSlices } from '../workbench/catalog/project-model'
import { taskViewFields } from '../composables/task-views'
import { today,useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiSelect from '../components/UiSelect.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'
import ProjectEditor from '../components/ProjectEditor.vue'
import StatusBadge from '../components/StatusBadge.vue'

const props = defineProps<{ kind: CatalogKind }>()
const store = useWorkspace(),route=useRoute(),router=useRouter()
const projectStates={planned:'待启动',active:'进行中',paused:'已暂停',completed:'已完成'}
const statusOptions=[{value:'all',label:'全部状态'},...Object.entries(projectStates).map(([value,label])=>({value,label}))]
const filter=ref('all')
const showLate=ref(false)
const byId=computed(()=>new Map((store.data?.tasks??[]).map(task=>[task.id,task])))
const live=computed(()=>catalogTasks((store.data?.tasks??[]).map(taskViewFields),store.data?.lists??[]))
const overview=computed(()=>catalogOverviewModel(store.data?.projects??[],live.value,today()))
const lateTasks=computed(()=>overview.value.lateTasks.map(t=>byId.value.get(t.id)!))
const unassigned=computed(()=>overview.value.unassigned)
const stats=computed(()=>[{key:'all',label:'全部项目',count:overview.value.metrics.all},{key:'active',label:'进行中',count:overview.value.metrics.active},{key:'completed',label:'已完成',count:overview.value.metrics.completed},{key:'late',label:'项目逾期任务',count:overview.value.metrics.late}])
const scope=computed(()=>rows.value.find(row=>row.id===route.query.project))
const listTab=ref<'active'|'archived'>('active')
const listColors=['#ad9aff','#8fa9ff','#efb783','#71dabe','#df9fdb','#f58fa8']
const listColor=ref(listColors[0]),editingList=ref<CatalogEntry>()
const shown=computed(()=>rows.value.filter(row=>isProject.value?filter.value==='all'||row.status===filter.value:listTab.value==='archived'?!!row.archivedAt:!row.archivedAt))
const detailSlices=computed(()=>projectTaskSlices(live.value.filter(t=>t.projectId===scope.value?.id),today(),()=>0))
const detailMetrics=computed(()=>[{label:'待完成',status:'open',count:String(detailSlices.value.open.length)},{label:'已完成',status:'done',count:String(detailSlices.value.done.length)},{label:'逾期任务',status:'overdue',count:String(detailSlices.value.late.length)},{label:'交付节点',status:'milestones',count:detailSlices.value.milestones.filter(t=>t.done).length+'/'+detailSlices.value.milestones.length}])
function detail(id?:string){void router.replace({query:id?{project:id}:{}})}
const name = ref('')
const open = ref(false)
const editingProject=ref<CatalogEntry>()
const projectError=ref('')
const isProject = computed(() => props.kind === 'projects')
const title = computed(() => isProject.value ? '项目' : '清单')
const rows = computed(() => (store.data?.[props.kind] ?? []).filter(entry=>!entry.deletedAt).map(entry => {
  const scope=isProject.value?live.value:(store.data?.tasks??[]).filter(t=>!t.deletedAt&&t.status!=='closed').map(taskViewFields)
  const tasks = scope.filter(task => (isProject.value ? task.projectId : task.list) === entry.id)
  const {progress,late,open}=projectTaskSlices(tasks,today(),()=>0)
  return { ...entry, late:late.length,total:progress.total,completed:progress.done,pending:open.length,ratio:progress.percent }
}))
function start(project?:CatalogEntry) {
  if(store.busy||store.editing)return
  if(isProject.value)editingProject.value=project
  else{editingList.value=project;name.value=project?.name??'';listColor.value=project?.color??listColors[0]}
  projectError.value=''
  open.value = true; store.editing = true
}
watch(()=>route.query.create,async flag=>{
  if(flag!=='1'||store.editing||store.busy)return
  await router.replace({query:{...route.query,create:undefined}})
  start()
},{immediate:true})
function cancel() { open.value = false; name.value = ''; editingProject.value=undefined;editingList.value=undefined; store.editing = false }
onBeforeUnmount(()=>{if(open.value)cancel()})
async function create() {
  await store.write(() => api.saveList(name.value.trim(),listColor.value,editingList.value?.id), editingList.value?'清单已更新。':'清单已创建。', cancel)
}
async function archive(row:CatalogEntry){
  if(store.editing||store.busy)return
  const restore=!!row.archivedAt
  if(!restore&&!await confirmAction('归档「'+row.name+'」？任务会保留，可随时恢复清单。'))return
  await store.write(()=>api.archiveList(row.id,restore),restore?'清单已恢复。':'清单已归档。')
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
    <PageHeading :title="scope?.name||(isProject?'项目总览':'清单管理')" :summary="scope?'':isProject?'按项目查看进度、风险和交付节点。':rows.length+' 个清单'" :glyph="isProject?'folder':'layers'" tone="planning"><div class="catalog-controls"><template v-if="isProject&&scope"><UiButton :disabled="store.editing || store.busy" @click="start(scope)">编辑项目</UiButton><RouterLink class="ui-button" :to="{path:'/board',query:{project:scope.id}}">项目看板</RouterLink><RouterLink class="ui-button primary" :to="{name:'tasks',query:{project:scope.id,create:'1'}}">＋ 新建任务</RouterLink></template><template v-else><UiSelect v-if="isProject" v-model="filter" label="项目状态" :options="statusOptions" /><UiButton variant="primary" :disabled="store.editing || store.busy" @click="start()">＋ 新建{{ title }}</UiButton></template></div></PageHeading>
    <ProjectEditor v-if="open&&isProject" :project="editingProject" :busy="store.busy" @save="saveProject" @cancel="cancel"><template v-if="projectError" #error>{{ projectError }}</template></ProjectEditor>
    <form v-if="open&&!isProject" class="content-panel catalog-form" @submit.prevent="create">
      <UiField label="清单名称"><input v-model="name" :disabled="store.busy" required maxlength="60"></UiField>
      <UiField label="清单颜色"><input v-model="listColor" :disabled="store.busy" type="color"></UiField>
      <UiButton :disabled="store.busy" @click="cancel">取消</UiButton><UiButton variant="primary" type="submit" :disabled="store.busy||!name.trim()">保存清单</UiButton>
    </form>
    <div v-if="!isProject" class="catalog-controls list-tabs" role="group" aria-label="清单状态"><UiButton :aria-pressed="listTab==='active'" @click="listTab='active'">使用中</UiButton><UiButton :aria-pressed="listTab==='archived'" @click="listTab='archived'">已归档</UiButton></div>
    <EmptyState v-if="!rows.length" :title="'还没有' + title" :detail="'创建' + title + '后可在任务中分配归属。'" :icon="isProject?'folder':'layers'">
      <UiButton :disabled="store.editing || store.busy" @click="start()">创建{{ title }}</UiButton>
    </EmptyState>
    <div v-if="isProject&&!scope" class="legacy-project-stats">
      <button v-for="item in stats" :key="item.key" type="button" class="content-panel stat-card" :aria-pressed="item.key==='late'?showLate:filter===item.key" @click="item.key==='late'?showLate=!showLate:(filter=item.key,showLate=false)"><span>{{ item.label }}</span><strong>{{ item.count }}</strong></button>
    </div>
    <section v-if="isProject&&!scope&&showLate" class="content-panel legacy-project-late"><div class="section-heading"><h2>项目逾期任务</h2><UiButton @click="showLate=false">收起明细</UiButton></div><EmptyState v-if="!lateTasks.length" title="暂无项目逾期任务" /><article v-for="task in lateTasks" :key="task.id" class="source-task-row"><RouterLink :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink><time>{{ task.dueDate }}</time></article></section>
    <div class="catalog-grid" :class="{'project-detail-grid':!!scope&&isProject}">
      <article v-for="row in (isProject&&scope?[scope]:shown)" :key="row.id" class="catalog-card" :style="!isProject&&row.color?{'--list-tint':row.color}:undefined">
        <div class="section-heading"><h2><button v-if="isProject&&!scope" type="button" class="project-name" @click="detail(row.id)">▣ {{ row.name }}</button><template v-else>{{ isProject?'项目概要':row.name }}</template></h2><span v-if="isProject" class="project-status">{{ projectStates[row.status as keyof typeof projectStates]||'进行中' }}</span><span v-else class="catalog-mark" aria-hidden="true">▱</span></div>
        <template v-if="isProject&&scope"><dl class="project-facts"><div><dt>负责人</dt><dd>{{ row.owner||'未设置' }}</dd></div><div><dt>计划开始</dt><dd>{{ row.startDate||'未设置' }}</dd></div><div><dt>计划完成</dt><dd>{{ row.dueDate||'未设置' }}</dd></div></dl><p v-if="row.summary" class="project-summary">{{ row.summary }}</p></template>
        <div v-if="!isProject" class="catalog-metrics"><div><span>待完成</span><strong>{{ row.pending }}</strong></div><div><span>已完成</span><strong>{{ row.completed }}</strong></div><div><span>全部</span><strong>{{ row.total }}</strong></div></div>
        <div class="progress-label"><span>任务进度 {{ row.completed }}/{{ row.total }}</span><strong>{{ row.ratio }}%</strong></div><progress :value="row.ratio" max="100">{{ row.ratio }}%</progress>
        <div v-if="isProject" class="legacy-project-meta" :class="{isLate:row.late}"><span>逾期 {{ row.late }} 项</span></div>
        <RouterLink v-if="!isProject||scope" class="card-link" :to="{ name: 'tasks', query: { [isProject ? 'project' : 'list']: row.id } }">查看任务 <span aria-hidden="true">›</span></RouterLink>
        <div v-if="!isProject" class="catalog-controls list-actions"><UiButton :disabled="store.editing||store.busy" @click="start(row)">编辑</UiButton><UiButton :disabled="store.editing||store.busy" @click="archive(row)">{{ row.archivedAt?'恢复使用':'归档' }}</UiButton></div>
      </article>
    </div>
    <template v-if="isProject&&scope">
      <div class="legacy-project-stats detail-stats"><RouterLink v-for="metric in detailMetrics" :key="metric.status" class="content-panel stat-card" :to="{name:'tasks',query:{project:scope.id,status:metric.status}}"><span>{{ metric.label }}</span><strong>{{ metric.count }}</strong></RouterLink></div>
      <div class="detail-panels">
        <section v-for="group in [{title:'风险与待跟进',rows:detailSlices.risk},{title:'交付节点',rows:detailSlices.milestones}]" :key="group.title" class="content-panel">
          <div class="section-heading"><h2>{{ group.title }} <small>{{ group.rows.length }}</small></h2></div>
          <EmptyState v-if="!group.rows.length" :title="'暂无'+group.title"/>
          <article v-for="task in group.rows.slice(0,8)" :key="task.id" class="source-task-row"><RouterLink :to="{name:'tasks',query:{project:scope.id,q:'#'+byId.get(task.id)?.number}}">#{{ byId.get(task.id)?.number }} {{ task.title }}</RouterLink><div><StatusBadge v-if="byId.get(task.id)" :status="byId.get(task.id)!.status"/><small class="muted">{{ task.date||'未设置日期' }}</small></div></article>
          <RouterLink v-if="group.rows.length>8" class="card-link" :to="{name:'tasks',query:{project:scope.id,status:group.title==='交付节点'?'milestones':'open'}}">查看全部任务 ›</RouterLink>
        </section>
      </div>
      <section class="content-panel"><div class="section-heading"><h2>项目复盘</h2><RouterLink class="ui-button" :to="{name:'reviews',query:{kind:'project',projectId:scope.id}}">查看与记录复盘 ›</RouterLink></div></section>
    </template>
    <EmptyState v-if="!isProject&&rows.length&&!shown.length" :title="listTab==='archived'?'暂无已归档清单':'暂无使用中的清单'"/>
    <RouterLink v-if="isProject&&!scope&&unassigned" class="ui-button unassigned" :to="{path:'/board',query:{project:''}}">查看 {{ unassigned }} 项未分配项目的任务</RouterLink>
  </section>
</template>
<style scoped>
.project-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:8px;margin:10px 0}.project-facts dt{font-size:11px;color:var(--muted)}.project-facts dd{margin:3px 0 0;overflow-wrap:anywhere}.project-summary{white-space:pre-wrap;overflow-wrap:anywhere}
.catalog-controls{display:flex;align-items:end;gap:8px;flex-wrap:wrap}.legacy-project-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-bottom:12px}.legacy-project-stats button{min-width:0;display:grid;gap:6px;text-align:left;padding:10px 12px;color:inherit;font:inherit}.legacy-project-stats strong{font-size:19px}.legacy-project-stats [aria-pressed=true]{border-color:var(--accent);background:#302747}.legacy-project-late{margin-bottom:12px}.project-status{padding:2px 6px;border-radius:6px;background:#302747;color:#ccbcff;font-size:11px;flex:none}.legacy-project-meta{display:flex;justify-content:space-between;gap:7px;color:var(--muted);font-size:11px;margin-top:7px}.legacy-project-meta.isLate{color:#ffa5a9}.project-name{background:none;color:inherit;font:inherit;font-weight:650;border:0;padding:0;text-align:left}.project-name:hover{text-decoration:underline}.unassigned{margin-top:12px}@media(max-width:650px){.legacy-project-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
.project-detail-grid{grid-template-columns:minmax(0,1fr)}.detail-stats{margin:12px 0}.detail-stats .stat-card{display:grid;gap:6px;color:inherit;text-decoration:none}.detail-stats .stat-card:hover{border-color:var(--accent)}.detail-panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px}.detail-panels .source-task-row{display:grid;gap:6px}.detail-panels .source-task-row div{display:flex;align-items:center;gap:8px}.list-tabs{margin-bottom:12px}.list-actions{margin-top:10px}.catalog-card[style]{background:linear-gradient(125deg,color-mix(in srgb,var(--list-tint) 10%,var(--panel)),var(--panel))}.page-title-group{display:flex;gap:12px;align-items:center}.page-title-mark{display:grid;place-items:center;width:42px;height:42px;border-radius:10px;background:var(--surface-raised);border:1px solid var(--line);color:var(--accent)}@media(max-width:650px){.detail-panels{grid-template-columns:1fr}}
.catalog-controls :deep(.picker-trigger){height:36px}
.catalog-form input[type=color]{padding:4px;cursor:pointer}
.catalog-form input[type=color]::-webkit-color-swatch-wrapper{padding:0}
.catalog-form input[type=color]::-webkit-color-swatch{border:none;border-radius:4px}
@media(max-width:640px){
  .catalog-form{display:grid;grid-template-columns:minmax(0,1fr) 84px}
  .catalog-form :deep(.ui-button){justify-self:stretch}
}
</style>

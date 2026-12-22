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
import { useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import ProjectPanorama from '../components/ProjectPanorama.vue'
import CardLandscape from '../components/CardLandscape.vue'
import ProjectOverviewCard from '../components/ProjectOverviewCard.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'
import ProjectEditor from '../components/ProjectEditor.vue'
import StatusBadge from '../components/StatusBadge.vue'

const props = defineProps<{ kind: CatalogKind }>()
const store = useWorkspace(),route=useRoute(),router=useRouter()
const projectStates={planned:'待启动',active:'进行中',paused:'已暂停',completed:'已完成'}
const filter=ref('all')
const showLate=ref(false)
const byId=computed(()=>new Map((store.data?.tasks??[]).map(task=>[task.id,task])))
const live=computed(()=>catalogTasks((store.data?.tasks??[]).map(taskViewFields),store.data?.lists??[]))
const overview=computed(()=>catalogOverviewModel(store.data?.projects??[],live.value,store.minute))
const lateTasks=computed(()=>overview.value.lateTasks.map(t=>byId.value.get(t.id)!))
const unassigned=computed(()=>overview.value.unassigned)
const scope=computed(()=>rows.value.find(row=>row.id===route.query.project))
const listTab=ref<'active'|'archived'>('active')
import { listColors } from '../workbench/catalog/list-colors'
const colorNames=['藤紫','雾蓝','杏橙','薄荷绿','丁香粉','珊瑚红']
const listDialog=ref<HTMLDialogElement>()
const listError=ref('')
watch(listDialog,dialog=>dialog?.showModal(),{flush:'post'})
const listColor=ref(listColors[0]),editingList=ref<CatalogEntry>()
const shown=computed(()=>rows.value.filter(row=>isProject.value?filter.value==='all'||(row.status||'active')===filter.value:listTab.value==='archived'?!!row.archivedAt:!row.archivedAt))
const detailSlices=computed(()=>projectTaskSlices(live.value.filter(t=>t.projectId===scope.value?.id),store.minute,()=>0))
const detailMetrics=computed(()=>[{label:'待完成',status:'open',icon:'layers',tone:'var(--blue)',count:String(detailSlices.value.open.length)},{label:'已完成',status:'completed-inline',icon:'checkcircle',tone:'var(--green)',count:String(detailSlices.value.done.length)},{label:'逾期任务',status:'overdue',icon:'clock',tone:'var(--red)',count:String(detailSlices.value.late.length)},{label:'交付节点',status:'milestones',icon:'flag',tone:'var(--amber)',count:detailSlices.value.milestones.filter(t=>t.done).length+'/'+detailSlices.value.milestones.length}])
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
  const {progress,late,open}=projectTaskSlices(tasks,store.minute,()=>0)
  return { ...entry, late:late.length,total:progress.total,completed:progress.done,pending:open.length,ratio:progress.percent }
}))
const archivedCount = computed(() => rows.value.filter(row => row.archivedAt).length)
const projectFilters=computed(()=>[
  {key:'all',label:'全部项目',count:rows.value.length},
  ...Object.entries(projectStates).map(([key,label])=>({key,label,count:rows.value.filter(row=>(row.status||'active')===key).length}))
])
function start(project?:CatalogEntry) {
  if(store.busy||store.editing)return
  if(isProject.value)editingProject.value=project
  else{editingList.value=project;name.value=project?.name??'';listColor.value=project?.color?.toLowerCase()||listColors[0]}
  projectError.value=''
  open.value = true; store.editing = true
}
watch(()=>route.query.create,async flag=>{
  if(flag!=='1'||store.editing||store.busy)return
  await router.replace({query:{...route.query,create:undefined}})
  start()
},{immediate:true})
function cancel() { listDialog.value?.close(); listError.value = ''; open.value = false; name.value = ''; editingProject.value=undefined;editingList.value=undefined; store.editing = false }
onBeforeUnmount(()=>{if(open.value)cancel()})
async function create() {
  listError.value = ''
  const saved = await store.write(() => api.saveList(name.value.trim(),listColor.value,editingList.value?.id), editingList.value?'清单已更新。':'清单已创建。', cancel)
  if(!saved)listError.value=store.notice||'保存失败，请重试。'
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
  <section class="page" :class="{'collection-page':!isProject}">
    <template v-if="isProject&&scope">
      <div class="project-actions">
        <button type="button" class="back" @click="detail()"><CoreIcon name="left"/>项目总览</button>
        <div class="catalog-controls"><UiButton :disabled="store.editing || store.busy" @click="start(scope)">编辑项目</UiButton><RouterLink class="ui-button" :to="{path:'/board',query:{project:scope.id}}">项目看板</RouterLink><RouterLink class="ui-button ui-button--primary" :to="{name:'tasks',query:{project:scope.id,create:'1'}}">＋ 新建任务</RouterLink></div>
      </div>
      <section class="project-cover">
        <ProjectPanorama/>
        <div class="cover-copy">
          <div class="cover-heading">
            <PageHeading :title="scope.name" glyph="folder" tone="planning"/>
            <span class="project-status">{{ projectStates[scope.status as keyof typeof projectStates]||'进行中' }}</span>
          </div>
          <dl class="project-facts"><div><dt>负责人</dt><dd>{{ scope.owner||'未设置' }}</dd></div><div><dt>计划开始</dt><dd>{{ scope.startDate||'未设置' }}</dd></div><div><dt>计划完成</dt><dd>{{ scope.dueDate||'未设置' }}</dd></div></dl><p v-if="scope.summary" class="project-summary">{{ scope.summary }}</p>
          <div class="cover-progress">
            <span v-if="!scope.total">暂无任务</span><span v-else>任务进度 {{ scope.completed }} / {{ scope.total }}</span><strong v-if="scope.total">{{ scope.ratio }}%</strong>
            <RouterLink :to="{name:'tasks',query:{project:scope.id}}">查看任务 ›</RouterLink>
          </div>
          <progress aria-label="任务进度" :value="scope.ratio" max="100"/>
        </div>
      </section>
    </template>
    <PageHeading v-else :title="isProject?'项目总览':'清单管理'" :summary="isProject?'查看任务进度和逾期情况':rows.length+' 个清单'" :glyph="isProject?'folder':'layers'" tone="planning">
      <UiButton variant="primary" :disabled="store.editing || store.busy" @click="start()">＋ 新建{{ title }}</UiButton>
    </PageHeading>
    <ProjectEditor v-if="open&&isProject" :project="editingProject" :busy="store.busy" @save="saveProject" @cancel="cancel"><template v-if="projectError" #error>{{ projectError }}</template></ProjectEditor>
    <dialog v-if="open&&!isProject" ref="listDialog" class="classic-dialog list-dialog" aria-labelledby="list-heading" @cancel.prevent="!store.busy && cancel()">
      <form @submit.prevent="create">
        <h2 id="list-heading"><span :style="{color:listColor}"><CoreIcon name="layers"/></span>{{ editingList?'编辑清单':'新建清单' }}</h2>
        <UiField label="清单名称"><input v-model="name" :disabled="store.busy" autofocus required maxlength="60" placeholder="输入清单名称"></UiField>
        <fieldset :disabled="store.busy">
          <legend>清单颜色</legend>
          <div class="swatches">
            <label v-for="(color,index) in listColors" :key="color" :style="{'--swatch':color}" :title="colorNames[index]">
              <input v-model="listColor" type="radio" name="list-color" :value="color" :aria-label="colorNames[index]">
              <span><CoreIcon v-if="listColor===color" name="check"/></span>
            </label>
            <label class="custom-color" title="自定义颜色" :style="{'--swatch':listColor}">
              <input v-model="listColor" type="color" aria-label="自定义清单颜色">
              <span :class="{custom:!listColors.includes(listColor)}"><CoreIcon name="plus"/></span>
            </label>
          </div>
        </fieldset>
        <p v-if="listError" role="alert">{{ listError }}</p>
        <footer>
          <UiButton :disabled="store.busy" @click="cancel">取消</UiButton>
          <UiButton variant="primary" type="submit" :disabled="store.busy||!name.trim()">保存清单</UiButton>
        </footer>
      </form>
    </dialog>
    <div v-if="!isProject" class="list-tabs" role="group" aria-label="清单状态">
      <button type="button" :aria-pressed="listTab==='active'" @click="listTab='active'">
        使用中 <span>{{ rows.length - archivedCount }}</span>
      </button>
      <button type="button" :aria-pressed="listTab==='archived'" @click="listTab='archived'">
        已归档 <span>{{ archivedCount }}</span>
      </button>
    </div>
    <EmptyState v-if="!rows.length" :title="'还没有' + title" :detail="'创建' + title + '后可在任务中分配归属。'" :icon="isProject?'folder':'layers'">
      <UiButton :disabled="store.editing || store.busy" @click="start()">创建{{ title }}</UiButton>
    </EmptyState>
    <div v-if="isProject&&!scope" class="project-toolbar">
      <div role="group" aria-label="项目状态">
        <button v-for="item in projectFilters" :key="item.key" type="button" :aria-pressed="filter===item.key" @click="filter=item.key;showLate=false">{{ item.label }} <span>{{ item.count }}</span></button>
      </div>
      <button type="button" class="late-toggle" :class="{risk:lateTasks.length}" :aria-expanded="showLate" @click="showLate=!showLate"><CoreIcon name="clock"/>逾期任务 {{ lateTasks.length }}<CoreIcon name="down"/></button>
    </div>
    <section v-if="isProject&&!scope&&showLate" class="content-panel legacy-project-late"><div class="section-heading"><h2>项目逾期任务</h2><UiButton @click="showLate=false">收起明细</UiButton></div><EmptyState v-if="!lateTasks.length" title="暂无项目逾期任务" /><article v-for="task in lateTasks" :key="task.id" class="source-task-row"><RouterLink :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink><time>{{ task.dueDate }} {{ task.dueTime }}</time></article></section>
    <template v-if="isProject&&!scope">
      <div v-if="shown.length" class="project-grid">
        <ProjectOverviewCard v-for="row in shown" :key="row.id" :project="row" :status-label="projectStates[row.status as keyof typeof projectStates]||'进行中'" @open="detail(row.id)"/>
      </div>
      <EmptyState v-else-if="rows.length" title="没有符合该状态的项目"><UiButton @click="filter='all'">查看全部项目</UiButton></EmptyState>
      <RouterLink v-if="unassigned" class="unassigned" :to="{path:'/board',query:{project:''}}"><CoreIcon name="inbox"/>查看 {{ unassigned }} 项未分配项目的任务<CoreIcon name="right"/></RouterLink>
    </template>
    <div v-else-if="!isProject" class="catalog-grid collection-grid">
      <article v-for="row in shown" :key="row.id" class="catalog-card" :style="row.color?{'--list-tint':row.color}:undefined">
        <CardLandscape :seed="row.id" class="list-landscape"/>
        <div class="section-heading"><h2>{{ row.name }}</h2><span class="list-dot" aria-hidden="true"></span></div>

        <div class="catalog-metrics"><div><span>待完成</span><strong>{{ row.pending }}</strong></div><div><span>已完成</span><strong>{{ row.completed }}</strong></div><div><span>全部</span><strong>{{ row.total }}</strong></div></div>
        <div class="progress-label"><span>任务进度 {{ row.completed }}/{{ row.total }}</span><strong>{{ row.ratio }}%</strong></div><progress :value="row.ratio" max="100">{{ row.ratio }}%</progress>

        <div class="list-footer">
        <RouterLink class="card-link" :to="{ name: 'tasks', query: { list: row.id } }">查看任务 <span aria-hidden="true">›</span></RouterLink>
        <div class="catalog-controls list-actions"><UiButton :disabled="store.editing||store.busy" @click="start(row)">编辑</UiButton><UiButton :disabled="store.editing||store.busy" @click="archive(row)">{{ row.archivedAt?'恢复使用':'归档' }}</UiButton></div>
        </div>
      </article>
    </div>
    <template v-if="isProject&&scope">
      <div class="detail-stats"><RouterLink v-for="metric in detailMetrics" :key="metric.status" class="stat-card" :style="{'--metric':metric.tone}" :to="{name:'tasks',query:{project:scope.id,status:metric.status}}"><CoreIcon :name="metric.icon"/><span>{{ metric.label }}</span><strong>{{ metric.count }}</strong></RouterLink></div>
      <div class="detail-panels">
        <section v-for="group in [{title:'风险与待跟进',icon:'alert',rows:detailSlices.risk},{title:'交付节点',icon:'flag',rows:detailSlices.milestones}]" :key="group.title" class="content-panel">
          <div class="section-heading"><h2><CoreIcon :name="group.icon"/>{{ group.title }} <small>{{ group.rows.length }}</small></h2></div>
          <EmptyState v-if="!group.rows.length" :icon="group.icon==='flag'?'flag':'checkcircle'" :title="group.icon==='flag'?'暂无交付节点':'暂无风险与待跟进事项'"/>
          <article v-for="task in group.rows.slice(0,8)" :key="task.id" class="source-task-row"><RouterLink :to="{name:'tasks',query:{project:scope.id,q:'#'+byId.get(task.id)?.number}}">#{{ byId.get(task.id)?.number }} {{ task.title }}</RouterLink><div><StatusBadge v-if="byId.get(task.id)" :status="byId.get(task.id)!.status"/><small class="muted">{{ task.date||'未设置日期' }} {{ task.time }}</small></div></article>
          <RouterLink v-if="group.rows.length>8" class="card-link" :to="{name:'tasks',query:{project:scope.id,status:group.title==='交付节点'?'milestones':'risk'}}">查看全部任务 ›</RouterLink>
        </section>
      </div>
      <section class="content-panel project-review"><div class="section-heading"><h2><CoreIcon name="review"/>项目复盘</h2><RouterLink class="ui-button" :to="{name:'reviews',query:{kind:'project',projectId:scope.id}}">查看与记录复盘 ›</RouterLink></div></section>
    </template>
    <EmptyState v-if="!isProject&&rows.length&&!shown.length" :title="listTab==='archived'?'暂无已归档清单':'暂无使用中的清单'"/>
  </section>
</template>
<style scoped>
.catalog-controls,.project-actions,.back,.cover-heading,.project-facts,.project-facts div,.cover-progress,.stat-card,.detail-panels h2,.project-review h2{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.project-actions{justify-content:space-between}
.back{background:none;border:0;padding:6px 0;color:var(--muted);cursor:pointer;font-size:13px}
.back:hover{color:var(--text)}
.back svg{width:15px;height:15px}
.project-cover{isolation:isolate;position:relative;overflow:hidden;border-radius:14px;border:1px solid #474062;background:linear-gradient(120deg,#20223e,#312b53);padding:clamp(16px,2vw,27px)}
.cover-copy{width:min(54%,600px)}
.cover-heading{gap:12px}
.cover-heading :deep(.page-heading){margin:0;min-width:0;max-width:100%}
.cover-heading :deep(h1){font-size:26px;overflow-wrap:anywhere}
.project-status{border:1px solid #7263a2;background:#39305e;color:#d7caff;font-size:12px;border-radius:20px;padding:3px 10px}
.project-facts{margin:16px 0;gap:8px 20px;font-size:12px}
.project-facts dt{color:#b4b1cf}
.project-facts dd{margin:0;overflow-wrap:anywhere}
.project-summary{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
.cover-progress{font-size:13px;margin-top:20px}
.cover-progress strong{color:var(--aqua)}
.cover-progress a{margin-left:auto;color:#ded6ff}
.project-cover progress{display:block;width:100%;appearance:none;border:0;border-radius:4px;overflow:hidden;height:6px;background:#494569;margin-top:9px}
.project-cover progress::-webkit-progress-bar{background:#494569}
.project-cover progress::-webkit-progress-value{background:linear-gradient(90deg,var(--accent),var(--aqua))}
.project-cover progress::-moz-progress-bar{background:var(--aqua)}
.legacy-project-late{margin-bottom:12px}
.detail-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.stat-card{color:var(--text);text-decoration:none;padding:13px 16px;border-radius:10px;border:1px solid var(--line);font-size:13px;background:linear-gradient(110deg,color-mix(in srgb,var(--metric) 9%,var(--panel)),var(--panel))}
.stat-card:hover{border-color:var(--metric)}
.stat-card svg,.detail-panels h2 svg,.project-review h2 svg{width:18px;height:18px;color:var(--metric,var(--accent))}
.stat-card strong{color:var(--metric);font-size:21px;margin-left:auto}
.detail-panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.detail-panels :deep(.empty-state){min-height:102px;padding:12px}
.detail-panels :deep(.empty-mark){color:var(--metric);background:color-mix(in srgb,var(--metric) 10%,transparent)}
.detail-panels section{--metric:var(--amber)}
.detail-panels section:first-child{--metric:var(--red)}
.detail-panels .source-task-row{display:grid;gap:6px;overflow-wrap:anywhere}
.detail-panels .source-task-row div{display:flex;align-items:center;gap:8px}
.project-review .section-heading{margin:0;flex-wrap:wrap;gap:8px}
@media(max-width:1050px){.detail-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:760px){
  .cover-copy{width:100%}
  .project-facts{gap:6px 14px}
  .detail-stats{gap:7px}
  .stat-card{padding:10px;gap:5px;font-size:12px}
  .stat-card strong{font-size:17px}
  .catalog-controls .ui-button{font-size:12px;padding-inline:7px}
  .cover-progress a{background:#26213bbf;border-radius:5px;padding:3px 6px}
}
.project-toolbar,.project-toolbar div,.project-toolbar button,.unassigned{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.project-toolbar{justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:10px}
.project-toolbar button,.unassigned{color:var(--muted);font-size:13px;background:none;border:0;border-radius:7px;cursor:pointer;padding:8px 10px}
.project-toolbar button:hover,.unassigned:hover{color:var(--focus);background:var(--surface-raised)}
.project-toolbar button[aria-pressed=true]{background:var(--active);color:var(--focus);font-weight:600}
.project-toolbar span{font-size:12px;font-variant-numeric:tabular-nums}
.project-toolbar svg,.unassigned svg{width:15px;height:15px}
.project-toolbar .risk{color:var(--red)}
.late-toggle[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.unassigned{justify-self:start;text-decoration:none;padding-inline:4px}
.project-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,308px),1fr));gap:14px;align-items:start}
@media(max-width:600px){.project-toolbar div{gap:3px}.project-toolbar button{padding:7px;gap:4px}}
.list-tabs {
  display: inline-flex;
  justify-self: start;
  align-self: start;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--panel);
}
.list-tabs button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 clamp(6px, 2vw, 13px);
  min-height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.list-tabs button:hover { background: var(--surface-raised); color: var(--focus); }
.list-tabs button[aria-pressed=true] {
  color: var(--focus);
  background: color-mix(in srgb, var(--accent) 19%, var(--panel));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent);
}
.list-tabs span {
  min-width: 19px;
  padding: 0 5px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 10%, transparent);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}
.list-tabs [aria-pressed=true] span { background: var(--accent); color: var(--panel); }
.collection-grid .catalog-card{position:relative;isolation:isolate;background:radial-gradient(ellipse at top right,color-mix(in srgb,var(--list-tint,var(--accent)) 16%,transparent),transparent 74%),var(--panel);display:flex;flex-direction:column;padding:15px;gap:12px}
.collection-grid .list-landscape{top:0;width:min(46%,138px);color:var(--list-tint,var(--accent));border-top-right-radius:inherit;--sky-fade:linear-gradient(#000 36%,transparent 94%)}
.collection-grid .section-heading{margin:0;justify-content:flex-start;gap:9px}
.list-dot{order:-1;width:10px;height:10px;border-radius:50%;flex:none;background:var(--list-tint,var(--accent))}
.collection-grid .catalog-metrics{padding:0}
.collection-grid .catalog-metrics strong{font-size:20px;font-variant-numeric:tabular-nums}
.collection-grid .progress-label{margin:auto 0 0}
.collection-grid progress{appearance:none;height:4px;width:100%;margin:-5px 0 0;border:none;background:var(--line);border-radius:5px;overflow:hidden}
.collection-grid progress::-webkit-progress-bar{background:var(--line)}
.collection-grid progress::-webkit-progress-value{background:var(--list-tint,var(--accent))}
.collection-grid progress::-moz-progress-bar{background:var(--list-tint,var(--accent))}
.list-footer{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--line)}
.list-footer .card-link{border:none;padding:0;margin:0;gap:6px}
.list-actions{gap:5px}
.list-actions :deep(.ui-button){min-height:30px;padding:4px 8px;font-size:12px}
.page-title-group{display:flex;gap:12px;align-items:center}.page-title-mark{display:grid;place-items:center;width:42px;height:42px;border-radius:10px;background:var(--surface-raised);border:1px solid var(--line);color:var(--accent)}@media(max-width:650px){.detail-panels{grid-template-columns:1fr}}
.catalog-controls :deep(.picker-trigger){height:36px}
.list-dialog{width:min(408px,calc(100vw - 24px));padding:clamp(16px,4vw,22px)}
.list-dialog form{display:grid;gap:20px}
.list-dialog h2,.list-dialog footer,.swatches{display:flex;align-items:center;gap:10px}
.list-dialog h2{font-size:18px;margin:0}
.list-dialog h2 span{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:color-mix(in srgb,currentColor 14%,var(--panel))}
.list-dialog h2 svg{width:20px;height:20px}
.list-dialog fieldset{min-width:0;border:0;padding:0;margin:0}
.list-dialog legend{padding:0;margin-bottom:9px;color:#c1bfce;font-size:13px;font-weight:550}
.swatches{justify-content:space-between;gap:3px;flex-wrap:wrap}
.swatches label{position:relative;display:grid;place-items:center;width:clamp(32px,10vw,40px);height:40px}
.swatches input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}
.swatches span{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--swatch);color:var(--ink);pointer-events:none}
.swatches svg{width:16px;height:16px;stroke-width:2.6}
.swatches input:checked+span,.swatches .custom{box-shadow:0 0 0 3px var(--panel),0 0 0 5px var(--swatch)}
.swatches input:focus-visible+span,.swatches input:enabled:hover+span{outline:2px solid var(--text);outline-offset:3px}
.custom-color span{background:conic-gradient(#f58fa8,#efb783,#71dabe,#8fa9ff,#df9fdb,#f58fa8);padding:2px}
.custom-color svg{background:var(--panel);color:var(--text);width:22px;height:22px;padding:3px;border-radius:50%}
.custom-color .custom{background:var(--swatch)}
.list-dialog footer{justify-content:flex-end;border-top:1px solid var(--line);padding-top:16px}
.list-dialog [role=alert]{margin:0;color:var(--red)}
</style>

<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { CatalogEntry,ProjectInput,Task,TaskInput,TaskStatus } from '../api/types'
import { statusLabels,useWorkspace } from '../stores/workspace'
import { usePreferences } from '../stores/preferences'
import { catalogTasks,boardTaskScope,groupBoardTasks } from '../workbench/catalog/project-model'
import { taskViewFields } from '../composables/task-views'
import { overdueAt } from '../composables/task-focus'
import UiButton from '../components/UiButton.vue'
import UiSelect from '../components/UiSelect.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import TaskEditor from '../components/TaskEditor.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import ProjectEditor from '../components/ProjectEditor.vue'

const store=useWorkspace(),route=useRoute(),router=useRouter(),preferences=usePreferences()
const stages=['todo','doing','waiting','done'] as const
type Stage=typeof stages[number]
const glyph:Record<Stage,string>={todo:'inbox',doing:'clock',waiting:'note',done:'checkcircle'}
const options=stages.map(value=>({value,label:statusLabels[value]}))
const value=(key:string)=>typeof route.query[key]==='string'?route.query[key] as string:'*'
const project=computed(()=>value('project'))
const list=computed(()=>value('list'))
const mobile=ref<Stage>('todo')
const dragged=ref<string|null>(null)
const hovered=ref<Stage|null>(null)
const editor=ref<{kind:'task';task?:Task}|{kind:'project';project?:CatalogEntry}|null>(null)
const board=ref<HTMLElement>(),dialog=ref<HTMLDialogElement>()
const pageSize=12
const limits=reactive({todo:pageSize,doing:pageSize,waiting:pageSize,done:pageSize})
const newTitles=reactive({todo:'',doing:'',waiting:'',done:''})
const projects=computed(()=>store.data?.projects.filter(x=>!x.deletedAt&&!x.archivedAt)??[])
const lists=computed(()=>store.data?.lists.filter(x=>!x.deletedAt&&!x.archivedAt)??[])
const currentProject=computed(()=>projects.value.find(item=>item.id===project.value))
const boardRows=computed(()=>{
  const source=store.data?.tasks??[],byId=new Map(source.map(task=>[task.id,task]))
  const active=catalogTasks(source.map(taskViewFields),store.data?.lists??[])
  const compare=sort()
  return boardTaskScope(active,project.value,list.value,(a,b)=>compare(byId.get(a.id)!,byId.get(b.id)!))
})
const rows=computed(()=>{const byId=new Map((store.data?.tasks??[]).map(task=>[task.id,task]));return boardRows.value.map(task=>byId.get(task.id)!)})
const sort=()=>{
  const rank=(t:Task)=>({high:0,medium:1,low:2,none:3}[t.priority as 'high'|'medium'|'low'|'none']??3)
  return (a:Task,b:Task)=>{
    const date=(a.dueDate??'9999').localeCompare(b.dueDate??'9999')||(a.dueTime??'99:99').localeCompare(b.dueTime??'99:99')
    const recent=(b.createdAt??0)-(a.createdAt??0)||b.number-a.number
    return preferences.settings.taskSort==='newest'?recent:preferences.settings.taskSort==='date'?date||recent:rank(a)-rank(b)||date||recent
  }
}
const lanes=computed(()=>{const groups=groupBoardTasks(boardRows.value),byId=new Map(rows.value.map(task=>[task.id,task]));return stages.map(stage=>({stage,items:groups[stage].map(task=>byId.get(task.id)!)}))})
const assignment=ref<{assigned:number;remaining:number;batchId:string|null}|null>(null)
const assignmentTip=ref('')
const allowAssign=computed(()=>project.value===''&&rows.value.some(task=>task.status!=='done')&&projects.value.some(p=>!p.status||['active','planned'].includes(p.status)))
function setFilter(key:string,next:string){
  for(const stage of stages)limits[stage]=pageSize
  assignmentTip.value=''
  void router.replace({query:{...route.query,[key]:next==='*'?undefined:next}})
}
async function move(task:Task,next:TaskStatus) {
  if(store.busy||store.editing||task.status===next||next==='closed') return
  await store.write(()=>api.moveBoardTask(task,next),'任务已移到「'+statusLabels[next]+'」。',()=>{
    if(window.matchMedia('(max-width: 900px)').matches)mobile.value=next
  })
}
async function create(stage:Stage){
  const title=newTitles[stage].trim()
  if(!title||store.busy||store.editing) return
  const saved=await store.write(()=>api.createBoardTask({title,status:stage,projectId:project.value==='*'?undefined:project.value||null,
    listId:list.value==='*'?undefined:list.value||null}),'已在「'+statusLabels[stage]+'」新建任务。',()=>{newTitles[stage]=''})
  if(saved)board.value?.querySelector<HTMLInputElement>('[data-board-stage="'+stage+'"] input')?.focus()
}
function startDrag(event:DragEvent,task:Task){
  if(store.busy||store.editing||!event.dataTransfer||(event.target as HTMLElement)?.closest?.('input,select,.board-status-control')){
    event.preventDefault();return
  }
  dragged.value=task.id
  event.dataTransfer.setData('application/x-niuma-board-card',task.id)
  event.dataTransfer.effectAllowed='move'
}
function over(event:DragEvent,stage:Stage){
  if(!dragged.value||store.busy||store.editing||rows.value.find(t=>t.id===dragged.value)?.status===stage||!event.dataTransfer)return
  event.preventDefault();event.dataTransfer.dropEffect='move';hovered.value=stage
}
function leave(event:DragEvent,stage:Stage){
  if(hovered.value===stage&&!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node|null))hovered.value=null
}
function clearDrag(){dragged.value=null;hovered.value=null}
function drop(event:DragEvent,stage:Stage) {
  if(!dragged.value)return
  event.preventDefault()
  const task=rows.value.find(item=>item.id===dragged.value)
  clearDrag()
  if(task)void move(task,stage)
}
function openEditor(value:NonNullable<typeof editor.value>){
  if(store.busy||store.editing)return
  editor.value=value;store.editing=true;store.tell('')
  if(value.kind==='task')void nextTick(()=>{dialog.value?.showModal();dialog.value?.querySelector<HTMLInputElement>('input[required]')?.focus()})
}
function close(){dialog.value?.close();editor.value=null;store.editing=false}
function cancel(){if(!store.busy){close();void store.refresh(true,true)}}
onBeforeUnmount(()=>{if(editor.value)close()})
async function saveTask(input:TaskInput,attachments?:AttachmentDraft){
  const value=editor.value
  if(value?.kind!=='task')return
  await store.write(()=>value.task?api.updateTask(value.task,input,attachments):api.createTask(input,attachments),value.task?'任务已保存。':'任务已创建。',close)
}
async function saveProject(input:ProjectInput){
  const current=editor.value
  if(current?.kind!=='project')return
  let projectId=current.project?.id??''
  const saved=await store.write(async()=>{const response=current.project?await api.updateProject(current.project.id,input):await api.createProject(input);projectId=response.project.id},current.project?'项目已保存。':'项目已创建。',close)
  if(saved&&projectId&&!current.project){void router.replace({query:{project:projectId}})}
}
async function assign(useAi=false){
  const target=useAi?store.data?.projectAi:null
  if(useAi&&(!target||!await confirmAction('先按项目特征在本机归类，其余待判断任务标题、描述与项目名称及描述发送至 '+target.label+'（'+target.host+'）。仅采用有唯一证据的匹配，已人工归类和私人任务不改。确认继续？')))return
  assignment.value=null;assignmentTip.value=''
  await store.write(async()=>{assignment.value=await api.assignBoardTasks(target?.target);assignmentTip.value='已归入项目 '+assignment.value.assigned+' 项 · '+assignment.value.remaining+' 项保留未分配。'},'未分配任务归类已检查。')
}
async function undo(){
  const id=assignment.value?.batchId
  if(!id)return
  await store.write(async()=>{
    const result=await api.undoBoardAssignment(id)
    assignment.value=null;assignmentTip.value='已撤销 '+result.undone+' 项归类。'+(result.skipped?'保留 '+result.skipped+' 项随后改动。':'')
  },'已核对本次撤销。')
}
const nameFor=(kind:'projects'|'lists',id:string|null)=>store.data?.[kind].find(item=>item.id===id)?.name
const dateFor=(task:Task)=>task.dueDate??task.startDate
function dateLabel(date:string){
  return date===store.minute.slice(0,10)?'今天':Number(date.slice(5,7))+'月'+Number(date.slice(8))+'日'
}
function listLabel(task:Task){return list.value==='*'?(nameFor('lists',task.listId)||'收集箱'):''}
function projectLabel(task:Task){return project.value==='*'&&task.projectId?nameFor('projects',task.projectId)??'':''}
const taskEditor = ref<InstanceType<typeof TaskEditor>>()
</script>

<template>
  <section ref="board" class="page board-page">
    <PageHeading class="board-heading" title="项目看板" :summary="project==='*'?'':currentProject?.name||(project?'项目已不可用':'未分配项目')" glyph="board" tone="planning"><UiButton variant="primary" :disabled="store.busy||store.editing" @click="openEditor({kind:'task'})"><WorkspaceIcon name="plus"/>新建任务</UiButton></PageHeading>
    <div class="board-tools">
      <UiSelect class="board-filter" label="项目" :model-value="project" :options="[{value:'*',label:'全部项目'},{value:'',label:'未分配项目'},...projects.map(item=>({value:item.id,label:item.name}))]" :disabled="store.busy||store.editing" @update:model-value="setFilter('project',$event)" />
      <UiSelect class="board-filter" label="清单" :model-value="list" :options="[{value:'*',label:'全部清单'},{value:'',label:'收集箱'},...lists.map(item=>({value:item.id,label:item.name}))]" :disabled="store.busy||store.editing" @update:model-value="setFilter('list',$event)" />
      <UiButton :disabled="store.busy||store.editing" @click="openEditor({kind:'project'})"><WorkspaceIcon name="plus"/>新建项目</UiButton>
      <UiButton v-if="allowAssign" :disabled="store.busy||store.editing" @click="assign()"><WorkspaceIcon name="layers"/>归类未分配任务</UiButton>
      <UiButton v-if="allowAssign&&store.data?.projectAi" :disabled="store.busy||store.editing" @click="assign(true)">AI 辅助归类</UiButton>
      <RouterLink v-if="currentProject" class="ui-button" :to="{name:'projects',query:{project:currentProject.id}}">项目概要</RouterLink>
      <UiButton v-if="currentProject" :disabled="store.busy||store.editing" @click="openEditor({kind:'project',project:currentProject})"><WorkspaceIcon name="edit"/>编辑项目</UiButton>
    </div>
    <div v-if="assignmentTip&&project===''" class="board-tools board-assignment"><span role="status">{{ assignmentTip }}</span><UiButton v-if="assignment?.batchId" :disabled="store.busy||store.editing" @click="undo">撤销本次归类</UiButton></div>
    <div class="board-lanes" role="group" aria-label="任务状态">
      <button v-for="lane in lanes" :key="lane.stage" type="button" :aria-pressed="mobile===lane.stage" @click="mobile=lane.stage">{{ statusLabels[lane.stage] }} <small>{{ lane.items.length }}</small></button>
    </div>
    <div class="board-grid">
      <section v-for="lane in lanes" :key="lane.stage" class="board-column" :class="{'board-column-current':mobile===lane.stage,'board-drop-active':hovered===lane.stage}" :data-board-stage="lane.stage" @dragover="over($event,lane.stage)" @dragleave="leave($event,lane.stage)" @drop="drop($event,lane.stage)">
        <header class="board-lane-head"><h3><WorkspaceIcon :name="glyph[lane.stage]"/><span>{{ statusLabels[lane.stage] }}</span></h3><small>{{ hovered===lane.stage?'松开放置':lane.items.length }}</small></header>
        <form class="board-quick" @submit.prevent="create(lane.stage)">
          <input v-model="newTitles[lane.stage]" required maxlength="120" :aria-label="'在'+statusLabels[lane.stage]+'列新建任务'" placeholder="快速新建任务" :disabled="store.busy||store.editing">
          <button class="classic-icon" type="submit" :aria-label="'在'+statusLabels[lane.stage]+'列新建任务'" :disabled="store.busy||store.editing||!newTitles[lane.stage].trim()"><WorkspaceIcon name="plus"/></button>
        </form>
        <p v-if="!lane.items.length" class="board-lane-empty">暂无任务</p>
        <article v-for="task in lane.items.slice(0,limits[lane.stage])" :key="task.id" class="board-task-card" :class="{'board-card-dragging':dragged===task.id}" :data-task-number="task.number" :draggable="!store.busy&&!store.editing" @dragstart="startDrag($event,task)" @dragend="clearDrag">
          <div class="board-card-head">
            <button type="button" class="board-task-title" :title="task.title" :aria-label="task.title" :disabled="store.busy||store.editing" @click="openEditor({kind:'task',task})"><strong><span v-if="task.title.startsWith('【跟进引导】')" class="board-follow-up" aria-hidden="true">跟进</span>{{ task.title.replace(/^【跟进引导】\s*/, '') || task.title }}</strong></button>
            <span class="board-stage-pill" :title="'更改状态：'+statusLabels[lane.stage]"><WorkspaceIcon :name="glyph[lane.stage]"/><UiSelect class="board-status-control" :label="task.title+'的状态'" :model-value="lane.stage" :options="options" :disabled="store.busy||store.editing" @update:model-value="move(task,$event)" /></span>
          </div>
          <div v-if="projectLabel(task)||listLabel(task)||dateFor(task)" class="board-task-footer">
            <div class="board-task-meta">
              <span v-if="projectLabel(task)" class="board-meta-label board-meta-project" :title="'项目：'+projectLabel(task)"><WorkspaceIcon name="layers"/><span>{{ projectLabel(task) }}</span></span>
              <span v-if="listLabel(task)&&listLabel(task)!==projectLabel(task)" class="board-meta-label board-meta-list" :title="'清单：'+listLabel(task)"><i :style="{background:lists.find(item=>item.id===task.listId)?.color}"/><span>{{ listLabel(task) }}</span></span>
            </div>
            <time v-if="dateFor(task)" class="board-meta-date" :class="{'is-overdue':overdueAt(task,store.minute)}" :datetime="dateFor(task)!" :title="(task.dueDate?'截止 ':'开始 ')+dateFor(task)"><WorkspaceIcon name="calendar"/>{{ dateLabel(dateFor(task)!) }} {{ task.dueDate?task.dueTime:task.startTime }}</time>
          </div>
        </article>
        <div v-if="lane.items.length>pageSize" class="board-more">
          <UiButton v-if="lane.items.length>limits[lane.stage]" @click="limits[lane.stage]+=pageSize">再显示 {{ Math.min(pageSize,lane.items.length-limits[lane.stage]) }} 项</UiButton>
          <UiButton v-if="limits[lane.stage]>pageSize" @click="limits[lane.stage]=pageSize">收起</UiButton>
        </div>
      </section>
    </div>
    <dialog ref="dialog" class="classic-dialog board-dialog" aria-label="任务详情" @cancel.prevent="taskEditor ? taskEditor.requestCancel() : cancel">
      <p v-if="store.error&&editor?.kind==='task'" role="alert" class="workspace-notice is-error">{{ store.notice }}</p>
      <TaskEditor ref="taskEditor" v-if="editor?.kind==='task'" :task="editor.task" :project-id="project==='*'?undefined:project" :list-id="list==='*'?undefined:list" @save="saveTask" @cancel="cancel"/>
    </dialog>
    <ProjectEditor v-if="editor?.kind==='project'" :project="editor.project" :busy="store.busy" @save="saveProject" @cancel="cancel"><template #error><span v-if="store.error" class="workspace-notice is-error">{{ store.notice }}</span></template></ProjectEditor>
  </section>
</template>
<style scoped>
.board-page{gap:0}.board-heading{margin:0 0 16px}.board-heading-identity{display:flex;align-items:center;gap:12px}.board-heading p{margin-top:3px}
.board-mark{width:42px;height:42px;display:grid;place-items:center;color:#bcaaff;background:#29223d;border:1px solid #47365f;border-radius:10px}.board-mark svg{width:21px;height:21px}
.board-tools{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:0 0 11px}.board-filter{display:grid;align-items:center;gap:6px;grid-template-columns:auto minmax(0,1fr);width:clamp(150px,18vw,240px);max-width:100%}
@media(max-width:640px){
  .board-heading :deep(.page-heading-identity){flex-basis:150px}
  .board-heading :deep(.page-heading-copy p){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .board-tools:not(.board-assignment){display:grid;grid-template-columns:repeat(6,minmax(0,1fr))}
  .board-filter{width:100%;grid-column:span 3;grid-template-columns:minmax(0,1fr)}
  .board-tools:not(.board-assignment) :deep(.ui-button){grid-column:span 2;padding-inline:4px;white-space:normal;text-align:center}
  .board-tools:not(.board-assignment) :deep(.ui-button:last-child:nth-child(3)){grid-column:1/-1}
  .board-tools:not(.board-assignment):has(> :last-child:nth-child(4)) :deep(.ui-button){grid-column:span 3}
  .board-tools :deep(.ui-button){flex:1 1 auto}
}
.board-filter :deep(button){height:34px;min-height:34px;font-size:12px}.board-tools :deep(.ui-button){min-height:34px}.board-assignment{color:var(--muted);font-size:12px}
.board-lanes{display:none}
.board-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;align-items:start}
.board-column{--stage:#ffa5a9;min-width:0;min-height:145px;padding:9px;border:1px solid color-mix(in srgb,var(--stage) 14%,var(--line));border-radius:10px;background:linear-gradient(to bottom,color-mix(in srgb,var(--stage) 8%,transparent),transparent 112px),var(--surface)}
.board-column[data-board-stage=doing]{--stage:#ffcd91}.board-column[data-board-stage=waiting]{--stage:#a8c4ff}.board-column[data-board-stage=done]{--stage:#a0dec6}
.board-column.board-drop-active{border-color:var(--stage);outline:2px dashed var(--stage);outline-offset:-3px;background:color-mix(in srgb,var(--stage) 10%,var(--bg))}
.board-lane-head{display:flex;align-items:center;justify-content:space-between;gap:7px;padding:7px 8px;margin:0 0 7px;border-radius:7px;color:var(--stage);background:color-mix(in srgb,var(--stage) 10%,transparent)}
.board-lane-head h3{display:flex;align-items:center;gap:6px;font-size:13px}.board-lane-head h3 svg{width:13px;height:13px}
.board-lane-head small{font-size:11px;font-weight:650;line-height:1.5;min-width:22px;text-align:center;border-radius:999px;background:color-mix(in srgb,var(--stage) 13%,transparent)}
.board-quick{display:flex;gap:4px;align-items:center;margin:0 0 6px}.board-quick input{flex:1;min-width:0;height:30px;padding:4px 7px;border:1px solid var(--line);background:var(--bg);font-size:12px}.board-quick button{flex:none}
.board-task-card{display:grid;gap:6px;margin:6px 0 0;padding:10px;border:1px solid var(--line);border-inline-start:2px solid color-mix(in srgb,var(--stage) 65%,var(--line));background:var(--surface-raised);border-radius:8px;min-width:0}.board-task-card[draggable=true]{cursor:grab}.board-task-card:is(:hover,:focus-within){border-color:var(--stage);background:color-mix(in srgb,var(--stage) 6%,var(--surface-raised))}.board-card-dragging{opacity:.45}
.board-card-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:start}
.board-task-title{width:100%;min-width:0;align-self:center;text-align:left;padding:0;border:0;background:none;color:inherit;cursor:pointer}.board-task-title strong{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;line-height:1.45;font-size:13px;font-weight:620}.board-task-title:hover{color:var(--accent)}
.board-follow-up{display:inline-block;vertical-align:1px;margin-inline-end:5px;padding:0 4px;border-radius:3px;background:#323047;color:#c4b9e7;font-size:9px;font-weight:550}
.board-stage-pill{position:relative;display:grid;place-items:center;width:32px;height:24px;border-radius:6px;color:var(--stage)}.board-stage-pill>svg{position:absolute;width:13px;height:13px;left:4px;pointer-events:none}.board-stage-pill:hover,.board-stage-pill:focus-within{background:color-mix(in srgb,var(--stage) 14%,transparent)}
.board-stage-pill :deep(.ui-popover){width:32px;height:24px;display:block}.board-stage-pill :deep(.ui-popover>span:first-child){position:absolute!important;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
.board-stage-pill :deep(.picker-trigger){width:32px;height:24px;min-height:24px;padding:2px 4px;display:flex;justify-content:flex-end;border:0;background:transparent;color:inherit;border-radius:6px}
.board-stage-pill :deep(.picker-trigger>span:first-child){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}.board-stage-pill :deep(.picker-panel){min-width:92px;z-index:4}.board-stage-pill :deep(.picker-chevron){font-size:10px}
.board-task-footer{display:flex;align-items:center;justify-content:space-between;gap:7px;color:var(--muted);font-size:10px}.board-task-meta{display:flex;min-width:0;gap:7px;overflow:hidden}.board-meta-label{display:inline-flex;align-items:center;gap:3px;min-width:0}.board-meta-label>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.board-meta-project{color:#c3bfd8}.board-meta-label svg,.board-meta-date svg{width:10px;height:10px;flex:none}.board-meta-list i{width:5px;height:5px;border-radius:50%;background:var(--accent);flex:none}
.board-meta-date{display:inline-flex;align-items:center;gap:3px;white-space:nowrap;flex:none;margin-inline-start:auto}.board-meta-date.is-overdue{color:#ffa5a9}
.board-lane-empty{padding:10px 2px 5px;font-size:12px;color:var(--muted)}.board-more{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
.board-dialog{width:min(720px,calc(100vw - 28px));padding:0}.board-dialog :deep(.editor-panel){position:static;border:0;background:none}
@media(max-width:900px){.board-lanes{display:flex;flex-wrap:wrap;gap:4px;padding:3px;margin:0 0 10px;background:#191724;border:1px solid var(--line);border-radius:9px}.board-lanes button{padding:5px 9px;border:0;border-radius:6px;background:none;color:var(--muted);font-size:12px}.board-lanes button[aria-pressed=true]{background:#302747;color:#e0d5ff}.board-lanes small{font-size:10px;opacity:.85}.board-grid{display:block}.board-column:not(.board-column-current){display:none}}
</style>

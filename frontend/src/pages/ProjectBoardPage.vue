<script setup lang="ts">
import { computed,ref,reactive } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { Task,TaskInput,TaskStatus } from '../api/types'
import { statusLabels,useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiSelect from '../components/UiSelect.vue'

const store=useWorkspace(),route=useRoute(),router=useRouter()
const stages=['todo','doing','waiting','done'] as const
type Stage=typeof stages[number]
const options=stages.map(value=>({value,label:statusLabels[value]}))
const value=(key:string)=>typeof route.query[key]==='string'?route.query[key] as string:'*'
const project=computed(()=>value('project'))
const list=computed(()=>value('list'))
const mobile=ref<Stage>('todo')
const dragged=ref<string|null>(null)
const hovered=ref<Stage|null>(null)
const pageSize=12
const limits=reactive({todo:pageSize,doing:pageSize,waiting:pageSize,done:pageSize})
const newTitles=reactive({todo:'',doing:'',waiting:''})
const projects=computed(()=>store.data?.projects.filter(x=>!x.deletedAt&&!x.archivedAt)??[])
const lists=computed(()=>store.data?.lists.filter(x=>!x.deletedAt&&!x.archivedAt)??[])
const rows=computed(()=>(store.data?.tasks??[]).filter(task=>
  task.deletedAt===null&&task.status!=='closed' &&
  (project.value==='*'||(task.projectId??'')===project.value) &&
  (list.value==='*'||(task.listId??'')===list.value)))
const lanes=computed(()=>stages.map(stage=>({stage,items:rows.value.filter(task=>task.status===stage)
  .sort((a,b)=>(a.dueDate??'9999').localeCompare(b.dueDate??'9999')||a.number-b.number)})))
function setFilter(key:string,next:string){
  for(const stage of stages)limits[stage]=pageSize
  void router.replace({query:{...route.query,[key]:next==='*'?undefined:next}})
}
function taskInput(task:Task):TaskInput{
  const {title,notes,projectId,listId,startDate,startTime,dueDate,dueTime,priority}=task
  return {title,notes,projectId,listId,startDate,startTime,dueDate,dueTime,priority}
}
async function move(task:Task,next:TaskStatus) {
  if(store.busy||store.editing||task.status===next) return
  if(task.status==='done'&&next!=='todo'){
    store.tell('请先将已完成任务重新打开，再调整到其他状态。',true)
    return
  }
  await store.write(()=> next==='done'?api.transition(task,'complete'):
    task.status==='done'?api.transition(task,'reopen'):api.updateTask(task,{...taskInput(task),status:next}),
    '任务已移到「'+statusLabels[next]+'」。')
}
async function create(stage:Exclude<Stage,'done'>){
  const title=newTitles[stage].trim()
  if(!title) return
  await store.write(()=>api.createTask({title,notes:'',status:stage,projectId:project.value==='*'?undefined:project.value||null,
    listId:list.value==='*'?undefined:list.value||null,startDate:null,startTime:null,dueDate:null,dueTime:null}),
    '任务已创建。',()=>{newTitles[stage]=''})
}
function startDrag(event:DragEvent,task:Task){
  if(store.busy||store.editing)return event.preventDefault()
  dragged.value=task.id
  event.dataTransfer?.setData('text/plain',task.id)
}
function drop(stage:Stage) {
  const task=rows.value.find(item=>item.id===dragged.value)
  dragged.value=null
  hovered.value=null
  if(task)void move(task,stage)
}
function focusQuick() {
  if(mobile.value==='done')mobile.value='todo'
  requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.board-grid [data-board-stage="'+mobile.value+'"] input')?.focus())
}
const nameFor=(kind:'projects'|'lists',id:string|null)=>store.data?.[kind].find(item=>item.id===id)?.name
</script>
<template>
  <section class="page board-page">
    <div class="page-heading"><div><h1>项目看板</h1><p v-if="project!=='*'" class="muted">{{ nameFor('projects',project)||'未分配项目' }}</p></div><UiButton variant="primary" @click="focusQuick">＋ 新建任务</UiButton></div>
      <div class="board-tools">
        <UiSelect label="筛选项目" :model-value="project" :options="[{value:'*',label:'全部项目'},{value:'',label:'未分配项目'},...projects.map(item=>({value:item.id,label:item.name}))]" @update:model-value="setFilter('project',$event)" />
        <UiSelect label="筛选清单" :model-value="list" :options="[{value:'*',label:'全部清单'},{value:'',label:'收集箱'},...lists.map(item=>({value:item.id,label:item.name}))]" @update:model-value="setFilter('list',$event)" />
        <RouterLink class="ui-button" to="/projects?create=1">新建项目</RouterLink>
        <RouterLink v-if="project!=='*' && project" class="ui-button" :to="{path:'/projects',query:{project}}">项目概要</RouterLink>
      </div>
    <div class="board-tabs" role="group" aria-label="选择看板列">
      <UiButton v-for="lane in lanes" :key="lane.stage" :aria-pressed="mobile===lane.stage" @click="mobile=lane.stage">{{ statusLabels[lane.stage] }} {{ lane.items.length }}</UiButton>
    </div>
    <div class="board-grid">
      <section v-for="lane in lanes" :key="lane.stage" class="content-panel board-lane" :class="{'mobile-current':mobile===lane.stage,'drop-active':hovered===lane.stage}" :data-board-stage="lane.stage"
        @dragover.prevent="hovered=dragged?lane.stage:null" @drop.prevent="drop(lane.stage)">
        <header><h2><span aria-hidden="true">{{ {todo:'▱',doing:'◷',waiting:'▤',done:'✓'}[lane.stage] }}</span> {{ statusLabels[lane.stage] }}</h2><span>{{ lane.items.length }}</span></header>
        <form v-if="lane.stage!=='done'" class="board-quick" @submit.prevent="create(lane.stage)">
          <input v-model="newTitles[lane.stage]" required maxlength="120" :aria-label="'在'+statusLabels[lane.stage]+'新建任务'" placeholder="快速新建任务" :disabled="store.busy || store.editing">
          <UiButton type="submit" :aria-label="'添加'+statusLabels[lane.stage]+'任务'" :disabled="store.busy || store.editing || !newTitles[lane.stage].trim()">＋</UiButton>
        </form>
        <p v-if="!lane.items.length" class="muted">暂无任务</p>
        <article v-for="task in lane.items.slice(0,limits[lane.stage])" :key="task.id" class="board-card" draggable="true" @dragstart="startDrag($event,task)" @dragend="dragged=null;hovered=null">
          <div class="board-card-head"><RouterLink class="board-title" :to="{name:'tasks',query:{q:'#'+task.number}}"><span v-if="task.title.startsWith('【跟进引导】')" class="board-follow">跟进</span>{{ task.title.replace(/^【跟进引导】\s*/, '') || task.title }}</RouterLink>
          <UiSelect class="board-stage" :label="task.title+'的状态'" :model-value="lane.stage" :options="task.status==='done'?options.filter(x=>x.value==='todo'||x.value==='done'):options" :disabled="store.busy || store.editing" @update:model-value="move(task,$event)" /></div>
          <div class="board-footer"><div class="board-meta"><span v-if="project==='*' && nameFor('projects',task.projectId)">{{ nameFor('projects',task.projectId) }}</span><span v-if="list==='*'">{{ nameFor('lists',task.listId)||'收集箱' }}</span></div>
          <time v-if="task.dueDate || task.startDate" :datetime="task.dueDate||task.startDate||undefined" :title="task.dueDate?'截止':'开始'">{{ (task.dueDate||task.startDate||'').slice(5) }}</time></div>
        </article>
        <div v-if="lane.items.length>pageSize" class="board-more">
          <UiButton v-if="lane.items.length>limits[lane.stage]" @click="limits[lane.stage]+=pageSize">再显示 {{ Math.min(pageSize,lane.items.length-limits[lane.stage]) }} 项</UiButton>
          <UiButton v-if="limits[lane.stage]>pageSize" @click="limits[lane.stage]=pageSize">收起</UiButton>
        </div>
      </section>
    </div>
  </section>
</template>
<style scoped>
.board-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;align-items:start}.board-tools,.board-tabs,.board-quick,.board-footer,.board-lane header{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.board-tools{margin:0 0 12px}.board-tabs{display:none}.board-lane{min-width:0;min-height:145px;padding:9px;--stage:#ffa5a9}.board-lane[data-board-stage=doing]{--stage:#ffcd91}.board-lane[data-board-stage=waiting]{--stage:#a8c4ff}.board-lane[data-board-stage=done]{--stage:#a0dec6}.board-lane.drop-active{border-color:var(--accent);background:#27233b}.board-lane header{justify-content:space-between;padding:7px 8px;margin-bottom:7px;border-radius:7px;color:var(--stage);background:color-mix(in srgb,var(--stage) 10%,transparent)}.board-lane header>span{min-width:22px;text-align:center;border-radius:999px;background:color-mix(in srgb,var(--stage) 13%,transparent);font-size:11px}.board-lane h2{font-size:13px;margin:0}.board-quick input{min-width:0;flex:1;padding:5px 7px;font-size:12px}.board-quick :deep(.ui-button){min-height:28px;padding:2px 8px}.board-card{display:grid;gap:7px;margin:7px 0 0;padding:9px 10px 8px;border:1px solid #33313e;background:#201f29;border-radius:8px;overflow-wrap:anywhere;cursor:grab}.board-card:hover{border-color:#4e465e;background:#24212e}.board-card-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:start}.board-title{font-weight:620;font-size:13px;color:inherit;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.board-title:hover{text-decoration:underline}.board-follow{margin-right:4px;padding:0 4px;border-radius:3px;background:#323047;color:#c4b9e7;font-size:9px}.board-meta{min-width:0;display:flex;gap:7px}.board-meta>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.board-footer{flex-wrap:nowrap;justify-content:space-between;color:var(--muted);font-size:10px}.board-footer time{flex:none;margin-left:auto}.board-stage{color:var(--stage)}.board-stage :deep(button){padding:2px 4px;min-height:24px;font-size:10px}
@media(max-width:1050px){.board-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:650px){.board-tabs{display:flex;margin-bottom:12px}.board-tabs [aria-pressed=true]{box-shadow:inset 0 -2px var(--accent)}.board-grid{display:block}.board-lane:not(.mobile-current){display:none}}
</style>

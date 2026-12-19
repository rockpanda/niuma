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
  const {title,notes,projectId,listId,startDate,startTime,dueDate,dueTime}=task
  return {title,notes,projectId,listId,startDate,startTime,dueDate,dueTime}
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
  if(task)void move(task,stage)
}
const nameFor=(kind:'projects'|'lists',id:string|null)=>store.data?.[kind].find(item=>item.id===id)?.name
</script>
<template>
  <section class="page board-page">
    <div class="page-heading"><div><h1>项目看板</h1><p class="muted">按项目、清单和任务状态查看 · {{ rows.length }} 项</p></div>
      <div class="board-tools">
        <UiSelect label="筛选项目" :model-value="project" :options="[{value:'*',label:'全部项目'},{value:'',label:'未分配项目'},...projects.map(item=>({value:item.id,label:item.name}))]" @update:model-value="setFilter('project',$event)" />
        <UiSelect label="筛选清单" :model-value="list" :options="[{value:'*',label:'全部清单'},{value:'',label:'收集箱'},...lists.map(item=>({value:item.id,label:item.name}))]" @update:model-value="setFilter('list',$event)" />
        <RouterLink class="ui-button" to="/projects">项目总览</RouterLink>
      </div>
    </div>
    <div class="board-tabs" role="group" aria-label="选择看板列">
      <UiButton v-for="lane in lanes" :key="lane.stage" :aria-pressed="mobile===lane.stage" @click="mobile=lane.stage">{{ statusLabels[lane.stage] }} {{ lane.items.length }}</UiButton>
    </div>
    <div class="board-grid">
      <section v-for="lane in lanes" :key="lane.stage" class="content-panel board-lane" :class="{'mobile-current':mobile===lane.stage}" :data-board-stage="lane.stage"
        @dragover.prevent @drop.prevent="drop(lane.stage)">
        <header><h2>{{ statusLabels[lane.stage] }}</h2><span>{{ lane.items.length }}</span></header>
        <form v-if="lane.stage!=='done'" class="board-quick" @submit.prevent="create(lane.stage)">
          <input v-model="newTitles[lane.stage]" required maxlength="120" :aria-label="'在'+statusLabels[lane.stage]+'新建任务'" placeholder="快速新建任务" :disabled="store.busy || store.editing">
          <UiButton type="submit" :aria-label="'添加'+statusLabels[lane.stage]+'任务'" :disabled="store.busy || store.editing || !newTitles[lane.stage].trim()">＋</UiButton>
        </form>
        <p v-if="!lane.items.length" class="muted">暂无任务</p>
        <article v-for="task in lane.items.slice(0,limits[lane.stage])" :key="task.id" class="board-card" draggable="true" @dragstart="startDrag($event,task)" @dragend="dragged=null">
          <RouterLink class="board-title" :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink>
          <div class="task-meta"><span>#{{ task.number }}</span><span v-if="nameFor('projects',task.projectId)">{{ nameFor('projects',task.projectId) }}</span><span v-if="nameFor('lists',task.listId)">{{ nameFor('lists',task.listId) }}</span></div>
          <div class="board-footer"><span v-if="task.dueDate">截止 {{ task.dueDate }}</span><span v-else-if="task.startDate">开始 {{ task.startDate }}</span><span v-else>未排期</span>
            <UiSelect :label="task.title+'的状态'" :model-value="lane.stage" :options="task.status==='done'?options.filter(x=>x.value==='todo'||x.value==='done'):options" :disabled="store.busy || store.editing" @update:model-value="move(task,$event)" /></div>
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
.board-more{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.board-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;align-items:start}.board-tools,.board-tabs,.board-quick,.board-footer,.board-lane header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.board-tabs{display:none}.board-lane{min-width:0}.board-lane header{justify-content:space-between;border-bottom:3px solid #cc535d;padding-bottom:9px;margin-bottom:12px}.board-lane[data-board-stage=doing] header{border-color:#dc853b}.board-lane[data-board-stage=waiting] header{border-color:#4f7acc}.board-lane[data-board-stage=done] header{border-color:#4c9578}.board-lane h2{font-size:1rem;margin:0}.board-quick input{min-width:0;flex:1}.board-card{margin:10px 0 0;padding:12px;border:1px solid #c8d3cc78;border-radius:12px;overflow-wrap:anywhere}.board-title{display:block;font-weight:700;text-decoration:none;color:inherit;margin-bottom:7px}.board-title:hover{text-decoration:underline}.board-footer{justify-content:space-between;font-size:.8rem;margin-top:8px}
@media(max-width:1050px){.board-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:650px){.board-tabs{display:flex;margin-bottom:12px}.board-tabs [aria-pressed=true]{box-shadow:inset 0 -2px #4c9578}.board-grid{display:block}.board-lane:not(.mobile-current){display:none}}
</style>

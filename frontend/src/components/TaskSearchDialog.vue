<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {useRouter} from 'vue-router'
import {useWorkspace} from '../stores/workspace'
import {matchesTaskSearch,normalizeSearch} from '../composables/task-search'
import {scopeTask} from '../composables/task-views'
import {today} from '../composables/dates'
import WorkspaceIcon from './WorkspaceIcon.vue'
import StatusBadge from './StatusBadge.vue'

const store=useWorkspace(),router=useRouter()
const dialog=ref<HTMLDialogElement>(),field=ref<HTMLInputElement>(),results=ref<HTMLElement>()
const text=ref(''),query=computed(()=>normalizeSearch(text.value))
const active=ref(-1)
const matches=computed(()=>{
  if(!query.value||!store.data)return []
  const day=today()
  const lists=new Map(store.data.lists.map(item=>[item.id,item]))
  const projects=new Map(store.data.projects.map(item=>[item.id,item.name]))
  return store.data.tasks.filter(task=>{
    const list=lists.get(task.listId??'')
    return scopeTask(task,'all',day,day,list)&&matchesTaskSearch(task,query.value,projects.get(task.projectId??''),list?.name)
  })
})
const rows=computed(()=>matches.value.slice(0,12))
const selected=computed(()=>rows.value[active.value])
watch(rows,()=>{active.value=-1;if(results.value)results.value.scrollTop=0})
function show(){
  if(dialog.value?.open){field.value?.select();return}
  if(!dialog.value||document.querySelector('dialog[open]'))return
  text.value=''
  dialog.value.showModal()
  field.value?.focus()
}
function resetClosedSearch(){
  // A previous close event can arrive after the user has reopened the dialog.
  if(!dialog.value?.open)text.value=''
}
function go(number?:number){
  if(!query.value||store.busy||store.editing)return
  dialog.value?.close()
  void router.push({name:'tasks',query:{q:number?'#'+number:text.value.trim()}})
}
async function move(event:KeyboardEvent){
  if(event.isComposing)return
  if(event.key==='Escape'){
    event.preventDefault()
    event.stopPropagation()
    dialog.value?.close()
    return
  }
  if(!rows.value.length||!['ArrowUp','ArrowDown'].includes(event.key))return
  event.preventDefault()
  const n=rows.value.length
  active.value=event.key==='ArrowDown'?(active.value+1)%n:(active.value<=0?n-1:active.value-1)
  await nextTick()
  results.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
}
defineExpose({show})
</script>

<template>
  <dialog ref="dialog" class="classic-dialog task-search" aria-labelledby="classic-search-title" @close="resetClosedSearch">
    <header>
      <h2 id="classic-search-title">搜索任务</h2>
      <button class="classic-icon" type="button" aria-label="关闭" @click="dialog?.close()"><WorkspaceIcon name="close"/></button>
    </header>
    <form @submit.prevent="go(selected?.number)">
      <WorkspaceIcon name="search"/>
      <input ref="field" v-model="text" type="search" role="combobox" aria-label="搜索任务" aria-autocomplete="list"
        :aria-expanded="!!rows.length" aria-controls="task-hits" :aria-activedescendant="selected?'hit-'+selected.number:undefined"
        placeholder="任务名称、描述、项目或清单" maxlength="240" autocomplete="off" @keydown="move"/>
    </form>
    <p role="status" class="summary">
      <template v-if="!query">输入关键词，或用 # 加编号精确查找任务。</template>
      <template v-else-if="!matches.length">没有匹配的任务，试试其他关键词。</template>
      <template v-else>找到 {{ matches.length }} 项任务<span v-if="matches.length>rows.length">，显示前 {{ rows.length }} 项</span></template>
    </p>
    <div v-show="rows.length" id="task-hits" ref="results" role="listbox" aria-label="匹配的任务">
      <div v-for="(task,i) in rows" :id="'hit-'+task.number" :key="task.id" role="option" :aria-selected="active===i"
        @mousedown.prevent @click="go(task.number)">
        <span class="task-number">#{{task.number}}</span>
        <span class="result-title" :title="task.title">{{task.title}}</span>
        <StatusBadge :status="task.status"/>
      </div>
    </div>
    <footer v-if="matches.length">
      <span>↑ ↓ 选择　Enter 确认</span>
      <button type="button" @click="go()">查看全部结果 ›</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog.task-search[open]{
  display:flex;flex-direction:column;width:min(620px,calc(100vw - 24px));
  margin:clamp(12px,12dvh,108px) auto auto;max-height:calc(100dvh - clamp(12px,12dvh,108px) - 16px);
}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none}
form{position:relative;margin-top:12px;flex:none}
form svg{position:absolute;left:13px;top:14px;color:var(--muted);pointer-events:none}
form input{height:44px;padding-left:38px;background:var(--bg)}
form input:focus-visible{outline-offset:0;outline:1px solid var(--accent);border-color:var(--accent)}
.summary,footer{color:var(--muted);font-size:12px}
.summary{margin-top:12px}
[role=listbox]{scrollbar-width:thin;scrollbar-color:#595369 transparent;margin-top:8px;overflow:auto;overscroll-behavior:contain;min-height:48px}
[role=option]{display:grid;align-items:center;grid-template-columns:minmax(42px,max-content) minmax(0,1fr) auto;gap:10px;min-height:36px;padding:7px 10px;border-radius:8px;cursor:pointer}
[role=option]:hover{background:var(--surface-raised)}
[role=option][aria-selected=true]{background:#38304e;box-shadow:inset 3px 0 var(--accent)}
.result-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;line-height:1.5}
footer{border-top:1px solid var(--line);padding-top:9px;margin-top:10px}
footer button{color:var(--focus);border:0;background:none;padding:6px;font-size:13px;border-radius:6px}
footer button:hover{background:var(--active)}
@media(max-width:520px),(max-height:540px){
  dialog.task-search[open]{margin-top:12px;max-height:calc(100dvh - 24px)}
  [role=option]{min-height:44px;gap:6px;padding-inline:6px;grid-template-columns:minmax(28px,max-content) minmax(0,1fr) auto}
  footer span{display:none}
  footer button{margin-left:auto}
}
</style>

<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {Task} from '../api/types'
import {api} from '../api/client'
import {tagsOf} from '../composables/task-focus'
import {useWorkspace,statusLabels} from '../stores/workspace'
import {useConfirm} from './use-confirm'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
import UiDate from './UiDate.vue'

const props=defineProps<{available:Task[]}>()
const selected=defineModel<string[]>({required:true})
const emit=defineEmits<{close:[]}>()
const store=useWorkspace()
const confirm=useConfirm()
const action=ref('priority'),value=ref('')
const actions=[
  ['priority','调整优先级'],['status','修改状态'],['projectId','移动到项目'],['listId','移动到清单'],
  ['dueDate','修改截止日期'],['tags','添加标签'],['complete','标记完成']
].map(([value,label])=>({value,label}))
const options=computed(()=>{
  const field=action.value
  if(field==='projectId'||field==='listId'){
    const rows=store.data?.[field==='projectId'?'projects':'lists']||[]
    return [{value:'',label:field==='projectId'?'未分配项目':'收集箱'},...rows.filter(r=>!r.deletedAt&&!r.archivedAt).map(r=>({value:r.id,label:r.name}))]
  }
  const choices=field==='priority'?{high:'高',medium:'中',low:'低',none:'无优先级'}:{todo:statusLabels.todo,doing:statusLabels.doing,waiting:statusLabels.waiting}
  return Object.entries(choices).map(([value,label])=>({value,label}))
})
watch(action,()=>{value.value=['tags','dueDate','complete'].includes(action.value)?'':options.value[0].value},{immediate:true})
const targets=computed(()=>props.available.filter(t=>selected.value.includes(t.id)))
const all=computed(()=>targets.value.length===props.available.length)
async function apply(){
  const field=action.value,v=value.value.trim()
  const items=targets.value.map(t=>{
    const ref={id:t.id,expectedRevision:t.revision}
    if(field==='complete')return {...ref,action:'complete' as const}
    return {...ref,patch:{[field]:field==='tags'?[...new Set([...tagsOf(t),v])].join(', '):v}}
  })
  if(field==='tags'&&(!v||/[,，]/.test(v)||items.some(i=>'patch' in i && (i.patch.tags?.length??0)>100))){
    store.tell('请添加单个标签，合并后的标签不能超过 100 字。',true);return
  }
  const target=['tags','dueDate'].includes(field)?v:field==='complete'?'':options.value.find(o=>o.value===v)?.label
  if(!await confirm('将 '+items.length+' 项任务「'+actions.find(a=>a.value===field)?.label+'」'+(target?' → '+target:'')+'？'))return
  await store.write(()=>api.batchTasks(items),'已处理 '+items.length+' 项任务',()=>emit('close'))
}
</script>
<template>
  <div class="batch" role="group" aria-label="批量操作">
    <label><input type="checkbox" :checked="all" :disabled="!available.length" @change="selected=all?[]:available.map(t=>t.id)">全选当前显示 · 已选 {{ targets.length }}</label>
    <UiSelect compact label="批量操作类型" :options="actions" v-model="action"/>
    <UiDate v-if="action==='dueDate'" label="截止日期" v-model="value" :clearable="false"/>
    <input v-else-if="action==='tags'" v-model="value" placeholder="标签名称" aria-label="添加标签" maxlength="100">
    <UiSelect v-else-if="action!=='complete'" compact label="目标值" :options="options" v-model="value"/>
    <UiButton variant="primary" :disabled="store.busy||store.editing||!targets.length||targets.length>500||(['tags','dueDate'].includes(action)&&!value.trim())" @click="apply">应用</UiButton>
    <UiButton @click="emit('close')">取消</UiButton>
    <small v-if="targets.length>500">每次最多处理 500 项</small>
  </div>
</template>
<style scoped>
.batch{display:flex;gap:8px;flex-wrap:wrap;align-items:center;position:sticky;top:6px;z-index:5;margin-bottom:12px;padding:10px 12px;border-radius:11px;background:var(--panel);border:1px solid var(--accent);box-shadow:0 6px 18px #0002}
.batch label{font-size:13px;color:var(--focus);display:flex;gap:7px;align-items:center;margin-right:auto}
.batch input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent)}
.batch>input,.batch :deep(.ui-popover){width:auto;max-width:min(200px,100%);min-width:0}
.batch :deep(.ui-popover:not(.ui-popover-compact)>span:first-child){display:none}
</style>

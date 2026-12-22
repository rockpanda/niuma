<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import { computed, nextTick, ref } from 'vue'
import { api } from '../api/client'
import type { SavedFilter } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { emptyFilter, filterEntries, filterFormModel, savedFilterId, type FilterFields } from '../workbench/planning/filter-model'
import FilterForm from '../workbench/planning/FilterForm.vue'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
const store=useWorkspace()
const value=defineModel<string>({required:true})
const saved=computed(()=>store.data?.savedFilters??[])
const options=computed(()=>filterEntries(saved.value))
const selected=computed(()=>saved.value.find(rule=>savedFilterId(rule.id)===value.value))
const form=ref<ReturnType<typeof filterFormModel>|null>(null)
const previous=ref<SavedFilter>()
const dialog=ref<HTMLDialogElement>()
const busy=computed(()=>store.editing||store.busy)
function open(edit=false){
  if(busy.value||edit&&!selected.value)return
  previous.value=edit?{...selected.value!}:undefined
  form.value=filterFormModel(previous.value??emptyFilter(),store.data?.lists??[],edit)
  store.editing=true
  void nextTick(()=>dialog.value?.showModal())
}
function close(){
  dialog.value?.close()
  form.value=null
  previous.value=undefined
  store.editing=false
}
async function save(fields:FilterFields){
  if(store.busy)return
  if(!fields.name.trim()){store.tell('请输入筛选器名称。',true);return}
  if(fields.dateMode==='range'&&fields.from&&fields.to&&fields.from>fields.to){store.tell('结束日期应晚于或等于起始日期。',true);return}
  let id=''
  const ok=await store.write(async()=>{id=(await api.saveFilter(fields,previous.value)).filter.id},'已保存筛选器。',close)
  if(ok)value.value=savedFilterId(id)
}
async function remove(){
  if(store.busy||!previous.value)return
  if(!await confirmAction('删除此筛选器？相关任务不会被删除。'))return
  const record=previous.value
  const ok=await store.write(()=>api.deleteFilter(record),'已删除筛选器。',close)
  if(ok)value.value=''
}
</script>
<template>
  <div class="planner-controls filter-manager">
    <UiSelect label="任务范围" compact :model-value="options.some(o=>o.value===value)?value:''" :options="options" :disabled="busy" @update:model-value="value=$event"/>
    <UiButton v-if="selected" :disabled="busy" @click="open(true)">编辑规则</UiButton>
    <UiButton variant="primary" :disabled="busy" @click="open()">＋ 新建筛选器</UiButton>
  </div>
  <dialog ref="dialog" class="classic-dialog legacy-task-dialog" aria-label="筛选器编辑" @cancel.prevent="!store.busy&&close()">
    <h2>{{ previous?'编辑筛选器':'新建筛选器' }}</h2>
    <FilterForm v-if="form" :model="form" managed :busy="store.busy" @save="save" @remove="remove" @cancel="close"/>
  </dialog>
</template>

<script setup lang="ts">
import { useConfirm } from './use-confirm'
import { computed,onMounted,reactive,ref } from 'vue'
import type { CatalogEntry, ProjectInput, ProjectStatus } from '../api/types'
import UiButton from './UiButton.vue'
import UiDate from './UiDate.vue'
import UiField from './UiField.vue'
import UiSelect from './UiSelect.vue'

const props=defineProps<{project?:CatalogEntry;busy?:boolean}>()
const emit=defineEmits<{save:[input:ProjectInput];cancel:[]}>()
const options=[{value:'planned',label:'待启动'},{value:'active',label:'进行中'},{value:'paused',label:'已暂停'},{value:'completed',label:'已完成'}]
const state=reactive({name:props.project?.name??'',owner:props.project?.owner??'',status:options.find(x=>x.value===props.project?.status)?.value??(props.project?'active':'planned'),
  startDate:props.project?.startDate??'',dueDate:props.project?.dueDate??'',aliases:props.project?.aliases?.join('、')??'',summary:props.project?.summary??''})
const dialog=ref<HTMLDialogElement>(),input=ref<HTMLInputElement>()
const initial=JSON.stringify(state)
const dirty=computed(()=>JSON.stringify(state)!==initial)
const confirm=useConfirm()
const touched=ref(false)
const error=computed(()=>{
  if(touched.value&&!state.name.trim())return '请输入项目名称'
  return state.startDate&&state.dueDate&&state.startDate>state.dueDate?'计划完成日期不能早于开始日期':''
})
onMounted(()=>{dialog.value?.showModal(); input.value?.focus()})
async function cancel(){
  if(!props.busy&&(!dirty.value||await confirm('项目有未保存的修改，确认放弃这些修改？')))emit('cancel')
}
function save(){
  if(props.busy)return
  const {name,owner,status,startDate,dueDate,aliases,summary}=state
  touched.value=true
  if(error.value){if(!name.trim())input.value?.focus();return}
  emit('save',{name:name.trim(),owner:owner.trim(),status:status as ProjectStatus,startDate,dueDate,
    aliases:aliases.split(/[,，、;；\n]/).map(x=>x.trim()).filter(Boolean),summary:summary.trim()})
}
</script>

<template>
  <dialog ref="dialog" class="project-editor" aria-labelledby="project-editor-heading" @cancel.prevent="cancel">
    <div class="section-heading"><h2 id="project-editor-heading">{{ project?'编辑项目':'新建项目' }}<small v-if="dirty" class="dirty-mark">未保存</small></h2><UiButton :disabled="busy" aria-label="取消" @click="cancel">×</UiButton></div>
    <form @submit.prevent="save">
      <div class="project-editor-fields">
        <UiField label="项目名称" class="span-all"><input ref="input" autofocus @blur="touched=true" :aria-invalid="touched && !state.name.trim()" v-model="state.name" required maxlength="60" :disabled="busy"></UiField>
        <UiField label="负责人"><input v-model="state.owner" maxlength="60" :disabled="busy"></UiField>
        <UiSelect v-model="state.status" label="项目状态" :options="options" :disabled="busy" />
        <UiDate label="计划开始" v-model="state.startDate" min="1900-01-01" max="9999-12-31" :disabled="busy"/>
        <UiDate label="计划完成" v-model="state.dueDate" min="1900-01-01" max="9999-12-31" :disabled="busy"/>
        <UiField label="项目简称" class="span-all"><input v-model="state.aliases" maxlength="180" placeholder="可选，多个简称用逗号分隔" :disabled="busy"></UiField>
        <UiField label="项目目标与说明" class="span-all"><textarea v-model="state.summary" maxlength="1500" :disabled="busy" rows="3"></textarea></UiField>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else-if="$slots.error" class="project-editor-error" role="alert"><slot name="error" /></p>
      <div class="project-editor-actions"><UiButton variant="primary" type="submit" :loading="busy" :disabled="!!error">保存项目</UiButton></div>
    </form>
  </dialog>
</template>

<style scoped>
.project-editor{box-sizing:border-box;width:min(590px,calc(100% - 24px));max-height:calc(100dvh - 24px);overflow:auto;background:var(--surface);color:inherit;border:1px solid var(--line);border-radius:14px;padding:16px}
.project-editor::backdrop{background:#0b0918b3}.project-editor-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
.span-all{grid-column:1/-1}.project-editor-actions{display:flex;justify-content:flex-end;margin-top:14px}.project-editor-error,.project-editor [role=alert]{color:#ffa5a9}
@media(max-width:440px){.project-editor-fields{grid-template-columns:1fr}}
</style>

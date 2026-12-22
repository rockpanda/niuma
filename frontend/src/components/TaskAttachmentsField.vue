<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TaskAttachment } from '../api/types'
import { attachmentDownloadPath, validateAttachmentUploads, type AttachmentDraft } from '../api/attachment-commands'
import UiButton from './UiButton.vue'
const props=defineProps<{files:TaskAttachment[];enabled:boolean;readOnly?:boolean;disabled?:boolean}>()
const draft=defineModel<AttachmentDraft>({required:true})
const error=ref('')
const editable=computed(()=>props.enabled&&!props.readOnly&&!props.disabled)
const retained=computed(()=>props.files.filter(file=>draft.value.keep.includes(file.id)))
const count=computed(()=>retained.value.length+draft.value.files.length)
function choose(event:Event){
  const input=event.target as HTMLInputElement
  const selected=Array.from(input.files??[]).map(file=>({name:file.name,type:file.type,size:file.size,blob:file}))
  input.value=''
  if(!editable.value||!selected.length)return
  try{
    const next=[...draft.value.files,...selected]
    validateAttachmentUploads(next)
    draft.value={...draft.value,files:next}
    error.value=''
  }catch(cause){error.value=cause instanceof Error?cause.message:'无法选择附件。'}
}
function removeExisting(id:string){
  if(editable.value){draft.value={...draft.value,keep:draft.value.keep.filter(value=>value!==id)};error.value=''}
}
function removeNew(index:number){
  if(editable.value){draft.value={...draft.value,files:draft.value.files.filter((_,i)=>i!==index)};error.value=''}
}
function size(bytes:number){return bytes>=1024*1024?(bytes/1024/1024).toFixed(1)+' MB':bytes>=1024?(bytes/1024).toFixed(1)+' KB':bytes+' B'}
</script>
<template>
  <section v-if="enabled||files.length" class="task-files" aria-label="附件">
    <div class="section-heading"><h3>附件 <small>{{ count }}</small></h3>
      <label v-if="enabled&&!readOnly" class="file-select" :class="{disabled}" aria-label="选择附件">选择附件<input type="file" multiple :disabled="disabled" @change="choose"></label>
    </div>
    <p v-if="!count" class="muted">暂无附件</p>
    <div v-for="file in retained" :key="file.id" class="file-row">
      <a v-if="enabled" :href="attachmentDownloadPath(file.id)" download :title="file.name">{{ file.name }}</a><span v-else :title="file.name">{{ file.name }}</span>
      <small class="muted">{{ size(file.size) }}</small>
      <UiButton v-if="enabled&&!readOnly" :disabled="disabled" :aria-label="'移除 '+file.name" @click="removeExisting(file.id)">移除</UiButton>
    </div>
    <div v-for="(file,index) in draft.files" :key="'new-'+index" class="file-row">
      <span :title="file.name">{{ file.name }}</span><small class="muted">{{ size(file.size) }} · 待保存</small>
      <UiButton :disabled="disabled" :aria-label="'移除 '+file.name" @click="removeNew(index)">移除</UiButton>
    </div>
    <small v-if="editable" class="muted">单个文件不超过 50 MB。保存任务后生效。</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
<style scoped>
.task-files{display:grid;gap:8px;border-top:1px solid var(--line);padding-top:12px;min-width:0}
.file-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:7px;align-items:center;padding:6px 0;min-width:0}
.file-row>a,.file-row>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.file-row small{font-size:11px;white-space:nowrap}
.file-select{position:relative;display:inline-flex;align-items:center;cursor:pointer;padding:7px 12px;border:1px solid var(--line);border-radius:8px;white-space:nowrap}
.file-select input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.file-select:focus-within{outline:2px solid var(--accent);outline-offset:2px}
.file-select.disabled{opacity:.5}
</style>

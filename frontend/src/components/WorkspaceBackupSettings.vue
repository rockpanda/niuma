<script setup lang="ts">
import {ref,computed,onUnmounted} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {useWorkspace} from '../stores/workspace'
import WorkspaceIcon from './WorkspaceIcon.vue'
import UiButton from './UiButton.vue'
const emit=defineEmits<{dirty:[boolean]}>()
const store=useWorkspace()
const limit=computed(()=>store.data?.backup?.maxBytes??0)
const maxMB=computed(()=>limit.value/1024/1024)
type Check={previewId:string;kind:'workspace'|'legacy';counts:Record<string,number>;warnings:string[]}
const labels:Record<string,string>={tasks:'任务',projects:'项目',lists:'清单',reports:'报告',reviews:'复盘',attachments:'附件',ideas:'灵感',task_templates:'任务模板'}
const file=ref<HTMLInputElement>(),filename=ref(''),check=ref<Check>(),busy=ref(false),error=ref(''),notice=ref('')
let payload:object|undefined,alive=true
function clear(){payload=undefined;check.value=undefined;filename.value='';if(file.value)file.value.value='';emit('dirty',false)}
onUnmounted(()=>{alive=false;payload=undefined})
function fail(cause:unknown){error.value=cause instanceof Error?cause.message:'备份操作失败。'}
async function exportBackup(){
  if(!limit.value||busy.value||store.busy)return
  busy.value=true;emit('dirty',true);error.value='';notice.value=''
  try{
    const backup=await requestWorkspaceJson<object>('/api/workspace-backup')
    if(!alive)return
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'}))
    const link=document.createElement('a');link.href=url;link.download='牛马罗盘工作区备份-'+new Date().toISOString().slice(0,10)+'.json';link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
    notice.value='已请求保存备份文件，请检查下载目录。'
  }catch(cause){if(alive)fail(cause)}finally{if(alive){busy.value=false;emit('dirty',!!check.value)}}
}
async function inspect(event:Event){
  const selected=(event.target as HTMLInputElement).files?.[0]
  clear();error.value='';notice.value=''
  if(!selected||busy.value||!limit.value)return
  busy.value=true;emit('dirty',true)
  try{
    if(selected.size>limit.value)throw Error('备份超过 '+maxMB.value+' MB，请保留原文件。')
    const text=await selected.text()
    let loaded:unknown
    try{loaded=JSON.parse(text)}catch{throw Error('无法读取 JSON，请选择完整的牛马罗盘备份文件。')}
    if(!loaded||typeof loaded!=='object'||Array.isArray(loaded))throw Error('请选择牛马罗盘导出的 JSON 备份文件。')
    const result=await requestWorkspaceJson<Check>('/api/legacy-import/check',{backup:loaded})
    if(!alive)return
    payload=loaded;check.value=result;filename.value=selected.name
  }catch(cause){if(alive){fail(cause);clear()}}finally{if(alive){busy.value=false;emit('dirty',!!check.value)}}
}
async function restore(){
  if(!check.value||!payload||busy.value||store.busy)return
  busy.value=true;error.value='';notice.value=''
  try{
    const result=await requestWorkspaceJson<{counts:Record<string,number>}>('/api/legacy-import/apply',{backup:payload,previewId:check.value.previewId})
    if(!alive)return
    clear();notice.value='已恢复 '+(result.counts.tasks??0)+' 条任务及其关联数据。'
    await store.refresh(true,true)
  }catch(cause){if(alive){fail(cause);clear()}}
  finally{if(alive){busy.value=false;emit('dirty',false)}}
}
</script>
<template>
  <section class="backup-settings">
    <h2>数据与备份</h2>
    <p v-if="!limit" class="muted">当前为独立测试环境，未启用正式备份恢复。</p>
    <template v-else>
      <section class="backup-block"><h3>导出备份</h3>
      <p class="muted">导出任务、项目、清单、报告、复盘和附件等工作区数据。模型密钥与渠道绑定不包含在备份中。请妥善保存备份文件。</p>
      <div class="form-footer"><UiButton :disabled="busy||store.busy||!!check" @click="exportBackup">导出工作区备份</UiButton></div>
      </section>
      <section class="backup-block"><h3>恢复备份</h3>
      <p class="muted">仅支持向空工作区恢复新版或旧版 JSON 备份，不覆盖现有数据。历史通知不会补发。</p>
      <input ref="file" hidden type="file" accept=".json,application/json" :disabled="busy||store.busy||!!check" @change="inspect">
      <div v-if="!check" class="backup-picker">
        <UiButton aria-describedby="backup-format" :disabled="busy||store.busy" @click="file?.click()">
          <WorkspaceIcon name="folder"/>选择备份文件
        </UiButton>
        <span id="backup-format" class="muted">JSON · 最大 {{ maxMB }} MB</span>
      </div>
      </section>
      <div v-if="check" class="backup-preview">
        <h3>{{ check.kind==='workspace'?'新版工作区备份':'旧版 JSON 备份' }}</h3><p class="muted">{{ filename }}</p>
        <dl><template v-for="(label,key) in labels" :key="key"><dt>{{ label }}</dt><dd>{{ check.counts[key]??0 }}</dd></template></dl>
        <p v-if="check.warnings.length" role="alert">备份包含需要核对的旧数据（{{ check.warnings.join('、') }}）。原文件不会修改，请保留。</p>
        <p class="muted">确认后写入空工作区。预览五分钟内有效，过期需重新选择文件。</p>
        <div class="form-footer"><UiButton :disabled="busy||store.busy" @click="clear">取消</UiButton><UiButton variant="primary" :disabled="busy||store.busy" @click="restore">确认恢复</UiButton></div>
      </div>
    </template>
    <p v-if="busy" role="status">正在处理备份…</p>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
  </section>
</template>
<style scoped>
.backup-settings{display:grid;gap:12px;min-width:0}.backup-preview{border:1px solid var(--line);border-radius:10px;padding:12px;overflow-wrap:anywhere}.backup-preview dl{display:grid;grid-template-columns:1fr auto;gap:8px;margin:10px 0}.backup-preview dd{margin:0;text-align:right}.backup-settings input[hidden]{display:none}
.backup-block{display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
.backup-block .form-footer{justify-content:start;margin:0}
.backup-picker{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;font-size:12px}
.backup-block .backup-picker .ui-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--surface));border-color:color-mix(in srgb,var(--accent) 32%,var(--line))}
.backup-picker .ui-button:hover:enabled{background:color-mix(in srgb,var(--accent) 18%,var(--surface))}
.backup-picker svg{width:16px;height:16px}
@container settings (min-width:540px){.backup-preview dl{grid-template-columns:1fr auto 1fr auto;column-gap:24px}}
</style>

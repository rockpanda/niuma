<script setup lang="ts">
import {useConfirm} from './use-confirm'
import type {AutomationChoice} from '../api/model-commands'
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {draftFromStatus,modelChoices,modelFeatures,modelSettingsApi,modelSettingsWrite,type ModelDraft,type ModelSettings} from '../api/model-commands'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiSelect from './UiSelect.vue'
const emit=defineEmits<{dirty:[boolean]}>()
const store=useWorkspace()
defineProps<{view:'ai'|'routes'|'automation'}>()
const saved=ref<ModelSettings|null>(null),draft=ref<ModelDraft|null>(null)
const selected=ref(''),testSelection=ref(''),loading=ref(false),feedback=ref(''),failed=ref(false)
const choices=computed(()=>modelChoices(draft.value?.providers??[]))
const provider=computed(()=>draft.value?.providers.find(p=>p.id===selected.value))
const dirty=computed(()=>!!saved.value&&JSON.stringify(draft.value)!==JSON.stringify(draftFromStatus(saved.value)))
const disabled=computed(()=>store.busy||!!saved.value?.readError)
const orphaned=computed(()=>{try{if(draft.value)modelSettingsWrite(draft.value);return false}catch{return true}})
const protocols=[{value:'openai',label:'OpenAI 兼容'},{value:'anthropic',label:'Anthropic 兼容'}] as const
function options(value:string,empty:string){
  return [{value:'',label:empty},...choices.value,...(value&&!choices.value.some(o=>o.value===value)?[{value,label:'原模型已移除，请重新选择',disabled:true}]:[])]
}
watch(dirty,v=>emit('dirty',v),{flush:'sync'})
let alive=true
onUnmounted(()=>{alive=false;emit('dirty',false)})
function setStatus(status:ModelSettings){
  saved.value=status;draft.value=draftFromStatus(status)
  if(!draft.value.providers.some(p=>p.id===selected.value))selected.value=draft.value.providers[0]?.id??''
  testSelection.value=choices.value.some(o=>o.value===testSelection.value)?testSelection.value:draft.value.defaultRoute||choices.value[0]?.value||''
}
const confirmAction=useConfirm()
const scopes={im:'将微信、钉钉新收到且规则无法确定的候选消息原文发送给模型。只有高置信且有原文依据的事项才会自动建任务。',project:'将新建未归类任务的标题、描述及项目名称、别名、说明发送给模型。仅在证据唯一时归类，可在提醒与运行撤回。'}
async function toggle(choice:AutomationChoice){
  if(dirty.value||disabled.value)return
  const prompt=choice.enabled?'停止'+modelFeatures[choice.kind]+'的后台模型调用？':scopes[choice.kind]+'目标为 '+choice.label+'（'+choice.host+'）。确认持续授权？'
  if(!await confirmAction(prompt)||!alive)return
  const ok=await store.write(async()=>{
    const next=await modelSettingsApi.authorize(choice)
    if(alive)setStatus(next)
  },'后台授权已更新。')
  feedback.value=store.notice;failed.value=!ok
}
async function load(){
  if(loading.value||store.busy)return
  loading.value=true;feedback.value='';failed.value=false
  try{const result=await modelSettingsApi.read();if(alive)setStatus(result)}
  catch(cause){if(alive){feedback.value=cause instanceof Error?cause.message:'无法读取模型配置。';failed.value=true}}
  finally{loading.value=false}
}
function add(){
  if(!draft.value||disabled.value||draft.value.providers.length>=12)return
  const id=crypto.randomUUID()
  draft.value.providers.push({id,name:'',format:'openai',baseUrl:'',apiKey:'',hasKey:false,noKey:false,modelsText:''})
  selected.value=id
}
function remove(){
  if(!draft.value||!provider.value||disabled.value)return
  draft.value.providers=draft.value.providers.filter(p=>p.id!==selected.value)
  selected.value=draft.value.providers[0]?.id??''
}
function cancel(){if(saved.value)setStatus(saved.value);feedback.value='';failed.value=false}
async function save(){
  if(!draft.value||disabled.value||!dirty.value||orphaned.value)return
  const current=draft.value
  let next:ModelSettings|undefined
  feedback.value='';failed.value=false
  const ok=await store.write(async()=>{next=await modelSettingsApi.save(current)},'模型设置已保存。',()=>{if(next&&alive)setStatus(next)})
  if(alive){feedback.value=ok?'模型设置已保存，未发送模型请求。':store.notice;failed.value=!ok}
}
async function testModel(){
  if(disabled.value||dirty.value||!testSelection.value)return
  const [providerId,model]=JSON.parse(testSelection.value)
  feedback.value='';failed.value=false
  const ok=await store.write(()=>modelSettingsApi.test({providerId,model}),'模型连接测试通过。')
  if(alive){feedback.value=ok?'模型连接测试通过。':store.notice;failed.value=!ok}
}
onMounted(load)
</script>
<template>
  <div class="model-settings">
    <h2>{{ view==='ai'?'AI 模型接口':view==='routes'?'功能分配':'测试与授权' }}</h2>
    <p v-if="loading" role="status">正在读取模型配置…</p>
    <template v-if="draft&&saved">
      <p v-if="saved.readError" role="alert">现有配置无法读取，请先从本机备份恢复；不允许覆盖。</p>
      <p v-else-if="view!=='automation'" class="muted">保存不会请求模型或开启发送。重新保存会撤销已有后台 AI 授权。</p>
      <section v-if="view==='ai'" class="model-card provider">
        <div class="model-heading"><h3>服务商</h3><UiButton :disabled="disabled||draft.providers.length>=12" @click="add">新增接口</UiButton></div>
        <template v-if="provider">
          <UiSelect label="当前接口" v-model="selected" :options="draft.providers.map((p,i)=>({value:p.id,label:p.name||'新接口 '+(i+1)}))" :disabled="disabled"/>
          <label class="ui-field"><span>接口名称</span><input v-model="provider.name" maxlength="60" :disabled="disabled" placeholder="例如：硅基流动"/></label>
          <UiSelect label="接口协议" v-model="provider.format" :options="[...protocols]" :disabled="disabled"/>
          <label class="ui-field"><span>API 地址</span><input v-model="provider.baseUrl" maxlength="2048" :disabled="disabled" placeholder="https://example.com/v1" autocomplete="off"/></label>
          <label class="key-toggle"><input v-model="provider.noKey" type="checkbox" :disabled="disabled"> 本机模型无需 API Key</label>
          <label v-if="!provider.noKey" class="ui-field"><span>API Key</span><input v-model="provider.apiKey" type="password" maxlength="4096" :placeholder="provider.hasKey?'留空保留原密钥（地址及协议不变）':'填写 API Key'" :disabled="disabled" autocomplete="new-password"/></label>
          <label class="ui-field"><span>模型名称（每行一个）</span><textarea v-model="provider.modelsText" rows="3" :disabled="disabled" placeholder="model-name"/></label>
          <div class="form-footer"><UiButton :disabled="disabled" @click="remove">移除此接口</UiButton></div>
        </template>
        <p v-else class="muted">尚未配置模型接口。</p>
      </section>
      <section v-if="view==='routes'" class="model-card model-routes">
        <h3>功能模型分配</h3><p class="muted">{{ choices.length?'未单独指定的功能将使用默认模型。':'请先在「模型接口」填写模型名称。' }}</p>
        <UiSelect label="默认模型" v-model="draft.defaultRoute" :options="options(draft.defaultRoute,'不配置默认模型')" :disabled="disabled"/>
        <UiSelect v-for="(label,feature) in modelFeatures" :key="feature" :label="label" v-model="draft.routes[feature]" :options="options(draft.routes[feature],'使用默认模型')" :disabled="disabled"/>
        <p v-if="orphaned" role="alert">存在已移除的模型，请重新分配后保存。</p>
      </section>
      <Teleport v-if="dirty" to="#settings-actions" defer><UiButton :disabled="store.busy" @click="cancel">取消修改</UiButton><UiButton variant="primary" :disabled="!dirty||disabled||orphaned" @click="save">保存模型设置</UiButton></Teleport>
      <p v-if="orphaned&&view!=='routes'" role="alert">模型已移除，请在「功能分配」中重新选择。</p>
      <template v-if="view==='automation'">
        <p v-if="dirty" class="muted">请先保存或取消修改，再测试连接和管理授权。</p>
        <p v-else-if="!choices.length" class="muted">请先添加模型接口并保存。</p>
      <section v-if="saved.automation?.length && choices.length" class="model-card">
        <h3>后台 AI 授权</h3>
        <p class="muted">默认关闭。授权在重启后继续有效，重新保存模型设置会撤销这两项授权。</p>
        <div v-for="item in saved.automation" :key="item.kind">
          <div class="model-heading"><strong>{{modelFeatures[item.kind]}}</strong>
            <UiButton :disabled="disabled||dirty||(!item.enabled&&!item.target)" @click="toggle(item)">{{item.enabled?'停止自动处理':'授权自动处理'}}</UiButton>
          </div>
          <p>{{item.label??'未配置模型'}} {{item.host}}</p><small class="muted">{{scopes[item.kind]}}</small>
        </div>
      </section>
      <section v-if="choices.length&&!dirty&&!saved.readError" class="model-card">
        <h3>连接测试</h3>
        <UiSelect label="已保存模型" v-model="testSelection" :options="choices" :disabled="disabled"/>
        <p class="muted">手动测试仅向所选接口发送固定短句，不发送任务、会议或报告内容。</p>
        <div class="form-footer"><UiButton :disabled="disabled||!testSelection" @click="testModel">测试连接</UiButton></div>
      </section>
      </template>
    </template>
    <UiButton v-else-if="!loading" @click="load">重新读取</UiButton>
    <p v-if="feedback" :role="failed?'alert':'status'" class="muted">{{ feedback }}</p>
  </div>
</template>
<style scoped>
.model-settings,.model-card{display:grid;gap:12px;min-width:0}
.model-card{border:1px solid var(--line);border-radius:8px;padding:12px}
.model-heading,.key-toggle{display:flex;align-items:center;gap:8px}
.model-heading{justify-content:space-between}
.key-toggle input{width:16px;height:16px;accent-color:var(--accent)}
@container settings (min-width:560px){
  .model-routes{gap:14px 18px}
  .model-routes > :is(h3,p){grid-column:1/-1}
}
.model-settings{grid-template-columns:minmax(0,1fr)}

.model-card{overflow-wrap:anywhere;grid-template-columns:minmax(0,1fr)}
.model-heading{flex-wrap:wrap}
.model-card>.form-footer{margin:0}
.provider>.form-footer button{color:var(--red);background:none;border-color:transparent}
@container settings (min-width:560px){
  .model-card:is(.provider,.model-routes){grid-template-columns:repeat(2,minmax(0,1fr))}
  .provider>:is(.model-heading,.key-toggle,.form-footer,p,label:has(textarea),label:has(input[type=password])){grid-column:1/-1}
}
</style>

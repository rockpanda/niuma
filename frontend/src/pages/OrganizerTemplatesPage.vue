<script setup lang="ts">
import UiSelect from '../components/UiSelect.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { organizerApi, type TaskTemplate } from '../api/organizer'
import { useWorkspace } from '../stores/workspace'
const store=useWorkspace()
const taskNumber=ref<number|null>(null)
const all=ref<TaskTemplate[]>([]), error=ref(''), saved=ref(''), busy=ref(false), loading=ref(true)
const empty=()=>({id:'',name:'',title:'',listId:'',projectId:'',priority:'none',dueAfter:'',tags:'',notes:'',steps:'',revision:0})
const form=ref<ReturnType<typeof empty>|null>(null)
const draft=ref<{row:TaskTemplate;title:string;requestKey:string}|null>(null)
const remove=ref('')
const hasDraft=computed(()=>Boolean(form.value||draft.value))
watch(hasDraft,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{store.editing=false})

const priorityLabels:Record<string,string>={low:'低优先级',medium:'中优先级',high:'高优先级'}
function templateMeta(t:TaskTemplate){
  const list=store.data?.lists.find(r=>r.id===t.listId&&!r.archivedAt&&!r.deletedAt)?.name
  const project=store.data?.projects.find(r=>r.id===t.projectId&&!r.archivedAt&&!r.deletedAt)?.name
  const due=t.dueAfter===null?'':t.dueAfter===0?'当天截止':'套用后 '+t.dueAfter+' 天截止'
  return [list,project,priorityLabels[t.priority],due].filter(Boolean).join(' · ')
}
const groups=computed(()=>[{name:'我的模板',rows:all.value.filter(t=>t.revision>0)},{name:'内置模板',rows:all.value.filter(t=>t.revision===0)}])
async function load(){all.value=(await organizerApi.list()).templates;loading.value=false}
onMounted(async()=>{try{await load()}catch(e){error.value=String(e instanceof Error?e.message:e);loading.value=false}})
async function run(fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=true; error.value='';saved.value=''
  try{await fn()}catch(e){error.value=e instanceof Error?e.message:'操作未完成'}finally{busy.value=false}
}
function edit(t?:TaskTemplate){
  draft.value=null;remove.value=''
  form.value=t?{...t,listId:t.listId??'',projectId:t.projectId??'',dueAfter:t.dueAfter===null?'':String(t.dueAfter),steps:t.steps.join('\n')}:empty()
}
function save(){
  const f=form.value;if(!f)return
  void run(async()=>{
    await organizerApi.save('templates',{...(f.id?{id:f.id,expectedRevision:f.revision}:{}),name:f.name,title:f.title,
      listId:f.listId||null,projectId:f.projectId||null,priority:f.priority,notes:f.notes,tags:f.tags,
      dueAfter:f.dueAfter===''?null:Number(f.dueAfter),steps:f.steps.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)})
    form.value=null;await load();saved.value='模板已保存'
  })
}
function start(t:TaskTemplate){form.value=null;draft.value={row:t,title:t.title||t.name,requestKey:crypto.randomUUID()}}
function create(){
  const d=draft.value;if(!d)return
  void run(async()=>{const {task}=await organizerApi.task('templates',d.row,d.title,d.requestKey);draft.value=null;taskNumber.value=task.number;saved.value='已创建任务 #'+task.number;await store.refresh(true,true)})
}
</script>
<template>
  <section class="page collection-page">
    <PageHeading title="任务模板" summary="把重复工作的项目、清单和子任务一次设好。" glyph="layers" tone="planning"><button class="ui-button ui-button--primary" :disabled="busy || hasDraft" @click="edit()">新建模板</button></PageHeading>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="saved" role="status">{{ saved }} <RouterLink v-if="saved.includes('#')" :to="{path:'/tasks',query:{q:'#'+taskNumber}}">查看任务</RouterLink></p><p v-if="loading">正在加载模板…</p>
    <form v-if="form" class="editor-panel template-editor" @submit.prevent="save">
      <h2>{{ form.id?'编辑模板':'新建模板' }}</h2>
      <div class="form-grid">
        <label class="ui-field">模板名称<input v-model="form.name" required maxlength="60"></label>
        <label class="ui-field">默认任务名称<input v-model="form.title" maxlength="120" placeholder="留空时使用模板名称"></label>
        <UiSelect label="默认清单" v-model="form.listId" :options="[{value:'',label:'收集箱'},...(store.data?.lists??[]).filter(row=>!row.archivedAt&&!row.deletedAt).map(row=>({value:row.id,label:row.name}))]" :disabled="busy"/>
        <UiSelect label="默认项目" v-model="form.projectId" :options="[{value:'',label:'未分配'},...(store.data?.projects??[]).map(row=>({value:row.id,label:row.name}))]" :disabled="busy"/>
        <UiSelect label="优先级" v-model="form.priority" :options="[{value:'none',label:'普通'},{value:'low',label:'低'},{value:'medium',label:'中'},{value:'high',label:'高'}]" :disabled="busy"/>
        <label class="ui-field">套用后几天截止<input :value="form.dueAfter" @input="form.dueAfter=($event.target as HTMLInputElement).value" type="number" min="0" max="365" step="1" placeholder="0 表示当天，可留空"></label>
        <label class="ui-field">标签<input v-model="form.tags" maxlength="100"></label>
      </div>
      <div class="form-grid template-notes">
        <label class="ui-field">备注<textarea v-model="form.notes" maxlength="3000" rows="4" /></label>
        <label class="ui-field">子任务<textarea v-model="form.steps" maxlength="3630" rows="4" placeholder="每行一项，最多 30 项" /></label>
      </div>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" :disabled="busy" @click="form=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">保存模板</button></div>
    </form>
    <form v-if="draft" class="editor-panel" @submit.prevent="create">
      <h2>套用「{{ draft.row.name }}」</h2><label class="ui-field">任务名称<input v-model="draft.title" required maxlength="240"></label>
      <p v-if="draft.row.dueAfter!==null">{{ draft.row.dueAfter===0?'当天截止':'套用后 '+draft.row.dueAfter+' 天截止' }}</p>
      <ul v-if="draft.row.steps.length"><li v-for="(step,index) in draft.row.steps" :key="index">{{ step }}</li></ul>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" :disabled="busy" @click="draft=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">创建任务</button></div>
    </form>
    <div class="template-group" v-for="group in groups" :key="group.name"><h2>{{ group.name }} <small v-if="group.rows.length">{{ group.rows.length }}</small></h2>
      <p v-if="!group.rows.length && !loading">暂无模板</p>
      <div class="collection-grid template-grid">
        <article v-for="t in group.rows" :key="t.id" class="editor-panel">
          <h3>{{ t.name }}</h3><p v-if="templateMeta(t)" class="muted">{{ templateMeta(t) }}</p>
          <ul v-if="t.steps.length" class="template-preview"><li v-for="(step,index) in t.steps.slice(0,4)" :key="index">{{ step }}</li></ul>
          <p v-if="t.steps.length>4" class="muted">还有 {{ t.steps.length-4 }} 个子任务</p>
          <div class="record-actions">
          <button class="ui-button ui-button--secondary" :disabled="busy || hasDraft" @click="start(t)">套用模板</button>
          <template v-if="t.revision"><button class="ui-button ui-button--secondary" :disabled="busy || hasDraft" @click="edit(t)">编辑模板</button>
            <button class="ui-button ui-button--secondary" v-if="remove!==t.id" :disabled="busy" @click="remove=t.id">删除模板</button>
            <span v-else><button class="ui-button ui-button--secondary" :disabled="busy" @click="run(async()=>{await organizerApi.remove('templates',t);remove='';if(form?.id===t.id)form=null;await load();saved='模板已删除'})">确认删除</button><button class="ui-button ui-button--secondary" @click="remove=''">取消</button></span>
          </template>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
<style scoped>
.template-editor{container-type:inline-size}
.template-editor .form-footer{margin:0;padding-top:14px;border-top:1px solid var(--line)}
@container (min-width:680px){
  .template-editor > .form-grid:first-of-type{grid-template-columns:repeat(6,minmax(0,1fr))}
  .template-editor > .form-grid:first-of-type > :deep(.ui-field){grid-column:span 3}
  .template-editor > .form-grid:first-of-type > :deep(.ui-field:nth-child(n+5)){grid-column:span 2}
  .template-notes{grid-template-columns:repeat(2,minmax(0,1fr))}
}
.template-group > h2{margin-bottom:12px}
.template-group h2 small{font-size:12px;color:var(--muted);margin-inline-start:5px}
.template-group:has(>p){display:flex;align-items:center;gap:12px}
.template-group:has(>p) :is(h2,p){margin:0}
.template-preview{font-size:13px;line-height:1.55;color:#d6d3e1}
.template-group > p{color:var(--muted);font-size:13px}
.template-preview{margin:0;padding-inline-start:1.35em;overflow-wrap:anywhere}
.template-preview li+li{margin-top:3px}
</style>

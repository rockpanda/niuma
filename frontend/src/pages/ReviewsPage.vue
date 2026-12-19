<script setup lang="ts">
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { Page,Review } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { today } from '../composables/dates'
import { queryString } from '../composables/useIntakePage'
import UiButton from '../components/UiButton.vue'
import UiSelect from '../components/UiSelect.vue'
import UiDate from '../components/UiDate.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
const store=useWorkspace(),route=useRoute(),router=useRouter()
const kind=ref(queryString(route.query.kind)),project=ref(queryString(route.query.projectId)),from=ref(queryString(route.query.from)),to=ref(queryString(route.query.to))
const result=ref<Page<Review>|null>(null),error=ref(''),creating=ref(false)
const reviewKind=ref<'daily'|'project'>('daily'),reviewProject=ref(''),reviewDate=ref(today()),summary=ref(''),risks=ref(''),nextSteps=ref('')
const projectOptions=computed(()=>[{value:'',label:'全部项目'},...(store.data?.projects??[]).map(p=>({value:p.id,label:p.name}))])
const reviewTypes=[{value:'',label:'全部复盘'},{value:'daily',label:'每日复盘'},{value:'project',label:'项目复盘'}]
let seq=0
async function load(){
  const ticket=++seq
  const query:Record<string,string>={}
  for(const field of ['kind','projectId','from','to','page']){const value=queryString(route.query[field]);if(value)query[field]=value}
  try{const next=await api.reviews(query);if(ticket===seq){result.value=next;error.value=''}}
  catch(cause){if(ticket===seq)error.value=cause instanceof Error?cause.message:'复盘读取失败'}
}
watch(()=>route.query,q=>{kind.value=queryString(q.kind);project.value=queryString(q.projectId);from.value=queryString(q.from);to.value=queryString(q.to)})
watch([()=>route.fullPath,()=>store.generation],()=>{if(!creating.value)void load()},{immediate:true})
onBeforeUnmount(()=>{seq++})
function filter(){void router.replace({query:{kind:kind.value||undefined,projectId:project.value||undefined,from:from.value||undefined,to:to.value||undefined}})}
function start(){
  if(store.editing||store.busy)return
  reviewKind.value=project.value||kind.value==='project'?'project':'daily'
  reviewProject.value=project.value;reviewDate.value=today();summary.value='';risks.value='';nextSteps.value=''
  creating.value=true;store.editing=true
}
function close(){creating.value=false;store.editing=false}
async function save(){
  const saved=await store.write(()=>api.createReview({kind:reviewKind.value,projectId:reviewKind.value==='project'?reviewProject.value:null,occurredOn:reviewDate.value,body:{summary:summary.value,risks:risks.value,nextSteps:nextSteps.value}}),'复盘已保存。',close)
  if(saved){kind.value=reviewKind.value;project.value=reviewKind.value==='project'?reviewProject.value:'';from.value='';to.value='';filter();void load()}
}
const bodyText=(body:unknown)=>{
  if(typeof body==='string')return body
  if(!body||typeof body!=='object')return ''
  const labels:Record<string,string>={summary:'阶段成果',risks:'风险与问题',nextSteps:'后续计划'}
  return Object.entries(body).filter(([,value])=>value!==''&&value!=null).map(([key,value])=>(labels[key]??key)+'：'+(typeof value==='string'?value:JSON.stringify(value))).join('\n')
}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>复盘记录</h1><p class="muted">每日复盘与项目阶段总结</p></div><UiButton variant="primary" :disabled="store.editing||store.busy" @click="start">＋ 新建复盘</UiButton></div>
    <section class="content-panel review-filters">
      <UiSelect label="复盘类型" v-model="kind" :options="reviewTypes" :disabled="store.editing||store.busy" @update:model-value="filter" />
      <UiSelect label="所属项目" v-model="project" :options="projectOptions" :disabled="store.editing||store.busy" @update:model-value="filter" />
      <UiDate label="起始日期" v-model="from" :disabled="store.editing||store.busy" @update:model-value="filter" />
      <UiDate label="结束日期" v-model="to" :disabled="store.editing||store.busy" @update:model-value="filter" />
    </section>
    <form v-if="creating" class="editor-panel review-editor" @submit.prevent="save">
      <div class="section-heading"><h2>新建复盘</h2><UiButton :disabled="store.busy" @click="close">取消</UiButton></div>
      <div class="form-grid">
        <UiSelect label="复盘类型" v-model="reviewKind" :options="[{value:'daily',label:'每日复盘'},{value:'project',label:'项目复盘'}]" :disabled="store.busy"/>
        <UiDate label="复盘日期" v-model="reviewDate" :clearable="false" :disabled="store.busy"/>
        <UiSelect v-if="reviewKind==='project'" label="所属项目" v-model="reviewProject" :options="projectOptions.filter(option=>option.value)" placeholder="选择项目" :disabled="store.busy"/>
      </div>
      <UiField label="阶段成果"><textarea v-model="summary" rows="4" required :disabled="store.busy" maxlength="40000"></textarea></UiField>
      <UiField label="风险与问题"><textarea v-model="risks" rows="3" :disabled="store.busy" maxlength="40000"></textarea></UiField>
      <UiField label="后续计划"><textarea v-model="nextSteps" rows="3" :disabled="store.busy" maxlength="40000"></textarea></UiField>
      <div class="form-footer"><UiButton type="submit" variant="primary" :disabled="store.busy||!summary.trim()||(reviewKind==='project'&&!reviewProject)">保存复盘</UiButton></div>
    </form>
    <section class="content-panel">
      <div class="section-heading"><h2>历史复盘 <small>{{ result?.total??0 }} 条</small></h2></div>
      <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
      <EmptyState v-if="!result?.items.length" title="暂无复盘记录" detail="可按日期或项目查看历史复盘。" />
      <article v-for="review in result?.items??[]" :key="review.id" class="review-row"><strong>{{ review.projectName|| (review.kind==='daily'?'每日复盘':'项目复盘') }}</strong><span class="muted">{{ review.occurredOn }}</span><p>{{ bodyText(review.body) }}</p></article>
      <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="router.replace({query:{...route.query,page:String($event)}})" />
    </section>
  </section>
</template>

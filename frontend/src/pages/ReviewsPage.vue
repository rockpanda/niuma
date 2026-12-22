<script setup lang="ts">
import CoreIcon from '../workbench/core/CoreIcon.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed,onBeforeUnmount,ref,watch } from 'vue'
import { RouterLink,useRoute,useRouter } from 'vue-router'
import { api } from '../api/client'
import type { Page,Review } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { today,parseDay,shiftDay,validDay } from '../composables/dates'
import { queryString } from '../composables/useIntakePage'
import UiButton from '../components/UiButton.vue'
import UiSelect from '../components/UiSelect.vue'
import UiDate from '../components/UiDate.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'

const store=useWorkspace(),route=useRoute(),router=useRouter()
const query=ref(''),kind=ref(''),sort=ref('recent')
const project=ref(''),from=ref(''),to=ref('')
const hasHistoryFilters=()=>['q','kind','sort','projectId','from','to','page'].some(key=>queryString(route.query[key]))
const pane=ref<'write'|'history'>(hasHistoryFilters()?'history':'write')
const result=ref<Page<Review>|null>(null),error=ref(''),editorError=ref(''),editorLoading=ref(false)
const reviewKind=ref<'daily'|'project'>('daily'),reviewProject=ref(''),reviewDate=ref(today())
const weekday=computed(()=>validDay(reviewDate.value)?new Intl.DateTimeFormat('zh-CN',{weekday:'long',timeZone:'UTC'}).format(parseDay(reviewDate.value)):'')
const savedReview=ref<Review|null>(null),dirty=ref(false)
const dateLocked=computed(()=>dirty.value||store.busy||Boolean(savedReview.value&&reviewKind.value==='project'))
const summary=ref(''),risks=ref(''),nextSteps=ref('')
const projectOptions=computed(()=>(store.data?.projects??[]).filter(p=>!p.deletedAt).map(p=>({value:p.id,label:p.name})))
const reviewTypes=[{value:'',label:'全部记录'},{value:'daily',label:'每日复盘'},{value:'project',label:'项目复盘'}]
const sortOptions=[{value:'recent',label:'日期从新到旧'},{value:'oldest',label:'日期从旧到新'}]
const textEntered=computed(()=>[summary.value,risks.value,nextSteps.value].some(v=>v.trim()))
const bodyObject=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{}
const keys=[['summary','wins','成果与收获'],['risks','issues','卡点与改进'],['nextSteps','next','下一步']] as const
function sections(body:unknown) {
  const raw=bodyObject(body)
  return keys.map(([modern,legacy,label],i)=>({
    label,text: typeof body==='string'&&i===0?body
      : typeof raw[modern]==='string'?raw[modern] as string
      : typeof raw[legacy]==='string'?raw[legacy] as string : '',
  }))
}
const taskRefs=computed(()=>{
  const tasks=store.data?.tasks??[]
  const snapshot=bodyObject(bodyObject(savedReview.value?.body).snapshot)
  if(reviewKind.value!=='daily')return []
  if(Array.isArray(snapshot.completed))return snapshot.completed.flatMap((entry:unknown)=>{
    const {id,title}=bodyObject(entry)
    return typeof id==='string'&&typeof title==='string'?[{id,title,number:tasks.find(task=>task.id===id)?.number}]:[]
  })
  return tasks.filter(task=>task.status==='done'&&task.completedDate===reviewDate.value)
    .map(task=>({id:task.id,title:task.title,number:task.number}))
})
let listSeq=0, editorSeq=0
async function load(){
  const ticket=++listSeq
  const filters:Record<string,string>={}
  for(const field of ['q','kind','sort','projectId','from','to','page']){const value=queryString(route.query[field]);if(value)filters[field]=value}
  try{const next=await api.reviews(filters);if(ticket===listSeq){result.value=next;error.value=''}}
  catch(cause){if(ticket===listSeq)error.value=cause instanceof Error?cause.message:'复盘读取失败'}
}
function fill(review:Review|null) {
  savedReview.value=review
  const values=sections(review?.body).map(section=>section.text)
  summary.value=values[0]??'';risks.value=values[1]??'';nextSteps.value=values[2]??''
}
async function loadDay(day:string) {
  if(!day||dirty.value)return
  const ticket=++editorSeq
  reviewDate.value=day
  editorLoading.value=true
  fill(null)
  editorError.value=''
  try{
    const records=await api.reviews({kind:'daily',from:day,to:day})
    if(ticket===editorSeq)fill(records.items[0]??null)
  } catch(cause) {
    if(ticket===editorSeq)editorError.value=cause instanceof Error?cause.message:'复盘读取失败'
  } finally {
    if(ticket===editorSeq)editorLoading.value=false
  }
}
watch(()=>route.query,q=>{
  query.value=queryString(q.q);kind.value=queryString(q.kind);sort.value=queryString(q.sort)||'recent'
  project.value=queryString(q.projectId);from.value=queryString(q.from);to.value=queryString(q.to)
},{immediate:true})
watch([()=>route.fullPath,()=>store.generation,pane],()=>{if(pane.value==='history'&&!dirty.value)void load()},{immediate:true})
watch(()=>store.authenticated,authenticated=>{if(authenticated&&pane.value==='write'&&!dirty.value&&reviewKind.value==='daily')void loadDay(reviewDate.value)},{immediate:true})
function clearDirty(){dirty.value=false;store.editing=false}
onBeforeUnmount(()=>{listSeq++;editorSeq++;if(dirty.value)clearDirty()})
function filter(){void router.replace({query:{q:query.value.trim()||undefined,kind:kind.value||undefined,sort:sort.value==='recent'?undefined:sort.value,projectId:project.value||undefined,from:from.value||undefined,to:to.value||undefined}})}
function markDirty(){if(!dirty.value){dirty.value=true;store.editing=true}}
function selectPane(next:'write'|'history') {
  if(store.editing||store.busy)return
  if(next==='write'&&pane.value!=='write')startDaily()
  else pane.value=next
}
function startDaily() {
  if(dirty.value||store.busy)return
  reviewKind.value='daily';reviewProject.value='';pane.value='write';void loadDay(today())
}
function startProject() {
  if(store.editing||store.busy)return
  editorSeq++;editorLoading.value=false;editorError.value=''
  reviewKind.value='project';reviewProject.value=project.value;reviewDate.value=today();fill(null);pane.value='write'
}
function openSaved(review:Review) {
  if(store.editing||store.busy)return
  editorSeq++;editorLoading.value=false;editorError.value=''
  reviewKind.value=review.kind;reviewProject.value=review.projectId??'';reviewDate.value=review.occurredOn
  fill(review);pane.value='write'
}
function changeDate(day:string) {
  if(reviewKind.value==='daily')void loadDay(day)
  else if(day)reviewDate.value=day
}
function discard(){
  if(dirty.value)clearDirty()
  editorError.value=''
  fill(savedReview.value)
}
async function save(){
  if(editorLoading.value||editorError.value||!textEntered.value)return
  const body={...bodyObject(savedReview.value?.body),summary:summary.value,risks:risks.value,nextSteps:nextSteps.value}
  const merged:Record<string,unknown>=body
  for(const [modern,legacy] of keys)if(Object.hasOwn(merged,legacy))merged[legacy]=merged[modern]
  if(reviewKind.value==='daily'&&!Object.hasOwn(merged,'snapshot'))merged.snapshot={completed:taskRefs.value.map(({id,title})=>({id,title}))}
  await store.write(async()=>{
    const {review}=await api.createReview({id:savedReview.value?.id,kind:reviewKind.value,projectId:reviewKind.value==='project'?reviewProject.value:null,occurredOn:reviewDate.value,body})
    fill(review)
  },'复盘已保存。',clearDirty)
}
async function copyReview(){
  const blocks=[reviewDate.value+' '+(reviewKind.value==='daily'?'每日复盘':'项目复盘')]
  if(reviewKind.value==='daily')blocks.push('完成事项\n'+(taskRefs.value.map(item=>'- '+item.title).join('\n')||'暂无'))
  blocks.push(...sections({summary:summary.value,risks:risks.value,nextSteps:nextSteps.value}).map(({label,text})=>label+'\n'+text))
  try{await navigator.clipboard.writeText(blocks.join('\n\n'));store.tell('复盘已复制。')}
  catch{store.tell('复制失败，请选中正文后手动复制。',true)}
}
</script>

<template>
  <section class="page legacy-reviews">
    <PageHeading :title="pane==='write'&&reviewKind==='project'?'项目复盘':'每日复盘'" glyph="review" tone="knowledge">
      <nav class="review-segment" aria-label="复盘视图">
        <UiButton :aria-pressed="pane === 'write'" aria-controls="review-write" :disabled="store.editing||store.busy" @click="selectPane('write')">写复盘</UiButton>
        <UiButton :aria-pressed="pane === 'history'" aria-controls="review-history" :disabled="store.editing||store.busy" @click="selectPane('history')">复盘记录</UiButton>
      </nav>
    </PageHeading>
    <section v-show="pane==='write'" id="review-write">
      <aside class="review-side">
        <div class="day-card">
          <svg class="twilight" aria-hidden="true" viewBox="0 0 360 130" preserveAspectRatio="xMaxYMid slice">
            <defs>
              <linearGradient id="review-sky" x2="0" y2="1">
                <stop stop-color="#292b61"/><stop offset=".7" stop-color="#8368b6"/><stop offset="1" stop-color="#f5a584"/>
              </linearGradient>
            </defs>
            <path fill="url(#review-sky)" d="M0 0h360v130H0z"/>
            <circle v-for="i in 40" :key="i" :cx="(i*61)%360" :cy="(i*i*17)%90" :r="i%4===0?1:.55" fill="#fff6e2" opacity=".72"/>
            <path fill="#ffe1a9" d="M297 20a21 21 0 1 0 21 29 22 22 0 0 1-21-29Z"/>
            <path fill="#514486" d="M0 108 85 72 145 91 218 57 268 88 324 64 360 75V130H0Z"/>
            <path fill="#373269" d="M0 94 124 78 237 115 312 83 360 88V130H0Z"/>
            <path fill="#212340" d="M0 72Q90 65 202 119Q276 106 360 68V130H0Z"/>
          </svg>
          <div class="day-title">{{ weekday }}<small v-if="reviewDate===today()">今天</small></div>
          <div class="day-controls">
            <button type="button" aria-label="前一天" :disabled="dateLocked" @click="changeDate(shiftDay(reviewDate,-1))"><CoreIcon name="left"/></button>
            <UiDate label="复盘日期" :model-value="reviewDate" :clearable="false" :disabled="dateLocked" @update:model-value="changeDate"/>
            <button type="button" aria-label="后一天" :disabled="dateLocked" @click="changeDate(shiftDay(reviewDate,1))"><CoreIcon name="right"/></button>
            <button v-if="reviewDate!==today()&&!dateLocked" type="button" @click="changeDate(today())">今天</button>
          </div>
        </div>
        <UiSelect v-if="reviewKind==='project'" label="所属项目" v-model="reviewProject" :options="projectOptions" placeholder="选择项目" :disabled="store.busy||Boolean(savedReview)" />
        <p v-if="editorError" role="alert" class="workspace-notice is-error">{{ editorError }} <UiButton @click="loadDay(reviewDate)">重试</UiButton></p>
        <section v-if="reviewKind==='daily'" class="review-context">
          <h3><CoreIcon name="checkcircle"/>已完成任务 <small>{{ taskRefs.length }}</small></h3>
          <p v-if="editorLoading" class="muted">读取中…</p>
          <p v-else-if="!taskRefs.length" class="muted">这天没有已完成的任务。</p>
          <ul v-else>
            <li v-for="task in taskRefs.slice(0,4)" :key="task.id"><RouterLink v-if="task.number" :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink><span v-else>{{ task.title }}</span></li>
          </ul>
          <details v-if="taskRefs.length>4"><summary>其余 {{ taskRefs.length-4 }} 项</summary><ul><li v-for="task in taskRefs.slice(4)" :key="task.id"><RouterLink v-if="task.number" :to="{name:'tasks',query:{q:'#'+task.number}}">{{ task.title }}</RouterLink><span v-else>{{ task.title }}</span></li></ul></details>
        </section>
      </aside>
      <form class="content-panel review-notes" @submit.prevent="save">
        <label class="review-entry wins">
          <span><CoreIcon name="spark"/>成果与收获</span>
          <textarea v-model="summary" rows="3" placeholder="哪些事有了进展？记下具体的结果。" :disabled="store.busy||editorLoading||Boolean(editorError)" maxlength="40000" @input="markDirty"></textarea>
        </label>
        <label class="review-entry issues">
          <span><CoreIcon name="bolt"/>卡点与改进</span>
          <textarea v-model="risks" rows="3" placeholder="哪里遇到了阻力？下次可以怎么做？" :disabled="store.busy||editorLoading||Boolean(editorError)" maxlength="40000" @input="markDirty"></textarea>
        </label>
        <label class="review-entry next">
          <span><CoreIcon name="target"/>下一步</span>
          <textarea v-model="nextSteps" rows="3" placeholder="接下来最值得先做的一件事是什么？" :disabled="store.busy||editorLoading||Boolean(editorError)" maxlength="40000" @input="markDirty"></textarea>
        </label>
        <div class="review-actions">
          <small role="status" :class="{dirty,saved:!dirty&&savedReview}">{{ editorLoading?'读取中…':editorError?'读取失败':dirty?'未保存':savedReview?'已保存':'尚未填写' }}</small>
          <UiButton v-if="dirty" :disabled="store.busy" @click="discard">放弃编辑</UiButton>
          <UiButton :disabled="store.busy||editorLoading" @click="copyReview"><CoreIcon name="copy"/>复制复盘</UiButton>
          <UiButton type="submit" variant="primary" :disabled="store.busy||!dirty||!textEntered||(reviewKind==='project'&&!reviewProject)">保存复盘</UiButton>
        </div>
      </form>
    </section>
    <section v-show="pane==='history'" id="review-history" class="content-panel">
      <div class="section-heading"><h2>所有复盘 <small>{{ result?.total??0 }} 条</small></h2><UiButton :disabled="store.editing||store.busy" @click="startProject">新建项目复盘</UiButton></div>
      <div class="review-history-controls">
        <UiField label="搜索记录"><input v-model="query" type="search" maxlength="200" placeholder="日期、项目或关键词" @change="filter" @keyup.enter="filter"></UiField>
        <UiSelect label="记录类型" v-model="kind" :options="reviewTypes" :disabled="store.editing||store.busy" @update:model-value="filter" />
        <UiSelect label="排序" v-model="sort" :options="sortOptions" :disabled="store.editing||store.busy" @update:model-value="filter" />
      </div>
      <div v-if="project||from||to" class="review-date-controls">
        <small class="muted">{{ projectOptions.find(option=>option.value===project)?.label }} {{ from }} {{ to }}</small>
        <UiButton @click="project='';from='';to='';filter()">清除范围</UiButton>
      </div>
      <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
      <EmptyState v-if="result&&!result.items.length" title="暂无符合条件的复盘" />
      <details v-for="review in result?.items??[]" :key="review.id" class="legacy-review-record">
        <summary>
          <span class="review-record-head"><strong>{{ review.projectName||(review.kind==='daily'?'每日复盘':'项目复盘') }}</strong><time class="muted" :datetime="review.occurredOn">{{ review.occurredOn }}</time></span>
          <small v-if="sections(review.body).find(part=>part.text.trim())" class="muted review-clip">{{ sections(review.body).find(part=>part.text.trim())?.text }}</small>
        </summary>
        <div class="review-record-body">
          <section v-for="part in sections(review.body).filter(part=>part.text.trim())" :key="part.label"><h3><CoreIcon :name="part.label==='成果与收获'?'spark':part.label==='卡点与改进'?'bolt':'target'"/>{{ part.label }}</h3><p>{{ part.text }}</p></section>
          <UiButton :disabled="store.editing||store.busy" @click="openSaved(review)">{{ review.kind==='daily'?'打开当日复盘':'编辑项目复盘' }}</UiButton>
        </div>
      </details>
      <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="router.replace({query:{...route.query,page:String($event)}})" />
    </section>
  </section>
</template>

<style scoped>
.review-segment { justify-self:start; display:inline-flex; gap:2px; padding:3px; border-radius:9px; background:var(--surface-raised); }
.review-segment :deep(button) { border-color:transparent; background:transparent; }
.review-segment :deep(button[aria-pressed="true"]) { color:var(--accent); background:var(--surface); border-color:var(--line); }
#review-write{display:grid;grid-template-columns:minmax(280px,31%) minmax(0,1fr);gap:18px;align-items:start}
.review-side,.review-context,.review-notes{min-width:0}
.review-side{display:grid;gap:14px}
.day-card{position:relative;isolation:isolate;background:#262545;border:1px solid #51456e;border-radius:var(--radius);padding:18px}
.twilight{position:absolute;right:0;top:0;width:min(100%,360px);height:100%;z-index:-1;border-radius:inherit;mask-image:linear-gradient(90deg,#0001,#000 88%);pointer-events:none}
.day-title,.day-controls,.review-actions,.review-date-controls,.review-entry span,.review-context h3{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.day-title{font-size:22px;font-weight:700;margin-bottom:15px}
.day-title small{font-size:11px;background:#fff2;padding:3px 7px;border-radius:6px}
.day-controls{gap:5px}
.day-controls :deep(.ui-popover>span:first-child){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.day-controls>button,.day-controls :deep(.picker-trigger){display:flex;align-items:center;justify-content:center;min-width:32px;height:34px;color:var(--text);border:1px solid #ffffff29;background:#19182bc9;border-radius:7px;padding:5px 8px;cursor:pointer;font-size:13px}
.day-controls>button:enabled:hover{background:var(--control-selected)}
.day-controls>button:disabled{opacity:.55;cursor:default}
.day-controls svg,.review-actions svg{width:15px;height:15px}
.review-context{border:1px solid var(--line);background:var(--surface-subtle);border-radius:var(--radius);padding:16px}
.review-context h3{margin:0;font-size:14px}
.review-context h3 svg{width:18px;height:18px;color:var(--green)}
.review-context h3 small{margin-left:auto;color:var(--green);background:#75daba1a;padding:2px 7px;border-radius:6px}
.review-context ul{margin:12px 0 0;padding:0;list-style:none}
.review-context li{border-top:1px solid var(--line);padding:11px 0 11px 18px;position:relative;font-size:13px;line-height:1.55;overflow-wrap:anywhere}
.review-context li:last-child{padding-bottom:0}
.review-context li:before{content:'✓';position:absolute;left:0;color:var(--green)}
.review-context a{color:#dbdaeb;text-decoration:none}
.review-context a:hover{color:var(--focus);text-decoration:underline}
.review-context summary,.review-context p{margin:12px 0 0;color:var(--muted);font-size:13px}
.review-notes{display:grid;gap:17px;padding:clamp(14px,2vw,22px)}
.review-entry{display:grid;gap:8px;--tone:var(--green)}
.issues{--tone:var(--amber)}
.next{--tone:var(--work-pending)}
.review-entry span{font-size:14px;font-weight:650}
.review-entry svg{width:18px;height:18px;color:var(--tone)}
.review-entry textarea{padding:11px 14px;background:var(--surface-subtle);border-color:var(--line);line-height:1.7;resize:vertical;min-height:88px}
.review-entry textarea:focus{outline:0;border-color:var(--tone);box-shadow:0 0 0 2px color-mix(in srgb,var(--tone) 13%,transparent)}
.review-actions{border-top:1px solid var(--line);padding-top:14px;justify-content:flex-end}
.review-actions small{margin-right:auto;color:var(--muted)}
.review-actions .dirty{color:var(--amber)}
.review-actions .saved{color:var(--green)}
@media(max-width:900px){#review-write{grid-template-columns:minmax(0,1fr);gap:12px}.review-side{gap:10px}.review-context{max-height:225px;overflow:auto}}
@media(max-width:520px){.review-actions small{width:100%}.review-actions{gap:6px}.review-actions :deep(button){font-size:12px;padding-inline:7px}.day-card{padding:14px}}
#review-history{min-width:0}
#review-history .section-heading{margin-bottom:16px;flex-wrap:wrap}
.legacy-review-record[open] .review-clip{display:none}
.review-record-body h3{display:flex;align-items:center;gap:7px;margin:0 0 5px}
.review-record-body svg{width:16px;height:16px;color:var(--accent)}
.review-record-body section{min-width:0}
.review-record-body p{margin:0;color:#d2ccdf;line-height:1.7}
.review-history-controls { display:grid; grid-template-columns:minmax(180px,2fr) repeat(2,minmax(125px,1fr)); gap:10px; margin-bottom:12px; }
.legacy-review-record { border-top:1px solid var(--line); padding:9px 0; }
.legacy-review-record summary { cursor:pointer; }
.review-record-head { display:inline-flex; gap:10px; align-items:baseline; flex-wrap:wrap; }
.review-clip { display:block; margin:3px 0 0 14px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.review-record-body { display:grid; gap:10px; padding:10px 0 4px 14px; align-items:start; justify-items:start; }
.review-record-body p { white-space:pre-wrap; overflow-wrap:anywhere; }
@media(max-width:640px) {
  .review-history-controls { grid-template-columns:minmax(0,1fr); }
}
</style>

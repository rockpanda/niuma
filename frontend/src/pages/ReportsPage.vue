<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { reportBodyNotice, type ReportBodyResult, type ReportContext, type ReportGenerationPlan, type ReportAssistPlan, type ReportWriteMode } from '../api/report-commands'
import { api, ApiError } from '../api/client'
import { groupProjectMaterials,materialPage } from '../workbench/reporting/material-model'
import type { ReportItem, ReportKind, Review } from '../api/types'
import { today, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import UiSelect from '../components/UiSelect.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useConfirm } from '../components/use-confirm'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import WechatSendForm from '../components/WechatSendForm.vue'
import {channelApi,type ChannelConnections} from '../api/channel-commands'

const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const draft = ref('')
const connections=ref<ChannelConnections|null>(null),sendDialog=ref<HTMLDialogElement>(),sending=ref(false)
let connectionEpoch=0
async function loadChannels(){
  const ticket=++connectionEpoch
  try{const result=await channelApi.read();if(ticket===connectionEpoch)connections.value=result}
  catch{if(ticket===connectionEpoch)connections.value=null}
}
watch(()=>store.generation,()=>void loadChannels(),{immediate:true})
function closeSend(){if(store.busy)return;sendDialog.value?.close();sending.value=false;store.editing=false;void loadChannels()}
async function openSend(){
  if(store.busy||store.editing||dirty.value||!draft.value.trim()||connections.value?.wechat?.outbound!=='ready')return
  sending.value=true;store.editing=true
  await nextTick();sendDialog.value?.showModal()
}

const revision = ref(0)
const dirty = ref(false)
const reportText=ref<HTMLTextAreaElement>()
const confirmDiscard=useConfirm()
const focused=ref(false)
async function toggleFocus(){
  focused.value=!focused.value
  await nextTick()
  reportText.value?.focus({preventScroll:true})
  reportText.value?.closest('form')?.scrollIntoView({block:'nearest'})
}
const generationDialog=ref<HTMLDialogElement>()
const generation=ref<({kind:'update';plan:ReportGenerationPlan}|{kind:'assist';plan:ReportAssistPlan;mode:ReportWriteMode})|null>(null)
const generationWorking=ref(false)
const generationOutput=ref('')
const generationError=ref('')
const canUseAi=computed(()=>store.data?.report.manualAi===true)
const destination=computed(()=>generation.value?.plan.destination)
const reportContext=():ReportContext=>({kind:store.kind,day:store.day,expectedRevision:revision.value})
const kindOptions:{value:ReportKind;label:string}[]=[{value:'daily',label:'日报'},{value:'weekly',label:'周报'}]
const groupKey = ref('')
const groupPage = ref(1)
const groupSize = 8
const selectedDay = ref(store.day)
const materials = computed(() => store.data?.report.materials)
const rawGroups = computed(()=>groupProjectMaterials(materials.value?.items??[]))
const groups = computed(()=>rawGroups.value.map(group=>({key:group.id,name:group.name,items:group.rows})))
const selectedMaterialPage=computed(()=>materialPage<ReportItem,(typeof rawGroups.value)[number]>(rawGroups.value,groupKey.value,groupPage.value-1,groupSize))
const activeGroup = computed(()=>groups.value.find(group=>group.key===selectedMaterialPage.value.current?.id))
const pageCount = computed(()=>Math.max(1,selectedMaterialPage.value.pages))
const pageItems = computed(()=>selectedMaterialPage.value.rows)
const doneCount = computed(() => materials.value?.items.filter(item => item.status === 'done').length ?? 0)
const isCurrent = computed(() => store.kind === 'daily' ? store.day === today()
  : (materials.value?.periodStart ?? store.day) <= today() && today() <= (materials.value?.periodEnd ?? store.day))
watch(() => activeGroup.value?.key, key => { groupKey.value=key??'';groupPage.value = 1 },{immediate:true})
watch(pageCount, value => { groupPage.value = Math.min(groupPage.value, value) })
const reviews = computed(() => store.data?.reviews ?? [])
const periodText = computed(() => materials.value
  ? [materials.value.periodStart, materials.value.periodEnd].filter((day,index,days) => index === 0 || day !== days[0]).map(day => day.replaceAll('-', '/')).join(' 至 ')
  : '')
function syncDraft() {
  if (dirty.value) return
  draft.value = store.data?.report.draft?.body ?? ''
  revision.value = store.data?.report.draft?.revision ?? 0
}
watch(() => store.data, syncDraft, { immediate: true })
function change() {
  dirty.value = true
  store.editing = true
}
async function selectPeriod(kind: ReportKind, day: string) {
  if (!day || dirty.value || store.busy) {
    selectedDay.value = store.day
    return
  }
  if (await store.setPeriod(kind, day)) {
    selectedDay.value = store.day
    groupPage.value = 1
    await router.replace({ query: { kind, day } })
  } else {
    selectedDay.value = store.day
  }
}
function clearDirty() { dirty.value = false; store.editing = false }
onBeforeUnmount(() => { connectionEpoch++;if (dirty.value||generation.value||generationWorking.value||sending.value) clearDirty() })
async function save() {
  await store.write(() => api.saveReport(store.kind, store.day, draft.value, revision.value), '报告草稿已保存。', clearDirty)
}
function applyBody(result:ReportBodyResult) {
  draft.value=result.report?.body??''
  revision.value=result.report?.revision??0
  clearDirty()
}
async function updateBody(action:'refresh'|'undo') {
  if(dirty.value||store.busy||generationWorking.value)return
  let result:ReportBodyResult|undefined
  const ok=await store.write(async()=>{result=await api.updateReportBody(reportContext(),action)},'正文操作已完成。',()=>{if(result)applyBody(result)})
  if(ok&&result&&store.online)store.tell(reportBodyNotice(result.state,canUseAi.value))
}
function closeGeneration() {
  generationDialog.value?.close()
  generation.value=null
  generationOutput.value=''
  generationError.value=''
  store.editing=false
}
async function openGeneration(mode?:ReportWriteMode) {
  if(dirty.value||store.busy||store.editing||generationWorking.value)return
  if(!mode&&!canUseAi.value){await updateBody('refresh');return}
  let start=reportText.value?.selectionStart??0,end=reportText.value?.selectionEnd??0
  if(mode&&start===end){start=0;end=draft.value.length}
  if(mode&&(!draft.value.slice(start,end).trim()||end-start>20000)){store.tell('请选择有效正文或段落（最多 20000 字）。',true);return}
  generationWorking.value=true
  store.editing=true
  generationError.value=''
  generationOutput.value=''
  try{
    const context=reportContext()
    generation.value=mode?{kind:'assist',mode,plan:await api.prepareReportAssist(context,mode,start,end)}:{kind:'update',plan:await api.prepareReport(context)}
    await nextTick()
    generationDialog.value?.showModal()
  }catch(error){
    closeGeneration()
    store.tell(error instanceof Error?error.message:'无法准备报告，原稿未改。',true)
    if(error instanceof ApiError&&error.status===401)await store.refresh(true,true)
  }finally{generationWorking.value=false}
}
async function generate(){
  const plan=generation.value?.plan
  if(!plan||!plan.destination||generationWorking.value||generationOutput.value)return
  generationWorking.value=true
  generationError.value=''
  try{generationOutput.value=(await api.generateReport(plan.token)).text}
  catch(error){generationError.value=(error instanceof Error?error.message:'生成失败')+' 原正文未改，请关闭后重试。'}
  finally{generationWorking.value=false}
}
async function applyGeneration(){
  const plan=generation.value?.plan
  if(!plan||!generationOutput.value||generationWorking.value||store.busy)return
  let result:ReportBodyResult|undefined
  const ok=await store.write(async()=>{result=await api.applyReport(plan.token)},'已应用报告建议。',()=>{if(result)applyBody(result);closeGeneration()})
  if(ok&&result&&store.online)store.tell(reportBodyNotice(result.state,true))
}
async function localGeneration(){
  if(generationWorking.value)return
  closeGeneration()
  await updateBody('refresh')
}
async function copyDraft(){
  try{await navigator.clipboard.writeText(draft.value);store.tell('报告正文已复制。')}
  catch{store.tell('复制失败，请选中正文后手动复制。',true)}
}
async function discard() {
  if(!await confirmDiscard('放弃未保存的正文，恢复上次保存的草稿？'))return
  clearDirty()
  await store.refresh(true, true)
  syncDraft()
}
function reviewText(review: Review) {
  if (typeof review.body === 'string') return review.body
  if (review.body && typeof review.body === 'object') {
    const raw = review.body as Record<string, unknown>
    return [['summary', 'wins', '成果与收获'], ['risks', 'issues', '卡点与改进'], ['nextSteps', 'next', '下一步']]
      .map(([key, legacy, label]) => [label, raw[key] ?? raw[legacy]])
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([label, value]) => label + '：' + value).join('\n') || '复盘记录'
  }
  return '复盘记录'
}
watch(() => route.query, () => {
  const kind = route.query.kind === 'weekly' ? 'weekly' : route.query.kind === 'daily' ? 'daily' : store.kind
  const day = typeof route.query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.day) ? route.query.day : store.day
  if (kind !== store.kind || day !== store.day) void selectPeriod(kind, day)
  else if (route.query.kind !== kind || route.query.day !== day) void router.replace({ query: { kind, day } })
}, { immediate: true })
</script>

<template>
  <section class="page legacy-reports">
    <PageHeading title="日报 / 周报" summary="检查工作素材，整理报告草稿" glyph="report" tone="report"><UiButton :disabled="dirty||store.busy||isCurrent" @click="selectPeriod(store.kind,today())">当前周期</UiButton></PageHeading>
    <div class="period-bar">
      <UiSelect label="报告类型" :model-value="store.kind" :options="kindOptions" :disabled="dirty||store.busy" @update:model-value="selectPeriod($event,store.day)" />
      <UiDate label="报告日期" v-model="selectedDay" :clearable="false" :disabled="dirty||store.busy" @update:model-value="selectPeriod(store.kind, selectedDay)" />
      <div class="report-range"><span class="muted">统计周期</span><strong>{{ periodText }}</strong></div>
    </div>
    <div class="report-columns" :class="{'is-focused':focused}" @keydown.esc="focused && !$event.isComposing && toggleFocus()">
    <section id="report-materials" class="content-panel">
      <div class="section-heading">
        <div><h2>工作素材 <small>{{ materials?.items.length ?? 0 }} 项</small></h2><p v-if="materials?.items.length" class="muted">{{ doneCount }} 已完成 · {{ materials.items.length - doneCount }} 未完成</p></div>
      </div>
      <EmptyState v-if="!activeGroup" title="本期暂无工作素材" detail="任务进展会自动汇总在这里。" icon="report"><RouterLink to="/tasks">查看全部任务</RouterLink></EmptyState>
      <div v-else class="materials-layout" :class="{ 'has-index': groups.length > 1 }">
        <div v-if="groups.length > 1" class="materials-index" role="group" aria-label="报告分类">
          <UiButton v-for="group in groups" :key="group.key" :aria-pressed="group.key === activeGroup.key" @click="groupKey = group.key">
            <span>{{ group.name }}</span><small>{{ group.items.length }}</small>
          </UiButton>
        </div>
        <details class="materials-list" :key="activeGroup.key" open>
          <summary>{{ activeGroup.name }} · {{ activeGroup.items.length }} 项</summary>
          <article v-for="item in pageItems" :key="item.itemKey" class="report-item">
            <div class="task-title">
              <span class="task-number">#{{ item.number }}</span><RouterLink class="text-link" :to="{ name: 'tasks', query: { q: '#' + item.number } }">{{ item.title }}</RouterLink>
              <StatusBadge :status="item.status" />
            </div>
            <p class="muted">{{ item.occurredOn }} <span v-if="item.listName">{{ item.listName }}</span></p>
            <p v-for="activity in item.activities.filter(a => a.detail)" :key="activity.id" class="evidence">{{ activity.detail }}</p>
          </article>
          <PaginationBar :page="groupPage" :pages="pageCount" :total="activeGroup.items.length" @change="groupPage = $event" />
        </details>
      </div>
      <section v-if="reviews.length" class="report-reviews">
        <div class="section-heading"><h3>本期复盘 <small>{{ reviews.length }} 项</small></h3></div>
        <article v-for="review in reviews" :key="review.id" class="review-row"><strong>{{ review.projectName || '每日复盘' }}</strong><span class="muted">{{ review.occurredOn }}</span><p>{{ reviewText(review) }}</p></article>
      </section>
    </section>
    <form id="report-write" class="content-panel legacy-writing" @submit.prevent="save">
      <div class="section-heading"><h2>报告草稿</h2><UiButton :aria-pressed="focused" @click="toggleFocus">{{ focused?'退出专注':'专注编辑' }}</UiButton><span class="muted" :class="{'dirty-mark':dirty}" role="status">{{ dirty?'未保存':revision?'已保存':'新草稿' }}</span></div>
      <div class="report-tools">
        <UiButton :disabled="dirty||store.busy||generationWorking||!!generation" @click="openGeneration()">{{ revision?'更新正文':'生成正文' }}</UiButton>
        <UiButton v-if="store.data?.report.canUndo" :disabled="dirty||store.busy||generationWorking||!!generation" @click="updateBody('undo')">撤销更新</UiButton>
        <template v-if="canUseAi">
          <UiButton v-for="([mode,label]) in ([['polish','润色'],['rewrite','重写'],['expand','扩写']] as const)" :key="mode" :disabled="dirty||store.busy||generationWorking||!!generation||!draft.trim()" @click="openGeneration(mode)">{{ label }}</UiButton>
        </template>
      </div>
      <label class="ui-field"><span>报告正文 · {{ draft.length }} 字</span><textarea ref="reportText" v-model="draft" aria-label="报告正文" rows="14" :disabled="store.busy||generationWorking||!!generation" maxlength="300000" placeholder="整理本期工作内容…" @input="change"></textarea></label>
      <footer class="legacy-actions"><UiButton v-if="dirty" :disabled="store.busy" @click="discard">放弃编辑</UiButton><UiButton :disabled="!draft.trim()||store.busy" @click="copyDraft">复制正文</UiButton><UiButton v-if="connections?.mode==='local'&&connections.wechat?.outbound==='ready'" :disabled="dirty||store.busy||!draft.trim()" @click="openSend">发到微信</UiButton><UiButton variant="primary" type="submit" :loading="store.busy && dirty" :disabled="store.busy||!dirty">保存草稿</UiButton></footer>
    </form>

    </div>
    <dialog v-if="sending" ref="sendDialog" class="classic-dialog" aria-label="发送报告到微信" @cancel.prevent="closeSend"><WechatSendForm :initial-text="draft" :report-label="store.kind==='daily'?'日报':'周报'" @close="closeSend"/></dialog>
    <dialog ref="generationDialog" class="classic-dialog report-generation-dialog" aria-label="报告生成" @cancel.prevent="!generationWorking&&!store.busy&&closeGeneration()">
      <template v-if="generation">
        <h2>{{ generationOutput?'核对 AI 建议':generation.kind==='update'?'生成报告正文':'AI 写作建议' }}</h2>
        <template v-if="!generationOutput">
          <label v-if="generation.kind==='update'" class="ui-field"><span>当前报告模板</span><textarea readonly rows="6" :value="generation.plan.template"/></label>
          <label v-else class="ui-field"><span>待处理正文</span><textarea readonly rows="5" :value="generation.plan.text"/></label>
          <template v-if="destination">
            <p class="muted">将发送到已配置模型：{{ destination.label }}（{{ destination.host }}）。只有点击生成才会发起模型请求。</p>
            <details v-if="generation.plan.material"><summary>查看将使用的工作素材</summary><textarea readonly rows="6" :value="generation.plan.material"/></details>
          </template>
        </template>
        <template v-else><label class="ui-field"><span>建议内容</span><textarea readonly rows="12" :value="generationOutput"/></label><p class="muted">应用后保存到本期报告，不会直接发送到微信。</p></template>
        <p v-if="generationError" role="alert">{{ generationError }}</p>
        <footer class="legacy-actions">
          <UiButton :disabled="generationWorking||store.busy" @click="closeGeneration">关闭</UiButton>
          <UiButton v-if="generation.kind==='update'&&!generationOutput" :disabled="generationWorking||store.busy" @click="localGeneration">按素材生成</UiButton>
          <UiButton v-if="destination&&!generationOutput" variant="primary" :loading="generationWorking" :disabled="!!generationError" @click="generate">{{ generationWorking?'生成中…':'确认 AI 生成' }}</UiButton>
          <UiButton v-if="generationOutput" variant="primary" :disabled="store.busy" @click="applyGeneration">应用到正文</UiButton>
        </footer>
      </template>
    </dialog>
  </section>
</template>

<style scoped>
.report-tools{display:flex;gap:8px;flex-wrap:wrap}.report-generation-dialog{width:min(680px,calc(100vw - 28px))}.report-generation-dialog[open]{display:grid;gap:12px}.report-generation-dialog textarea{width:100%}
.period-bar{display:grid;grid-template-columns:minmax(130px,190px) minmax(140px,190px) minmax(0,1fr);gap:14px;align-items:end;padding:18px;border:1px solid var(--line);background:var(--surface);border-radius:var(--radius)}
.report-range{display:grid;gap:10px;min-width:0;padding-bottom:8px}.report-range strong{overflow-wrap:anywhere;font-size:14px}
.report-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:16px}.report-columns>#report-materials{grid-column:1;grid-row:1}.report-columns>#report-write{grid-column:2;grid-row:1}
.legacy-writing{display:grid;gap:16px}.legacy-writing textarea{width:100%;min-height:clamp(270px,44vh,550px);display:block;resize:vertical}.legacy-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:9px}
.materials-list>summary{cursor:pointer;font-weight:600;padding:8px 0;overflow-wrap:anywhere}
.materials-layout{display:grid;gap:12px;min-width:0;margin-top:12px}.materials-index{display:flex;flex-wrap:wrap;gap:6px}.materials-index button{gap:8px;min-width:0;max-width:100%;overflow-wrap:anywhere;text-align:left}.materials-index :deep(button[aria-pressed="true"]){color:var(--accent);background:var(--surface-raised);border-color:var(--accent)}.materials-list{min-width:0}.report-reviews{border-top:1px solid var(--line);margin-top:16px;padding-top:12px}
@media(max-width:1050px){.report-columns{grid-template-columns:minmax(0,1fr)}.report-columns>#report-materials,.report-columns>#report-write{grid-column:1;grid-row:auto}.report-columns>#report-materials{order:-1}}
@media(max-width:600px){.period-bar{grid-template-columns:repeat(2,minmax(0,1fr));padding:12px;gap:9px}.report-range{grid-column:1/-1}}
.report-columns #report-materials{background:var(--surface-subtle)}
.legacy-writing .section-heading{flex-wrap:wrap;gap:8px}
.legacy-writing textarea{font-size:var(--body-size);line-height:1.85;padding:14px}
.report-columns.is-focused{display:block}
.is-focused #report-materials{display:none}
.is-focused #report-write{max-width:900px;margin-inline:auto;border-color:var(--line-strong)}
.is-focused textarea{min-height:55dvh;font-size:16px}
</style>

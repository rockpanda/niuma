<script setup lang="ts">
import UiPopover from '../components/UiPopover.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { reportBodyNotice, type ReportBodyResult, type ReportContext, type ReportGenerationPlan, type ReportAssistPlan, type ReportWriteMode } from '../api/report-commands'
import { api, ApiError } from '../api/client'
import ReportMaterials from '../workbench/reporting/ReportMaterials.vue'
import type { ReportKind, Review } from '../api/types'
import { today, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import UiSelect from '../components/UiSelect.vue'
import { useConfirm } from '../components/use-confirm'
import WechatSendForm from '../components/WechatSendForm.vue'
import {channelApi,type ChannelConnections} from '../api/channel-commands'

const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const draft = ref('')
const connections=ref<ChannelConnections|null>(null),sendText=ref(''),sending=ref(false)
let connectionEpoch=0
async function loadChannels(){
  const ticket=++connectionEpoch
  try{const result=await channelApi.read();if(ticket===connectionEpoch)connections.value=result}
  catch{if(ticket===connectionEpoch)connections.value=null}
}
watch(()=>store.generation,()=>void loadChannels(),{immediate:true})
function closeSend(){if(store.busy)return;sendText.value='';sending.value=false;store.editing=false;void loadChannels()}
async function openSend(){
  if(store.busy||store.editing||dirty.value||!draft.value.trim()||connections.value?.wechat?.outbound!=='ready')return
  sendText.value=draft.value;sending.value=true;store.editing=true
  await nextTick();document.querySelector<HTMLElement>('.report-send')?.focus()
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
  reportText.value?.closest('#report-write')?.scrollIntoView({block:'nearest'})
}
const compareHead=ref<HTMLElement>()
const generation=ref<({kind:'update';plan:ReportGenerationPlan}|{kind:'assist';plan:ReportAssistPlan;mode:ReportWriteMode;start:number;end:number;originalLength:number})|null>(null)
const generationWorking=ref(false)
const generationOutput=ref('')
const generationError=ref('')
const canUseAi=computed(()=>store.data?.report.manualAi===true)
const destination=computed(()=>generation.value?.plan.destination)
const reportContext=():ReportContext=>({kind:store.kind,day:store.day,expectedRevision:revision.value})
const kindOptions:{value:ReportKind;label:string}[]=[{value:'daily',label:'日报'},{value:'weekly',label:'周报'}]
const selectedDay = ref(store.day)
const materials = computed(() => store.data?.report.materials)
const isCurrent = computed(() => store.kind === 'daily' ? store.day === today()
  : (materials.value?.periodStart ?? store.day) <= today() && today() <= (materials.value?.periodEnd ?? store.day))
const reviews = computed(() => store.data?.reviews.filter(r=>r.kind!=='daily') ?? [])
const periodText = computed(() => materials.value
  ? [materials.value.periodStart, materials.value.periodEnd].filter((day,index,days) => index === 0 || day !== days[0]).map(day => day.replaceAll('-', '/')).join(' 至 ')
  : '')
function syncDraft() {
  if (dirty.value || sending.value || generation.value || generationWorking.value) return
  draft.value = store.data?.report.draft?.body ?? ''
  revision.value = store.data?.report.draft?.revision ?? 0
}
watch(() => store.data, syncDraft, { immediate: true })
function change() {
  dirty.value = true
  store.editing = true
}
async function selectPeriod(kind: ReportKind, day: string) {
  if (!day || store.editing || dirty.value || store.busy) {
    selectedDay.value = store.day
    return
  }
  if (await store.setPeriod(kind, day)) {
    selectedDay.value = store.day
    await router.replace({ query: { kind, day } })
  } else {
    selectedDay.value = store.day
  }
}
function clearDirty() { dirty.value = false; store.editing = false }
onBeforeUnmount(() => { connectionEpoch++;if (dirty.value||generation.value||generationWorking.value||sending.value) clearDirty() })
const saveHint=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ S':'Ctrl S'
const writingLocked=computed(()=>store.busy||generationWorking.value||!!generation.value)
const selectionSize=ref(0)
const excerpt=ref('')
const scope=computed(()=>{
  const g=generation.value
  if(!g||g.kind==='update')return null
  const before=draft.value.slice(0,g.start), after=draft.value.slice(g.end)
  const first=before.split('\n').length,last=first+g.plan.text.trimEnd().split('\n').length-1
  return {
    action:{polish:'润色',rewrite:'重写',expand:'扩写'}[g.mode],
    label:before||after?'选中文字 · 第 '+first+(first===last?'':'–'+last)+' 行':'全文',
    before:(before.length>64?'…':'')+before.slice(-64).split('\n').slice(-3).join('\n'),
    after:after.slice(0,64).split('\n').slice(0,3).join('\n')+(after.length>64?'…':'')
  }
})
function readSelection(){
  const el=reportText.value
  excerpt.value=el?el.value.slice(el.selectionStart,Math.min(el.selectionEnd,el.selectionStart+36)):''
  selectionSize.value=el?el.selectionEnd-el.selectionStart:0
}
watch(draft,()=>{selectionSize.value=0})
function saveShortcut(event:KeyboardEvent){
  if(!(event.metaKey||event.ctrlKey)||event.key.toLowerCase()!=='s'||event.altKey||event.shiftKey)return
  event.preventDefault()
  if(!event.isComposing&&!event.repeat)void save()
}
async function save() {
  if(!dirty.value||writingLocked.value)return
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
function closeGeneration(applied=false) {
  const g=generation.value
  const remaining=g?.kind==='assist'?g.originalLength-g.end:0
  if(g) void nextTick(()=>{
    const el=reportText.value
    if(!el)return
    el.focus()
    if(g.kind==='assist'){
      el.setSelectionRange(g.start,applied?Math.max(g.start,el.value.length-remaining):g.end)
      readSelection()
    }
  })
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
    generation.value=mode?{kind:'assist',mode,start,end,originalLength:draft.value.length,plan:await api.prepareReportAssist(context,mode,start,end)}:{kind:'update',plan:await api.prepareReport(context)}
    const g=generation.value
    if(g.kind==='assist'&&g.plan.text!==draft.value.slice(start,end))throw new Error('选中文字与草稿不一致，请重新选择。')
    await nextTick()
    compareHead.value?.focus({preventScroll:true})
    compareHead.value?.scrollIntoView({block:'start'})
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
  const ok=await store.write(async()=>{result=await api.applyReport(plan.token)},'已应用报告建议。',()=>{if(result)applyBody(result);closeGeneration(true)})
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
    <PageHeading v-show="!focused&&!generation&&!sending" title="日报 / 周报" summary="检查工作素材，整理报告草稿" glyph="report" tone="report"><UiButton :disabled="dirty||store.busy||isCurrent" @click="selectPeriod(store.kind,today())">当前周期</UiButton></PageHeading>
    <div v-show="!focused&&!generation&&!sending" class="period-bar">
      <UiSelect label="报告类型" :model-value="store.kind" :options="kindOptions" :disabled="dirty||store.busy" @update:model-value="selectPeriod($event,store.day)" />
      <UiDate label="报告日期" v-model="selectedDay" :clearable="false" :disabled="dirty||store.busy" @update:model-value="selectPeriod(store.kind, selectedDay)" />
      <div class="report-range"><span class="muted">统计周期</span><strong>{{ periodText }}</strong></div>
    </div>
    <div v-show="!generation" class="report-columns" :class="{'is-focused':focused||sending}" @keydown.esc="!$event.isComposing && (sending?closeSend():focused&&toggleFocus())">
    <section id="report-materials" class="content-panel">
      <ReportMaterials v-if="store.data" :key="store.kind+materials?.periodStart" :sheet="store.data.report.proof" :context="reportContext()" :dirty="dirty"/>
      <section v-if="reviews.length" class="report-reviews">
        <div class="section-heading"><h3>本期复盘 <small>{{ reviews.length }} 项</small></h3></div>
        <article v-for="review in reviews" :key="review.id" class="review-row"><strong>{{ review.projectName || '每日复盘' }}</strong><span class="muted">{{ review.occurredOn }}</span><p>{{ reviewText(review) }}</p></article>
      </section>
    </section>
    <section id="report-write" class="content-panel legacy-writing" @keydown="!sending&&saveShortcut($event)">
      <header class="draft-head">
        <h2 v-if="sending">发送到本人微信</h2>
        <span v-if="sending" class="muted">仅编辑本次发送内容，草稿不变</span>
        <template v-else><h2>报告草稿</h2>
        <span class="draft-state" :class="{changed:dirty,saved:!dirty&&revision}" role="status">{{ dirty?'未保存':revision?'已保存':'新草稿' }}</span>
        <UiButton class="focus-button" :aria-pressed="focused" :title="focused?'退出专注（Esc）':'隐藏素材，专注编辑正文'" @click="toggleFocus">
          <CoreIcon :name="focused?'collapseView':'expandView'"/>{{ focused?'退出专注':'专注编辑' }}
        </UiButton>
        </template>
      </header>
      <div v-if="focused||sending" class="draft-period">{{ store.kind==='weekly'?'周报':'日报' }} · {{ periodText }}</div>
      <div class="editor-frame">
        <textarea v-if="sending" v-model="sendText" aria-label="本次微信发送内容" :readonly="store.busy"/>
        <template v-else>
        <div class="report-tools">
          <div role="group" aria-label="正文操作">
            <UiButton class="generate" :disabled="dirty||writingLocked" @click="openGeneration()"><CoreIcon :name="revision?'refresh':'report'"/>{{ revision?'更新正文':'生成正文' }}</UiButton>
            <UiButton v-if="store.data?.report.canUndo" :disabled="dirty||writingLocked" @click="updateBody('undo')"><CoreIcon name="undo"/>撤销更新</UiButton>
          </div>
          <UiPopover v-if="canUseAi" class="assist" compact align-end label="写作工具" display="AI 写作"
            :disabled="dirty||writingLocked||!draft.trim()" :tooltip="dirty?'请先保存草稿':!draft.trim()?'请先填写正文':'润色、重写或扩写'">
            <template #leading><CoreIcon name="spark"/></template>
            <template #default="{close}">
              <div class="writing-options">
                <small>{{ selectionSize?'已选 '+selectionSize+' 字':'全文' }}</small>
                <span v-if="selectionSize">{{ excerpt }}{{ selectionSize>36?'…':'' }}</span>
                <button v-for="([mode,label]) in ([['polish','润色'],['rewrite','重写'],['expand','扩写']] as const)" :key="mode"
                  type="button" :data-initial-focus="mode==='polish'?'':undefined" @click="close();openGeneration(mode)">{{ label }}</button>
              </div>
            </template>
          </UiPopover>
        </div>
        <textarea ref="reportText" v-model="draft" aria-label="报告正文" :readonly="writingLocked" maxlength="300000" placeholder="整理本期工作内容…" @input="change" @select="readSelection" @selectionchange="readSelection" @keyup="readSelection" @mouseup="readSelection"></textarea>
        <div class="editor-status">
          <span>{{ dirty?saveHint+' 保存后可使用写作工具':selectionSize?'已选 '+selectionSize+' 字':canUseAi&&draft.trim()?'选中文字可单独润色、重写或扩写':'' }}</span>
          <span>{{ draft.length }} 字</span>
        </div>
        </template>
      </div>
      <footer v-if="!sending" class="legacy-actions">
        <div>
          <UiButton :disabled="!draft.trim()||store.busy" class="copy" @click="copyDraft"><CoreIcon name="copy"/>复制正文</UiButton>
          <UiButton v-if="connections?.mode==='local'&&connections.wechat?.outbound==='ready'" :disabled="dirty||store.busy||!draft.trim()" class="wechat" @click="openSend"><CoreIcon name="chat"/>发到微信</UiButton>
        </div>
        <div>
          <UiButton v-if="dirty" class="discard" :disabled="store.busy" @click="discard">放弃编辑</UiButton>
          <UiButton variant="primary" @click="save" aria-keyshortcuts="Meta+S Control+S" :title="'保存草稿（'+saveHint+'）'" :loading="store.busy && dirty" :disabled="writingLocked||!dirty">保存草稿</UiButton>
        </div>
      </footer>
      <WechatSendForm v-else :initial-text="sendText" :report-label="store.kind==='daily'?'日报':'周报'" @close="closeSend"/>
    </section>
    </div>
    <section v-if="generation" class="comparison" aria-label="报告生成" @keydown.esc="!generationWorking&&!store.busy&&closeGeneration()">
      <header ref="compareHead" tabindex="-1">
        <h2>{{ scope?.action || '生成正文' }}</h2>
        <strong v-if="scope&&generation.kind==='assist'">{{ scope.label }} · {{ generation.plan.text.length }} 字</strong>
        <span>{{ store.kind==='daily'?'日报':'周报' }} · {{ periodText }}</span>
        <UiButton :disabled="generationWorking||store.busy" @click="closeGeneration()">返回草稿</UiButton>
      </header>
      <div class="pair">
        <article>
          <h3>{{ generation.kind==='assist'?'原文':'当前草稿' }}</h3>
          <div v-if="generation.kind==='assist'" class="passage" tabindex="0">{{ scope?.before }}<mark>{{ generation.plan.text }}</mark>{{ scope?.after }}</div>
          <div v-else class="passage" tabindex="0">{{ draft||'暂无正文' }}</div>
        </article>
        <article class="proposal">
          <h3><CoreIcon name="spark"/>{{ generationOutput?'AI 建议 · '+generationOutput.length+' 字':generation.kind==='update'?'当前报告模板':'AI '+scope?.action }}</h3>
          <div v-if="generationOutput" class="passage" tabindex="0">{{ scope?.before }}<mark>{{ generationOutput }}</mark>{{ scope?.after }}</div>
          <div v-else-if="generation.kind==='update'" class="passage" tabindex="0">{{ generation.plan.template }}</div>
          <div v-else class="waiting" role="status">
            <strong>{{ generationWorking?'正在生成建议…':'确认高亮范围后生成建议' }}</strong>
            <span>建议将在这里显示，应用前不会改动原文。</span>
          </div>
        </article>
      </div>
      <footer>
        <div v-if="generationOutput">应用后将{{ scope?'替换高亮文字':'更新工作汇总区' }}并保存草稿。</div>
        <div v-else-if="destination">
          {{ scope?'高亮文字':'报告模板' }}{{ generation.plan.material?'和本期素材':'' }}将在确认生成后发送至 {{ destination.label }}（{{ destination.host }}）
          <details v-if="generation.plan.material"><summary>查看本期素材</summary><div class="passage">{{ generation.plan.material }}</div></details>
        </div>
        <span v-else>使用本期素材在本机生成正文。</span>
        <UiButton v-if="generation.kind==='update'&&!generationOutput" :disabled="generationWorking||store.busy" @click="localGeneration">按素材生成</UiButton>
        <UiButton v-if="destination&&!generationOutput" variant="primary" :loading="generationWorking" :disabled="!!generationError" @click="generate">{{ generationWorking?'生成中…':'确认 AI 生成' }}</UiButton>
        <UiButton v-if="generationOutput" variant="primary" :disabled="store.busy" @click="applyGeneration">应用并保存</UiButton>
      </footer>
      <p v-if="generationError" role="alert">{{ generationError }}</p>
    </section>
  </section>
</template>

<style scoped>
.legacy-writing textarea::selection{background:color-mix(in srgb,var(--amber) 40%,transparent)}
.writing-options span{width:180px;overflow-wrap:anywhere;padding:4px 10px 10px;color:var(--amber);font-size:12px}
.comparison{display:grid;gap:16px;min-width:0}
.comparison header,.comparison footer,.pair h3{display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:13px;color:var(--muted)}
.comparison header{scroll-margin:18px;outline:none}
.comparison h2{margin:0;font-size:21px;color:var(--text)}
.comparison header strong{color:var(--amber)}
.comparison header button{margin-left:auto}
.comparison footer>:first-child{flex:1 1 260px;min-width:0;overflow-wrap:anywhere}
.comparison summary{cursor:pointer;color:var(--accent);margin-top:6px}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.pair article{--tone:var(--amber);display:grid;grid-template-rows:auto 1fr;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface)}
.pair .proposal{--tone:var(--green)}
.pair h3{margin:0;padding:14px 18px;color:var(--tone);background:color-mix(in srgb,var(--tone) 8%,transparent);gap:6px}
.pair svg{width:16px;height:16px}
.passage,.waiting{padding:20px;line-height:1.95;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted);overflow:auto;max-height:56dvh}
.pair .passage{min-height:min(34dvh,300px);font-size:15px}
.passage mark{background:color-mix(in srgb,var(--tone) 16%,transparent);color:var(--text);padding-block:3px;box-decoration-break:clone}
.waiting{display:grid;place-content:center;text-align:center;font-size:13px}
.waiting strong{color:var(--text);font-size:15px}
@media(max-width:840px){.pair{grid-template-columns:minmax(0,1fr)}.pair .passage{min-height:0;max-height:29dvh}.passage,.waiting{padding:12px}}
.period-bar{display:grid;grid-template-columns:minmax(130px,190px) minmax(140px,190px) minmax(0,1fr);gap:14px;align-items:end;padding:18px;border:1px solid var(--line);background:var(--surface);border-radius:var(--radius)}
.report-range{display:grid;gap:10px;min-width:0;padding-bottom:8px}.report-range strong{overflow-wrap:anywhere;font-size:14px}
.report-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:16px}.report-columns>#report-materials{grid-column:1;grid-row:1}.report-columns>#report-write{grid-column:2;grid-row:1}
.report-reviews{border-top:1px solid var(--line);margin-top:16px;padding-top:12px}
@media(max-width:1050px){.report-columns{grid-template-columns:minmax(0,1fr)}.report-columns>#report-materials,.report-columns>#report-write{grid-column:1;grid-row:auto}.report-columns>#report-materials{order:-1}}
@media(max-width:600px){.period-bar{grid-template-columns:repeat(2,minmax(0,1fr));padding:12px;gap:9px}.report-range{grid-column:1/-1}}
.report-columns #report-materials{background:var(--surface-subtle)}
#report-write{container:draft / inline-size;display:grid;gap:14px}
.draft-head,.report-tools,.report-tools>div,.legacy-actions,.legacy-actions>div,.draft-state,.editor-status{display:flex;align-items:center}
.draft-head{gap:10px}
.draft-head h2{font-size:16px;margin:0}
.draft-state,.draft-period,.editor-status{color:var(--muted);font-size:12px}
.draft-state{gap:6px}
.draft-state:before{content:"";width:6px;height:6px;background:currentColor;border-radius:50%}
.saved{color:var(--green)}
.changed{color:var(--amber)}
.draft-period{margin-top:-10px}
.legacy-writing svg{width:16px;height:16px;flex:none}
.legacy-writing .ui-button{font-size:13px;min-height:34px;padding:6px 10px;font-weight:500}
.draft-head .focus-button,.report-tools .ui-button,.legacy-actions .discard{color:var(--muted);border:0;background:transparent}
.draft-head .focus-button{margin-left:auto;color:var(--aqua);background:color-mix(in srgb,var(--aqua) 9%,transparent)}
.draft-head .focus-button:hover,.report-tools button:enabled:hover,.legacy-actions .discard:hover{background:var(--active);color:var(--text)}
.editor-frame{min-width:0;border:1px solid var(--line-strong);border-radius:10px;background:#191923}
.editor-frame:has(textarea:focus){border-color:var(--accent)}
.report-tools{padding:7px 8px;gap:5px 10px;flex-wrap:wrap;border-radius:9px 9px 0 0;background:linear-gradient(110deg,#2d2740,var(--surface-raised) 55%,#30292c);border-bottom:1px solid var(--line)}
.report-tools>[role=group]{gap:2px;flex-wrap:wrap}
.report-tools .ui-button{min-height:32px;padding:5px 8px;color:#d9d7e6;border-radius:6px}
.report-tools .generate{background:var(--control-selected);color:var(--work-pending)}
.report-tools .generate:enabled:hover{background:#493867}
.report-tools .assist{margin-left:auto}
.assist :deep(.picker-trigger){color:var(--ai-tone);border-color:#765940;background:#403126;height:32px;gap:5px;padding:5px 9px;font-weight:600;font-size:13px}
.assist :deep(.picker-trigger:enabled:hover),.assist :deep(.picker-trigger.picker-open){background:#543e29;border-color:var(--ai-tone)}
.assist svg{width:16px;height:16px}
.writing-options{display:grid;gap:2px}
.writing-options small{padding:5px 10px;color:var(--muted)}
.writing-options button{border:0;background:none;color:var(--text);text-align:left;padding:8px 10px;border-radius:6px;cursor:pointer;font-size:13px}
.writing-options button:is(:hover,:focus-visible){background:#49392f;color:var(--ai-tone)}
.legacy-actions .copy svg{color:var(--work-info)}
.legacy-actions .wechat svg{color:var(--green)}
.legacy-writing textarea{width:100%;display:block;resize:vertical;min-height:210px;height:clamp(240px,calc(100dvh - 510px),600px);line-height:1.85;padding:15px 17px;border:0;border-radius:0;outline:none;background:none}
.editor-status{justify-content:space-between;gap:8px;padding:6px 14px 10px;font-variant-numeric:tabular-nums}
.editor-status span:last-child{white-space:nowrap}
.legacy-actions,.legacy-actions>div{gap:8px;flex-wrap:wrap}
.legacy-actions{justify-content:space-between;position:sticky;bottom:0;background:var(--surface);padding-block:8px;margin-block:-8px}
.legacy-actions>div:last-child{margin-left:auto}
.report-columns.is-focused{display:block}
.is-focused #report-materials{display:none}
.is-focused #report-write{max-width:960px;margin-inline:auto;border-color:var(--line-strong)}
.is-focused textarea{height:calc(100dvh - 354px);font-size:16px;padding-inline:clamp(14px,4vw,44px)}
@container draft (max-width:440px){
  .report-tools{gap:4px;justify-content:space-between}
  .report-tools .ui-button{padding-inline:6px}
  .legacy-actions .ui-button{font-size:12px;padding-inline:8px}
  .legacy-actions,.legacy-actions>div{gap:5px}
  .editor-status{font-size:11px}
}
@container draft (max-width:390px){
  .draft-head{gap:7px}
  .draft-head .focus-button{font-size:12px;padding:5px}
  .report-tools>[role=group]{justify-content:flex-start}
  .legacy-writing textarea{padding:12px}
}
@media(max-width:1050px){.report-columns:not(.is-focused) textarea{height:48dvh}}
</style>

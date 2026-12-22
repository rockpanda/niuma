<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import MeetingOutline from "../components/MeetingOutline.vue"
import WorkspaceIcon from "../components/WorkspaceIcon.vue"
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api/client'
import type { MeetingRow, MeetingDetail, MeetingPage, TaskInput } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { queryString, useIntakePage } from '../composables/useIntakePage'
import { archiveMonthLabel,groupIntakeRows } from '../composables/intake-archive'
import { formatDateTime } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import UiPopover from '../components/UiPopover.vue'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import SourceTasks from '../components/SourceTasks.vue'
import TaskEditor from '../components/TaskEditor.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import MeetingDownload from '../components/MeetingDownload.vue'
import HearingAssistant from '../components/HearingAssistant.vue'
import MeetingContent from '../components/MeetingContent.vue'
import {meetingReading} from '../composables/meeting-reading'
import MeetingSummary from '../components/MeetingSummary.vue'

const store=useWorkspace(),route=useRoute()
const q=ref(queryString(route.query.q)),month=ref(queryString(route.query.month))
const {result,detail,selected,loading,error,change,load}=useIntakePage<MeetingRow,MeetingDetail,MeetingPage>(
  ()=>api.meetings({focus:queryString(route.query.id),q:queryString(route.query.q),month:queryString(route.query.month),page:queryString(route.query.page,'1')}),
  api.meeting,
)
watch(()=>route.query,query=>{q.value=queryString(query.q);month.value=queryString(query.month)})
const records=ref(false)
const recordPanel=ref<HTMLElement>()
function focusRecordsButton(){
  recordPanel.value?.closest('.hearing-heading')?.querySelector<HTMLButtonElement>('.records-toggle')?.focus({preventScroll:true})
}
async function focusRecord(){
  records.value=true
  await nextTick()
  const panel=recordPanel.value
  const row=panel?.querySelector<HTMLButtonElement>('.intake-row.active')??panel?.querySelector<HTMLButtonElement>('button')
  row?.focus({preventScroll:true})
}
function dismissRecords(){
  records.value=false
  focusRecordsButton()
}
watch(records,(open,_,cleanup)=>{
  if(!open)return
  const outside=(event:Event)=>{
    if(event.target instanceof Element&&!event.target.closest('.hearing-list-panel,.records-toggle'))records.value=false
  }
  document.addEventListener('pointerdown',outside)
  document.addEventListener('focusin',outside)
  cleanup(()=>{
    document.removeEventListener('pointerdown',outside)
    document.removeEventListener('focusin',outside)
  })
})
function recordStamp(row:MeetingRow){
  const formatted=formatDateTime(row.recordedAt)
  const match=formatted.match(/^\d{4}\/(\d{2})\/(\d{2}) (.+)$/)
  // Hide only a redundant date prefix in the picker. Keep the full title in the document.
  const prefix=match&&match[1]+'-'+match[2]+' '
  const title=prefix&&row.title.startsWith(prefix)?row.title.slice(prefix.length).trim():row.title
  return {formatted,month:match?.[1],day:match?.[2],time:match?.[3]??formatted,title:title||row.title}
}
const focused=ref(false)
const taskCount=computed(()=>detail.value?.tasks.filter(task=>task.deletedAt===null).length??0)
const wordCount=computed(()=>detail.value?.summary.replace(/\s/g,'').length??0)
const reading=computed(()=>meetingReading(detail.value?.summary??''))
const sections=computed(()=>reading.value.sections)
async function copyMinutes(){
  if(!detail.value)return
  try{await navigator.clipboard.writeText(detail.value.summary);store.tell('纪要已复制。')}
  catch{store.tell('复制失败，请选中正文后手动复制。',true)}
}
async function selectMeeting(id:string){
  dismissRecords()
  change({id})
  await nextTick()
  window.scrollTo(0,0)
}
const mobileDetail=computed(()=>Boolean(selected.value)&&queryString(route.query.id)===selected.value&&!error.value)
const groupedRecords=computed(()=>groupIntakeRows(
  (result.value?.items??[]).map(row=>({...row,stamp:recordStamp(row)})),
  row=>row.recordedAt,'month',
))
const clearSearch=()=>change({q:undefined,month:undefined,page:undefined,id:undefined})
const months=computed(()=>[{value:'',label:'全部月份'},...(result.value?.months??[]).filter(row=>row.count>0).map(row=>({value:row.month,label:archiveMonthLabel(row.month)+'（'+row.count+'）'}))])
const download=ref<MeetingDetail|null>(null)
const mode=ref<'edit'|'task'|'delete'|null>(null)
const title=ref(''),summary=ref('')
const showRecords=computed(()=>!mode.value&&(records.value||!!error.value))
watch([showRecords,groupedRecords],()=>{
  const panel=recordPanel.value
  if(!panel||!showRecords.value)return
  const list=panel.querySelector<HTMLElement>('.hearing-records')
  const active=list?.querySelector<HTMLElement>('.active')
  if(list)list.scrollTop=active?Math.max(0,active.offsetTop-list.clientHeight/2):0
},{flush:'post'})
watch(selected,async (id,previous)=>{
  if(!previous||!id||records.value)return
  await nextTick()
  window.scrollTo(0,0)
})
// Hold the exact revision while editing; refreshes are paused until the editor closes.
const original=ref<MeetingDetail|null>(null)
function start(next:'edit'|'task'|'delete') {
  if(!detail.value||loading.value||store.busy||store.editing) return
  original.value=detail.value;title.value=detail.value.title;summary.value=detail.value.summary
  mode.value=next;store.editing=true
  if(next==='task')nextTick(()=>document.getElementById('meeting-top')?.scrollIntoView())
}
function close(){mode.value=null;original.value=null;store.editing=false}
function search(){
  records.value=true
  q.value=q.value.trim()
  change({q:q.value||undefined,month:month.value||undefined,page:undefined,id:undefined})
}
async function save(){
  const meeting=original.value
  if(meeting) await store.write(()=>api.updateMeeting(meeting,title.value,summary.value),'纪要已保存。',close)
}
async function remove(){
  const meeting=original.value
  if(meeting) await store.write(()=>api.deleteMeeting(meeting),'纪要已删除。',close)
}
async function create(draft:TaskInput,attachments?:AttachmentDraft){
  const meeting=original.value
  if(meeting) await store.write(()=>api.createMeetingTask(meeting.id,draft,attachments),'会议任务已创建。',close)
}
</script>
<template>
  <section class="page">
    <PageHeading title="AI 听记" :summary="loading?'正在读取…':(route.query.q||route.query.month?'找到 ':'')+(result?.total??0)+' 条听记'" glyph="mic" tone="knowledge" class="hearing-heading" @keydown.esc="records&&dismissRecords()">
      <form class="hearing-search" role="search" @submit.prevent="search">
        <div class="query-box"><WorkspaceIcon name="search"/><input v-model="q" type="search" aria-label="搜索会议内容" placeholder="搜索纪要、待办或标题" :disabled="store.editing||store.busy" maxlength="200"></div>
        <UiSelect compact label="按会议月份筛选" v-model="month" :options="months" :disabled="store.editing||store.busy" @update:model-value="search"/>
        <UiButton type="submit" variant="primary" :disabled="store.editing||store.busy">搜索</UiButton>
        <button v-if="route.query.q||route.query.month" type="button" class="text-link" :disabled="store.editing||store.busy" @click="clearSearch">清除搜索</button>
      </form>
      <UiButton class="records-toggle" :class="{'show-detail':mobileDetail}" aria-controls="meeting-records" :aria-expanded="showRecords" :disabled="store.editing||store.busy||!!error" @click="records=!records" @keydown.down.prevent="focusRecord">
        <WorkspaceIcon name="calendar"/>会议记录<svg class="record-chevron" aria-hidden="true" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </UiButton>
      <section ref="recordPanel" id="meeting-records" class="content-panel hearing-list-panel" :class="{expanded:showRecords,'show-detail':mobileDetail}" aria-label="会议记录">
        <div v-if="error" role="alert" class="workspace-notice is-error">{{ error }} <button type="button" class="text-link" @click="load">重试</button></div>
        <div class="intake-list hearing-records">
          <section v-for="group in groupedRecords" :key="group.key" class="hearing-month" :aria-label="group.label">
            <h3 v-if="result?.total!==1">{{ group.label }}<span></span></h3>
            <button v-for="row in group.rows" :key="row.id" type="button" class="intake-row" :class="{active:selected===row.id}" :aria-pressed="selected===row.id" :disabled="store.editing||store.busy" @click="selectMeeting(row.id)">
              <span class="record-date" aria-hidden="true">
                <template v-if="row.stamp.day"><small>{{ row.stamp.month }}月</small>{{ row.stamp.day }}</template>
                <WorkspaceIcon v-else name="calendar"/>
              </span>
              <span class="record-copy">
                <strong :title="row.title">{{ row.stamp.title }}</strong>
                <time :title="row.stamp.formatted" :aria-label="row.stamp.formatted"><WorkspaceIcon name="clock"/>{{ row.stamp.time }}</time>
              </span>
              <svg v-if="selected===row.id" aria-label="当前会议" viewBox="0 0 20 20"><path d="m4 10 4 4 8-9" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/></svg>
              <span v-if="route.query.q&&row.excerpt" class="intake-excerpt">{{ row.excerpt }}</span>
            </button>
          </section>
          <p v-if="!loading&&!result?.items.length" class="muted">没有匹配的会议记录。</p>
        </div>
        <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="change({page:String($event),id:undefined})" />
      </section>
    </PageHeading>
    <div class="hearing-archive" :class="{ 'show-detail':mobileDetail, reading:detail&&!mode, focused }">
      <div v-if="detail&&!mode" class="content-panel hearing-nav">
        <h2>纪要目录</h2>
        <MeetingOutline :key="detail.id" :sections="sections" :has-summary="reading.points.length>0" :task-count="taskCount"/>
      </div>
      <section v-if="detail" class="content-panel hearing-document" aria-label="听记详情">
        <header id="meeting-top" class="hearing-document-head">
          <div class="meeting-meta">
            <time><WorkspaceIcon name="calendar"/> {{ formatDateTime(detail.recordedAt) }}</time>
            <span v-for="stat in reading.stats" :key="stat">{{ stat }}</span><span v-if="!reading.stats.length">{{ sections.length }} 节</span><span>{{ wordCount }} 字</span>
          </div>
          <h2>{{ detail.title }}</h2>
          <div class="meeting-actions" v-if="!mode">
            <UiButton class="reading-toggle" :aria-pressed="focused" @click="focused=!focused">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path :d="focused?'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6':'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'"/></svg>
              {{ focused?'退出专注':'专注阅读' }}
            </UiButton>
            <a v-if="detail.sourceUrl" class="ui-button" :href="detail.sourceUrl" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>
            <UiButton :disabled="loading||store.editing||store.busy" @click="download=detail">下载纪要</UiButton>
            <UiPopover compact align-end label="更多纪要操作" display="更多" :disabled="loading||store.editing||store.busy" v-slot="{close:hide}">
              <div class="minutes-menu">
                <button @click="hide();copyMinutes()"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V3H3v13h2"/></svg>复制纪要</button>
                <button @click="hide();start('edit')"><svg viewBox="0 0 24 24"><path d="m4 16 13-13 4 4L8 20l-5 1zM14 6l4 4"/></svg>校对纪要</button>
                <button class="remove" @click="hide();start('delete')"><svg viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>删除纪要</button>
              </div>
            </UiPopover>
          </div>
        </header>
        <form v-if="mode==='edit'" class="editor-panel hearing-editor" @submit.prevent="save">
          <div class="section-heading"><h2>校对纪要</h2><UiButton :disabled="store.busy" @click="close">取消</UiButton></div>
          <UiField label="会议标题"><input v-model="title" required maxlength="240" :disabled="store.busy"></UiField>
          <UiField label="纪要正文"><textarea v-model="summary" rows="12" required maxlength="80000" :disabled="store.busy"></textarea></UiField>
          <div class="form-footer"><UiButton type="submit" variant="primary" :disabled="store.busy||!title.trim()||!summary.trim()">保存纪要</UiButton></div>
        </form>
        <section v-else-if="mode==='delete'" class="editor-panel hearing-editor"><h2>删除这条纪要？</h2><p class="muted">删除后停止同步，已关联的任务保留。</p><div class="form-footer"><UiButton :disabled="store.busy" @click="close">取消</UiButton><UiButton variant="danger" :disabled="store.busy" @click="remove">确认删除</UiButton></div></section>
        <div v-else-if="mode==='task'" class="hearing-editor"><TaskEditor heading="新建会议任务" :initial="{notes:detail.title}" @save="create" @cancel="close" /></div>
        <template v-else>
          <div class="hearing-document-grid">
            <section class="hearing-minutes" aria-label="纪要正文">
              <MeetingSummary v-if="reading.points.length" :key="detail.id+detail.revision" :reading="reading"/>
              <section v-for="(section,index) in sections" :key="section.id" :id="section.id" class="meeting-chapter">
                <h3><span aria-hidden="true">{{ String(index+1).padStart(2,'0') }}</span>{{ section.title }}</h3>
                <div v-if="!index&&reading.tags.length" class="topic-tags"><span v-for="tag in reading.tags" :key="tag">{{ tag }}</span></div>
                <MeetingContent :ranges="section.ranges" :lines="section.lines"/>
              </section>
              <EmptyState v-if="!sections.length" title="暂无纪要正文" />
            </section>
            <aside class="hearing-followup" id="meeting-tasks" aria-label="会议跟进"><SourceTasks :meeting-id="detail.id" :tasks="detail.tasks" heading="会议待办" empty-title="暂无会议待办"><template #actions><UiButton :disabled="loading||store.editing||store.busy" @click="start('task')">＋ 新建任务</UiButton></template></SourceTasks><HearingAssistant id="meeting-assistant" :meeting="detail"/></aside>
          </div>
        </template>
      </section>
      <section v-else class="content-panel hearing-document hearing-placeholder"><EmptyState icon="mic" :title="loading?'正在加载会议…':result?.total?'选择一条会议记录':'暂无会议记录'" :detail="result?.total?'查看纪要内容及关联任务。':'可按会议内容搜索或切换月份。'">
        <UiButton v-if="!loading && !result?.total && (route.query.q || route.query.month)" :disabled="store.editing||store.busy" @click="clearSearch">查看全部会议</UiButton>
      </EmptyState></section>
    </div>
    <MeetingDownload v-if="download" :meeting="download" @close="download=null" />
  </section>
</template>
<style scoped>
@media(max-width:340px){
  :global(body:has(.hearing-heading)){min-width:0}
  .records-toggle{padding-inline:8px;gap:4px}
}
 .hearing-nav{position:sticky;top:14px;max-height:calc(100dvh - 28px);display:flex;flex-direction:column;padding:10px;z-index:2}
.hearing-nav h2{margin:0 4px;padding:4px 0 10px;font-size:15px;border-bottom:1px solid var(--line)}
.records-toggle{gap:7px;min-height:36px;white-space:nowrap}
.records-toggle svg{width:15px;height:15px;color:var(--focus)}
.records-toggle[aria-expanded=true]{background:#302943;border-color:#706099;color:#ded4ff}
.records-toggle[aria-expanded=true] .record-chevron{transform:rotate(180deg)}
.hearing-heading,.hearing-heading :deep(.page-heading-actions){position:relative}
.hearing-list-panel{
  display:none;position:absolute;top:calc(100% + 8px);right:0;z-index:8;
  width:min(100%,380px);min-width:0;padding:6px;gap:8px;
  background:#201f29;border:1px solid #464358;border-radius:14px;
  box-shadow:0 14px 40px #08071166,0 3px 8px #0002;
  max-height:min(55dvh,480px);overflow:auto;
}
.hearing-list-panel.expanded{display:grid}
.hearing-archive:not(.reading){grid-template-columns:minmax(0,1fr)}
#meeting-top,.meeting-chapter,#meeting-tasks,#meeting-assistant{scroll-margin-top:16px}
.hearing-archive{display:grid;grid-template-columns:clamp(215px,21%,256px) minmax(0,1fr);gap:18px;align-items:start}
.hearing-heading{flex-wrap:wrap;align-items:center}
.query-box{position:relative;min-width:0}
.query-box svg{position:absolute;left:10px;top:10px;width:16px;height:16px;color:var(--muted);pointer-events:none}
.hearing-search{display:grid;grid-template-columns:minmax(0,250px) auto auto;align-items:center;gap:8px;min-width:0}
.hearing-search input{width:100%;min-width:0;height:36px;font-size:13px;padding:7px 10px 7px 33px;border:1px solid var(--line);border-radius:8px;background:var(--surface-subtle);color:inherit}
.hearing-search:has(.text-link){grid-template-columns:minmax(0,220px) auto auto auto}
.hearing-search .text-link{font-size:12px;white-space:nowrap}
.hearing-search :deep(button){min-height:36px}
@media(max-width:960px){
  .hearing-heading :deep(.page-heading-actions){width:100%}
  .hearing-search,.hearing-search:has(.text-link){flex:1;grid-template-columns:minmax(0,1fr) auto auto}
  .hearing-search .text-link{grid-column:1/-1;justify-self:end}
}
@media(max-width:720px){
  .hearing-search,.hearing-search:has(.text-link){order:1;flex:1 0 100%;gap:6px}
  .hearing-search:has(.text-link){grid-template-columns:minmax(0,1fr) auto auto auto}
  .hearing-search .text-link{grid-column:auto}
  .records-toggle{margin-left:auto}
  .hearing-list-panel{order:2}
}
@media(max-width:540px){
  .hearing-search,.hearing-search:has(.text-link){grid-template-columns:minmax(0,1fr) auto auto}
  .query-box{grid-column:1/-1}
  .hearing-search :deep(button){min-width:0}
  .hearing-search:not(:has(.text-link)){grid-template-columns:minmax(0,1fr) auto}
}
.hearing-records{position:relative;gap:10px;max-height:min(42dvh,380px);overflow:auto;padding:0;scrollbar-width:thin;overscroll-behavior:contain}
.hearing-month{display:grid;gap:3px;min-width:0}
.hearing-month h3{display:flex;align-items:center;gap:10px;margin:0;padding:4px 8px 6px;color:var(--muted);font-size:12px;font-weight:500}
.hearing-month h3 span{flex:1;height:1px;background:var(--line)}
.hearing-month .intake-row{
  display:grid;grid-template-columns:42px minmax(0,1fr) 20px;align-items:center;
  padding:10px;gap:5px 12px;border:0;background:transparent;font-size:12px;
}
.hearing-month .intake-row:hover:not(:disabled){background:#302e3b}
.hearing-month .intake-row.active{background:linear-gradient(100deg,#37304e,#2a2639)}
.record-date{display:grid;justify-items:center;align-content:center;border-radius:9px;background:#ffffff0a;color:var(--text);height:46px;font-size:18px;font-weight:650;line-height:1.15}
.record-date small{font-size:11px;font-weight:500;color:var(--muted);margin-bottom:2px}
.active .record-date{background:#bdaaff21;color:#e3dcff}
.active .record-date small{color:#cabbff}
.record-copy{display:grid;min-width:0;gap:4px}
.record-copy time{display:flex;gap:5px;align-items:center;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.record-copy time svg{width:13px;height:13px}
.intake-row>svg{width:19px;height:19px;color:#c0b1ff}
.hearing-month .intake-excerpt{grid-column:2/-1}
.hearing-document{min-width:0;padding:0;container-type:inline-size;--hearing-gutter:clamp(15px,2.6cqi,30px);background:#1c1a22}
.minutes-menu{display:grid;min-width:148px}
.minutes-menu button{display:flex;align-items:center;gap:10px;padding:10px 12px;font:inherit;color:var(--text);border:0;border-radius:6px;background:none;cursor:pointer}
.minutes-menu button:hover{background:#ffffff0d}
.minutes-menu svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linejoin:round}
.minutes-menu .remove{color:#ffadba;border-top:1px solid var(--line);margin-top:4px}
.topic-tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:15px}
.topic-tags span{color:#c9bdf8;background:#312c43;padding:3px 8px;border-radius:5px;font-size:12px}
.hearing-document-head{
  display:grid;gap:11px;padding:20px var(--hearing-gutter);border-radius:inherit;
  border-end-start-radius:0;border-end-end-radius:0;border-bottom:1px solid var(--line);
  background:url('../assets/meeting-wave.svg') right center / min(49%,510px) 100% no-repeat,
    linear-gradient(108deg,#282335,#242234 63%,#1e3039);
}
@container (max-width:760px){
  .hearing-document-head{background-position:right 10px top 11px,center;background-size:min(26%,135px) 34px,cover}
}
@container (max-width:335px){
  .hearing-document-head{background-size:0,cover}
}
.meeting-meta,.meeting-meta time{display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:#c9c4da;font-size:12px}
.meeting-meta span:before{content:'·';margin-right:8px;color:#998eac}
.hearing-document-head svg{width:15px;height:15px}
.hearing-document-head h2{font-size:clamp(20px,2.7cqi,28px);text-wrap:pretty;line-height:1.4;margin:0;overflow-wrap:anywhere}
.meeting-actions{padding:0;border:0;gap:5px}
.meeting-actions .ui-button,.meeting-actions :deep(.picker-trigger){font-size:13px;min-height:32px;height:auto;padding:5px 9px;border-color:transparent;background:transparent;color:#d5cee9}
.meeting-actions .reading-toggle{background:#403758;color:#e6dfff;gap:6px}
.meeting-actions .ui-button:hover,.meeting-actions :deep(.picker-trigger:hover){background:#4a4161;color:white}
.meeting-actions .reading-toggle[aria-pressed=true]{background:#234544;color:#9ceddb}
.meeting-actions :deep(.ui-popover){width:auto;min-width:0}
.hearing-document-grid{display:grid;gap:22px;padding:20px var(--hearing-gutter) 32px}
.hearing-followup,.hearing-minutes{min-width:0}
.hearing-followup{border-top:1px solid var(--line);padding-top:14px}
.hearing-minutes{max-width:56em;line-height:1.65;overflow-wrap:anywhere}
.hearing-minutes .meeting-chapter{margin:0;padding:0}
.hearing-minutes .meeting-chapter+.meeting-chapter{margin-top:26px;padding-top:22px;border-top:1px solid var(--line)}
.hearing-minutes .meeting-chapter h3{display:flex;align-items:baseline;gap:10px;margin:0 0 12px;font-size:19px;line-height:1.5;color:#f2eefc}
.meeting-chapter h3 span{font-size:14px;font-variant-numeric:tabular-nums;color:#b39aff}
.hearing-followup :deep(.source-task-row){position:relative;align-items:center;gap:6px}
.hearing-followup :deep(.source-task-row:hover strong){color:var(--focus)}
.hearing-followup :deep(.source-task-row .text-link){font-size:0;padding:4px}
.hearing-followup :deep(.source-task-row .text-link:before){content:'›';font-size:20px;color:var(--muted)}
.hearing-followup :deep(.source-task-row .text-link:after){content:'';position:absolute;inset:0}
.hearing-followup :deep(.source-task-row .text-link:focus-visible:after){outline:2px solid var(--focus)}
.hearing-followup :deep(.source-tasks .ui-button){min-height:30px;padding:4px 8px;color:var(--focus);font-size:12px}
.hearing-editor{margin:16px var(--hearing-gutter)}

.hearing-placeholder{padding:24px}
@container (min-width:730px){
  .hearing-document-grid{grid-template-columns:minmax(0,1fr) clamp(235px,28cqi,300px);align-items:start}
  .hearing-followup{border-top:0;padding-top:0;border-inline-start:1px solid var(--line);padding-inline-start:16px}
}
.focused .hearing-document-grid{grid-template-columns:minmax(0,1fr);max-width:880px;margin-inline:auto}
.focused .hearing-minutes{max-width:none}
.focused .hearing-minutes :deep(.minutes-content){font-size:17px;line-height:1.95}
.focused .hearing-followup{border-inline-start:0;padding-inline-start:0;border-top:1px solid var(--line);padding-top:24px}
.hearing-records{background:transparent}
@media(max-width:720px){
 .hearing-archive{grid-template-columns:minmax(0,1fr);gap:8px}
 .hearing-nav{top:0;padding:6px}
 .hearing-nav h2,.records-toggle:not(.show-detail),.hearing-archive:not(.show-detail){display:none}
 .hearing-list-panel{width:100%}
 .hearing-list-panel:not(.show-detail){display:grid;position:static;width:100%;max-height:none;box-shadow:none;z-index:auto}
 .hearing-list-panel:not(.show-detail) .hearing-records{max-height:none}
 .hearing-heading :deep(.page-heading-actions){display:contents}
 .hearing-heading :deep(.page-heading-identity){flex-basis:130px}
 .hearing-heading{display:flex;flex-direction:row;justify-content:space-between;align-items:center}
 #meeting-top,.meeting-chapter,#meeting-tasks,#meeting-assistant{scroll-margin-top:60px}
}
</style>

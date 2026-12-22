<script setup lang="ts">
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api/client'
import type { MeetingRow, MeetingDetail, MeetingPage, TaskInput } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { queryString, useIntakePage } from '../composables/useIntakePage'
import { archiveMonthLabel,groupIntakeRows } from '../composables/intake-archive'
import { formatDateTime } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import SourceTasks from '../components/SourceTasks.vue'
import TaskEditor from '../components/TaskEditor.vue'
import type {AttachmentDraft} from '../api/attachment-commands'
import MeetingDownload from '../components/MeetingDownload.vue'
import HearingAssistant from '../components/HearingAssistant.vue'
import {hearingSections} from '../composables/meeting-image.js'

const store=useWorkspace(),route=useRoute()
const q=ref(queryString(route.query.q)),month=ref(queryString(route.query.month))
const {result,detail,selected,loading,error,change,load}=useIntakePage<MeetingRow,MeetingDetail,MeetingPage>(
  ()=>api.meetings({q:queryString(route.query.q),month:queryString(route.query.month),page:queryString(route.query.page,'1')}),
  api.meeting,
)
watch(()=>route.query,query=>{q.value=queryString(query.q);month.value=queryString(query.month)})
const sections=computed(()=>hearingSections(detail.value?.summary??'').filter(section=>section.lines.length))
const lead=computed(()=>sections.value.find(section=>/结论|决策|共识|关键要点/.test(section.title)))
const bodySections=computed(()=>sections.value.filter(section=>section!==lead.value))
const mobileDetail=computed(()=>Boolean(selected.value)&&queryString(route.query.id)===selected.value&&!error.value)
const groupedRecords=computed(()=>groupIntakeRows(result.value?.items??[],row=>row.recordedAt,'month'))
const clearSearch=()=>change({q:undefined,month:undefined,page:undefined,id:undefined})
const months=computed(()=>[{value:'',label:'全部月份'},...(result.value?.months??[]).filter(row=>row.count>0).map(row=>({value:row.month,label:archiveMonthLabel(row.month)+'（'+row.count+'）'}))])
const download=ref<MeetingDetail|null>(null)
const mode=ref<'edit'|'task'|'delete'|null>(null)
const title=ref(''),summary=ref('')
// Hold the exact revision while editing; refreshes are paused until the editor closes.
const original=ref<MeetingDetail|null>(null)
function start(next:'edit'|'task'|'delete') {
  if(!detail.value||loading.value||store.busy||store.editing) return
  original.value=detail.value;title.value=detail.value.title;summary.value=detail.value.summary
  mode.value=next;store.editing=true
}
function close(){mode.value=null;original.value=null;store.editing=false}
function search(){change({q:q.value.trim()||undefined,month:month.value||undefined,page:undefined,id:undefined})}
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
    <PageHeading title="AI 听记" summary="查看会议纪要和原始听记，跟进会议待办。" glyph="mic" tone="knowledge"></PageHeading>
    <div class="hearing-counts" role="status">{{ result?.total ?? 0 }} 条听记 <span v-if="loading" class="muted">· 正在读取…</span></div>
    <div class="hearing-archive" :class="{ 'show-detail':mobileDetail }">
      <section class="content-panel hearing-list-panel" aria-label="会议记录">
        <h2>会议记录</h2>
        <form class="hearing-search" role="search" @submit.prevent="search">
          <div class="hearing-search-line"><input v-model="q" type="search" aria-label="搜索会议内容" placeholder="搜索纪要、待办或标题" :disabled="store.editing||store.busy" maxlength="200"><UiButton type="submit" :disabled="store.editing||store.busy">搜索</UiButton></div>
          <UiSelect label="按会议月份筛选" v-model="month" :options="months" :disabled="store.editing||store.busy" @update:model-value="change({month:month||undefined,page:undefined,id:undefined})" />
        </form>
        <div v-if="route.query.q||route.query.month" class="hearing-search-status"><span class="muted" role="status">{{ loading?'正在搜索…':result?.total?'已找到 '+result.total+' 条':'没有匹配的会议' }}</span><button type="button" class="text-link" :disabled="store.editing||store.busy" @click="clearSearch">清除搜索</button></div>
        <div v-if="error" role="alert" class="workspace-notice is-error">{{ error }} <button type="button" class="text-link" @click="load">重试</button></div>
        <div class="intake-list hearing-records">
          <section v-for="group in groupedRecords" :key="group.key" class="hearing-month" :aria-label="group.label">
            <h3>{{ group.label }}</h3>
            <button v-for="row in group.rows" :key="row.id" type="button" class="intake-row" :class="{active:selected===row.id}" :aria-pressed="selected===row.id" :disabled="store.editing||store.busy" @click="change({id:row.id})">
              <strong>{{ row.title }}</strong><time class="muted">{{ formatDateTime(row.recordedAt) }}</time>
              <span v-if="route.query.q&&row.excerpt" class="intake-excerpt">{{ row.excerpt }}</span>
            </button>
          </section>
          <p v-if="!loading&&!result?.items.length" class="muted">没有匹配的会议记录。</p>
        </div>
        <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="change({page:String($event),id:undefined})" />
      </section>
      <UiButton v-if="mobileDetail" class="hearing-back" :disabled="store.editing||store.busy" @click="change({id:undefined})">‹ 会议记录</UiButton>
      <section v-if="detail" class="content-panel hearing-document" aria-label="听记详情">
        <header class="hearing-document-head">
          <time class="muted">▣ {{ formatDateTime(detail.recordedAt) }}</time><h2>{{ detail.title }}</h2>
          <div class="meeting-actions">
            <a v-if="detail.sourceUrl" class="ui-button" :href="detail.sourceUrl" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>
            <UiButton :disabled="loading||store.editing||store.busy" @click="start('edit')">校对纪要</UiButton>
            <UiButton variant="danger" :disabled="loading||store.editing||store.busy" @click="start('delete')">删除纪要</UiButton>
            <UiButton class="hearing-download-action" variant="primary" :disabled="loading||store.editing||store.busy" @click="download=detail">纪要下载</UiButton>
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
          <section v-if="lead" :id="lead.id" class="hearing-lead"><h3>{{ lead.title }}</h3><p v-if="lead.ranges?.length" class="muted">回听 {{ lead.ranges.join(' · ') }}</p><p v-for="(line,index) in lead.lines" :key="index">{{ line.replaceAll('**','') }}</p></section>
          <div class="hearing-document-grid">
            <aside class="hearing-followup" id="meeting-tasks" aria-label="会议跟进"><SourceTasks :tasks="detail.tasks" heading="会议待办" empty-title="暂无会议待办"><template #actions><UiButton :disabled="loading||store.editing||store.busy" @click="start('task')">＋ 手动创建任务</UiButton></template></SourceTasks><HearingAssistant :meeting="detail"/></aside>
            <section class="hearing-minutes"><h3>纪要正文</h3><section v-for="section in bodySections" :key="section.id" :id="section.id" class="meeting-chapter"><h4 v-if="section.title">{{ section.title }}</h4><p v-if="section.ranges?.length" class="muted">回听 {{ section.ranges.join(' · ') }}</p><p v-for="(line,index) in section.lines" :key="index" class="meeting-text">{{ line.replaceAll('**','') }}</p></section><EmptyState v-if="!sections.length" title="暂无纪要正文" /><p v-else-if="!bodySections.length" class="muted">纪要已在上方要点中展示。</p></section>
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
.hearing-counts{font-size:13px;color:var(--muted)}
.hearing-archive{display:grid;grid-template-columns:clamp(195px,24%,254px) minmax(0,1fr);gap:18px;align-items:start}
.hearing-list-panel{display:grid;gap:8px;padding:13px}
.hearing-list-panel h2{font-size:16px;margin:0}
.hearing-search{display:grid;gap:6px}
.hearing-search-line{display:flex;gap:4px;align-items:center;min-width:0}
.hearing-search-line input{width:100%;min-width:0;font-size:12px;padding:7px 8px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:inherit}
.hearing-search-line .ui-button{min-height:32px;font-size:12px;padding:4px 7px}
.hearing-search-status{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;font-size:12px}
.hearing-records{gap:9px;max-height:min(62dvh,620px)}
.hearing-month{display:grid;gap:3px;min-width:0}
.hearing-month+.hearing-month{border-top:1px solid var(--line);padding-top:5px}
.hearing-month h3{margin:0;padding:5px 8px;color:var(--muted);font-size:11px}
.hearing-month .intake-row{padding:7px 8px;gap:4px;border-color:transparent;background:transparent;font-size:12px}
.hearing-month .intake-row.active,.hearing-month .intake-row:hover{border-color:#66558e;background:#2e2644}
.hearing-month .intake-row strong{font-size:13px}
.hearing-document{min-width:0;padding:0;container-type:inline-size;--hearing-gutter:clamp(18px,3.8cqi,47px);background:#1c1a22}
.hearing-document-head{display:grid;gap:15px;padding:29px var(--hearing-gutter) 22px;border-radius:inherit;border-end-start-radius:0;border-end-end-radius:0;background:linear-gradient(115deg,#2a2335,#201c29 80%)}
.hearing-document-head h2{font-size:clamp(25px,4.6cqi,45px);line-height:1.29;margin:0;overflow-wrap:anywhere}
.hearing-download-action{margin-inline-start:auto}
.hearing-lead{display:grid;gap:7px;margin:23px var(--hearing-gutter) 0;padding-inline-start:clamp(11px,2.4cqi,22px);border-inline-start:2px solid #cfa784;overflow-wrap:anywhere}
.hearing-lead h3{font-size:13px;color:#e0bfa2;margin:0}
.hearing-lead p{margin:0;font-size:15px;line-height:1.65}
.hearing-document-grid{display:grid;gap:23px;padding:25px var(--hearing-gutter) 35px}
.hearing-followup,.hearing-minutes{min-width:0}
.hearing-minutes{border-top:1px solid var(--line);padding-top:19px}
.hearing-minutes h3{font-size:18px;margin:0}
.hearing-minutes h4{font-size:16px;color:#e2d8ff;margin:0}
.hearing-editor{margin:16px var(--hearing-gutter)}
.hearing-back{display:none}
.hearing-placeholder{padding:24px}
@container (min-width:730px){
  .hearing-document-grid{grid-template-columns:minmax(0,1.45fr) minmax(235px,1fr);align-items:start}
  .hearing-minutes{grid-area:1/1;border-top:0;padding-top:0}
  .hearing-followup{grid-area:1/2;border-inline-start:1px solid var(--line);padding-inline-start:20px}
}
@media(max-width:720px){
 .hearing-archive{grid-template-columns:minmax(0,1fr);gap:8px}
 .hearing-archive:not(.show-detail) .hearing-document,.hearing-archive.show-detail .hearing-list-panel{display:none}
 .hearing-archive.show-detail .hearing-back{display:inline-flex;justify-self:start}
}
.hearing-records{background:var(--surface-subtle)}
.hearing-document-head{border-bottom:1px solid var(--line);padding-bottom:14px}
.hearing-minutes{max-width:74ch;line-height:1.85;overflow-wrap:anywhere}
.hearing-minutes h3{color:var(--focus);font-size:var(--section-size)}
.hearing-minutes p{line-height:1.85}
</style>

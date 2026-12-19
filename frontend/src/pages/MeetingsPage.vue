<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api/client'
import type { MeetingRow, MeetingDetail, MeetingPage, TaskInput } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import { queryString, useIntakePage } from '../composables/useIntakePage'
import { formatDateTime,monthLabel } from '../composables/dates'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'
import SourceTasks from '../components/SourceTasks.vue'
import TaskEditor from '../components/TaskEditor.vue'
import MeetingDownload from '../components/MeetingDownload.vue'
import {hearingSections} from '../composables/meeting-image.js'

const store=useWorkspace(),route=useRoute()
const q=ref(queryString(route.query.q)),month=ref(queryString(route.query.month))
const {result,detail,selected,loading,error,change}=useIntakePage<MeetingRow,MeetingDetail,MeetingPage>(
  ()=>api.meetings({q:queryString(route.query.q),month:queryString(route.query.month),page:queryString(route.query.page,'1')}),
  api.meeting,
)
watch(()=>route.query,query=>{q.value=queryString(query.q);month.value=queryString(query.month)})
const sections=computed(()=>hearingSections(detail.value?.summary??'').filter(section=>section.lines.length))
const months=computed(()=>[{value:'',label:'全部月份'},...(result.value?.months??[]).map(row=>({value:row.month,label:(row.month==='unknown'?'日期待核对':monthLabel(row.month))+'（'+row.count+'）'}))])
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
function search(){change({q:q.value.trim()||undefined,month:undefined,page:undefined,id:undefined})}
async function save(){
  const meeting=original.value
  if(meeting) await store.write(()=>api.updateMeeting(meeting,title.value,summary.value),'纪要已保存。',close)
}
async function remove(){
  const meeting=original.value
  if(meeting) await store.write(()=>api.deleteMeeting(meeting),'纪要已删除。',close)
}
async function create(draft:TaskInput){
  const meeting=original.value
  if(meeting) await store.write(()=>api.createMeetingTask(meeting.id,draft),'会议任务已创建。',close)
}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>AI 听记</h1><p class="muted">会议纪要与待办</p></div></div>
    <div class="intake-layout">
      <section class="content-panel intake-sidebar">
        <div class="section-heading"><h2>会议记录 <small>{{ result?.total ?? 0 }} 条</small></h2><span v-if="loading" class="muted">加载中…</span></div>
        <form class="intake-search" @submit.prevent="search"><UiField label="搜索纪要"><input v-model="q" type="search" placeholder="搜索发言内容、议题或关键字" :disabled="store.editing||store.busy" maxlength="200"></UiField><UiButton type="submit" :disabled="store.editing||store.busy">搜索</UiButton></form>
        <UiSelect label="会议月份" v-model="month" :options="months" :disabled="store.editing||store.busy" @update:model-value="change({month:month||undefined,page:undefined,id:undefined})" />
        <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
        <div class="intake-list">
          <button v-for="row in result?.items??[]" :key="row.id" type="button" class="intake-row" :class="{active:selected===row.id}" :disabled="store.editing||store.busy" @click="change({id:row.id})">
            <strong>{{ row.title }}</strong><span class="muted">{{ formatDateTime(row.recordedAt) }}</span>
            <span class="intake-excerpt">{{ row.excerpt }}</span>
            <span class="intake-meta"><span>待完成 {{ row.pending }}</span><span>已完成 {{ row.completed }}</span></span>
          </button>
          <p v-if="!loading&&!result?.items.length" class="muted">没有匹配的会议记录。</p>
        </div>
        <PaginationBar v-if="result" :page="result.page" :pages="result.pages" :total="result.total" :disabled="store.editing||store.busy" @change="change({page:String($event),id:undefined})" />
      </section>
      <div v-if="detail" class="intake-detail">
        <section class="content-panel meeting-header">
          <p class="muted">▣ {{ formatDateTime(detail.recordedAt) }}</p><h2>{{ detail.title }}</h2>
          <div class="meeting-actions">
            <a v-if="detail.sourceUrl" class="ui-button" :href="detail.sourceUrl" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>
            <UiButton :disabled="loading||store.editing||store.busy" @click="start('edit')">校对纪要</UiButton>
            <UiButton variant="danger" :disabled="loading||store.editing||store.busy" @click="start('delete')">删除纪要</UiButton>
            <UiButton :disabled="loading||store.editing||store.busy" @click="start('task')">＋ 创建任务</UiButton>
            <UiButton variant="primary" :disabled="loading||store.editing||store.busy" @click="download=detail">纪要下载</UiButton>
          </div>
        </section>
        <form v-if="mode==='edit'" class="editor-panel" @submit.prevent="save">
          <div class="section-heading"><h2>校对纪要</h2><UiButton :disabled="store.busy" @click="close">取消</UiButton></div>
          <UiField label="会议标题"><input v-model="title" required maxlength="240" :disabled="store.busy"></UiField>
          <UiField label="纪要正文"><textarea v-model="summary" rows="12" required maxlength="80000" :disabled="store.busy"></textarea></UiField>
          <div class="form-footer"><UiButton type="submit" variant="primary" :disabled="store.busy||!title.trim()||!summary.trim()">保存纪要</UiButton></div>
        </form>
        <section v-else-if="mode==='delete'" class="editor-panel"><h2>删除这条纪要？</h2><p class="muted">删除后停止同步，已关联的任务保留。</p><div class="form-footer"><UiButton :disabled="store.busy" @click="close">取消</UiButton><UiButton variant="danger" :disabled="store.busy" @click="remove">确认删除</UiButton></div></section>
        <TaskEditor v-else-if="mode==='task'" heading="新建会议任务" :initial="{notes:detail.title}" @save="create" @cancel="close" />
        <section v-else class="content-panel meeting-body"><h2>纪要正文</h2><section v-for="section in sections" :key="section.id" class="meeting-chapter"><h3 v-if="section.title">{{ section.title }}</h3><p v-if="section.ranges?.length" class="muted">回听 {{ section.ranges.join(' · ') }}</p><p v-for="(line,index) in section.lines" :key="index" class="meeting-text">{{ line.replaceAll('**','') }}</p></section><EmptyState v-if="!sections.length" title="暂无纪要正文" /></section>
        <div class="content-panel"><SourceTasks :tasks="detail.tasks"/></div>
      </div>
      <section v-else class="content-panel"><EmptyState :title="result?.total?'选择一条会议记录':'暂无会议记录'" :detail="result?.total?'查看纪要内容及关联任务。':'可按会议内容搜索或切换月份。'" /></section>
    </div>
    <MeetingDownload v-if="download" :meeting="download" @close="download=null" />
  </section>
</template>

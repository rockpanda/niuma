<script setup lang="ts">
import WorkspaceIcon from './WorkspaceIcon.vue'
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import {computed,onUnmounted,ref,watch} from 'vue'
import {hearingEvidence,type HearingMode} from '../composables/hearing-assistant'
import type {MeetingDetail} from '../api/types'
import {requestWorkspaceJson} from '../api/transport'
import UiButton from './UiButton.vue'
const props=defineProps<{meeting:MeetingDetail}>()
const question=ref(''),mode=ref<HearingMode|null>(null),submitted=ref(''),answer=ref(''),pending=ref(false),error=ref('')
let epoch=0,controller:AbortController|undefined
const groups=computed(()=>mode.value?hearingEvidence(props.meeting,mode.value,submitted.value):[])
function clear(){epoch++;controller?.abort();controller=undefined;pending.value=false;mode.value=null;answer.value='';error.value=''}
watch([()=>props.meeting.id,()=>props.meeting.revision,()=>props.meeting.aiSummary?.target],()=>{clear();question.value=''})
onUnmounted(clear)
function jump(id:string){document.getElementById(id)?.scrollIntoView({block:'start'})}
function local(next:HearingMode){clear();submitted.value=question.value.trim();mode.value=next}
async function model(ask=false){
  const meeting=props.meeting,target=meeting.aiSummary,q=question.value.trim()
  if(!target||pending.value||ask&&!q)return
  if(!await confirmAction('仅将当前纪要标题、正文'+(ask?'及问题':'')+'发送到 '+target.label+'（'+target.host+'），结果仅供核对，不修改纪要。确认继续？'))return
  if (meeting !== props.meeting) return
  clear();const n=++epoch;pending.value=true;controller=new AbortController()
  try{const result=await requestWorkspaceJson<{text:string}>('/api/meetings/model-summary',{id:meeting.id,revision:meeting.revision,target:target.target,...(ask?{question:q}:{})},{signal:controller.signal});if(n===epoch)answer.value=result.text}
  catch(cause){if(n===epoch)error.value=cause instanceof Error?cause.message:'提炼失败，请重试。'}
  finally{if(n===epoch){pending.value=false;controller=undefined}}
}
</script>
<template>
  <section class="hearing-assistant-panel">
    <div class="section-heading"><h3><WorkspaceIcon name="chat"/>提炼与问询</h3><UiButton v-if="pending||mode||answer||error" @click="clear">{{ pending?'取消等待':'收起结果' }}</UiButton></div>
    <div class="assistant-actions"><UiButton @click="local('insights')">洞察</UiButton><UiButton @click="local('summary')">重点</UiButton><UiButton @click="local('followups')">跟进</UiButton></div>
    <form class="assistant-question" @submit.prevent="local('question')"><input v-model="question" aria-label="向当前听记提问" required maxlength="200" :placeholder="meeting.aiSummary?'输入关键词或问题':'输入关键词查找原文'"><UiButton variant="primary" type="submit">查找</UiButton></form>
    <div v-if="meeting.aiSummary" class="assistant-actions"><UiButton :disabled="pending" @click="model()">用模型提炼</UiButton><UiButton :disabled="pending||!question.trim()" @click="model(true)">模型问询</UiButton></div>
    <p v-if="pending" role="status">正在提炼，不修改原纪要…</p>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="answer" class="assistant-answer">{{ answer }}</p>
    <section v-for="group in groups" :key="group.title"><h4>{{ group.title }}</h4><p v-if="!group.items.length" class="muted">纪要暂无相关依据。</p><ul v-else><li v-for="item in group.items" :key="item.text">{{ item.text }}<a v-if="item.id" href="#" class="text-link" @click.prevent="jump(item.id)">{{ item.title }} ›</a></li></ul></section>
  </section>
</template>
<style scoped>
.hearing-assistant-panel{display:grid;margin-top:16px;border:1px solid #413c52;min-width:0}.assistant-actions{display:flex;flex-wrap:wrap;gap:6px}.assistant-question{display:flex;gap:6px}.assistant-question input{flex:1;min-width:0}.assistant-answer{white-space:pre-wrap;overflow-wrap:anywhere}.hearing-assistant-panel ul{padding-left:18px;margin:8px 0}.hearing-assistant-panel li{margin-bottom:8px;overflow-wrap:anywhere}.hearing-assistant-panel li a{display:block;font-size:12px}
.hearing-assistant-panel{background:linear-gradient(135deg,#242232,#1e202b);border-radius:12px;padding:14px;gap:12px}
.hearing-assistant-panel h3{display:flex;align-items:center;gap:7px;font-size:15px;margin:0}
.hearing-assistant-panel h3 svg{width:17px;height:17px;color:var(--aqua)}
.hearing-assistant-panel .ui-button{font-size:12px;padding:5px 8px;min-height:31px}
.assistant-actions .ui-button{flex:1;white-space:nowrap;color:#d8cdfb;background:#312d42;border:1px solid #484156}
.assistant-question input{background:var(--surface-subtle);color:var(--text);border:1px solid var(--line);padding:8px;border-radius:7px;font-size:13px}
.hearing-assistant-panel h4{margin:0}
.hearing-assistant-panel section,.assistant-answer{line-height:1.75;font-size:14px}
</style>

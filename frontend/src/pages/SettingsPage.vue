<script setup lang="ts">
import { computed,nextTick,onUnmounted,ref,watch } from 'vue'
import {useRoute} from 'vue-router'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import NotificationPlanSettings from '../components/NotificationPlanSettings.vue'
import AgentSettings from '../components/AgentSettings.vue'
import ModelSettings from '../components/ModelSettings.vue'
import ChannelConnectionsSettings from '../components/ChannelConnectionsSettings.vue'
import WorkspaceBackupSettings from '../components/WorkspaceBackupSettings.vue'

const emit=defineEmits<{close:[]}>()
const preferences=usePreferences(),store=useWorkspace()
const desktop=typeof document!=='undefined'&&document.body.dataset.niumaLocalLaunch==='true'
const tabs=[{key:'workspace',label:'工作区',icon:'panels'},{key:'notify',label:'消息与通知',icon:'bell'},{key:'ai',label:'AI 模型',icon:'grid'},{key:'backup',label:'数据与备份',icon:'archive'},...(desktop?[{key:'agents',label:'Agent 接入',icon:'grid'}] as const:[])] as const
type Tab=typeof tabs[number]['key']
const route=useRoute()
const current=ref<Tab>(tabs.some(t=>t.key===route.query.section)?route.query.section as Tab:'workspace')
const name=ref(preferences.settings.workspaceName),stats=ref(preferences.settings.showStats),side=ref(preferences.settings.showSidebar)
const dirty=computed(()=>name.value!==preferences.settings.workspaceName||stats.value!==preferences.settings.showStats||side.value!==preferences.settings.showSidebar)
const planDirty=ref(false),modelDirty=ref(false),channelDirty=ref(false),backupDirty=ref(false)
const notifyView=ref<'plans'|'connections'>(route.query.view==='connections'?'connections':'plans')
const anyDirty=computed(()=>dirty.value||planDirty.value||modelDirty.value||channelDirty.value||backupDirty.value)
watch(anyDirty,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{if(anyDirty.value)store.editing=false})
const status=ref('')
function cancel(){name.value=preferences.settings.workspaceName;stats.value=preferences.settings.showStats;side.value=preferences.settings.showSidebar;store.editing=false}
function save(){
  if(!name.value.trim())return
  preferences.save({workspaceName:name.value.trim(),showStats:stats.value,showSidebar:side.value,showCounts:preferences.settings.showCounts})
  cancel()
  status.value=preferences.storageAvailable?'设置已保存。':'浏览器存储暂不可用，设置仅本次会话生效。'
}
function select(tab:Tab){if(anyDirty.value||store.busy)return;current.value=tab;status.value=''}
async function moveTab(event:KeyboardEvent){
 const i=tabs.findIndex(t=>t.key===current.value)
 const next=event.key==='ArrowRight'||event.key==='ArrowDown'?(i+1)%tabs.length:
  event.key==='ArrowLeft'||event.key==='ArrowUp'?(i+tabs.length-1)%tabs.length:
  event.key==='Home'?0:event.key==='End'?tabs.length-1:-1
 if(next<0)return
 event.preventDefault();if(anyDirty.value||store.busy)return;const tab=tabs[next];select(tab.key)
 await nextTick();document.getElementById('classic-setting-'+tab.key)?.focus()
}
</script>
<template>
  <section class="classic-settings">
    <header class="section-heading"><h1>个人设置</h1><button type="button" class="classic-icon" aria-label="关闭" @click="emit('close')"><WorkspaceIcon name="close"/></button></header>
    <div class="settings-layout">
      <div role="tablist" aria-label="设置分类" class="settings-nav" @keydown="moveTab">
        <template v-for="tab in tabs" :key="tab.key">
        <span v-if="tab.key==='workspace'||tab.key==='ai'" class="settings-group" aria-hidden="true">{{ tab.key==='workspace'?'常用设置':'高级设置' }}</span>
        <button :id="'classic-setting-'+tab.key" type="button" role="tab" :tabindex="current===tab.key?0:-1" :aria-selected="current===tab.key" :disabled="(anyDirty||store.busy)&&current!==tab.key" aria-controls="classic-settings-panel" @click="select(tab.key)"><WorkspaceIcon :name="tab.icon"/>{{ tab.label }}</button>
        </template>
      </div>
      <div :key="current" data-picker-scroll id="classic-settings-panel" role="tabpanel" :aria-labelledby="'classic-setting-'+current" class="settings-pane">
        <template v-if="current==='workspace'">
          <h2>工作区偏好</h2><p class="muted">调整工作区名称和今日页的显示。</p>
          <form id="classic-preferences-form" @submit.prevent="save">
            <label class="settings-row"><span>工作区名称</span><input v-model="name" maxlength="30" required :aria-invalid="!name.trim()"></label>
            <p v-if="!name.trim()" class="field-error" role="alert">请输入工作区名称</p>
            <label class="settings-row"><span>显示任务统计</span><span class="toggle-control"><input v-model="stats" type="checkbox"><span aria-hidden="true"/></span></label>
            <label class="settings-row"><span>在今日页显示日历和交付节点</span><span class="toggle-control"><input v-model="side" type="checkbox"><span aria-hidden="true"/></span></label>
          </form>
        </template>
        <template v-else-if="current==='notify'">
          <div class="settings-subnav" role="group" aria-label="消息与通知">
            <UiButton :variant="notifyView==='plans'?'primary':'secondary'" :disabled="(anyDirty||store.busy)&&notifyView!=='plans'" @click="notifyView='plans'">通知计划</UiButton>
            <UiButton :variant="notifyView==='connections'?'primary':'secondary'" :disabled="(anyDirty||store.busy)&&notifyView!=='connections'" @click="notifyView='connections'">消息接入</UiButton>
          </div>
          <NotificationPlanSettings v-if="notifyView==='plans'" @dirty="planDirty=$event"/>
          <ChannelConnectionsSettings v-else @dirty="channelDirty=$event"/>
        </template>
        <ModelSettings v-else-if="current==='ai'" @dirty="modelDirty=$event"/>
        <AgentSettings v-else-if="current==='agents'"/>
        <WorkspaceBackupSettings v-else @dirty="backupDirty=$event"/>
      </div>
    </div>
    <footer class="settings-footer">
      <p class="muted" role="status">{{ channelDirty?'请先完成或取消接入操作。':anyDirty?'有未保存的修改。':status }}</p>
      <UiButton v-if="dirty" @click="cancel">取消</UiButton><UiButton v-else :disabled="anyDirty||store.busy" @click="emit('close')">关闭</UiButton>
      <UiButton v-if="dirty" variant="primary" type="button" :disabled="!name.trim()" @click="save">保存设置</UiButton>
    </footer>
  </section>
</template>
<style scoped>
.classic-settings h1{font-size:17px}
.settings-layout{display:grid;grid-template-columns:150px minmax(0,1fr);gap:12px}
.settings-group{font-size:var(--caption-size);font-weight:600;color:var(--muted);padding:6px 8px}
.settings-group:not(:first-child){margin-top:10px;border-top:1px solid var(--line);padding-top:14px}
@media(max-width:570px){.settings-group{display:none}}
.settings-nav{display:flex;flex-direction:column;gap:4px;min-width:0}
.settings-nav button{display:flex;align-items:center;gap:7px;color:#bdb7cb;background:transparent;border:0;border-radius:8px;text-align:left;padding:9px 8px}
.settings-nav button:hover,.settings-nav button[aria-selected=true]{background:#2b2440;color:#e0d4ff}
.settings-pane{min-width:0;padding:16px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}
.settings-pane .muted{margin:7px 0 12px}
.settings-row{padding:12px 0}
.settings-row input:not([type=checkbox]){max-width:220px}
.settings-row input[aria-invalid=true]{border-color:var(--red)}
.settings-subnav{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}
.settings-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px}
.settings-footer p{margin-right:auto;min-width:0;overflow-wrap:anywhere}
.settings-footer{flex-wrap:wrap}
.settings-nav button{min-height:36px}
@media(min-height:480px){
  .settings-layout{min-height:0;grid-template-rows:minmax(0,1fr)}
  .settings-pane,.settings-nav{overflow:auto;overscroll-behavior:contain;scroll-padding:16px;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
  .settings-footer,header{flex:none}
  .settings-pane{scrollbar-gutter:stable}
  .settings-pane:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
}
@media(max-width:570px) and (min-height:480px){
  .settings-layout{grid-template-rows:auto minmax(0,1fr)}
  .settings-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
  .settings-nav button{justify-content:center;white-space:nowrap;font-size:12px}
}
@media(max-width:400px) and (min-height:480px){
  .settings-nav button :deep(svg){display:none}
}
@media(max-width:570px){
  .settings-pane{padding:12px}
  .settings-footer p:empty{display:none}
  .settings-footer p:not(:empty){flex:1 1 80px;font-size:12px}
}
@media(max-width:570px){.settings-layout{grid-template-columns:1fr}.settings-nav{flex-direction:row;flex-wrap:wrap}.settings-nav button{padding:6px}.settings-row input:not([type=checkbox]){max-width:150px}}
</style>

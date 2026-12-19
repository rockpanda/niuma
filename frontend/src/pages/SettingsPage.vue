<script setup lang="ts">
import { computed,nextTick,onUnmounted,ref,watch } from 'vue'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'

const emit=defineEmits<{close:[]}>()
const preferences=usePreferences(),store=useWorkspace()
const tabs=[{key:'workspace',label:'工作区',icon:'panels'},{key:'notify',label:'消息与通知',icon:'bell'},{key:'ai',label:'AI 模型',icon:'grid'},{key:'backup',label:'数据与备份',icon:'archive'}] as const
type Tab=typeof tabs[number]['key']
const current=ref<Tab>('workspace')
const name=ref(preferences.settings.workspaceName),stats=ref(preferences.settings.showStats),side=ref(preferences.settings.showSidebar)
const dirty=computed(()=>name.value!==preferences.settings.workspaceName||stats.value!==preferences.settings.showStats||side.value!==preferences.settings.showSidebar)
watch(dirty,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{if(dirty.value)store.editing=false})
const status=ref('')
function cancel(){name.value=preferences.settings.workspaceName;stats.value=preferences.settings.showStats;side.value=preferences.settings.showSidebar;store.editing=false}
function save(){
  if(!name.value.trim())return
  preferences.save({workspaceName:name.value.trim(),showStats:stats.value,showSidebar:side.value,showCounts:preferences.settings.showCounts})
  cancel()
  status.value=preferences.storageAvailable?'设置已保存。':'浏览器存储暂不可用，设置仅本次会话生效。'
}
function select(tab:Tab){current.value=tab;status.value=''}
async function moveTab(event:KeyboardEvent){
 const i=tabs.findIndex(t=>t.key===current.value)
 const next=event.key==='ArrowRight'||event.key==='ArrowDown'?(i+1)%tabs.length:
  event.key==='ArrowLeft'||event.key==='ArrowUp'?(i+tabs.length-1)%tabs.length:
  event.key==='Home'?0:event.key==='End'?tabs.length-1:-1
 if(next<0)return
 event.preventDefault();const tab=tabs[next];select(tab.key)
 await nextTick();document.getElementById('classic-setting-'+tab.key)?.focus()
}
</script>
<template>
  <section class="classic-settings">
    <header class="section-heading"><h1>个人设置</h1><button type="button" class="classic-icon" aria-label="关闭" @click="emit('close')"><WorkspaceIcon name="close"/></button></header>
    <div class="settings-layout">
      <div role="tablist" aria-label="设置分类" class="settings-nav" @keydown="moveTab">
        <button v-for="tab in tabs" :id="'classic-setting-'+tab.key" :key="tab.key" type="button" role="tab" :tabindex="current===tab.key?0:-1" :aria-selected="current===tab.key" aria-controls="classic-settings-panel" @click="select(tab.key)"><WorkspaceIcon :name="tab.icon"/>{{ tab.label }}</button>
      </div>
      <div id="classic-settings-panel" role="tabpanel" :aria-labelledby="'classic-setting-'+current" class="settings-pane">
        <template v-if="current==='workspace'">
          <h2>工作区偏好</h2><p class="muted">调整工作区名称和今日页的显示。</p>
          <form id="classic-preferences-form" @submit.prevent="save">
            <label class="settings-row"><span>工作区名称</span><input v-model="name" maxlength="30" required></label>
            <label class="settings-row"><span>显示任务统计</span><span class="toggle-control"><input v-model="stats" type="checkbox"><span aria-hidden="true"/></span></label>
            <label class="settings-row"><span>在今日页显示日历和交付节点</span><span class="toggle-control"><input v-model="side" type="checkbox"><span aria-hidden="true"/></span></label>
          </form>
        </template>
        <template v-else-if="current==='notify'"><h2>消息与通知</h2><p class="muted">当前为独立验收版，不连接正式微信、钉钉或发送通知。顶部提醒中心仍可查看任务截止时间和旧版回执。</p></template>
        <template v-else-if="current==='ai'"><h2>AI 模型设置</h2><p class="muted">正式工作区的模型配置保持原样；本机验收副本尚不使用这些连接。</p></template>
        <template v-else><h2>本地备份</h2><p class="muted">本机验收副本与正式工作区隔离。正式版原有的备份和私有同步入口不变。</p></template>
      </div>
    </div>
    <footer class="settings-footer">
      <p class="muted" role="status">{{ dirty?'有未保存的修改。':status }}</p>
      <UiButton v-if="dirty" @click="cancel">取消</UiButton><UiButton v-else @click="emit('close')">关闭</UiButton>
      <UiButton v-if="dirty" variant="primary" type="button" :disabled="!name.trim()" @click="save">保存设置</UiButton>
    </footer>
  </section>
</template>
<style scoped>
.classic-settings h1{font-size:17px}
.settings-layout{display:grid;grid-template-columns:150px minmax(0,1fr);gap:12px}
.settings-nav{display:flex;flex-direction:column;gap:4px;min-width:0}
.settings-nav button{display:flex;align-items:center;gap:7px;color:#bdb7cb;background:transparent;border:0;border-radius:8px;text-align:left;padding:9px 8px}
.settings-nav button:hover,.settings-nav button[aria-selected=true]{background:#2b2440;color:#e0d4ff}
.settings-pane{min-width:0;padding:12px;border:1px solid var(--line);border-radius:10px}
.settings-pane .muted{margin:7px 0 12px}
.settings-row input:not([type=checkbox]){max-width:220px}
.settings-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px}
.settings-footer p{margin-right:auto}
@media(max-width:570px){.settings-layout{grid-template-columns:1fr}.settings-nav{flex-direction:row;flex-wrap:wrap}.settings-nav button{padding:6px}.settings-row input:not([type=checkbox]){max-width:150px}}
</style>

<script setup lang="ts">
import { computed,nextTick,onUnmounted,ref,watch } from 'vue'
import {useRoute} from 'vue-router'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import SettingsOverview from '../components/SettingsOverview.vue'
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
const tabs=[
  {key:'home',label:'设置概览',icon:'grid',group:'',hint:'首页'},
  {key:'workspace',label:'工作区偏好',icon:'panels',group:'',hint:'名称 统计 侧边栏 日历 数量 显示'},
  {key:'connections',label:'消息接入',icon:'chat',group:'消息与提醒',hint:'微信 钉钉 AI 听记 扫码 绑定 机器人'},
  {key:'notify',label:'任务提醒',icon:'bell',group:'消息与提醒',hint:'通知计划 截止 简报 微信 推送 授权'},
  {key:'reports',label:'自动报告',icon:'report',group:'消息与提醒',hint:'日报 周报 模板 微信 发送授权'},
  {key:'ai',label:'模型接口',icon:'bolt',group:'智能助手',hint:'AI 地址 API Key 密钥 服务商'},
  {key:'routes',label:'功能分配',icon:'layers',group:'智能助手',hint:'AI 默认模型 日报 周报 归类'},
  {key:'automation',label:'测试与授权',icon:'checkcircle',group:'智能助手',hint:'AI 自动化 后台 连接测试'},
  {key:'backup',label:'数据与备份',icon:'archive',group:'数据与安全',hint:'导出 恢复 导入 JSON'},
  ...(desktop?[{key:'agents',label:'Agent 接入',icon:'settings',group:'数据与安全',hint:'MCP 授权 凭证 权限'}] as const:[]),
  {key:'about',label:'关于牛马罗盘',icon:'info',group:'',hint:'版本 帮助 更新'}
] as const
type Tab=typeof tabs[number]['key']
const route=useRoute()
const initial=route.query.section==='notify'&&route.query.view==='connections'?'connections':route.query.section
const current=ref<Tab>(tabs.find(t=>t.key===initial)?.key??'home')
const version=typeof document==='undefined'?'':document.body.dataset.niumaVersion
const query=ref('')
const visible=computed(()=>tabs.filter(t=>[t.label,t.group,t.hint].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const modelTab=computed(()=>current.value==='ai'||current.value==='routes'||current.value==='automation'?current.value:null)
const counts=ref(preferences.settings.showCounts)
const name=ref(preferences.settings.workspaceName),stats=ref(preferences.settings.showStats),side=ref(preferences.settings.showSidebar)
const dirty=computed(()=>counts.value!==preferences.settings.showCounts||name.value!==preferences.settings.workspaceName||stats.value!==preferences.settings.showStats||side.value!==preferences.settings.showSidebar)
const planDirty=ref(false),modelDirty=ref(false),channelDirty=ref(false),backupDirty=ref(false)
const anyDirty=computed(()=>dirty.value||planDirty.value||modelDirty.value||channelDirty.value||backupDirty.value)
watch(anyDirty,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{if(anyDirty.value)store.editing=false})
const status=ref('')
function cancel(){counts.value=preferences.settings.showCounts;name.value=preferences.settings.workspaceName;stats.value=preferences.settings.showStats;side.value=preferences.settings.showSidebar;store.editing=false}
function save(){
  if(!name.value.trim())return
  preferences.save({workspaceName:name.value.trim(),showStats:stats.value,showSidebar:side.value,showCounts:counts.value})
  cancel()
  status.value=preferences.storageAvailable?'设置已保存。':'浏览器存储暂不可用，设置仅本次会话生效。'
}
function locked(tab:Tab){
  return store.busy||(anyDirty.value&&!(modelDirty.value&&['ai','routes','automation'].includes(tab)))
}
function select(tab:Tab){
  if(locked(tab))return
  current.value=tab
  status.value=''
  query.value=''
  void nextTick(()=>{
    document.getElementById('classic-settings-panel')?.scrollTo(0,0)
    document.getElementById('classic-setting-'+tab)?.focus({preventScroll:true})
    document.getElementById('classic-setting-'+tab)?.scrollIntoView({block:'nearest',inline:'nearest'})
  })
}
function moveTab(event:KeyboardEvent){
 const list=visible.value.filter(t=>!locked(t.key))
 if(!list.length)return
 const i=list.findIndex(t=>t.key===current.value)
 const next=event.key==='ArrowRight'||event.key==='ArrowDown'?(i+1)%list.length:
  event.key==='ArrowLeft'||event.key==='ArrowUp'?(i+list.length-1)%list.length:
  event.key==='Home'?0:event.key==='End'?list.length-1:-1
 if(next>=0){event.preventDefault();select(list[next].key)}
}
</script>
<template>
  <section class="classic-settings">
    <header class="section-heading"><h1>个人设置</h1>
      <label class="find"><WorkspaceIcon name="search"/><input type="search" aria-label="搜索设置" placeholder="搜索设置" v-model="query" :disabled="anyDirty||store.busy" @keydown.enter.prevent="!$event.isComposing&&visible.length&&select(visible[0].key)" @keydown.esc="query&&($event.preventDefault(),query='')"></label>
      <button type="button" class="classic-icon" aria-label="关闭" @click="emit('close')"><WorkspaceIcon name="close"/></button></header>
    <div class="settings-layout">
      <div role="tablist" aria-label="设置分类" class="settings-nav" @keydown="moveTab">
        <template v-for="(tab,i) in visible" :key="tab.key">
        <span v-if="tab.group&&tab.group!==visible[i-1]?.group" class="settings-group" aria-hidden="true">{{ tab.group }}</span>
        <button :id="'classic-setting-'+tab.key" type="button" role="tab" :tabindex="(current===tab.key||(!visible.some(t=>t.key===current)&&i===0))?0:-1" :aria-selected="current===tab.key" :disabled="locked(tab.key)&&current!==tab.key" aria-controls="classic-settings-panel" @click="select(tab.key)"><WorkspaceIcon :name="tab.icon"/>{{ tab.label }}</button>
        </template>
        <p v-if="!visible.length" role="status" class="muted">没找到相关设置</p>
      </div>
      <div :key="modelTab?'models':current" data-picker-scroll id="classic-settings-panel" role="tabpanel" :aria-label="tabs.find(t=>t.key===current)?.label" class="settings-pane" :data-area="current">
        <SettingsOverview v-if="current==='home'" :name="preferences.settings.workspaceName" @select="select"/>
        <template v-else-if="current==='workspace'">
          <h2>工作区偏好</h2><p class="muted">调整工作区名称、侧边栏和今日页显示。</p>
          <form id="classic-preferences-form" @submit.prevent="save">
            <label class="settings-row"><span>工作区名称</span><input v-model="name" maxlength="30" required :aria-invalid="!name.trim()"></label>
            <p v-if="!name.trim()" class="field-error" role="alert">请输入工作区名称</p>
            <label class="settings-row"><span>显示任务统计</span><span class="toggle-control"><input v-model="stats" type="checkbox"><span aria-hidden="true"/></span></label>
            <label class="settings-row"><span>在今日页显示日历和交付节点</span><span class="toggle-control"><input v-model="side" type="checkbox"><span aria-hidden="true"/></span></label>
            <label class="settings-row"><span>侧边栏显示任务数量</span><span class="toggle-control"><input v-model="counts" type="checkbox"><span aria-hidden="true"/></span></label>
          </form>
        </template>
        <ChannelConnectionsSettings v-else-if="current==='connections'" @dirty="channelDirty=$event"/>
        <NotificationPlanSettings v-else-if="current==='notify'||current==='reports'" :reports="current==='reports'" @connect="select('connections')" @model="select('routes')" @dirty="planDirty=$event"/>
        <ModelSettings v-else-if="modelTab" :view="modelTab" @dirty="modelDirty=$event"/>
        <section v-else-if="current==='about'" class="about">
          <h2>牛马罗盘 {{version}}</h2>
          <p>{{desktop?'本机正式版':'独立测试环境'}} · 个人工作台</p>
          <h3>使用提示</h3>
          <p>在设置搜索框输入「微信」「日报」或「API」，按回车打开第一项。</p>
          <p>任务提醒和自动报告分别授权。修改计划后，请核对下方的微信发送状态。</p>
          <p>更换设备前，请先导出工作区备份。模型密钥和渠道绑定需要单独配置。</p>
        </section>
        <AgentSettings v-else-if="current==='agents'"/>
        <WorkspaceBackupSettings v-else @dirty="backupDirty=$event"/>
      </div>
    </div>
    <footer id="settings-actions" class="settings-footer">
      <p class="muted" role="status">{{ channelDirty?'请先完成或取消接入操作。':anyDirty?'有未保存的修改。':status }}</p>
      <UiButton v-if="dirty" @click="cancel">取消</UiButton><UiButton v-else-if="!planDirty&&!modelDirty" :disabled="anyDirty||store.busy" @click="emit('close')">关闭</UiButton>
      <UiButton v-if="dirty" variant="primary" type="button" :disabled="!name.trim()" @click="save">保存设置</UiButton>
    </footer>
  </section>
</template>
<style scoped>
.classic-settings h1{font-size:17px}
.settings-layout{display:grid;grid-template-columns:clamp(158px,19vw,206px) minmax(0,1fr);gap:16px}
.settings-pane{container:settings / inline-size}
@media(min-width:800px){
  .settings-layout .settings-pane{padding:20px 24px;background:var(--surface-subtle)}
  .settings-nav button[role=tab]{padding:8px 12px}

}

.settings-group{font-size:var(--caption-size);font-weight:600;color:var(--muted);padding:6px 8px}
.settings-group:not(:first-child){margin-top:4px;border-top:1px solid var(--line);padding-top:9px}
@media(max-width:570px){.settings-group{display:none}}
.settings-nav{display:flex;flex-direction:column;gap:4px;min-width:0}
.settings-nav button{display:flex;align-items:center;gap:7px;color:#bdb7cb;background:transparent;border:0;border-radius:8px;text-align:left;padding:9px 8px}
.settings-nav button:hover,.settings-nav button[aria-selected=true]{background:#2b2440;color:#e0d4ff}
.settings-pane{min-width:0;padding:16px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}
.settings-pane .muted{margin:7px 0 12px}
.settings-row{padding:12px 0}
.settings-row input:not([type=checkbox]){max-width:220px}
.settings-row input[aria-invalid=true]{border-color:var(--red)}
.settings-pane :deep(:is(.muted,small)){line-height:1.65;font-size:12px;margin:0;overflow-wrap:anywhere}
.settings-pane :deep(.section-heading){margin:0;gap:8px;flex-wrap:wrap}
.settings-pane :deep(h2){font-size:17px}
.settings-pane :deep(h3){font-size:14px}
.settings-pane :deep(.ui-button){font-size:13px;min-height:32px;padding:6px 11px}
.settings-pane :deep(.ui-field){min-width:0;gap:5px}
.settings-pane :deep(:is(.model-card,.connection-card,.backup-block,.agent-settings form,#classic-preferences-form)){
  background:var(--surface);padding:16px;border-radius:12px;border:1px solid var(--line);min-width:0
}
.settings-pane :deep(:is(.connection-card,.model-card,.backup-block,.agent-settings) h3){display:flex;align-items:center;gap:8px}
.settings-pane :deep(:is(.connection-card,.model-card,.backup-block,.agent-settings) h3:before){content:"";width:4px;height:14px;border-radius:4px;background:var(--tint,var(--accent))}
.settings-pane :deep(.connection-card:first-of-type),.settings-pane :deep(.backup-block:first-of-type){--tint:var(--green)}
.settings-pane :deep(.connection-card:nth-of-type(2)),.settings-pane :deep(.model-routes){--tint:var(--aqua)}
.settings-pane :deep(.connection-card small){color:var(--tint,var(--accent))}
.settings-pane :deep([role=alert]){color:var(--amber);overflow-wrap:anywhere}
.settings-pane :deep([role=status]){color:var(--green);overflow-wrap:anywhere}
.settings-pane[data-area=workspace]>.muted{margin:5px 0 16px}
#classic-preferences-form .settings-row:first-child{border-top:none;padding-top:0}
#classic-preferences-form .settings-row:last-child{padding-bottom:0}
.settings-nav button[aria-selected=true]{box-shadow:inset 3px 0 var(--accent)}
.settings-nav button:disabled{opacity:.55}
.settings-nav button :deep(svg){color:var(--accent)}
#classic-setting-notify :deep(svg){color:var(--amber)}
#classic-setting-backup :deep(svg){color:var(--green)}
#classic-setting-agents :deep(svg){color:var(--aqua)}
@container settings (max-width:335px){
  .settings-pane :deep(:is(.model-card,.connection-card,.backup-block,.agent-settings form,#classic-preferences-form)){padding:10px}
  #classic-preferences-form .settings-row:first-child{align-items:stretch;flex-direction:column;gap:5px}
}
.settings-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px}
.settings-footer p{margin-right:auto;min-width:0;overflow-wrap:anywhere}
.settings-footer{flex-wrap:wrap}
.settings-nav button{min-height:36px}
@media(min-height:480px){
  .classic-settings{height:min(680px,calc(100dvh - 26px - 2 * var(--dialog-pad)))}
  .settings-layout{flex:1;min-height:0;grid-template-rows:minmax(0,1fr)}
  .settings-pane,.settings-nav{overflow:auto;overscroll-behavior:contain;scroll-padding:16px;scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
  .settings-footer,header{flex:none}
  .settings-pane{scrollbar-gutter:stable}
  .settings-pane:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
}
@media(max-width:570px) and (min-height:480px){
  .settings-layout{grid-template-rows:auto minmax(0,1fr)}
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
@media(max-width:570px){.settings-nav button{padding:6px}.settings-row input:not([type=checkbox]){max-width:150px}}
.find{display:flex;align-items:center;gap:8px;margin-left:auto;background:var(--surface-subtle);border:1px solid var(--line);border-radius:8px;padding:0 10px;color:var(--muted)}
.find:focus-within{border-color:var(--accent)}
.find input{background:none;outline:none;box-shadow:none;border:0;width:clamp(88px,20vw,200px);height:32px;min-height:0;padding:0;font-size:13px}
.find svg{width:15px;height:15px}
.about{line-height:1.9;max-width:60ch}
.about h3{margin-top:24px;color:var(--accent)}
.settings-nav button{font-size:13px}
#classic-setting-connections :deep(svg){color:var(--green)}
#classic-setting-reports :deep(svg){color:var(--aqua)}
@media(min-width:571px){#classic-setting-about{margin-top:auto}}
@media(max-width:570px){
  .settings-nav{display:flex;flex-direction:row;flex-wrap:nowrap;overflow:auto;padding-bottom:4px}
  .settings-nav button{flex:none;white-space:nowrap}
  .settings-layout{grid-template-columns:minmax(0,1fr);gap:8px}
  .classic-settings header{gap:5px}
  .classic-settings h1{font-size:15px}
  .find{gap:4px;padding:0 6px}
}
</style>

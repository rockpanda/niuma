<script setup lang="ts">
import { computed,ref,watch } from 'vue'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
const preferences=usePreferences(),store=useWorkspace()
const name=ref(preferences.settings.workspaceName),stats=ref(preferences.settings.showStats),counts=ref(preferences.settings.showCounts)
const dirty=computed(()=>name.value!==preferences.settings.workspaceName||stats.value!==preferences.settings.showStats||counts.value!==preferences.settings.showCounts)
watch(dirty,value=>{store.editing=value})
function cancel(){name.value=preferences.settings.workspaceName;stats.value=preferences.settings.showStats;counts.value=preferences.settings.showCounts;store.editing=false}
function save(){
  if(!name.value.trim())return
  preferences.save({workspaceName:name.value.trim(),showStats:stats.value,showCounts:counts.value})
  cancel()
  store.tell(preferences.storageAvailable?'个人设置已保存。':'浏览器存储暂不可用，设置仅本次会话生效。',!preferences.storageAvailable)
}
</script>
<template>
  <section class="page">
    <div class="page-heading"><div><h1>个人设置</h1><p class="muted">工作台及显示偏好</p></div></div>
    <form class="content-panel settings-panel" @submit.prevent="save">
      <div class="section-heading"><h2>工作空间</h2></div>
      <UiField label="工作空间名称"><input v-model="name" maxlength="60" required></UiField>
      <div class="settings-row"><div><strong>任务统计</strong><p class="muted">在任务清单顶部展示数量与完成状态</p></div><label class="toggle-control"><input v-model="stats" type="checkbox" aria-label="显示任务统计"><span aria-hidden="true"></span></label></div>
      <div class="settings-row"><div><strong>侧边栏数量</strong><p class="muted">显示未完成任务数量</p></div><label class="toggle-control"><input v-model="counts" type="checkbox" aria-label="显示侧边栏任务数量"><span aria-hidden="true"></span></label></div>
      <div class="form-footer"><UiButton v-if="dirty" @click="cancel">取消修改</UiButton><UiButton variant="primary" type="submit" :disabled="!name.trim()||!dirty">保存设置</UiButton></div>
    </form>
    <section class="content-panel settings-panel">
      <h2>关于工作台</h2>
      <div class="settings-row"><span>当前版本</span><strong>v1.3.0 Preview</strong></div>
      <div class="settings-row"><span>运行方式</span><strong>本机独立预览</strong></div>
      <div class="settings-row"><span>数据存储</span><strong>SQLite</strong></div>
      <div class="settings-row"><div><strong>AI 模型与消息接入</strong><p class="muted">正式工作区迁移验收后接入已配置的模型、微信和钉钉。</p></div><span class="muted">待联调</span></div>
    </section>
  </section>
</template>

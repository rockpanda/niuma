<script setup lang="ts">
import type { PersonalSettingsModel } from './types'
import SettingsIcon from './SettingsIcon.vue'
defineProps<{ model: PersonalSettingsModel }>()
</script>
<template>
  <div id="personal-settings-frame">
    <div class="personal-settings-shell">
      <div role="tablist" aria-label="设置分类" class="personal-settings-nav">
        <button v-for="[id, label, glyph] in model.tabs" :id="'personal-tab-' + id" :key="id" type="button" role="tab" class="personal-settings-tab" :aria-selected="model.section === id" aria-controls="personal-settings-pane" :tabindex="model.section === id ? 0 : -1"><SettingsIcon :name="glyph" /><span>{{ label }}</span></button>
      </div>
      <div class="personal-settings-main" role="tabpanel" id="personal-settings-pane" :aria-labelledby="'personal-tab-' + model.section">
        <div class="personal-settings-subnav" id="personal-settings-subnav" :hidden="model.routes[model.section].length < 2">
          <div v-for="([group], index) in model.tabs" :id="'personal-segments-' + group" :key="index" class="personal-settings-segments" role="group" aria-label="功能分类" :hidden="model.section !== group || model.routes[group].length < 2">
            <button v-for="([id, label], i) in model.routes[group]" :id="id" :key="id" type="button" :aria-pressed="i === 0">{{ label }}</button>
          </div>
        </div>
        <div class="personal-settings-body" id="personal-settings-body">
          <section id="personal-pane-workspace" aria-label="工作区偏好" :hidden="model.section !== 'workspace'">
            <h3>工作区偏好</h3><p class="personal-pane-intro">{{ model.localDesktop ? '调整今日页的显示。' : '调整工作区名称和今日页的显示。' }}</p>
            <div class="personal-settings-panel">
              <form id="settings-form" novalidate>
                <label v-if="!model.localDesktop" class="personal-setting-row personal-workspace-name"><span>工作区名称</span><input name="name" required maxlength="30" :value="model.draft.name"></label>
                <label class="personal-setting-row personal-toggle"><span>显示任务统计</span><input type="checkbox" role="switch" name="metrics" :checked="model.draft.showMetrics"><span class="personal-switch" aria-hidden="true"></span></label>
                <label class="personal-setting-row personal-toggle"><span>在今日页显示日历和交付节点</span><input type="checkbox" role="switch" name="sidebar" :checked="model.draft.showSidebar"><span class="personal-switch" aria-hidden="true"></span></label>
              </form>
            </div>
          </section>
          <section id="personal-pane-backup" aria-label="本地备份" :hidden="model.section !== 'backup'">
            <h3>本地备份</h3><p class="personal-pane-intro">用 JSON 文件迁移或恢复工作区。</p>
            <div class="personal-settings-panel">
              <div class="personal-setting-row personal-backup-row"><span><strong>工作区备份</strong><small>导出前请妥善保管备份文件</small></span>
                <div class="personal-backup-actions"><button type="button" class="secondary" id="export"><SettingsIcon name="download" />导出备份</button><button type="button" class="secondary" id="import"><SettingsIcon name="archive" />导入备份</button></div>
              </div>
            </div>
          </section>
          <section id="personal-settings-subview" class="personal-settings-subview" aria-label="设置详情" hidden></section>
        </div>
      </div>
    </div>
    <footer class="personal-settings-footer"><span class="personal-save-status" role="status" id="personal-save-status"></span><button type="button" class="secondary" id="personal-settings-cancel">关闭</button><button type="submit" form="settings-form" class="primary" id="personal-settings-save" hidden>保存设置</button></footer>
  </div>
</template>

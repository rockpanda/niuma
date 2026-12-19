<script setup lang="ts">
import type { DailyReviewModel } from './types'
import ReportingIcon from './ReportingIcon.vue'
import ReviewFieldSet from './ReviewFieldSet.vue'
defineProps<{model:DailyReviewModel}>()
</script>
<template>
  <div class="daily-review-page">
    <header class="page-heading"><div class="page-heading-identity"><span class="visual-mark visual-mark-module" data-visual-tone="knowledge" aria-hidden="true"><ReportingIcon name="review"/></span><div class="page-heading-copy"><h1>每日复盘</h1></div></div></header>
    <nav class="control-segment review-pane-switch" aria-label="复盘视图">
      <button type="button" class="secondary" id="review-pane-write" data-review-pane="write" :aria-pressed="model.writing" aria-controls="review-view-write"><ReportingIcon name="edit"/>写复盘</button>
      <button type="button" class="secondary" id="review-pane-history" data-review-pane="history" :aria-pressed="!model.writing" aria-controls="review-view-history"><ReportingIcon name="review"/>复盘记录<small v-if="model.recordCount">{{ model.recordCount }}</small></button>
    </nav>
    <section class="tool-tile review-editor-card" id="review-view-write" aria-label="写复盘" :hidden="!model.writing">
      <div class="review-editor-header"><div class="review-editor-date">
        <label class="tool-control">复盘日期 <input type="date" id="review-date" required min="1900-01-01" max="9999-12-31" :value="model.day"></label>
        <button v-if="!model.current" type="button" class="secondary" id="review-current">回到今天</button>
      </div><small class="review-save-state" role="status">{{ model.status||(model.saved?'已保存':'未保存') }}</small></div>
      <div class="review-editor-context" :title="model.snapshot?'统计为保存时快照':undefined">
        <h3 class="review-completed-title"><ReportingIcon name="checkcircle"/>已完成任务 <strong>{{ model.completed.length }}</strong></h3>
        <ul v-if="model.completed.length" class="review-task-list">
          <li v-for="task in model.completed.slice(0,4)" :key="task.id"><button v-if="task.available" class="tile-open" type="button" :data-task="task.id"><strong>{{ task.title }}</strong></button><span v-else>{{ task.title }}</span></li>
        </ul>
        <p v-else class="review-task-empty">这天没有已完成的任务。</p>
        <details v-if="model.completed.length>4" class="review-completed">
          <summary>其余 {{ model.completed.length-4 }} 项</summary>
          <ul class="review-task-list"><li v-for="task in model.completed.slice(4)" :key="task.id"><button v-if="task.available" class="tile-open" type="button" :data-task="task.id"><strong>{{ task.title }}</strong></button><span v-else>{{ task.title }}</span></li></ul>
        </details>
      </div>
      <form class="review-form review-composer" id="review-form">
        <div class="review-compose-grid"><ReviewFieldSet :values="model.values"/></div>
        <div class="tool-controls review-composer-actions"><button class="primary" :disabled="model.saveDisabled"><ReportingIcon name="check"/>保存复盘</button><button class="secondary" type="button" id="copy-review"><ReportingIcon name="copy"/>复制复盘</button></div>
      </form>
    </section>
    <section class="tool-tile review-history review-archive-card" id="review-view-history" aria-label="复盘记录" :hidden="model.writing">
      <div class="review-archive-top"><h3>所有复盘</h3><small id="review-history-count" role="status"></small></div>
      <div class="review-history-controls">
        <label class="field"><span>搜索记录</span><input type="search" id="review-query" placeholder="日期、项目或关键词" :value="model.query"></label>
        <label class="field"><span>记录类型</span><select id="review-type" :value="model.kind"><option value="all">全部记录</option><option value="daily">每日复盘</option><option value="project">项目复盘</option></select></label>
        <label class="field"><span>排序</span><select id="review-sort" :value="model.sort"><option value="recent">日期从新到旧</option><option value="oldest">日期从旧到新</option></select></label>
      </div>
      <div class="review-history-results" id="review-history-results" data-vue-review-history></div>
    </section>
  </div>
</template>

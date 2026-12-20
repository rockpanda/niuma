<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import Icon from './CoreIcon.vue'
import type { CompletedModel } from './types'
defineProps<{ result: CompletedModel }>()
</script>
<template>
  <section class="completed-workspace completion-archive" aria-label="完成任务总览">
    <div class="completion-overview">
      <div class="completion-summary"><span class="visual-mark visual-mark-module" data-visual-tone="success" aria-hidden="true"><Icon name="checkcircle" /></span>
        <div><div class="completion-number"><strong>{{ result.count }}</strong><span> 项完成</span></div><p>{{ result.range }}{{ result.groupCount ? ' · ' + result.groupCount + (result.mode === 'project' ? ' 个项目分组' : ' 个清单分组') : '' }}</p></div>
      </div>
      <div class="completion-filters">
        <div class="completed-mode-cards" role="group" aria-label="分组方式">
          <button id="completed-mode-project" class="completed-mode-card" type="button" data-completed-mode="project" :aria-pressed="result.mode === 'project'"><Icon name="folder" />按项目</button>
          <button id="completed-mode-list" class="completed-mode-card" type="button" data-completed-mode="list" :aria-pressed="result.mode === 'list'"><Icon name="layers" />按清单</button>
        </div>
        <div class="completed-controls"><select id="completed-period" aria-label="完成时间范围" :value="result.period"><option value="all">全部时间</option><option value="week">本周完成</option><option value="month">本月完成</option></select></div>
      </div>
    </div>
    <section v-if="result.groups.length" class="completion-distribution" aria-label="完成分组"><h2>{{ result.mode === 'project' ? '项目分布' : '清单分布' }}</h2><div class="completion-group-grid">
      <button v-for="group in result.groups" :key="group.id" type="button" class="completed-group" :data-completed-group="group.id" :aria-pressed="group.pressed" :data-visual-tone="group.tone">
        <span class="completion-group-top"><span class="visual-mark visual-mark-section" :data-visual-tone="group.tone" aria-hidden="true"><Icon :name="group.glyph" /></span><span class="completion-group-name">{{ group.label }}</span></span>
        <strong>{{ group.count }}</strong><span class="completion-share" aria-hidden="true"><i :style="{ '--share': group.share + '%' }"></i></span>
      </button>
    </div></section>
    <section class="completion-timeline" aria-labelledby="completed-detail-title">
      <header class="completion-detail-head"><h2 id="completed-detail-title">{{ result.title }}</h2><span aria-live="polite">{{ result.totalChosen }} 项</span></header>
      <section v-for="day in result.days" :key="day.day" class="completion-day">
        <h3><Icon name="calendar" /><time v-if="day.day" :datetime="day.day">{{ day.label }}</time><span v-else>未记录完成日期</span></h3>
        <ul class="completed-results"><li v-for="row in day.rows" :key="row.id" class="completed-result"><button class="completed-task-link" type="button" :data-task="row.id">
          <span class="completed-task-icon"><Icon name="check" /></span><span class="completed-task-content"><strong>{{ row.title }}</strong><small>{{ row.context }}</small></span><span class="completed-task-chevron"><Icon name="right" /></span>
        </button></li></ul>
      </section>
      <EmptyState v-if="!result.days.length" title="这个时间范围内还没有已完成的任务"/>
      <footer v-if="result.pages > 1" class="completed-pagination">
        <button id="completed-prev" class="secondary" type="button" :data-completed-page="result.page - 1" :disabled="result.page === 1"><Icon name="left" />上一页</button>
        <span id="completed-page-label" tabindex="-1" aria-live="polite">第 {{ result.page }} / {{ result.pages }} 页</span>
        <button id="completed-next" class="secondary" type="button" :data-completed-page="result.page + 1" :disabled="result.page === result.pages"><Icon name="right" />下一页</button>
      </footer>
    </section>
  </section>
</template>

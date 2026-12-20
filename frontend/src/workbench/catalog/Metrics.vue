<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { Metric,MetricDetail } from './types'
import Glyph from './Glyph.vue'
import TaskCard from '../core/CoreTaskCard.vue'
defineProps<{items:Metric[];detail?:MetricDetail}>()
</script>
<template>
  <div class="workspace-stats" role="group" aria-label="项目指标">
    <button v-for="item in items" :key="item.key" type="button" class="tool-tile workspace-stat" :data-visual-tone="item.tint" :data-project-metric="item.key" :aria-pressed="item.active">
      <span class="workspace-stat-label"><span class="visual-mark visual-mark-section" :data-visual-tone="item.tint" aria-hidden="true"><Glyph :name="item.glyph"/></span>{{ item.label }}</span>
      <strong class="workspace-stat-value">{{ item.value }}</strong><span class="workspace-stat-arrow"><Glyph name="right"/></span>
    </button>
  </div>
  <section v-if="detail" id="project-metric-details" class="tool-tile project-metric-details" aria-labelledby="project-metric-title">
    <header><h3 id="project-metric-title" tabindex="-1">{{ detail.title }}</h3><div class="project-metric-head-actions"><small>{{ detail.total }} 项</small><button type="button" class="secondary" id="project-metric-close"><Glyph name="close"/>收起</button></div></header>
    <ul v-if="detail.rows.length" class="project-metric-list">
      <li v-for="row in detail.rows" :key="row.id">
        <TaskCard :row="row.task" />
        <button v-if="row.projectId" type="button" class="project-metric-project" :data-view="'project:'+row.projectId"><Glyph name="folder"/>{{ row.projectName }}</button>
      </li>
    </ul>
    <EmptyState v-else :title="detail.empty"/>
    <footer v-if="detail.pages>1" class="project-metric-pagination">
      <span id="project-metric-range" role="status" tabindex="-1">第 {{ detail.first }}–{{ detail.end }} 项，共 {{ detail.total }} 项 · 第 {{ detail.page }}/{{ detail.pages }} 页</span>
      <div><button type="button" class="secondary" :data-project-metric-page="detail.page-1" :disabled="detail.page===1"><Glyph name="left"/>上一页</button><button type="button" class="secondary" :data-project-metric-page="detail.page+1" :disabled="detail.page===detail.pages"><Glyph name="right"/>下一页</button></div>
    </footer>
  </section>
</template>

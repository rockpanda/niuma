<script setup lang="ts">
import type { ProjectModel } from './types'
import Heading from './Heading.vue'
import Metrics from './Metrics.vue'
import TaskGroups from './TaskGroups.vue'
import Glyph from './Glyph.vue'
import ProgressBar from './ProgressBar.vue'
defineProps<{model:ProjectModel}>()
</script>
<template>
  <Heading :model="model.heading"><button class="secondary tool-button" data-view="projects"><Glyph name="left"/>项目总览</button><button class="secondary tool-button" id="board-project-edit"><Glyph name="edit"/>编辑项目</button><button class="secondary" :data-open-board="model.item.id"><Glyph name="board"/>项目看板</button></Heading>
  <section class="tool-tile project-profile">
    <div class="project-profile-head"><h3 class="visual-section-title"><span class="visual-mark visual-mark-section" data-visual-tone="project" aria-hidden="true"><Glyph name="folder"/></span>项目概要</h3><span class="workspace-status" :data-project-status="model.item.status">{{ model.item.statusLabel }}</span></div>
    <dl class="project-facts"><div><dt>负责人</dt><dd>{{ model.item.owner||'未设置' }}</dd></div><div><dt>计划开始</dt><dd>{{ model.item.startDate||'未设置' }}</dd></div><div><dt>计划完成</dt><dd>{{ model.item.dueDate||'未设置' }}</dd></div></dl>
    <p v-if="model.item.summary" class="workspace-summary">{{ model.item.summary }}</p>
    <button type="button" class="project-progress-link" data-project-metric="allTasks" :aria-pressed="model.showingAll"><ProgressBar :model="model.progress"/><span class="project-progress-hint">{{ model.showingAll?'收起全部任务 ':'查看全部任务 ' }}<Glyph name="right"/></span></button>
    <button type="button" class="secondary project-task-create" id="project-task-add"><Glyph name="plus"/>添加项目任务</button>
  </section>
  <Metrics :items="model.metrics" :detail="model.detail"/>
  <TaskGroups :groups="model.groups"/>
  <div data-vue-reporting="project-review" style="display:contents"/>
  <section v-if="model.archived.length" class="tool-tile project-section workspace-unassigned"><h3>归档任务所在清单</h3><div class="tool-controls workspace-tabs"><button v-for="list in model.archived" :key="list.id" class="secondary" :data-view="'list:'+list.id">{{ list.name }}</button></div></section>
</template>

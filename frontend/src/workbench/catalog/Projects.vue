<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { ProjectsModel } from './types'
import Heading from './Heading.vue'
import Metrics from './Metrics.vue'
import Glyph from './Glyph.vue'
import ProgressBar from './ProgressBar.vue'
defineProps<{model:ProjectsModel}>()
</script>
<template>
  <Heading :model="model.heading"><div class="tool-controls"><label class="tool-control">项目状态 <select id="project-filter" :value="model.filter"><option v-for="[id,label] in model.statuses" :key="id" :value="id">{{ label }}</option></select></label><button class="primary tool-button" id="board-project-add"><Glyph name="plus"/>新建项目</button></div></Heading>
  <Metrics :items="model.metrics" :detail="model.detail"/>
  <div class="workspace-cards">
    <button v-for="item in model.items" :key="item.id" class="tool-tile project-card" :data-view="'project:'+item.id" :data-project-status="item.status">
      <div class="project-card-head"><span class="project-card-name"><span class="visual-mark visual-mark-section" data-visual-tone="project" aria-hidden="true"><Glyph name="folder"/></span><strong>{{ item.name }}</strong></span><span class="workspace-status" :data-project-status="item.status">{{ item.statusLabel }}</span></div>
      <div class="project-card-meta"><span>{{ item.owner?'负责人 '+item.owner:'未设负责人' }}</span><span>{{ item.dueDate?'计划完成 '+item.dueDate:'未设截止日期' }}</span></div>
      <ProgressBar :model="item.progress"/>
      <div class="project-card-meta"><span :class="{'workspace-late':item.late}">逾期 {{ item.late }} 项</span><span v-if="item.nextDate">下个节点 <time :datetime="item.nextDate">{{ item.nextLabel }}</time></span></div>
    </button>
    <EmptyState v-if="!model.items.length" :title="model.hasProjects?'当前状态暂无项目':'暂无项目'" :detail="model.hasProjects?undefined:'创建项目后可将任务分配到项目中。'" class="workbench-empty-panel"/>
  </div>
  <button v-if="model.unassigned" class="secondary workspace-unassigned" data-open-board="">查看 {{ model.unassigned }} 项未分配项目的任务</button>
</template>

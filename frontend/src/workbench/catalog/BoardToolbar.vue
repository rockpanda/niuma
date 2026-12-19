<script setup lang="ts">
import type { BoardToolbarModel } from './types'
import Heading from './Heading.vue'
import Glyph from './Glyph.vue'
defineProps<{model:BoardToolbarModel}>()
</script>
<template>
  <Heading :model="model.heading"><button class="primary tool-button" id="project-task-add"><Glyph name="plus"/>新建任务</button></Heading>
  <div class="tool-controls board-controls">
    <label class="tool-control">项目 <select id="board-project" :value="model.project"><option v-for="[id,name] in model.projects" :key="id" :value="id">{{ name }}</option></select></label>
    <label class="tool-control">清单 <select id="board-list" :value="model.list"><option v-for="[id,name] in model.lists" :key="id" :value="id">{{ name }}</option></select></label>
    <button class="secondary tool-button" id="board-project-add"><Glyph name="plus"/>新建项目</button>
    <button v-if="model.canMatch" type="button" class="secondary" id="project-match-unassigned"><Glyph name="layers"/>归类未分配任务</button>
    <template v-if="model.selectedProjectId"><button class="secondary" :data-view="'project:'+model.selectedProjectId">项目概要</button><button id="board-project-edit" class="secondary tool-button">编辑项目</button></template>
  </div>
  <div v-if="model.notice" class="tool-controls project-ai-status"><span role="status">{{ model.notice }}</span><button v-if="model.canAi" type="button" class="secondary" id="project-ai-classify" title="使用已配置模型分析其余任务及关联纪要"><Glyph name="spark"/>用 AI 分析其余任务</button></div>
  <div class="control-segment board-lanes" role="group" aria-label="任务状态"><button v-for="lane in model.lanes" :key="lane.id" type="button" :data-board-lane="lane.id" :aria-pressed="model.lane===lane.id">{{ lane.label }} <small>{{ lane.count }}</small></button></div>
</template>

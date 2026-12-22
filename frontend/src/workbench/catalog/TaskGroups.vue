<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { TaskGroup } from './types'
import Glyph from './Glyph.vue'
defineProps<{groups:TaskGroup[]}>()
</script>
<template>
  <div class="project-sections">
    <section v-for="group in groups" :key="group.kind" class="tool-tile project-section">
      <h3 class="visual-section-title"><span class="visual-mark visual-mark-section" :data-visual-tone="group.kind==='risk'?'risk':'planning'" aria-hidden="true"><Glyph :name="group.kind==='risk'?'alert':'flag'"/></span>{{ group.title }} <small>{{ group.total }}</small></h3>
      <div v-if="group.rows.length" class="project-task-list"><div v-for="row in group.rows" :key="row.id" class="project-task" :class="{'tile-done':row.done}"><button class="tile-open" :data-task="row.id"><strong>{{ row.title }}</strong><small>{{ row.caption }}</small></button><span class="workspace-status" :class="{'workspace-late':row.late}">{{ row.status }}</span></div></div>
      <EmptyState v-else :title="group.empty"/>
      <button v-if="group.more" type="button" class="project-summary-more" data-project-summary :data-project-metric="group.kind" :aria-pressed="group.expanded">{{ group.expanded?'收起明细':'查看全部 '+group.total+' 项' }}<Glyph name="right"/></button>
    </section>
  </div>
</template>

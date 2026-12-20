<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { NoteResultsModel } from './types'
defineProps<NoteResultsModel>()
const paths={tag:'m4 3 8 0 9 9-9 9-9-9v-8zm5 5h.01',external:'M13 5h6v6m0-6-8 8m7 1v5H5V6h5',edit:'m14 6 4 4M4 20l4.7-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z'}
</script>
<template>
  <article v-for="note in notes" :key="note.id" class="tool-tile note-card">
    <div class="note-title"><span class="tag note-category-tag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path :d="paths.tag" /></svg>{{ note.type }}</span><h3>{{ note.title }}</h3></div>
    <p v-if="note.tags" class="tool-empty">{{ note.tags }}</p><p v-if="note.text" class="note-text">{{ note.text }}</p>
    <div class="tool-controls">
      <a v-if="note.url" class="secondary" target="_blank" rel="noopener noreferrer" :href="note.url"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path :d="paths.external" /></svg>打开来源</a>
      <button class="secondary" :data-edit-note="note.id"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path :d="paths.edit" /></svg>编辑记录</button>
      <button v-if="note.taskId" class="secondary" :data-task="note.taskId">查看关联任务</button>
      <button v-else class="secondary" :data-note-task="note.id">转为任务</button>
    </div>
  </article>
  <EmptyState v-if="!notes.length" :title="empty" class="workbench-empty-panel"/>
</template>

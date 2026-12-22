<script setup lang="ts">
import BoardIcon from '../BoardIcon.vue'
import PageHeading from '../core/PageHeading.vue'
import CoreIcon from '../core/CoreIcon.vue'
import type { NotesModel } from './types'
defineProps<NotesModel>()
</script>
<template>
  <PageHeading title="灵感与资料库" summary="记录客户需求、技术案例和行业观察，可转成任务继续跟进。" glyph="note" tone="knowledge">
    <button type="button" class="secondary tool-button" id="note-categories"><CoreIcon name="settings"/>{{ labels.categories }}</button>
    <button type="button" class="primary tool-button" id="note-add"><CoreIcon name="plus"/>{{ labels.create }}</button>
  </PageHeading>
  <form id="note-quick" class="quick"><BoardIcon name="plus" />
    <input id="note-quick-title" name="title" aria-label="快速记录" maxlength="120" required placeholder="输入记录标题，回车保存">
    <button class="secondary" type="submit">快速记录</button>
  </form>
  <div class="tool-controls notes-controls">
    <label class="tool-control">分类 <select id="note-type" :value="selected">
      <option v-for="[id,label] in types" :key="id" :value="id">{{ label }}</option>
    </select></label>
    <input type="search" id="note-query" aria-label="搜索记录" placeholder="搜索标题、标签或内容" :value="query">
  </div>
  <div id="note-results"></div>
</template>

<script setup lang="ts">
import BoardIcon from '../BoardIcon.vue'
import type { TemplatesModel } from './types'
defineProps<TemplatesModel>()
</script>
<template>
  <div v-for="section in [{ title: '我的模板', cards: saved, custom: true }, { title: '内置模板', cards: builtins, custom: false }]" :key="section.title" class="template-section">
    <h2>{{ section.title }}</h2>
    <div v-if="section.cards.length" class="template-grid">
      <article v-for="card in section.cards" :key="card.id" class="tool-tile template-card">
        <h3 class="visual-section-title"><span class="visual-mark visual-mark-section" data-visual-tone="project" aria-hidden="true"><BoardIcon name="layers" /></span>{{ card.name }}</h3>
        <p v-if="card.meta" class="template-meta">{{ card.meta }}</p>
        <ul v-if="card.steps.length"><li v-for="(step,i) in card.steps.slice(0,4)" :key="i">{{ step }}</li></ul>
        <p v-if="card.steps.length>4" class="template-meta">还有 {{ card.steps.length-4 }} 个子任务</p>
        <div class="tool-controls template-actions"><button type="button" class="secondary" :data-template="card.id">套用模板</button>
          <button v-if="section.custom" type="button" class="secondary" :data-edit-template="card.id">编辑模板</button></div>
      </article>
    </div>
    <p v-else class="empty">暂无自定义模板</p>
  </div>
</template>

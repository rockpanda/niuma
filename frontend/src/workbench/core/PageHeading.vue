<script setup lang="ts">
import CoreIcon from './CoreIcon.vue'
import icons from './icons.json'

withDefaults(defineProps<{
  title: string
  summary?: string
  glyph?: string
  tone?: string
  date?: string
}>(), { summary: '', glyph: 'layers', tone: 'neutral', date: '' })
</script>

<template>
  <header class="page-heading workbench-page-heading">
    <div class="page-heading-identity">
      <span class="visual-mark visual-mark-module" :data-visual-tone="tone" aria-hidden="true">
        <CoreIcon :name="glyph in icons ? glyph : 'layers'"/>
      </span>
      <div class="page-heading-copy">
        <h1>{{ title }}</h1>
        <div v-if="date" class="hero-date"><CoreIcon name="calendar"/>{{ date }}</div>
        <p v-if="summary">{{ summary }}</p>
      </div>
    </div>
    <div v-if="$slots.default" class="page-heading-actions"><slot/></div>
  </header>
</template>

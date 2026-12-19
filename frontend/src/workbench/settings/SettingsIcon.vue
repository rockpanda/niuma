<script setup lang="ts">
import type { SettingsGlyph } from './types'
defineProps<{ name: SettingsGlyph }>()
const paths: Record<SettingsGlyph, string> = {
  panels: 'M9 4v16',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  spark: 'M12 2 9 9l-7 3 7 3 3 7 3-7 7-3-7-3z',
  archive: 'M5 8v12h14V8m-9 4h4',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
}
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect v-if="name === 'panels'" x="3" y="4" width="18" height="16" rx="2" />
    <rect v-if="name === 'archive'" x="3" y="4" width="18" height="4" rx="1" />
    <path :d="paths[name]" />
  </svg>
</template>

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
  chat: 'M20 11a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 4-12h5a7 7 0 0 1 7 7Zm-11 0h6',
  bolt: 'm13 2-8 12h6l-1 8 9-12h-6z',
  checkcircle: 'm8 12 2.5 2.5L16 9',
  gear: 'm10 3-.5 2.1-2 .9-1.8-1.1-1.8 1.8L5 8.5l-.9 2L2 11v2l2.1.5.9 2-1.1 1.8 1.8 1.8 1.8-1.1 2 .9.5 2.1h2.6l.5-2.1 2-.9 1.8 1.1 1.8-1.8-1.1-1.8.9-2L21 13v-2l-2.1-.5-.9-2 1.1-1.8-1.8-1.8-1.8 1.1-2-.9L12.6 3z',
  restore: 'M4 5v6h6M4 11a8 8 0 1 1 2 7',
}
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect v-if="name === 'panels'" x="3" y="4" width="18" height="16" rx="2" />
    <rect v-if="name === 'archive'" x="3" y="4" width="18" height="4" rx="1" />
    <circle v-if="name === 'checkcircle'" cx="12" cy="12" r="9" />
    <path v-if="name === 'gear'" d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
    <path :d="paths[name]" />
  </svg>
</template>

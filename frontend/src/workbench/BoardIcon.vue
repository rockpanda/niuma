<script setup lang="ts">
import type { BoardGlyph } from './board-types'
defineProps<{ name: BoardGlyph }>()
// These are the exact SVG shapes used by the original board.
const paths: Record<BoardGlyph, string[]> = {
  inbox: ['M4 5h16l2 10v4H2v-4zM2 15h6l2 2h4l2-2h6'],
  clock: ['M12 7v5l3 2'],
  note: ['M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5'],
  checkcircle: ['m8 12 2.5 2.5L16 9'],
  plus: ['M12 5v14M5 12h14'],
  layers: ['m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5'],
  calendar: ['M7 3v4m10-4v4M3 10h18'],
}
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle v-if="name === 'clock' || name === 'checkcircle'" cx="12" cy="12" r="9" />
    <rect v-if="name === 'calendar'" x="3" y="5" width="18" height="16" rx="2" />
    <path v-for="path in paths[name]" :key="path" :d="path" />
  </svg>
</template>

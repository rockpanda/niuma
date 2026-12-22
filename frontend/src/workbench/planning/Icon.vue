<script setup lang="ts">
import type { PlanningGlyph } from './model'
defineProps<{name:PlanningGlyph}>()
const paths: Record<PlanningGlyph,string> = {
  calendar:'M7 3v4m10-4v4M3 10h18',
  grid:'M12 4v16M4 12h16',
  left:'m15 6-6 6 6 6',
  right:'m9 6 6 6-6 6',
  plus:'M12 5v14M5 12h14',
  check:'m5 12 4 4L19 6',
  flag:'M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0',
  repeat:'m17 2 4 4-4 4M3 10V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14 0v1a3 3 0 0 1-3 3H3',
  bell:'M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  bolt:'m13 2-8 12h6l-1 8 9-12h-6z',
  chat:'M20 11a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 4-12h5a7 7 0 0 1 7 7Zm-11 0h6',
  clock:'M12 7v5l3 2',
  filter:'M4 6h16M7 12h10m-7 6h4',
}
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect v-if="name==='calendar'" x="3" y="5" width="18" height="16" rx="2"/>
    <rect v-if="name==='grid'" x="4" y="4" width="16" height="16" rx="2"/>
    <circle v-if="name==='clock'" cx="12" cy="12" r="9"/>
    <path :d="paths[name]"/>
    <circle v-if="name==='filter'" cx="8" cy="6" r="1.5" fill="currentColor"/>
  </svg>
</template>

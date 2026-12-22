<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ seed: string }>()
// Keep the skyline stable when cards are filtered or reordered.
const variant = computed(() => Array.from(props.seed).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 3)
const ridges = [
  'M0 56 28 42 42 45 78 15 89 27 94 26 115 43 143 25 160 34V70H0Z',
  'M0 53 42 31 58 39 79 27 89 32 117 10 126 20 131 19 160 40V70H0Z',
  'M0 57 22 40 38 43 59 24 73 35 102 19 125 37 146 23 160 28V70H0Z'
]
</script>

<template>
  <svg class="landscape" aria-hidden="true" viewBox="0 0 160 70" fill="currentColor">
    <circle :cx="[115,76,134][variant]" :cy="[19,15,15][variant]" r="8" opacity=".55"/>
    <path d="M46 13h1.8v1.8H46zM95 8h1.6v1.6H95zM55 22h1v1H55z" opacity=".6"/>
    <path :d="ridges[variant]" opacity=".25"/>
    <path d="M0 62 38 44 56 47 99 30 119 41 146 32 160 35V70H0Z" opacity=".22"/>
    <path d="M0 63 41 55 67 42 92 49 117 42 126 44 160 29V70H0Z" fill="var(--panel)" opacity=".75"/>
    <path d="M0 68 78 54 119 50 160 39V70H0Z" opacity=".18"/>
  </svg>
</template>

<style scoped>
.landscape{
  position:absolute;right:0;z-index:-1;pointer-events:none;
  width:min(48%,154px);height:auto;
  mask-image:linear-gradient(to right,transparent,#000 46%),var(--sky-fade,linear-gradient(#000,#000));
  mask-composite:intersect;
}
</style>

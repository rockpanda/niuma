<script setup lang="ts">
import icons from './icons.json'
import { computed } from 'vue'
interface Shape { tag: string; attrs: Record<string, string | undefined> }
const props = defineProps<{ name: string }>()
const glyph = computed(() => (icons as Record<string, Shape[]>)[props.name] ?? [])
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <component :is="shape.tag" v-for="(shape, index) in glyph" :key="index" v-bind="shape.attrs" />
  </svg>
</template>

<script setup lang="ts">
import type { Heading } from './types'
import Glyph from './Glyph.vue'
defineProps<{model:Heading}>()
</script>
<template><header class="page-heading"><div class="page-heading-identity"><span v-if="model.glyph" class="visual-mark visual-mark-module" :data-visual-tone="model.tone" aria-hidden="true"><Glyph :name="model.glyph"/></span><div class="page-heading-copy"><h1>{{ model.title }}</h1><p v-if="model.summary">{{ model.summary }}</p></div></div><div v-if="$slots.default" class="page-heading-actions"><slot/></div></header></template>

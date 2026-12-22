<script setup lang="ts">
import type { Heading } from './types'
import PageHeading from '../core/PageHeading.vue'
defineProps<{model:Heading}>()
</script>
<template>
  <PageHeading :title="model.title" :summary="model.summary" :glyph="model.glyph" :tone="model.tone">
    <template v-if="$slots.default" #default><slot/></template>
  </PageHeading>
</template>

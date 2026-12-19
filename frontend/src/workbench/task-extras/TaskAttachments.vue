<script setup lang="ts">
import CoreIcon from '../core/CoreIcon.vue'
defineProps<{ attachments: { id: string; name: string; sizeLabel: string }[] }>()
</script>
<template>
  <div v-for="file in attachments" :key="file.id" class="attachment-row">
    <button class="result" type="button" :data-download-file="file.id"><strong>{{ file.name }}</strong><small>{{ file.sizeLabel }}</small></button>
    <button type="button" class="icon-btn" :data-remove-file="file.id" aria-label="移除附件"><CoreIcon name="close" /></button>
  </div>
</template>

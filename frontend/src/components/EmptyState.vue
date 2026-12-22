<script setup lang="ts">
import WorkspaceIcon from './WorkspaceIcon.vue'
defineProps<{ title: string; detail?: string; icon?:string }>()
</script>

<template>
  <div class="empty-state">
    <span class="empty-mark" aria-hidden="true"><WorkspaceIcon v-if="icon" :name="icon"/></span>
    <strong>{{ title }}</strong>
    <p v-if="detail">{{ detail }}</p>
    <slot />
  </div>
</template>

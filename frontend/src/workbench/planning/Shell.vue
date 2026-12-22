<script setup lang="ts">
defineProps<{week:boolean}>()
</script>
<template>
  <div v-if="week" class="week-plan"><slot/></div>
  <slot v-else/>
</template>

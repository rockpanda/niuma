<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<template>
  <label class="ui-field"><span>{{ label }}</span><slot /></label>
</template>

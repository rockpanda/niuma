<script setup lang="ts">
import UiButton from './UiButton.vue'
defineProps<{page:number;pages:number;total:number;disabled?:boolean}>()
const emit=defineEmits<{change:[number]}>()
</script>
<template>
  <div v-if="pages>1" class="pagination-bar">
    <span class="muted">共 {{ total }} 条 · {{ page }}/{{ pages }} 页</span>
    <div><UiButton :disabled="disabled||page<=1" @click="emit('change',page-1)">上一页</UiButton><UiButton :disabled="disabled||page>=pages" @click="emit('change',page+1)">下一页</UiButton></div>
  </div>
</template>

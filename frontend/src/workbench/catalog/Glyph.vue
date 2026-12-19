<script setup lang="ts">
defineProps<{name:string}>()
const paths:Record<string,string>={
  close:'m6 6 12 12M18 6 6 18',clock:'M12 7v5l3 2', checkcircle:'m8 12 2.5 2.5L16 9',
  alert:'M10.5 4.4 2.9 18a1.4 1.4 0 0 0 1.2 2.1h15.8a1.4 1.4 0 0 0 1.2-2.1L13.5 4.4a1.7 1.7 0 0 0-3 0ZM12 9v4m0 3h.01',
  flag:'M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0',
  plus:'M12 5v14M5 12h14', layers:'m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5',
  left:'m15 6-6 6 6 6', right:'m9 6 6 6-6 6', folder:'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm0 3h18',
  edit:'m14 6 4 4M4 20l4.7-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z', panels:'M9 4v16',
  board:'M9 4v16m6-16v16', trash:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
  restore:'M4 5v6h6M4 11a8 8 0 1 1 2 7', archive:'M5 8v12h14V8m-9 4h4',
  transfer:'M4 8h15m-4-4 4 4-4 4m5 4H5m4-4-4 4 4 4',
  spark:'M12 2 9 9l-7 3 7 3 3 7 3-7 7-3-7-3z'
}
</script>
<template><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><template v-if="name==='more'"><circle v-for="x in [5,12,19]" :key="x" :cx="x" cy="12" r="1" fill="currentColor"/></template><template v-else><rect v-if="name==='panels'||name==='board'" x="3" y="4" width="18" height="16" rx="2"/><rect v-else-if="name==='archive'" x="3" y="4" width="18" height="4" rx="1"/><circle v-if="name==='clock'||name==='checkcircle'" cx="12" cy="12" r="9"/><path v-if="paths[name]" :d="paths[name]"/></template></svg></template>

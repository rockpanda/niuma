<script setup lang="ts">
defineProps<{name: string}>()
const paths: Record<string,string> = {
  alert:'M10.5 4.4 2.9 18a1.4 1.4 0 0 0 1.2 2.1h15.8a1.4 1.4 0 0 0 1.2-2.1L13.5 4.4a1.7 1.7 0 0 0-3 0ZM12 9v4m0 3h.01',
  report:'M6 3h9l4 4v14H6zM14 3v5h5M9 16v2m3-5v5m3-8v8',
  review:'M4 11a8 8 0 1 1 1.5 6M4 6v5h5m3-3v4l3 2',
  calendar:'M7 3v4m10-4v4M3 10h18', layers:'m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5',
  checkcircle:'m8 12 2.5 2.5L16 9', plus:'M12 5v14M5 12h14', check:'m5 12 4 4L19 6',
  chat:'M20 11a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 4-12h5a7 7 0 0 1 7 7Zm-11 0h6',
  copy:'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2',
  flag:'M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0',
  settings:'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm-2-5.5-.5 2.1-2 .9-1.8-1.1-1.8 1.8L5 8.5l-.9 2L2 11v2l2.1.5.9 2-1.1 1.8 1.8 1.8L7.5 18l2 .9.5 2.1h4l.5-2.1 2-.9 1.8 1.1 1.8-1.8-1.1-1.8.9-2L22 13v-2l-2.1-.5-.9-2 1.1-1.8-1.8-1.8L16.5 6l-2-.9L14 3z',
  sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  inbox:'M4 5h16l2 10v4H2v-4zM2 15h6l2 2h4l2-2h6',
  note:'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5', external:'M13 5h6v6m0-6-8 8m7 1v5H5V6h5',
  left:'m15 6-6 6 6 6', right:'m9 6 6 6-6 6', spark:'M12 2 9 9l-7 3 7 3 3 7 3-7 7-3-7-3z',
  edit:'m14 6 4 4M4 20l4.7-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z',
}
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle v-if="name==='checkcircle'" cx="12" cy="12" r="9"/>
    <circle v-if="name==='sun'" cx="12" cy="12" r="4"/>
    <rect v-if="name==='calendar'" x="3" y="5" width="18" height="16" rx="2"/>
    <rect v-if="name==='copy'" x="8" y="8" width="12" height="12" rx="2"/>
    <path v-if="paths[name]" :d="paths[name]"/>
  </svg>
</template>

<script setup lang="ts">
defineProps<{name:string}>()
// Static trusted SVG paths from the stable workbench, never from task content.
const paths:Record<string,string> = {
  mic:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm0 3h18"/>',
  report:'<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 16v2m3-5v5m3-8v8"/>',
  review:'<path d="M4 11a8 8 0 1 1 1.5 6M4 6v5h5m3-3v4l3 2"/>',
  alert:'<path d="M10.5 4.4 2.9 18a1.4 1.4 0 0 0 1.2 2.1h15.8a1.4 1.4 0 0 0 1.2-2.1L13.5 4.4a1.7 1.7 0 0 0-3 0ZM12 9v4m0 3h.01"/>',
  bolt:'<path d="m13 2-8 12h6l-1 8 9-12h-6z"/>',
  chat:'<path d="M20 11a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 4-12h5a7 7 0 0 1 7 7Zm-11 0h6"/>',
  tag:'<path d="M4 4h8l8 8-8 8-8-8zm4 4h.01"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/>',
  inbox:'<path d="M4 5h16l2 10v4H2v-4zM2 15h6l2 2h4l2-2h6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  checkcircle:'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  panels:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  settings:'<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m10 3-.5 2.1-2 .9-1.8-1.1-1.8 1.8L5 8.5l-.9 2L2 11v2l2.1.5.9 2-1.1 1.8 1.8 1.8L7.5 18l2 .9.5 2.1h4l.5-2.1 2-.9 1.8 1.1 1.8-1.8L19 15.5l.9-2L22 13v-2l-2.1-.5-.9-2 1.1-1.8-1.8-1.8L16.5 6l-2-.9L14 3z"/>',
  flag:'<path d="M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sort:'<path d="M5 4h14M5 9h11M5 14h8M5 19h5"/>',
  filter:'<path d="M4 6h16M7 12h10m-7 6h4"/><circle cx="8" cy="6" r="1.5" fill="currentColor"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  external:'<path d="M13 5h6v6m0-6-8 8m7 1v5H5V6h5"/>',
  more:'<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/>',
  transfer:'<path d="M4 8h15m-4-4 4 4-4 4m5 4H5m4-4-4 4 4 4"/>',
  restore:'<path d="M4 5v6h6M4 11a8 8 0 1 1 2 7"/>',
  edit:'<path d="m14 6 4 4M4 20l4.7-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  left:'<path d="m15 6-6 6 6 6"/>',
  right:'<path d="m9 6 6 6-6 6"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  board:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/>',
  grid:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16M4 12h16"/>',
  note:'<path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"/>'
}
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="paths[name]??''" />
</template>

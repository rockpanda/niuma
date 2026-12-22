<script setup lang="ts">
import {computed,ref} from 'vue'
import type {meetingReading} from '../composables/meeting-reading'

const props=defineProps<{reading:ReturnType<typeof meetingReading>}>()
const expanded=ref(false)
const visible=computed(()=>expanded.value?props.reading.points:props.reading.points.slice(0,3))
const long=computed(()=>props.reading.points.length>3||props.reading.points.some(p=>p.text.length>110))
function locate(id:string){document.getElementById(id)?.scrollIntoView({block:'start'})}
</script>
<template>
  <section class="meeting-summary" id="meeting-summary" aria-label="会议总结">
    <header>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="M3 6h10M3 12h8M3 18h13M18 3l1.5 4.5L23 9l-3.5 1.5L18 15l-1.5-4.5L13 9l3.5-1.5Z"/></svg>
      <h3>会议总结</h3><small>{{ reading.original?'原文摘录':'本地摘录' }}</small>
      <button v-if="long" :aria-expanded="expanded" @click="expanded=!expanded">{{ expanded?'收起':'展开全部' }}</button>
    </header>
    <p v-for="point in visible" :key="point.text">
      <button :aria-label="'定位原文：'+point.text.slice(0,16)" title="定位原文" @click="locate(point.id)">{{ point.label||'↗' }}</button>
      <span>{{ !expanded&&point.text.length>110?point.text.slice(0,110)+'…':point.text }}</span>
    </p>
  </section>
</template>
<style scoped>
.meeting-summary{margin-bottom:26px;padding:16px 18px;background:linear-gradient(115deg,#203036,#21272f);border:1px solid #31464c;border-radius:12px;scroll-margin-top:66px}
header{display:flex;align-items:center;flex-wrap:wrap;gap:7px;color:var(--aqua);margin-bottom:10px}
h3{margin:0;color:#e3faf6;font-size:17px}
small{font-size:12px;color:#a2baba}
button{font:inherit;font-size:13px;background:none;border:0;color:var(--aqua);cursor:pointer;padding:0}
button:hover{text-decoration:underline}
header button{margin-left:auto}
p{display:flex;align-items:baseline;gap:12px;margin:7px 0 0;line-height:1.75;font-size:15px;color:#e1e8eb;overflow-wrap:anywhere}
p button{flex:none;font-weight:600}
@media(max-width:540px){.meeting-summary{padding:13px}p{gap:8px}}
</style>

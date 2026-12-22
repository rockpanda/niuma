<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import UiSelect from './UiSelect.vue'

const props=defineProps<{sections:{id:string;title:string}[]; taskCount:number; hasSummary:boolean}>()
const active=ref('')
const links=ref<HTMLElement>()
const options=computed(()=>[
  {value:'meeting-top',label:'回到开头'},
  ...(props.hasSummary?[{value:'meeting-summary',label:'会议总结'}]:[]),
  ...props.sections.map(s=>({value:s.id,label:s.title})),
  {value:'meeting-tasks',label:'会议待办 · '+props.taskCount},
  {value:'meeting-assistant',label:'提炼与问询'}
])
const selection=computed({get:()=>active.value,set:jump})
let frame=0
let pinned:{id:string;y:number}|undefined
function jump(id:string){
  const target=document.getElementById(id)
  if(!target)return
  target.scrollIntoView({block:'start'})
  // Several short chapters at the end can share the same scroll position.
  pinned={id,y:window.scrollY}
  active.value=id
}
function sync(){
  frame=0
  if(pinned&&Math.abs(pinned.y-window.scrollY)<1)return
  pinned=undefined
  let current=props.hasSummary?'meeting-summary':props.sections[0]?.id??'meeting-top'
  for(const item of props.sections){
    const node=document.getElementById(item.id)
    if(!node||node.getBoundingClientRect().top>100)break
    current=item.id
  }
  if(window.scrollY>1&&window.scrollY+innerHeight>=document.documentElement.scrollHeight-1){
    current=props.sections.at(-1)?.id??current
  }
  active.value=current
}
function schedule(){
  if(!frame)frame=requestAnimationFrame(sync)
}
watch(active,()=>{
  const list=links.value
  const row=list?.querySelector<HTMLElement>('[aria-current]')
  if(!list||!row)return
  if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop
  else if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)
    list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight
},{flush:'post'})
onMounted(()=>{
  sync()
  window.addEventListener('scroll',schedule,{passive:true})
  window.addEventListener('resize',schedule)
})
onUnmounted(()=>{
  cancelAnimationFrame(frame)
  window.removeEventListener('scroll',schedule)
  window.removeEventListener('resize',schedule)
})
</script>
<template>
  <nav class="outline" aria-label="纪要目录">
    <div class="outline-head"><span>正文 · {{ sections.length }} 节</span><button @click="jump('meeting-top')">回到开头 ↑</button></div>
    <button v-if="hasSummary" class="summary-jump" :aria-current="active==='meeting-summary'?'location':undefined" @click="jump('meeting-summary')">会议总结</button>
    <div class="outline-list" ref="links">
      <button v-for="(section,i) in sections" :key="section.id" :aria-current="active===section.id?'location':undefined" @click="jump(section.id)">
        <small>{{ String(i+1).padStart(2,'0') }}</small><span>{{ section.title }}</span>
      </button>
    </div>
    <div class="outline-foot">
      <button @click="jump('meeting-tasks')">会议待办 <b>{{ taskCount }}</b></button>
      <button @click="jump('meeting-assistant')">提炼与问询</button>
    </div>
    <div class="outline-mobile"><span>目录</span><UiSelect compact label="纪要目录" v-model="selection" :options="options"/></div>
  </nav>
</template>
<style scoped>
.outline{display:flex;flex-direction:column;min-height:0;min-width:0}
button{background:transparent;border:0;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:7px}
button:hover{background:var(--surface-raised);color:var(--text)}
.outline-head,.outline-foot{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;font-size:12px;color:var(--muted);padding:6px 4px}
.outline-head button,.outline-foot button{padding:5px 2px;color:var(--focus)}
.outline-foot{border-top:1px solid var(--line);margin-top:10px;padding-bottom:0}
.outline-foot b{color:var(--amber)}
.outline-list{position:relative;display:grid;gap:2px;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
.outline-list button{display:grid;grid-template-columns:22px minmax(0,1fr);gap:5px;align-items:baseline;padding:9px 8px;font-size:13px;line-height:1.5;overflow-wrap:anywhere;color:#d0cddb}
.outline-list small{font-size:11px;font-variant-numeric:tabular-nums;color:var(--muted)}
.outline-list button[aria-current]{background:#342949;color:#f1eaff;box-shadow:inset 3px 0 var(--accent);font-weight:650}
.outline-list button[aria-current] small{color:#cdbfff}
.summary-jump{padding:8px;font-size:13px;font-weight:600;color:var(--aqua)}
.summary-jump[aria-current]{background:#203036;box-shadow:inset 3px 0 var(--aqua)}
.outline-mobile{display:none}
@media(max-width:720px){
  .summary-jump,.outline-head,.outline-list,.outline-foot{display:none}
  .outline-mobile{display:grid;align-items:center;gap:6px;font-size:12px;color:var(--muted);min-width:0;grid-template-columns:auto minmax(0,1fr)}
  .outline-mobile :deep(button){min-width:0;max-width:100%}
  .outline-mobile :deep(button span){overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
}
</style>

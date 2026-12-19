<script setup lang="ts">
import { nextTick, ref } from 'vue'
import UiPopover from './UiPopover.vue'
defineProps<{label:string;disabled?:boolean}>()
const model=defineModel<string>({required:true})
const hour=ref(''),minute=ref('')
const hours=Array.from({length:24},(_,i)=>String(i).padStart(2,'0'))
const minutes=Array.from({length:60},(_,i)=>String(i).padStart(2,'0'))
const hourList=ref<HTMLElement>(),minuteList=ref<HTMLElement>()
async function open() {
  const [h='',m='']=model.value.split(':');hour.value=h;minute.value=m
  await nextTick()
  for(const [list,value] of [[hourList.value,h],[minuteList.value,m]] as const) {
    list?.querySelector<HTMLElement>('[data-value="'+value+'"]')?.scrollIntoView({block:'nearest'})
  }
}
function navigate(event:KeyboardEvent) {
  const options=[...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button')]
  const index=options.indexOf(document.activeElement as HTMLButtonElement)
  const next=event.key==='ArrowDown'?Math.min(index+1,options.length-1):event.key==='ArrowUp'?Math.max(index-1,0):event.key==='Home'?0:event.key==='End'?options.length-1:-1
  if(next>=0){event.preventDefault();options[next]?.focus()}
}
function choose(close:()=>void) {
  if(!hour.value||!minute.value) return
  model.value=hour.value+':'+minute.value
  close()
}
</script>
<template>
  <UiPopover :label="label" :display="model || '未设置'" :disabled="disabled" wide @open="open">
    <template #default="{close}">
      <div class="picker-times">
        <div><span>小时</span><div ref="hourList" class="time-options" role="group" aria-label="小时" @keydown="navigate"><button v-for="h in hours" :key="h" type="button" :data-value="h" :data-initial-focus="h===(hour||'00')?'':undefined" :tabindex="h===(hour||'00')?0:-1" :aria-pressed="h===hour" :class="{selected:h===hour}" @click="hour=h">{{ h }}</button></div></div>
        <div><span>分钟</span><div ref="minuteList" class="time-options" role="group" aria-label="分钟" @keydown="navigate"><button v-for="m in minutes" :key="m" type="button" :data-value="m" :tabindex="m===(minute||'00')?0:-1" :aria-pressed="m===minute" :class="{selected:m===minute}" @click="minute=m">{{ m }}</button></div></div>
      </div>
      <div class="picker-footer"><button type="button" @click="model='';close()">清除</button><button type="button" @click="close()">取消</button><button type="button" class="picker-apply" :disabled="!hour||!minute" @click="choose(close)">应用</button></div>
    </template>
  </UiPopover>
</template>

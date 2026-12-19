<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { today, validDay, monthDays, monthLabel, shiftDay, shiftMonth } from '../composables/dates'
import UiPopover from './UiPopover.vue'
const props = withDefaults(defineProps<{label:string; disabled?:boolean; clearable?:boolean}>(),{clearable:true})
const model = defineModel<string>({required:true})
const month = ref(today().slice(0,7))
const focused = ref(today())
const calendar = ref<HTMLElement>()
const days = computed(()=>monthDays(month.value))
function open() {
  focused.value=validDay(model.value)?model.value:today()
  month.value=focused.value.slice(0,7)
}
function choose(day:string,close:()=>void) {model.value=day;close()}
function moveMonth(offset:number) {
  month.value=shiftMonth(month.value,offset)
  focused.value=month.value+'-01'
}
async function navigate(event:KeyboardEvent) {
  const offsets:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}
  const offset=offsets[event.key]
  if(offset===undefined) return
  event.preventDefault()
  focused.value=shiftDay(focused.value,offset)
  month.value=focused.value.slice(0,7)
  await nextTick()
  calendar.value?.querySelector<HTMLElement>('[data-day="'+focused.value+'"]')?.focus()
}
</script>
<template>
  <UiPopover :label="label" :display="model ? model.replaceAll('-','/') : '选择日期'" :disabled="disabled" wide @open="open">
    <template #default="{close}">
      <div class="picker-calendar">
        <div class="picker-month"><button type="button" aria-label="上个月" @click="moveMonth(-1)">‹</button><strong>{{ monthLabel(month) }}</strong><button type="button" aria-label="下个月" @click="moveMonth(1)">›</button></div>
        <div class="picker-week"><span v-for="day in ['一','二','三','四','五','六','日']" :key="day">{{ day }}</span></div>
        <div ref="calendar" class="picker-days" @keydown="navigate">
          <button v-for="day in days" :key="day" :data-day="day" :data-initial-focus="day===focused?'':undefined" :tabindex="day===focused?0:-1" :aria-label="day" :aria-pressed="model===day" type="button" :class="{ 'outside-month': !day.startsWith(month),'current-day':day===today(),'selected-day':day===model }" @focus="focused=day" @click="choose(day,close)">{{ Number(day.slice(8)) }}</button>
        </div>
        <div class="picker-footer"><button v-if="clearable" type="button" @click="choose('',close)">清除</button><button type="button" @click="choose(today(),close)">今天</button></div>
      </div>
    </template>
  </UiPopover>
</template>

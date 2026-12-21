<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { monthDays, monthLabel, shiftDay, shiftMonth, today } from '../composables/dates'
import { clockValues, scheduleDayAllowed, scheduleParts, scheduleValue, scheduleMin, scheduleMax, type ScheduleKind } from './schedule-picker-model'
import UiPopover from './UiPopover.vue'
import Icon from '../workbench/core/CoreIcon.vue'
const props=withDefaults(defineProps<{label:string;kind:ScheduleKind;disabled?:boolean;clearable?:boolean;min?:string;max?:string;rangeStart?:string;rangeEnd?:string;todayLabel?:string;compact?:boolean;classic?:boolean;embedded?:boolean;alignEnd?:boolean;controlId?:string;glyph?:string;reminder?:boolean}>(),{clearable:true,todayLabel:'今天'})
const model=defineModel<string>({required:true})
const day=ref(''),month=ref(today().slice(0,7)),hour=ref(''),minute=ref(''),focused=ref(''),error=ref('')
const content=ref<HTMLElement>(),dateInput=ref<HTMLInputElement>()
const clock=({hour:clockValues(24),minute:clockValues(60)})
const limits=computed(()=>({min:props.min,max:props.max,required:!props.clearable}))
const allowed=(value:string)=>scheduleDayAllowed(value,limits.value)
const dateOnly=computed(()=>props.kind==='date'),timeOnly=computed(()=>props.kind==='time')
const display=computed(()=>{
  const v=model.value.replaceAll('-','/').replace('T',' ')
  return (props.reminder&&model.value.startsWith(today().slice(0,4)+'-')?v.slice(5):v)||(props.reminder?'提醒':timeOnly.value?'未设置':'选择日期')
})
const minMonth=computed(()=>((timeOnly.value?'':props.min)||scheduleMin).slice(0,7)),maxMonth=computed(()=>((timeOnly.value?'':props.max)||scheduleMax).slice(0,7))
const canShift=(offset:number)=>{const m=shiftMonth(month.value,offset);return /^\d{4}-\d{2}$/.test(m)&&m>=minMonth.value&&m<=maxMonth.value}
function open(){
  const parts=scheduleParts(props.kind,model.value)
  day.value=parts.day;hour.value=parts.hour;minute.value=parts.minute;error.value=''
  const initial=(allowed(parts.day)?parts.day:today()).slice(0,7)
  month.value=initial<minMonth.value?minMonth.value:initial>maxMonth.value?maxMonth.value:initial
  focused.value=allowed(parts.day)?parts.day:allowed(today())&&today().startsWith(month.value)?today():monthDays(month.value).find(d=>d.startsWith(month.value)&&allowed(d))||''
  nextTick(()=>{for(const grid of content.value?.querySelectorAll<HTMLElement>('.ui-clock-grid')||[]) {const selected=grid.querySelector<HTMLElement>('[aria-selected="true"]');if(selected)grid.scrollTop=selected.offsetTop-(grid.clientHeight-selected.offsetHeight)/2}})
}
function commit(value:string,close:()=>void){close();model.value=value}
function choose(value:string,close:()=>void){if(!allowed(value))return;if(dateOnly.value){commit(value,close);return}day.value=value;month.value=value.slice(0,7);focused.value=value;error.value='';nextTick(()=>content.value?.querySelector<HTMLElement>('[data-clock-part="hour"] [tabindex="0"]')?.focus())}
function move(offset:number){if(canShift(offset)){month.value=shiftMonth(month.value,offset);focused.value=monthDays(month.value).find(d=>d.startsWith(month.value)&&allowed(d))||''}}
async function navigateDay(event:KeyboardEvent){const offset=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7} as Record<string,number>)[event.key];if(offset===undefined)return;event.preventDefault();const next=shiftDay((event.target as HTMLElement).dataset.calendarDay||focused.value,offset);if(!allowed(next))return;focused.value=next;month.value=next.slice(0,7);await nextTick();content.value?.querySelector<HTMLElement>(`[data-calendar-day="${next}"]`)?.focus()}
function selectClock(part:'hour'|'minute',v:string){(part==='hour'?hour:minute).value=v;error.value=''}
function navigateClock(event:KeyboardEvent){const grid=event.currentTarget as HTMLElement,options=[...grid.querySelectorAll<HTMLButtonElement>('button')],at=options.indexOf(document.activeElement as HTMLButtonElement);const offset=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4} as Record<string,number>)[event.key];const next=event.key==='Home'?0:event.key==='End'?options.length-1:offset===undefined?-1:Math.max(0,Math.min(options.length-1,at+offset));if(next<0)return;event.preventDefault();options.forEach((item,i)=>item.tabIndex=i===next?0:-1);options[next]?.focus()}
function apply(close:()=>void){const result=scheduleValue(props.kind,day.value,hour.value,minute.value,limits.value);if('value' in result&&result.value!==undefined){commit(result.value,close);return}error.value=result.error||'请输入有效时间';if(result.field==='date')dateInput.value?.focus();else content.value?.querySelector<HTMLElement>(`[data-clock-part="${result.field}"] [tabindex="0"]`)?.focus()}
</script>
<template>
  <UiPopover :label="label" :display="display" :disabled="disabled" :compact="compact" :classic="classic" :embedded="embedded" :align-end="alignEnd" :control-id="controlId" :scheduled="reminder&&!!model" :tooltip="reminder?label+(model?' · '+model.replace('T',' '):''):undefined" wide @open="open">
    <template #leading><Icon v-if="classic" :name="glyph||(timeOnly?'clock':reminder?'bell':'calendar')"/></template>
    <template #chevron><Icon v-if="classic" name="down"/><span v-else aria-hidden="true" class="picker-chevron">⌄</span></template>
    <template #default="{close}">
      <div ref="content" class="schedule-panel">
        <template v-if="!timeOnly">
          <div class="ui-calendar-head"><strong aria-live="polite">{{monthLabel(month)}}</strong><div class="control-segment"><button type="button" class="secondary" aria-label="上个月" :disabled="!canShift(-1)" @click="move(-1)"><Icon name="left"/></button><button type="button" class="secondary" aria-label="下个月" :disabled="!canShift(1)" @click="move(1)"><Icon name="right"/></button></div></div>
          <div class="ui-calendar-grid" @keydown="navigateDay"><span v-for="weekday in '一二三四五六日'" :key="weekday">周{{weekday}}</span><button v-for="d in monthDays(month)" :key="d" type="button" class="ui-calendar-day" :data-calendar-day="d" :data-initial-focus="focused===d?'':undefined" :tabindex="focused===d?0:-1" :data-outside="!d.startsWith(month)" :data-in-period="!!rangeStart&&d>=rangeStart&&d<=(rangeEnd||rangeStart)" :aria-label="d" :aria-pressed="day===d" :aria-current="d===today()?'date':undefined" :disabled="!allowed(d)" @focus="focused=d" @click="choose(d,close)">{{Number(d.slice(8))}}</button></div>
          <div class="ui-picker-fields"><label class="field">日期<input ref="dateInput" v-model="day" type="text" class="ui-picker-date-text" placeholder="YYYY-MM-DD" maxlength="10" @keydown.enter.prevent="apply(close)" @input="error=''"></label></div>
        </template>
        <div v-if="!dateOnly" class="ui-time-picker"><div class="ui-clock-summary"><span>时间</span><output class="ui-clock-value">{{hour||minute?(hour||'--')+':'+(minute||'--'):'未设置'}}</output></div><div class="ui-time-parts"><div v-for="part in (['hour','minute'] as const)" :key="part" class="ui-clock-part"><span>{{part==='hour'?'小时':'分钟'}}</span><div class="ui-clock-grid" role="listbox" :aria-label="part==='hour'?'小时':'分钟'" :data-clock-part="part" @keydown="navigateClock"><button v-for="v in clock[part]" :key="v" role="option" type="button" :data-clock-option="v" :aria-selected="v===(part==='hour'?hour:minute)" :data-initial-focus="timeOnly&&part==='hour'&&v===(hour||'00')?'':undefined" :tabindex="v===((part==='hour'?hour:minute)||'00')?0:-1" @click="selectClock(part,v)">{{v}}</button></div></div></div></div>
        <small v-if="error" class="ui-clock-error" role="status">{{error}}</small>
        <div class="ui-picker-actions"><button v-if="clearable" type="button" class="secondary" data-calendar-clear @click="commit('',close)">清除</button><button v-if="!timeOnly&&allowed(today())" type="button" class="secondary" data-calendar-today @click="choose(today(),close)">{{todayLabel}}</button><button type="button" class="secondary" data-picker-close @click="close()">取消</button><button type="button" class="primary" data-calendar-apply @click="apply(close)">{{dateOnly?'跳转':'应用'}}</button></div>
      </div>
    </template>
  </UiPopover>
</template>

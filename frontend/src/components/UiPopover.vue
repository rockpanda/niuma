<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import { placeWorkspacePicker } from './picker-placement'

const props = withDefaults(defineProps<{ label: string; display: string; disabled?: boolean; wide?: boolean; compact?: boolean; classic?: boolean; embedded?: boolean; alignEnd?: boolean; scheduled?: boolean; tooltip?:string; controlId?: string; searchable?:boolean; popupRole?: 'listbox' | 'dialog' }>(), { popupRole: 'dialog' })
const emit = defineEmits<{ open: [] }>()
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const opened = ref(false)
const portal = shallowRef<HTMLElement>()
const generatedId = useId()
const uid = props.controlId ?? generatedId
let optionWidth=168
let resizeObserver:ResizeObserver|undefined
let ownerDialog:HTMLDialogElement|undefined
const ownerClosed=()=>close(false)
function position() {
  if (!opened.value || !trigger.value || !panel.value) return
  const scroller=trigger.value.closest('[data-picker-scroll]')
  if(scroller){
    const bounds=scroller.getBoundingClientRect(),anchor=trigger.value.getBoundingClientRect()
    if(anchor.bottom<=bounds.top||anchor.top>=bounds.bottom){close(false);return}
  }
  const compactList=props.compact&&!props.classic&&!props.searchable&&props.popupRole==='listbox'
  const fits=placeWorkspacePicker(trigger.value,panel.value,{minWidth:props.wide?310:optionWidth,maxHeight:props.wide?480:compactList?410:290,alignEnd:props.alignEnd,keepWhole:props.wide&&!props.classic})
  if(!fits)close(false)
}
async function toggle() {
  if (props.disabled) return
  if (opened.value) { close(); return }
  if(!trigger.value)return
  ownerDialog=trigger.value.closest('dialog')??undefined
  portal.value=ownerDialog??document.body
  ownerDialog?.addEventListener('close',ownerClosed)
  listen()
  opened.value = true
  emit('open')
  await nextTick()
  if(!opened.value||!panel.value||!trigger.value?.isConnected||ownerDialog&&!ownerDialog.open){close(false);return}
  if(props.classic&&panel.value.showPopover){panel.value.popover="manual";panel.value.showPopover()}
  // Measure once per opening. Long names can use spare room without changing the field.
  if(!props.classic&&props.popupRole==='listbox'){
    panel.value.style.width='max-content'
    const compactList=props.compact&&!props.searchable
    optionWidth=Math.max(compactList?128:168,Math.min(420,panel.value.offsetWidth+(compactList?8:24)))
  }
  position()
  if(!opened.value)return
  if(typeof ResizeObserver!=='undefined'&&panel.value){resizeObserver=new ResizeObserver(position);resizeObserver.observe(panel.value)}
  const focus = panel.value?.querySelector<HTMLElement>('[data-initial-focus]') ?? panel.value
  const search=props.searchable&&!window.matchMedia('(pointer:coarse)').matches
    ? panel.value.querySelector<HTMLInputElement>('.picker-search input') : null
  ;(search??focus)?.focus({preventScroll:true})
  if(props.popupRole==='listbox'&&focus&&focus!==panel.value){
    const item=focus.getBoundingClientRect(),box=panel.value.getBoundingClientRect()
    const inset=panel.value.querySelector('.picker-search')?.clientHeight??0
    if(item.bottom>box.bottom||item.top<box.top+inset)panel.value.scrollTop+=item.top-box.top-inset-Math.max(0,(box.height-inset-item.height)/2)
  }
}
function close(restore = true) {
  if (!opened.value) return
  unlisten()
  resizeObserver?.disconnect();resizeObserver=undefined
  ownerDialog?.removeEventListener('close',ownerClosed);ownerDialog=undefined
  if(panel.value?.hidePopover&&panel.value.matches(':popover-open'))panel.value.hidePopover()
  opened.value = false
  if (restore && !props.disabled) trigger.value?.focus({preventScroll:true})
}
function contains(node:Node) {return root.value?.contains(node)||panel.value?.contains(node)}
function outside(event: Event) {
  if (opened.value && event.target instanceof Node && !contains(event.target)) close(false)
}
function focusOut(event: FocusEvent) {
  if (opened.value && event.relatedTarget instanceof Node && !contains(event.relatedTarget)) close(false)
}
function escape(event: KeyboardEvent) {
  if(opened.value&&props.popupRole==='listbox'&&event.key==='Tab'){close();return}
  if (opened.value && !event.isComposing && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
}
function onScroll(event:Event) {
  if(!(event.target instanceof Node&&panel.value?.contains(event.target)))position()
}
watch(() => props.disabled, disabled => { if (disabled) close(false) })
function listen() {
  document.addEventListener('pointerdown', outside)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', onScroll, true)
  window.visualViewport?.addEventListener('resize', position)
  window.visualViewport?.addEventListener('scroll', position)
}
function unlisten() {
  document.removeEventListener('pointerdown', outside)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', onScroll, true)
  window.visualViewport?.removeEventListener('resize', position)
  window.visualViewport?.removeEventListener('scroll', position)
}
onBeforeUnmount(()=>close(false))
</script>

<template>
  <div ref="root" class="ui-field ui-popover" :class="{'ui-popover-compact':compact,'ui-control':classic&&!embedded}" @focusout="focusOut" @keydown="escape">
    <span :id="uid + '-label'" :class="{'picker-label-hidden':compact}" :hidden="classic && compact">{{ label }}</span>
    <button ref="trigger" type="button" class="picker-trigger" :class="{ 'picker-open': opened, secondary:classic, 'ui-control-trigger':classic }" :id="uid + '-value'" :title="tooltip ?? (!classic && popupRole==='listbox' ? display : undefined)" :data-scheduled="scheduled?'':undefined" :aria-labelledby="uid + '-label ' + uid + '-value'" :aria-expanded="opened" :aria-controls="opened ? uid + '-panel' : undefined" :aria-haspopup="searchable ? 'dialog' : popupRole" :disabled="disabled" @click="toggle" @keydown.down.prevent="!opened && toggle()" @keydown.up.prevent="!opened && toggle()">
      <slot name="leading"/><span class="picker-value">{{ display }}</span>
      <slot name="chevron">
        <svg class="picker-chevron" aria-hidden="true" focusable="false" viewBox="0 0 12 12" fill="none"
             stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="m2 4 4 4 4-4"/>
        </svg>
      </slot>
    </button>
    <Teleport v-if="opened && portal" :to="portal">
      <div ref="panel" :id="uid + '-panel'" :role="searchable ? 'dialog' : popupRole" :aria-labelledby="uid + '-label'" tabindex="-1" class="picker-panel" :class="{'compact-options':compact&&!classic&&!searchable&&popupRole==='listbox','ui-picker ui-picker-floating':classic,'ui-picker-options':classic&&!wide,'ui-picker-calendar':classic&&wide}" @keydown="escape" @focusout="focusOut">
        <slot :close="() => close()" />
      </div>
    </Teleport>
  </div>
</template>

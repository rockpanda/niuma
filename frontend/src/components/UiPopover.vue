<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { placeWorkspacePicker } from './picker-placement'

const props = withDefaults(defineProps<{ label: string; display: string; disabled?: boolean; wide?: boolean; compact?: boolean; classic?: boolean; embedded?: boolean; alignEnd?: boolean; scheduled?: boolean; tooltip?:string; controlId?: string; popupRole?: 'listbox' | 'dialog' }>(), { popupRole: 'dialog' })
const emit = defineEmits<{ open: [] }>()
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const opened = ref(false)
const portal = shallowRef<HTMLElement>()
const generatedId = useId()
const uid = props.controlId ?? generatedId
let resizeObserver:ResizeObserver|undefined
let ownerDialog:HTMLDialogElement|undefined
const ownerClosed=()=>close(false)
function position() {
  if (!opened.value || !trigger.value || !panel.value) return
  const fits=placeWorkspacePicker(trigger.value,panel.value,{minWidth:props.wide?310:168,maxHeight:props.wide?480:290,alignEnd:props.alignEnd})
  if(!fits)close(false)
}
async function toggle() {
  if (props.disabled) return
  if (opened.value) { close(); return }
  if(!trigger.value)return
  ownerDialog=trigger.value.closest('dialog')??undefined
  portal.value=ownerDialog??document.body
  ownerDialog?.addEventListener('close',ownerClosed)
  opened.value = true
  emit('open')
  await nextTick()
  if(!opened.value||!panel.value||!trigger.value?.isConnected||ownerDialog&&!ownerDialog.open){close(false);return}
  if(props.classic&&panel.value.showPopover){panel.value.popover="manual";panel.value.showPopover()}
  position()
  if(!opened.value)return
  if(typeof ResizeObserver!=='undefined'&&panel.value){resizeObserver=new ResizeObserver(position);resizeObserver.observe(panel.value)}
  const focus = panel.value?.querySelector<HTMLElement>('[data-initial-focus]') ?? panel.value
  focus?.focus({preventScroll:true})
}
function close(restore = true) {
  if (!opened.value) return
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
  if (opened.value && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
}
function onScroll(event:Event) {
  if(!(event.target instanceof Node&&panel.value?.contains(event.target)))position()
}
watch(() => props.disabled, disabled => { if (disabled) close(false) })
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', onScroll, true)
  window.visualViewport?.addEventListener('resize', position)
  window.visualViewport?.addEventListener('scroll', position)
})
onBeforeUnmount(() => {
  close(false)
  document.removeEventListener('pointerdown', outside)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', onScroll, true)
  window.visualViewport?.removeEventListener('resize', position)
  window.visualViewport?.removeEventListener('scroll', position)
})
</script>

<template>
  <div ref="root" class="ui-field ui-popover" :class="{'ui-popover-compact':compact,'ui-control':classic&&!embedded}" @focusout="focusOut" @keydown="escape">
    <span :id="uid + '-label'" :class="{'picker-label-hidden':compact}" :hidden="classic && compact">{{ label }}</span>
    <button ref="trigger" type="button" class="picker-trigger" :class="{ 'picker-open': opened, secondary:classic, 'ui-control-trigger':classic }" :id="uid + '-value'" :title="tooltip" :data-scheduled="scheduled?'':undefined" :aria-labelledby="uid + '-label ' + uid + '-value'" :aria-expanded="opened" :aria-controls="opened ? uid + '-panel' : undefined" :aria-haspopup="popupRole" :disabled="disabled" @click="toggle" @keydown.down.prevent="!opened && toggle()" @keydown.up.prevent="!opened && toggle()">
      <slot name="leading"/><span>{{ display }}</span><slot name="chevron"><span aria-hidden="true" class="picker-chevron">⌄</span></slot>
    </button>
    <Teleport v-if="opened && portal" :to="portal">
      <div ref="panel" :id="uid + '-panel'" :role="popupRole" :aria-labelledby="uid + '-label'" tabindex="-1" class="picker-panel" :class="{'ui-picker ui-picker-floating':classic,'ui-picker-options':classic&&!wide,'ui-picker-calendar':classic&&wide}" @keydown="escape" @focusout="focusOut">
        <slot :close="() => close()" />
      </div>
    </Teleport>
  </div>
</template>

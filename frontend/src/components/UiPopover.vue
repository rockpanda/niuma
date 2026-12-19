<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

const props = withDefaults(defineProps<{ label: string; display: string; disabled?: boolean; wide?: boolean; popupRole?: 'listbox' | 'dialog' }>(), { popupRole: 'dialog' })
const emit = defineEmits<{ open: [] }>()
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const opened = ref(false)
const above = ref(false)
const right = ref(false)
const uid = useId()
function position() {
  if (!trigger.value) return
  const rect = trigger.value.getBoundingClientRect()
  const height = panel.value?.offsetHeight || 320
  const width = panel.value?.offsetWidth || (props.wide ? 300 : rect.width)
  above.value = window.innerHeight - rect.bottom < height + 10 && rect.top > window.innerHeight - rect.bottom
  right.value = rect.left + width > window.innerWidth - 12
}
async function toggle() {
  if (props.disabled) return
  if (opened.value) { close(); return }
  opened.value = true
  emit('open')
  await nextTick()
  position()
  const focus = panel.value?.querySelector<HTMLElement>('[data-initial-focus]') ?? panel.value
  focus?.focus()
}
function close(restore = true) {
  if (!opened.value) return
  opened.value = false
  if (restore && !props.disabled) trigger.value?.focus()
}
function outside(event: Event) {
  if (opened.value && event.target instanceof Node && !root.value?.contains(event.target)) close(false)
}
function focusOut(event: FocusEvent) {
  if (opened.value && event.relatedTarget instanceof Node && !root.value?.contains(event.relatedTarget)) close(false)
}
function escape(event: KeyboardEvent) {
  if (opened.value && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
}
watch(() => props.disabled, disabled => { if (disabled) close(false) })
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', position, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', position, true)
})
</script>

<template>
  <div ref="root" class="ui-field ui-popover" @focusout="focusOut" @keydown="escape">
    <span :id="uid + '-label'">{{ label }}</span>
    <button ref="trigger" type="button" class="picker-trigger" :class="{ 'picker-open': opened }" :id="uid + '-value'" :aria-labelledby="uid + '-label ' + uid + '-value'" :aria-expanded="opened" :aria-controls="uid + '-panel'" :aria-haspopup="popupRole" :disabled="disabled" @click="toggle" @keydown.down.prevent="!opened && toggle()">
      <span>{{ display }}</span><span aria-hidden="true" class="picker-chevron">⌄</span>
    </button>
    <div v-if="opened" ref="panel" :id="uid + '-panel'" :role="popupRole" :aria-labelledby="uid + '-label'" tabindex="-1" class="picker-panel" :class="{ 'picker-above': above, 'picker-right': right, 'picker-wide': wide }">
      <slot :close="() => close()" />
    </div>
  </div>
</template>

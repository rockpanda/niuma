<script setup lang="ts" generic="T extends string">
import { computed } from 'vue'
import UiPopover from './UiPopover.vue'
const props = defineProps<{ label: string; options: {value:T;label:string;disabled?:boolean;hidden?:boolean}[]; disabled?: boolean; placeholder?: string; compact?: boolean; classic?: boolean; embedded?:boolean; alignEnd?:boolean; controlId?: string }>()
const visible = computed(()=>props.options.filter(o=>!o.hidden))
const model = defineModel<T>({ required: true })
const initialOption = computed(()=>visible.value.find(option=>option.value===model.value&&!option.disabled)??visible.value.find(option=>!option.disabled))
const display = computed(() => props.options.find(option => option.value === model.value)?.label ?? props.placeholder ?? '请选择')
function select(value: T, close: () => void) { close(); model.value = value }
function navigate(event: KeyboardEvent) {
  const parent = event.currentTarget as HTMLElement
  const options = [...parent.querySelectorAll<HTMLButtonElement>('[role="option"]:enabled')]
  if(!options.length)return
  const focused = options.indexOf(document.activeElement as HTMLButtonElement)
  let next = focused
  switch (event.key) {
    case 'ArrowDown': next = (focused + 1) % options.length; break
    case 'ArrowUp': next = (focused <= 0 ? options.length - 1 : focused - 1); break
    case 'Home': next = 0; break
    case 'End': next = options.length - 1; break
    default: return
  }
  event.preventDefault()
  options[next]?.focus()
}
</script>
<template>
  <UiPopover :label="label" :display="display" :disabled="disabled" :compact="compact" :classic="classic" :embedded="embedded" :align-end="alignEnd" :control-id="controlId" popup-role="listbox">
    <template #leading><slot name="leading"/></template>
    <template v-if="$slots.chevron" #chevron><slot name="chevron"/></template>
    <template #default="{ close }">
      <div class="picker-options" @keydown="navigate">
        <button v-for="option in visible" :key="option.value" type="button" role="option" :aria-selected="model === option.value" :disabled="option.disabled" :data-initial-focus="option===initialOption ? '' : undefined" class="picker-option" :class="{'ui-option':classic}" @click="select(option.value,close)">
          <span>{{ option.label }}</span><slot v-if="model === option.value" name="check"><span aria-hidden="true">✓</span></slot>
        </button>
        <p v-if="!visible.length" class="muted" :class="{'ui-picker-message':classic}">暂无选项</p>
      </div>
    </template>
  </UiPopover>
</template>

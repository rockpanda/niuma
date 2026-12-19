<script setup lang="ts" generic="T extends string">
import { computed } from 'vue'
import UiPopover from './UiPopover.vue'
const props = defineProps<{ label: string; options: {value:T;label:string}[]; disabled?: boolean; placeholder?: string }>()
const model = defineModel<T>({ required: true })
const display = computed(() => props.options.find(option => option.value === model.value)?.label ?? props.placeholder ?? '请选择')
function select(value: T, close: () => void) { model.value = value; close() }
function navigate(event: KeyboardEvent) {
  const parent = event.currentTarget as HTMLElement
  const options = [...parent.querySelectorAll<HTMLButtonElement>('[role="option"]')]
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
  <UiPopover :label="label" :display="display" :disabled="disabled" popup-role="listbox">
    <template #default="{ close }">
      <div class="picker-options" @keydown="navigate">
        <button v-for="option in options" :key="option.value" type="button" role="option" :aria-selected="model === option.value" :data-initial-focus="model === option.value ? '' : undefined" class="picker-option" @click="select(option.value,close)">
          <span>{{ option.label }}</span><span v-if="model === option.value" aria-hidden="true">✓</span>
        </button>
        <p v-if="!options.length" class="muted">暂无选项</p>
      </div>
    </template>
  </UiPopover>
</template>

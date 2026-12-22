<script setup lang="ts" generic="T extends string">
import { computed, ref } from 'vue'
import UiPopover from './UiPopover.vue'
const props = defineProps<{ label: string; disableSearch?:boolean; options: {value:T;label:string;disabled?:boolean;hidden?:boolean}[]; disabled?: boolean; placeholder?: string; compact?: boolean; classic?: boolean; embedded?:boolean; alignEnd?:boolean; controlId?: string }>()
const available = computed(()=>props.options.filter(o=>!o.hidden))
const searchable = computed(()=>!props.classic && !props.disableSearch && available.value.length >= 10)
const query = ref('')
const visible = computed(()=>{
  const term = query.value.trim().toLowerCase()
  return searchable.value && term ? available.value.filter(o=>o.label.toLowerCase().includes(term)) : available.value
})
const model = defineModel<T>({ required: true })
const initialOption = computed(()=>visible.value.find(option=>option.value===model.value&&!option.disabled)??visible.value.find(option=>!option.disabled))
const display = computed(() => props.options.find(option => option.value === model.value)?.label ?? props.placeholder ?? '请选择')
function select(value: T, close: () => void) { close(); model.value = value }
function navigate(event: KeyboardEvent) {
  const parent = event.currentTarget as HTMLElement
  const options = [...parent.querySelectorAll<HTMLButtonElement>('[role="option"]:enabled')]
  if(event.isComposing)return
  const search=parent.querySelector('input')
  if(search && event.target===search){
    if(event.key==='Enter'){
      event.preventDefault()
      const current=options.find(option=>option.hasAttribute('data-initial-focus'))
      ;(query.value.trim()?options[0]:current)?.click()
      return
    }
    if(!['ArrowDown','ArrowUp'].includes(event.key) && (query.value || !['Home','End'].includes(event.key)))return
  }else if(search && event.key.length===1 && event.key!==' ' && !event.metaKey && !event.ctrlKey && !event.altKey){
    event.preventDefault()
    search.focus()
    parent.closest('.picker-panel')?.scrollTo(0,0)
    query.value+=event.key
    return
  }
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
  const option=options[next]
  option?.focus({preventScroll:true})
  option?.scrollIntoView({block:'nearest',inline:'nearest'})
}
</script>
<template>
  <UiPopover :label="label" :display="display" :disabled="disabled" :compact="compact" :classic="classic" :embedded="embedded" :align-end="alignEnd" :control-id="controlId" popup-role="listbox" :searchable="searchable" @open="query=''">
    <template #leading><slot name="leading"/></template>
    <template v-if="$slots.chevron" #chevron><slot name="chevron"/></template>
    <template #default="{ close }">
      <div @keydown="navigate">
        <div v-if="searchable" class="picker-search">
          <input v-model="query" type="search" :aria-label="'搜索'+label" :placeholder="'搜索'+label" @input="($event.target as HTMLElement).closest('.picker-panel')?.scrollTo(0,0)">
        </div>
        <div class="picker-options" :role="searchable?'listbox':undefined" :aria-label="searchable?label:undefined">
          <button v-for="option in visible" :key="option.value" type="button" role="option" :aria-selected="model === option.value" :disabled="option.disabled" :data-initial-focus="option===initialOption ? '' : undefined" class="picker-option" :class="{'ui-option':classic}" @click="select(option.value,close)">
            <span>{{ option.label }}</span><slot v-if="model === option.value" name="check"><span aria-hidden="true">✓</span></slot>
          </button>
          <p v-if="!visible.length" class="muted" :class="{'ui-picker-message':classic}">{{ query?'没有匹配项':'暂无选项' }}</p>
        </div>
      </div>
    </template>
  </UiPopover>
</template>

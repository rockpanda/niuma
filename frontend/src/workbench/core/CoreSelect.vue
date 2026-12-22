<script setup lang="ts">
import { computed, ref } from 'vue'
import UiSelect from '../../components/UiSelect.vue'
import Icon from './CoreIcon.vue'
import type { Options } from './types'
const props=defineProps<{ id:string; label:string; value:string; options:Options; glyph?:string }>()
const source=ref<HTMLSelectElement>()
const choices=computed(()=>props.options.map(([value,label])=>({value,label})))
function change(value:string) {
  // Compatibility-only event bridge: the shell owns the filter state until the
  // router migration. Vue owns the visible control and its lifecycle.
  if(!source.value||value===props.value||!choices.value.some(option=>option.value===value))return
  source.value.value=value
  source.value.dispatchEvent(new Event('change',{bubbles:true}))
}
</script>
<template>
  <select :id="id" ref="source" :aria-label="label" :value="value" data-vue-control hidden tabindex="-1" aria-hidden="true"><option v-for="[key,name] in options" :key="key" :value="key" :selected="key===value">{{ name }}</option></select>
  <UiSelect :control-id="id" :label="label" :model-value="value" :options="choices" compact classic @update:model-value="change">
    <template v-if="glyph" #leading><Icon :name="glyph"/></template>
    <template #chevron><Icon name="down"/></template>
    <template #check><Icon name="check"/></template>
  </UiSelect>
</template>

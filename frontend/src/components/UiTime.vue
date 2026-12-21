<script setup lang="ts">
import UiSchedulePicker from './UiSchedulePicker.vue'
withDefaults(defineProps<{label:string;disabled?:boolean;clearable?:boolean;min?:string;max?:string}>(),{clearable:true})
const model=defineModel<string>({required:true})
</script>
<template><UiSchedulePicker v-model="model" :label="label" kind="time" :disabled="disabled" :clearable="clearable" :min="min" :max="max"/></template>

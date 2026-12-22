<script setup lang="ts">
import { reviewLabels, type ReviewFields } from './types'
defineProps<{values:ReviewFields;readonly?:boolean}>()
</script>
<template>
  <label v-for="(label,key) in reviewLabels" :key="key" class="field full"><span>{{ label }}</span><textarea :name="key" maxlength="5000" :readonly="readonly" :value="values[key]"/></label>
</template>

<script setup lang="ts">
import Icon from './CoreIcon.vue'
import type { NavButton } from './types'
defineProps<{ buttons:NavButton[] }>()
</script>
<template>
  <button v-for="item in buttons" :key="item.id" type="button" class="nav-btn" :data-view="item.id" :aria-current="item.current ? 'page' : undefined">
    <Icon v-if="item.glyph" :name="item.glyph" /><i v-else-if="item.color" class="list-dot" :style="{ color: item.color }"></i><span class="nav-title">{{ item.label }}</span>
    <small v-if="item.id === 'im'" data-im-nav-count title="待确认消息" :hidden="item.count == null">{{ item.count }}</small><small v-else-if="item.count != null">{{ item.count }}</small>
  </button>
</template>

<script setup lang="ts">
import Icon from './CoreIcon.vue'
import NavButtons from './NavButtons.vue'
import type { NavigationModel } from './types'
defineProps<{ model:NavigationModel }>()
</script>
<template>
  <details v-for="group in model.groups" :id="group.id+'-module'" :key="group.id" class="module-group" :open="group.open" :data-current="group.current?'':undefined">
    <summary><span>{{ group.label }}</span><Icon name="right"/></summary>
    <div :id="group.id+'-nav'"><NavButtons :buttons="group.buttons"/></div>
    <div v-if="group.id==='task'" class="list-module">
      <details id="list-module" class="module-group" :open="model.lists.open" :data-current="model.lists.current?'':undefined">
        <summary><span>我的清单</span><Icon name="right"/></summary>
        <div id="list-nav"><NavButtons :buttons="model.lists.buttons"/></div>
      </details>
      <button id="add-list" type="button" class="icon-btn add-list" aria-label="新建清单" title="新建清单"><Icon name="plus"/></button>
    </div>
  </details>
</template>

<script setup lang="ts">
import type { Options } from './types'
type Dialog = {kind: 'list'; existing: boolean; name: string; color: string; colors: Options}
  | {kind: 'search'; initial: string}
defineProps<{ model: Dialog }>()
</script>
<template>
  <form v-if="model.kind === 'list'" id="list-form">
    <div class="fields">
      <label class="field full"><span>清单名称</span><input name="name" required maxlength="32" :value="model.name"></label>
      <label class="field full"><span>清单颜色</span><select name="color" :value="model.color"><option v-for="[id, label] in model.colors" :key="id" :value="id">{{ label }}</option></select></label>
    </div>
    <div class="modal-foot"><button v-if="model.existing" type="button" class="secondary" data-view="lists" id="open-list-manager">清单管理</button><button class="primary">保存清单</button></div>
  </form>
  <template v-else>
    <label class="field full"><span>标题、标签、清单、项目或备注</span><input type="search" id="search-input" placeholder="输入关键词" maxlength="120" :value="model.initial"></label>
    <div class="search-results" id="search-results"></div>
  </template>
</template>

<script setup lang="ts">
import type { ReportEntryEditorModel } from './types'
defineProps<{model:ReportEntryEditorModel}>()
</script>
<template>
  <form class="collab-form" id="report-entry-form">
    <p v-if="model.original" class="tool-empty report-original">原始条目 {{ model.original }}</p>
    <label class="field full"><span>报告中的措辞</span><textarea name="entryText" rows="4" required maxlength="4000" :value="model.text"/></label>
    <label class="field full"><span>分类</span><select name="category" :value="model.category"><option v-for="category in model.categories" :key="category.value" :value="category.value">{{ category.label }}</option></select></label>
    <label v-if="model.targets.length" class="field full"><span>合并到</span><select name="mergeInto" :value="model.mergeInto"><option value="">作为独立条目</option><option v-for="target in model.targets" :key="target.value" :value="target.value">{{ target.label }}</option></select></label>
    <label v-if="model.editing" class="toggle-field"><input type="checkbox" name="excluded" :checked="model.excluded">从本期报告排除</label>
    <div class="modal-foot"><button type="button" class="secondary" id="report-entry-cancel">取消</button><button class="primary">{{ model.editing?'保存校对':'保存补充' }}</button></div>
  </form>
</template>

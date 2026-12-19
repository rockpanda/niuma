<script setup lang="ts">
import type {FilterFormModel} from './model'
defineProps<{model:FilterFormModel}>()
</script>
<template>
  <form id="custom-filter-form">
    <div class="fields">
      <label class="field full"><span>筛选器名称</span><input name="name" required maxlength="40" :value="model.rule.name"></label>
      <label class="field"><span>关键词</span><input name="query" maxlength="100" :value="model.rule.query"></label>
      <label class="field"><span>标签（精确匹配）</span><input name="tag" maxlength="100" :value="model.rule.tag"></label>
      <label v-for="field in model.selects" :key="field.name" class="field"><span>{{ field.label }}</span><select :name="field.name" :value="model.rule[field.name]"><option v-for="([id,label]) in field.options" :key="id" :value="id">{{ label }}</option></select></label>
      <div class="fields full" id="custom-filter-dates" :hidden="model.rule.dateMode!=='range'">
        <label class="field"><span>区间起始日</span><input type="date" name="from" min="1900-01-01" max="9999-12-31" :value="model.rule.from"></label>
        <label class="field"><span>区间结束日</span><input type="date" name="to" min="1900-01-01" max="9999-12-31" :value="model.rule.to"></label>
      </div>
      <label class="toggle-field"><input type="checkbox" name="milestone" :checked="model.rule.milestone">仅交付节点</label>
      <label class="toggle-field"><input type="checkbox" name="attachment" :checked="model.rule.attachment">仅带附件</label>
    </div>
    <div class="modal-foot">
      <button v-if="model.editing" type="button" class="secondary danger" id="delete-custom-filter">删除</button>
      <button class="primary">保存筛选器</button>
    </div>
  </form>
</template>

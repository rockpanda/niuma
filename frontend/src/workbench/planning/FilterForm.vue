<script setup lang="ts">
import { ref } from 'vue'
import type { FilterFormModel } from './model'
import type { FilterFields } from './filter-model'
import UiSelect from '../../components/UiSelect.vue'
import UiDate from '../../components/UiDate.vue'
const props=defineProps<{model:FilterFormModel;managed?:boolean;busy?:boolean}>()
const emit=defineEmits<{save:[fields:FilterFields];remove:[];cancel:[]}>()
const fields=ref({...props.model.rule})
function save(event:SubmitEvent){
  if(!props.managed)return
  event.preventDefault()
  if(!props.busy)emit('save',{...fields.value})
}
</script>
<template>
  <form id="custom-filter-form" @submit="save">
    <div class="fields" :class="{'form-grid':managed}">
      <label :class="managed?'ui-field':undefined" class="field full"><span>筛选器名称</span><input name="name" required maxlength="40" v-model="fields.name" :disabled="busy"></label>
      <label :class="managed?'ui-field':undefined" class="field"><span>关键词</span><input name="query" maxlength="100" v-model="fields.query" :disabled="busy"></label>
      <label :class="managed?'ui-field':undefined" class="field"><span>标签（精确匹配）</span><input name="tag" maxlength="100" v-model="fields.tag" :disabled="busy"></label>
      <label v-for="field in model.selects" :key="field.name" :class="managed?'ui-field':undefined" class="field"><span>{{ field.label }}</span><UiSelect v-if="managed" :label="field.label" :options="field.options.map(([value,label])=>({value,label}))" v-model="fields[field.name]" :disabled="busy" /><select v-else :name="field.name" v-model="fields[field.name]"><option v-for="([id,label]) in field.options" :key="id" :value="id">{{ label }}</option></select></label>
      <div class="fields full" :class="{'form-grid':managed}" id="custom-filter-dates" :hidden="(managed?fields.dateMode:model.rule.dateMode)!=='range'">
        <label :class="managed?'ui-field':undefined" class="field"><span>区间起始日</span><UiDate v-if="managed" label="区间起始日" min="1900-01-01" max="9999-12-31" v-model="fields.from" :disabled="busy"/><input v-else type="date" name="from" min="1900-01-01" max="9999-12-31" v-model="fields.from"></label>
        <label :class="managed?'ui-field':undefined" class="field"><span>区间结束日</span><UiDate v-if="managed" label="区间结束日" min="1900-01-01" max="9999-12-31" v-model="fields.to" :disabled="busy"/><input v-else type="date" name="to" min="1900-01-01" max="9999-12-31" v-model="fields.to"></label>
      </div>
      <label class="toggle-field"><input type="checkbox" name="milestone" v-model="fields.milestone" :disabled="busy">仅交付节点</label>
      <label class="toggle-field"><input type="checkbox" name="attachment" v-model="fields.attachment" :disabled="busy">仅带附件</label>
    </div>
    <div class="modal-foot" :class="{'form-footer':managed}">
      <button v-if="model.editing" type="button" class="secondary danger" :class="managed?'ui-button ui-button--danger':undefined" id="delete-custom-filter" :disabled="busy" @click="managed&&emit('remove')">删除</button>
      <button v-if="managed" type="button" class="secondary ui-button" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="primary" :class="managed?'ui-button ui-button--primary':undefined" :disabled="busy">保存筛选器</button>
    </div>
  </form>
</template>

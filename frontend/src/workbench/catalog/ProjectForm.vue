<script setup lang="ts">
import type { ProjectFormModel } from './types'
defineProps<{model:ProjectFormModel}>()
</script>
<template>
  <form id="project-form"><div class="fields">
    <label class="field full"><span>项目名称</span><input name="name" required maxlength="60" :value="model.item?.name??''"></label>
    <label class="field"><span>负责人</span><input name="owner" maxlength="60" :value="model.item?.owner??''"></label>
    <label class="field"><span>项目状态</span><select name="status" :value="model.item?.status??'planned'"><option v-for="[id,label] in model.statuses" :key="id" :value="id">{{ label }}</option></select></label>
    <label class="field"><span>计划开始</span><input type="date" name="startDate" min="1900-01-01" max="9999-12-31" :value="model.item?.startDate??''"></label>
    <label class="field"><span>计划完成</span><input type="date" name="dueDate" min="1900-01-01" max="9999-12-31" :value="model.item?.dueDate??''"></label>
    <label class="field full"><span>项目简称</span><input name="aliases" maxlength="180" placeholder="可选，多个简称用逗号分隔" :value="model.item?.aliases??''"></label>
    <label class="field full"><span>项目目标与说明</span><textarea name="summary" maxlength="1500" :value="model.item?.summary??''"/></label>
  </div><div class="modal-foot"><button v-if="model.item" type="button" class="secondary danger" id="project-delete">删除项目</button><button class="primary">保存项目</button></div></form>
</template>

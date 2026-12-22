<script setup lang="ts">
import type { CatalogConfirmationModel } from './types'
defineProps<{model:CatalogConfirmationModel}>()
</script>
<template>
  <template v-if="model.kind==='list-archive'">
    <p>「{{ model.name }}」清单及任务将移出日常工作视图，可随时恢复。</p>
    <div class="modal-foot"><button class="secondary" id="list-action-cancel">取消</button><button class="primary" id="list-action-confirm">归档清单</button></div>
  </template>
  <form v-else-if="model.kind==='list-transfer'" id="list-transfer-form">
    <p>「{{ model.name }}」有 {{ model.count }} 项任务。{{ model.remove?'删除后无法恢复该清单。':'任务将移至选定清单。' }}{{ model.count?' 任务不会删除，将移至下方选择的位置，并保留原有项目关联。':'' }}</p>
    <label v-if="model.count" class="field full"><span>任务转移到</span><select name="destination"><option v-for="[id,name] in model.targets" :key="id" :value="id" :selected="id===''">{{ name }}</option></select></label>
    <div class="modal-foot"><button type="button" class="secondary" id="list-transfer-cancel">取消</button><button class="primary">{{ model.remove?'永久删除清单':'转移清单任务' }}</button></div>
  </form>
  <template v-else>
    <p>「{{ model.name }}」中的任务将移至「未分配项目」。</p>
    <div class="modal-foot"><button class="secondary" id="project-delete-cancel">取消</button><button class="primary" id="project-delete-confirm">删除项目</button></div>
  </template>
</template>

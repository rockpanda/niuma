<script setup lang="ts">
import { computed } from 'vue'
import type { ReportCandidateModel } from './types'
const props=defineProps<{model:ReportCandidateModel}>()
const labels:Record<string,string>={idle:'待生成',queued:'等待重试',running:'正在生成',ready:'待采用',adopted:'已采用',discarded:'已忽略',empty:'暂无素材','too-large':'素材超出模拟限制',failed:'生成失败',cancelled:'生成已取消','lease-changed':'生成状态已变更',succeeded:'已生成'}
const stateLabel=computed(()=>props.model.busy?'处理中…':props.model.stale?'候选已过期':labels[props.model.state]??'状态待确认')
</script>
<template>
  <section class="report-candidate-card" aria-label="模拟候选稿">
    <header class="report-candidate-header">
      <h3>模拟候选稿 <span role="status">{{ stateLabel }}</span></h3>
      <button class="secondary" type="button" id="report-candidate-refresh" :disabled="model.busy">刷新状态</button>
    </header>
    <p v-if="model.state==='idle'" class="report-candidate-note">可先生成候选，确认后再采用至草稿。</p>
    <p v-else-if="model.state==='empty'" class="report-candidate-note">本期没有可生成候选的工作素材。</p>
    <p v-else-if="['failed','cancelled'].includes(model.state)" class="report-candidate-note">本周期候选未生成，不会自动重复调用。可继续编辑草稿。</p>
    <details v-if="model.body" :open="model.state==='ready'">
      <summary>候选正文</summary>
      <textarea id="report-candidate-text" aria-label="候选正文" :value="model.body" readonly rows="5"/>
    </details>
    <p v-if="model.state==='ready'" id="report-candidate-guard" class="report-candidate-note">{{ model.guard }}</p>
    <p v-if="model.notice" class="report-candidate-note" role="status">{{ model.notice }}</p>
    <footer v-if="model.canGenerate||model.body" class="report-candidate-actions">
      <button v-if="model.canGenerate" class="secondary" type="button" id="report-candidate-generate">{{ model.state==='queued'?'检查并重试':'生成候选稿' }}</button>
      <button v-if="model.body" class="secondary" type="button" id="report-candidate-copy" :disabled="model.busy">复制候选</button>
      <button v-if="model.state==='ready'" class="secondary" type="button" id="report-candidate-discard" :disabled="model.busy">忽略候选</button>
      <button v-if="model.state==='ready'" class="primary" type="button" id="report-candidate-adopt" :disabled="!model.canAdopt">采用到草稿</button>
    </footer>
  </section>
</template>

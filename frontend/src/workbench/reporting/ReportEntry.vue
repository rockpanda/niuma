<script setup lang="ts">
import type { ReportItem } from './types'
import ReportingIcon from './ReportingIcon.vue'
import StatusBadge from '../../components/StatusBadge.vue'
import type {TaskStatus} from '../../api/types'
const statuses:Record<string,TaskStatus>={'待处理':'todo','进行中':'doing','等反馈':'waiting','已完成':'done','已关闭':'closed'}
defineProps<{row: ReportItem; readOnly?:boolean}>()
</script>
<template>
  <li class="report-entry">
    <div class="report-entry-content">
      <button v-if="row.taskId" type="button" class="report-entry-title report-task-link" :data-task="row.taskId" :aria-label="'查看任务 '+row.title" :title="row.original"><span v-if="readOnly&&row.number" class="task-number">#{{ row.number }} </span>{{ row.title }}</button>
      <p v-else class="report-entry-title" :title="row.original">{{ row.title }}</p>
      <div v-if="row.source.length" class="report-entry-meta"><span v-for="(value,index) in row.source" :key="index">{{ value }}</span></div>
    </div>
    <div class="report-entry-attributes">
      <StatusBadge v-if="readOnly&&statuses[row.status]" :status="statuses[row.status]!"/><span v-else-if="row.status" class="report-status-pill" :data-tone="row.tone">{{ row.status }}</span><span v-else class="report-row-spacer"/>
      <span v-if="readOnly&&row.dueDate" class="report-entry-date">截止 <time :datetime="row.dueDate">{{ row.dueDate }}</time></span>
      <span v-else-if="row.date" class="report-entry-date"><span v-if="row.dateLabel">{{ row.dateLabel }}</span><time :datetime="row.date">{{ row.date.replaceAll('-','/') }}</time></span>
    </div>
    <button v-if="!readOnly" type="button" class="report-edit-button" :data-report-edit="row.id" :disabled="readOnly" :aria-label="'校对 '+row.title"><ReportingIcon name="edit"/>校对</button>
    <details v-if="row.merged.length" class="report-merged"><summary>合并条目 {{ row.merged.length }}</summary><ul><ReportEntry v-for="entry in row.merged" :key="entry.id" :row="entry" :read-only="readOnly"/></ul></details>
  </li>
</template>

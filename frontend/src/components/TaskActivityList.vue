<script setup lang="ts">
import {computed,ref} from 'vue'
import type {TaskActivity} from '../api/types'
import {activityMessage,activityTime} from '../workbench/core/task-activity-model'
const props=defineProps<{rows:TaskActivity[]}>()
const expanded=ref(false)
const shown=computed(()=>expanded.value?props.rows:props.rows.slice(0,1))
</script>
<template>
  <section class="task-history" aria-label="任务动态">
    <div class="section-heading"><h3>任务动态</h3><button v-if="rows.length>1" type="button" class="history-more" :aria-expanded="expanded" @click="expanded=!expanded">{{ expanded?'收起':'查看全部 '+rows.length+' 条' }}</button></div>
    <p v-if="!rows.length" class="muted">暂无任务动态</p>
    <ol v-else><li v-for="(row,index) in shown" :key="row.whenAt+'-'+index"><p>{{ activityMessage(row) }}</p><time>{{ activityTime(row.whenAt) }}</time></li></ol>
  </section>
</template>
<style scoped>
.task-history{padding-top:12px;border-top:1px solid var(--line);min-width:0}
.task-history ol{margin:8px 0 0;padding:0 0 0 14px;border-left:1px solid var(--line);list-style:none}
.task-history li{padding:0 0 12px;overflow-wrap:anywhere}.task-history li:last-child{padding-bottom:0}
.task-history li p{margin:0 0 4px}.task-history time{color:var(--muted);font-size:12px}
.history-more{background:transparent;border:0;color:var(--accent);cursor:pointer}
</style>

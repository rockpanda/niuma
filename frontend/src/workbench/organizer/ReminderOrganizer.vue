<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { RemindersModel } from './types'
defineProps<RemindersModel>()
</script>
<template>
  <p class="settings-note reminder-note">{{ note }}</p>
  <div v-for="row in rows" :key="row.id" class="reminder-row">
    <button class="result" :data-task="row.taskId"><strong>{{ row.title }}</strong><small>{{ row.detail }}</small></button>
    <div v-if="grouped" class="reminder-row-actions">
      <button v-if="row.sendIndex!==undefined" type="button" class="secondary" :data-remind-weixin="row.sendIndex">发到微信</button>
      <button v-if="row.readAttribute==='alert'" class="secondary" :data-read-alert="row.id">标为已读</button>
    </div>
    <button v-else-if="row.readAttribute==='reminder'" class="secondary" :data-read-reminder="row.id">标为已读</button>
  </div>
  <EmptyState v-if="!rows.length" :title="empty"/>
</template>

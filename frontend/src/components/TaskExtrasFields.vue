<script setup lang="ts">
import type {TaskExtras} from '../workbench/core/task-extras-model'
import {taskRepeatOptions,taskReminderOptions} from '../workbench/core/task-extras-model'
import UiSelect from './UiSelect.vue'
import UiDate from './UiDate.vue'
import UiTime from './UiTime.vue'
import UiButton from './UiButton.vue'
import UiField from './UiField.vue'
const fields=defineModel<TaskExtras>({required:true})
defineProps<{disabled?:boolean;readOnly?:boolean}>()
const addStep=()=>fields.value.steps.push({id:crypto.randomUUID(),title:'',done:false,date:'',time:''})
const addReminder=()=>fields.value.reminders.push({id:crypto.randomUUID(),kind:'due',date:'',time:''})
</script>
<template>
  <UiField label="标签"><input v-model="fields.tags" maxlength="100" placeholder="输入标签，逗号分隔" :disabled="disabled||readOnly"></UiField>
  <UiSelect label="重复" v-model="fields.repeat" :options="taskRepeatOptions" :disabled="disabled||readOnly"/>
  <section class="task-extra-section">
    <header class="section-heading"><h3>子任务 <small>{{ fields.steps.filter(s=>s.done).length }}/{{ fields.steps.length }}</small></h3><UiButton v-if="!readOnly" :disabled="disabled||fields.steps.length>=100" @click="addStep">＋ 添加子任务</UiButton></header>
    <p v-if="!fields.steps.length" class="muted">暂无子任务</p>
    <div v-for="(step,index) in fields.steps" :key="step.id" class="extra-row">
      <div class="extra-step-title"><input v-model="step.done" type="checkbox" :aria-label="'完成子任务 '+(index+1)" :disabled="disabled||readOnly"><input v-model="step.title" :aria-label="'子任务名称 '+(index+1)" placeholder="子任务名称" required maxlength="120" :disabled="disabled||readOnly"><UiButton v-if="!readOnly" :disabled="disabled" @click="fields.steps.splice(index,1)" :aria-label="'移除子任务 '+(index+1)">×</UiButton></div>
      <div v-if="!readOnly||step.date" class="extra-moment"><UiDate label="事项提醒日期" :model-value="step.date" @update:model-value="step.date=$event;if(!$event)step.time=''" :disabled="disabled||readOnly"/><UiTime label="事项提醒时间" v-model="step.time" :disabled="disabled||readOnly||!step.date"/></div>
    </div>
  </section>
  <section class="task-extra-section">
    <header class="section-heading"><h3>任务提醒 <small>{{ fields.reminders.length }}/5</small></h3><UiButton v-if="!readOnly" :disabled="disabled||fields.reminders.length>=5" @click="addReminder">＋ 添加提醒</UiButton></header>
    <p v-if="!fields.reminders.length" class="muted">未设置提醒</p>
    <div v-for="(reminder,index) in fields.reminders" :key="reminder.id" class="extra-row">
      <div class="extra-reminder-type"><UiSelect :label="'提醒方式 '+(index+1)" v-model="reminder.kind" :options="taskReminderOptions" :disabled="disabled||readOnly"/><UiButton v-if="!readOnly" :disabled="disabled" @click="fields.reminders.splice(index,1)" :aria-label="'移除提醒 '+(index+1)">×</UiButton></div>
      <div v-if="reminder.kind==='at'" class="extra-moment"><UiDate label="提醒日期" :model-value="reminder.date" @update:model-value="reminder.date=$event;if(!$event)reminder.time=''" :disabled="disabled||readOnly"/><UiTime label="提醒时间" v-model="reminder.time" :disabled="disabled||readOnly||!reminder.date"/></div>
    </div>
  </section>
</template>
<style scoped>
.task-extra-section{border-top:1px solid var(--line);padding-top:12px;display:grid;gap:10px}
.extra-row{display:grid;gap:8px;padding:9px;border:1px solid var(--line);border-radius:8px;min-width:0}
.extra-step-title{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:center}
.extra-step-title input[type=checkbox]{width:16px;height:16px;margin:0}
.extra-reminder-type{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end}
.extra-moment{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
@media(max-width:400px){.extra-moment{grid-template-columns:minmax(0,1fr)}}
</style>

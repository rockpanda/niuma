<script setup lang="ts">
import Icon from './CoreIcon.vue'
import type { EditorModel } from './editor-types'
defineProps<{ model: EditorModel }>()
</script>
<template>
  <form id="task-form">
    <div class="task-editor-body">
      <label class="field"><span>任务名称</span><input name="title" maxlength="120" required :value="model.title" :readonly="model.readOnly"></label>
      <div v-if="model.hearing" class="task-hearing-source" aria-label="关联听记">
        <span class="task-hearing-caption"><Icon name="note" />关联听记</span>
        <span v-if="model.hearing.deleted" class="task-hearing-value">原听记已删除</span>
        <span v-else-if="!model.existing" class="task-hearing-value" :title="model.hearing.title">{{ model.hearing.title }}</span>
        <button v-else type="button" class="task-hearing-link" :data-task-hearing-record="model.hearing.id || undefined" :data-task-hearing-lookup="model.hearing.id ? undefined : model.hearing.remoteId" :title="model.hearing.title"><span>{{ model.hearing.title }}</span><Icon name="right" /></button>
      </div>
      <div class="task-editor-columns">
        <div class="task-editor-column">
          <div class="fields" role="group" aria-label="任务信息">
            <label v-for="item in model.info" :key="item.name" class="field"><span>{{ item.label }}</span><select :name="item.name" :value="item.value" :disabled="model.readOnly"><option v-for="[id, label] in item.options" :key="id" :value="id">{{ label }}</option></select></label>
            <div class="task-tag-fields" data-task-tag-picker><label for="task-tag-input">标签</label><div class="task-tag-combo">
              <input id="task-tag-input" name="tags" maxlength="100" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="task-tag-options" placeholder="选择或输入标签，逗号分隔" :value="model.tags" :readonly="model.readOnly">
              <button v-if="!model.readOnly" type="button" class="task-tag-toggle" aria-label="展开已有标签" aria-controls="task-tag-options" aria-expanded="false"><Icon name="down" /></button>
            </div><div id="task-tag-options" class="task-tag-options" role="listbox" aria-label="任务标签" hidden></div></div>
            <label class="field full"><span>备注</span><textarea name="notes" rows="3" maxlength="3000" :value="model.notes" :readonly="model.readOnly"></textarea></label>
          </div>
          <div v-if="model.advanced" class="field task-editor-section" role="group" aria-labelledby="task-step-label">
            <div class="task-editor-section-head"><span id="task-step-label">子任务</span><button v-if="!model.readOnly" type="button" class="secondary step-add" id="step-add"><Icon name="plus" />添加子任务</button></div>
            <div id="step-list"><div v-for="(step, idx) in model.steps" :key="step.id || idx" class="step-row" :data-step-id="step.id ?? ''">
              <input type="checkbox" class="step-done" aria-label="完成子任务" :checked="step.done" :disabled="model.readOnly"><input class="step-title" aria-label="子任务名称" placeholder="子任务名称" maxlength="120" :value="step.title" :readonly="model.readOnly">
              <span v-if="model.planner" class="step-alert"><input type="datetime-local" class="step-alert-time" aria-label="子任务提醒" :value="step.alert ?? ''" :disabled="model.readOnly"></span><button v-if="!model.readOnly" type="button" class="icon-btn step-remove" aria-label="移除子任务"><Icon name="close" /></button>
            </div></div>
          </div>
          <div v-if="model.planner" class="field task-editor-section" role="group" aria-labelledby="task-file-label">
            <div class="task-editor-section-head"><span id="task-file-label">附件</span><label v-show="!model.readOnly" class="file-picker"><input id="editor-file-add" type="file" multiple :disabled="model.readOnly">选择附件</label></div>
            <div id="editor-files"></div><small v-if="!model.readOnly">单个文件不超过 50 MB。</small>
          </div>
        </div>
        <div class="task-editor-column">
          <div class="fields" role="group" aria-label="时间与状态">
            <label v-for="item in model.schedule" :key="item.name" class="field"><span>{{ item.label }}</span><input :type="item.type" :name="item.name" :min="item.type === 'date' ? '1900-01-01' : undefined" :max="item.type === 'date' ? '9999-12-31' : undefined" :value="item.value" :disabled="model.readOnly"></label>
            <label v-for="item in model.stateFields" :key="item.name" class="field"><span>{{ item.label }}</span><select :name="item.name" :value="item.value" :disabled="model.readOnly"><option v-for="[id, label] in item.options" :key="id" :value="id">{{ label }}</option></select></label>
            <label v-if="model.closed || model.readOnly && model.done" class="field"><span>状态</span><input type="text" :value="model.closed ? '已关闭' : '已完成'" readonly :aria-label="model.closed ? '状态：已关闭' : '状态：已完成'"></label>
          </div>
          <label class="toggle-field"><input type="checkbox" name="milestone" :checked="model.milestone" :disabled="model.readOnly">标记为交付节点</label>
          <div v-if="model.planner" class="field task-editor-section" role="group" aria-labelledby="task-reminder-label">
            <div class="task-editor-section-head"><span id="task-reminder-label">任务提醒 <small>最多 5 条</small></span><button v-if="!model.readOnly" class="secondary step-add" type="button" id="editor-reminder-add"><Icon name="plus" />添加提醒</button></div>
            <div id="editor-reminders">
              <div v-for="reminder in model.reminders" :key="reminder.id" class="reminder-edit" :data-reminder-row="reminder.id">
                <select aria-label="提醒方式" class="reminder-kind" :value="reminder.kind" :disabled="model.readOnly"><option v-for="[id, label] in model.reminderChoices" :key="id" :value="id">{{ label }}</option></select>
                <input type="datetime-local" aria-label="指定提醒时间" class="reminder-at" :value="reminder.at" :required="!model.readOnly && reminder.kind === 'at'" :hidden="reminder.kind !== 'at'" :disabled="model.readOnly || reminder.kind !== 'at'">
                <button v-if="!model.readOnly" type="button" class="icon-btn remove-editor-reminder" aria-label="移除提醒"><Icon name="close" /></button>
              </div>
            </div>
          </div>
          <label v-else-if="model.advanced" class="field"><span>提醒</span><select name="reminder" :value="model.reminderMode" :disabled="model.readOnly"><option v-for="[id, label] in model.reminderChoices" :key="id" :value="id">{{ label }}</option></select></label>
          <section v-if="model.planner && model.existing" class="task-activity full" aria-labelledby="task-activity-title">
            <h3 id="task-activity-title">任务动态</h3>
            <div v-if="model.activity[0]" class="activity-item"><span>{{ model.activity[0].message }}</span><time v-if="model.activity[0].date" :datetime="model.activity[0].date">{{ model.activity[0].label }}</time></div>
            <p v-else class="tool-empty">暂无任务动态</p>
            <details v-if="model.activity.length > 1" class="activity-details"><summary>查看更早的 {{ model.activity.length - 1 }} 条动态</summary>
              <div v-for="(entry, index) in model.activity.slice(1)" :key="index" class="activity-item"><span>{{ entry.message }}</span><time v-if="entry.date" :datetime="entry.date">{{ entry.label }}</time></div>
            </details>
          </section>
        </div>
      </div>
    </div>
    <div class="modal-foot">
      <button v-if="model.existing" type="button" class="secondary danger" id="delete-task">删除</button>
      <button v-if="model.existing && !model.personal" type="button" class="secondary" :data-collab-task="model.id">发起协作</button>
      <button v-if="model.closed || model.readOnly && model.done" type="button" class="secondary" id="reopen-closed-task">重新打开任务</button>
      <button v-if="model.closed" type="button" class="secondary" id="finish-closed-task">标为已完成</button>
      <button v-if="model.readOnly" id="dismiss-task-detail" type="button" class="primary">关闭详情</button>
      <button v-else type="submit" class="primary">保存任务</button>
    </div>
  </form>
</template>

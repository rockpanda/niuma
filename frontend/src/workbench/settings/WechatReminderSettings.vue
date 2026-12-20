<script setup lang="ts">
import { computed } from 'vue'
import type { WechatReminderSettingsModel } from './types'
const props=defineProps<{ model: WechatReminderSettingsModel }>()
const weekly=computed(()=>props.model.failed?null:props.model.reports.find(row=>row.kind==='weekly'))
const weekdays = ['周日','周一','周二','周三','周四','周五','周六']
</script>
<template>
  <template v-if="model.failed">
    <p class="settings-note">暂时无法读取通知设置，请确认罗盘服务已启动。</p><button v-if="model.back" type="button" class="secondary" id="wechat-notification-back">返回</button>
  </template>
  <form v-else id="wechat-reminders-form" class="collab-form" :class="{ 'reminder-plan-settings': model.localDesktop }">
    <p v-if="model.previewMode === 'simulation'" class="settings-note">北京时间。当前仅模拟调度，不会发送微信或钉钉。</p>
    <p v-else-if="model.previewMode === 'off'" class="settings-note">{{ model.localDesktop ? '规则按北京时间保存。消息接收在「消息接入」单独管理。' : '北京时间。这里保存联调规则，当前实例未运行调度，不会发送微信或钉钉。' }}</p>
    <p v-else class="settings-note">按北京时间发送到已绑定的微信。{{ model.backgroundIntake ? 'Mac 服务运行时，新听记和明确的消息待办会自动入库。' : 'Mac 服务在线时可用已同步的素材发送。' }}</p>
    <label v-if="model.localDesktop && model.livePush" class="toggle-field"><input type="checkbox" name="livePush" :checked="model.livePush.enabled && model.livePush.state !== 'unavailable'">通过微信推送任务提醒和每日简报</label>
    <label class="toggle-field"><input type="checkbox" name="enabled" :checked="model.enabled">{{ model.previewMode ? '启用通知规则' : '开启微信自动通知' }}</label>
    <section v-for="report in (model.localDesktop ? [] : model.reports)" :key="report.kind" class="wechat-weekly-settings">
      <label class="toggle-field"><input type="checkbox" :name="report.kind" :checked="report.enabled">{{ report.kind === 'daily' ? '每天发送 AI 日报' : '每周发送 AI 周报' }}</label>
      <div class="fields">
        <label v-if="report.kind === 'weekly' && model.weeklyDay !== null" class="field"><span>发送星期</span><select name="weeklyDay" :value="String(model.weeklyDay)"><option v-for="(day,index) in weekdays" :key="day" :value="String(index)">{{ day }}</option></select></label>
        <label class="field"><span>发送时间</span><input :name="report.kind+'Clock'" type="time" required :value="report.clock"></label>
      </div>
      <p class="settings-note" :id="'wechat-'+report.kind+'-status'">{{ report.status }}</p>
      <details><summary>{{ report.label }}模板</summary><label class="field full"><span>{{ report.label }}栏目和写法</span><textarea :name="report.kind+'Template'" rows="7" maxlength="4000" :value="report.template"></textarea></label></details>
    </section>
    <section class="wechat-weekly-settings">
      <label class="toggle-field"><input type="checkbox" name="deadline" :checked="model.deadline">任务截止提醒</label>
      <div class="fields"><label class="field"><span>第一次提前（小时）</span><input name="first" type="number" min="1" max="168" step="1" required :value="model.first"></label><label class="field"><span>第二次提前（小时）</span><input name="second" type="number" min="1" max="168" step="1" required :value="model.second"></label></div>
      <p class="settings-note">适用于填写了截止日期和时间的未完成任务。</p>
    </section>
    <section class="wechat-weekly-settings"><label class="toggle-field"><input type="checkbox" name="brief" :checked="model.brief">每日任务简报</label>
      <div class="fields"><label class="field"><span>发送时间</span><input name="clock" type="time" required :value="model.clock"></label></div>
      <p class="settings-note">汇总今日完成、待办与明日安排。{{ model.localDesktop ? "" : "启用 AI 日报时，自动发送实例不重复发送简报。" }}</p>
    </section>
    <p role="status" id="wechat-reminders-status" class="settings-note">{{ model.status }}</p>
    <div class="modal-foot"><button v-if="model.back" type="button" class="secondary" id="wechat-notification-back">返回</button><button class="primary" type="submit">保存通知设置</button></div>
  </form>
  <form v-if="!model.failed&&model.localDesktop&&weekly" id="weekly-release-plan-form" class="weekly-plan-form" aria-labelledby="weekly-plan-heading">
    <header class="weekly-plan-heading">
      <h3 id="weekly-plan-heading">每周发布计划</h3><span>北京时间</span>
    </header>
    <div class="weekly-plan-controls">
      <label class="field"><span>星期</span><select name="weeklyDay" :value="String(model.weeklyDay)"><option v-for="(day,index) in weekdays" :key="day" :value="String(index)">{{ day }}</option></select></label>
      <label class="field"><span>时间</span><input name="weeklyClock" type="time" required :value="weekly.clock"></label>
      <button class="secondary weekly-plan-save" type="submit">保存每周计划</button>
    </div>
    <p class="settings-note" id="weekly-release-plan-status" role="status">仅保存计划，不自动发布周报。</p>
  </form>
</template>

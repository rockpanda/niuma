<script setup lang="ts">
import ReportingIcon from './ReportingIcon.vue'
export type ReportDialogModel =
  | {kind:'suggestion';original:string;suggested:string;selection:boolean}
  | {kind:'copy';text:string}
  | {kind:'wechat';text:string}
defineProps<{model:ReportDialogModel}>()
</script>
<template>
  <form v-if="model.kind==='suggestion'" id="report-ai-preview" class="collab-form">
    <div class="report-ai-compare">
      <label class="field"><span>原文</span><textarea rows="10" readonly :value="model.original"/></label>
      <label class="field"><span>AI 建议（可编辑）</span><textarea id="report-ai-output" rows="10" required :value="model.suggested"/></label>
    </div>
    <p class="tool-empty" id="report-ai-apply-status" role="status"></p>
    <div class="modal-foot"><button class="secondary" type="button" id="report-ai-cancel">关闭对比</button>
      <button class="primary">{{ model.selection?'应用并替换选中段落':'应用并更新正文' }}</button></div>
  </form>
  <label v-else-if="model.kind==='copy'" class="field full"><span>报告正文</span><textarea id="report-copy" readonly rows="10" :value="model.text"/></label>
  <form v-else class="collab-form" id="im-weixin-send">
    <p class="settings-note">只发送给当前绑定的本人微信，不发群、不发给联系人。</p>
    <label class="field full"><span>消息内容</span><textarea name="text" rows="12" readonly maxlength="2000" disabled :value="model.text"/></label>
    <p role="status" id="im-send-status" class="settings-note">正在检查微信连接…</p>
    <div class="modal-foot"><label class="toggle-field"><input type="checkbox" name="markTest" disabled>标记为测试</label>
      <button class="primary" type="submit" disabled><ReportingIcon name="chat"/>发送到微信</button></div>
  </form>
</template>

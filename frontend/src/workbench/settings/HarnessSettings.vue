<script setup lang="ts">
import type { HarnessSettingsModel } from './types'
defineProps<{ model: HarnessSettingsModel }>()
</script>
<template>
  <p class="settings-note">启用后，将任务标题、编号、截止、项目清单和近期工作报告同步到本机罗盘服务，供独立授权的 Harness 访问。不上传备注、凭据或附件；模型仍可能接收你调用的工具结果。</p>
  <label class="toggle-field"><input id="harness-optin" type="checkbox" :checked="model.allowed">允许这台浏览器同步到 Harness</label><p id="harness-optin-result" role="status"></p>
</template>

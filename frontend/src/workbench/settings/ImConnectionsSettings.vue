<script setup lang="ts">
import SettingsIcon from './SettingsIcon.vue'
import type { ImConnectionsSettingsModel } from './types'
defineProps<{ model: ImConnectionsSettingsModel }>()
</script>
<template>
  <p v-if="model.state === 'loading'" id="im-connections-loading" class="settings-note" role="status">正在读取接入状态…</p>
  <template v-else-if="model.state === 'offline' || model.state === 'status'">
    <div class="im-connections">
      <template v-if="model.state === 'offline'">
        <p class="settings-note">暂时无法读取接入状态。{{ model.login ? '请先验证所有者身份。' : '请确认工作台服务已运行。' }}</p><button v-if="model.login" class="secondary tool-button" id="im-connect">连接工作台</button>
      </template>
      <template v-else>
        <div>
          <span class="im-mark im-wechat" aria-hidden="true"><SettingsIcon name="chat" /></span><section><strong>个人微信</strong><p>{{ model.wechat }}</p></section>
          <button v-if="model.wechatAction === 'manage'" class="secondary tool-button" id="im-weixin-manage"><SettingsIcon name="gear" />管理连接</button>
          <button v-else-if="model.wechatAction" class="secondary tool-button" id="im-weixin-start"><SettingsIcon name="chat" />{{ model.wechatAction === 'retry' ? '重新扫码' : '扫码连接' }}</button>
        </div>
        <div><span class="im-mark im-ding" aria-hidden="true"><SettingsIcon name="bolt" /></span><section><strong>企业钉钉</strong><p>{{ model.dingtalk }}</p></section><button v-if="!model.isolated || model.dingAvailable" class="secondary tool-button" id="im-ding-settings"><SettingsIcon name="gear" />配置机器人</button><button v-if="model.isolated && model.dingActive" class="secondary tool-button" id="im-ding-pause">暂停接收</button></div>
        <div v-if="!model.isolated"><SettingsIcon name="panels" /><section><strong>任务接收设备</strong><p>{{ model.device ? '本机接收并保存转换后的任务。' : '转换后的任务将同步到指定设备。' }}</p></section><button v-if="!model.device" class="secondary tool-button" id="im-use-device">设为本机</button></div>
        <div v-if="model.autoCreate !== undefined"><SettingsIcon name="checkcircle" /><section><strong>自动建任务</strong><p>微信、钉钉单聊中行动明确的消息会自动转成任务。</p></section><button class="secondary im-auto-toggle" id="im-auto-toggle" role="switch" aria-label="自动建任务" :aria-checked="model.autoCreate">{{ model.autoCreate ? '已开启' : '已关闭' }}</button></div>
        <div v-if="model.autoAi !== undefined"><SettingsIcon name="spark" /><section><strong>AI 补判</strong><p>仅当规则未识别出疑似待办时，把该条新单聊消息提交给配置的模型。{{ model.aiConfigured ? '' : '尚未配置模型。' }}</p></section><button class="secondary im-auto-toggle" id="im-auto-ai-toggle" role="switch" aria-label="AI 补判" :aria-checked="model.autoAi">{{ model.autoAi ? '已开启' : '已关闭' }}</button></div>
      </template>
    </div>
    <div v-if="model.back" class="modal-foot"><button type="button" class="secondary" id="im-connections-back">返回个人设置</button></div>
  </template>
  <form v-else-if="model.state === 'owner-login'" id="im-login" class="collab-form" :data-im-settings="model.inline ? 'true' : null"><label class="field full"><span>所有者口令</span><input type="password" name="key" required autocomplete="current-password"></label><div class="modal-foot"><button class="primary">连接工作台</button></div></form>
  <form v-else-if="model.state === 'ding'" class="collab-form" id="im-ding-form">
    <p class="tool-empty">在钉钉开放平台发布企业内部机器人，消息接收模式选择 Stream，应用可用范围选你自己。</p>
    <div class="fields">
      <label class="field"><span>Client ID</span><input name="clientId" maxlength="200" required :value="model.clientId"></label>
      <label class="field"><span>Client Secret</span><input name="clientSecret" type="password" autocomplete="new-password" maxlength="1024" :required="!model.hasSecret" :placeholder="model.hasSecret ? '已保存，留空沿用' : undefined"></label>
      <label class="field"><span>企业 Corp ID</span><input name="corpId" maxlength="200" required :value="model.corpId"></label>
      <label class="field"><span>你的钉钉 User ID</span><input name="userId" maxlength="200" required :value="model.userId"></label>
    </div>
    <div class="modal-foot"><button v-if="model.back" class="secondary tool-button" id="im-child-back"><SettingsIcon name="left" />返回消息接入</button><button class="primary">保存并连接</button></div>
  </form>
  <div v-else-if="model.state === 'wechat'" class="im-weixin">
    <p>{{ model.wechat }}</p>
    <p>在微信里给 ClawBot 发文字，例如「明天提交川航方案」。开启自动建任务后，行动明确的消息会生成任务，其余留在待确认。</p>
    <div class="modal-foot"><button v-if="model.back" class="secondary tool-button" id="im-child-back"><SettingsIcon name="left" />返回消息接入</button><button v-if="model.isolated" type="button" class="secondary tool-button" :id="model.paused ? 'im-weixin-resume' : 'im-weixin-pause'">{{ model.paused ? '继续接收' : '暂停接收' }}</button><button class="secondary tool-button" id="im-weixin-stop">断开微信连接</button></div>
  </div>
  <template v-else>
    <div class="im-weixin" id="im-weixin-bind">
      <div id="im-qr"><img v-if="model.image" alt="微信 ClawBot 绑定二维码" :src="model.image"></div>
      <p id="im-bind-status" role="status">{{ model.status }}</p>
      <div id="im-bind-action">
        <button v-if="model.action === 'retry'" class="secondary tool-button" id="im-weixin-retry"><SettingsIcon name="restore" />重新获取二维码</button>
        <form v-else-if="model.action === 'pin'" id="im-pin"><input type="text" aria-label="微信验证码" inputmode="numeric" required maxlength="12" autocomplete="one-time-code"><button class="primary" type="submit">验证</button></form>
      </div>
    </div>
    <div v-if="model.back" class="modal-foot"><button class="secondary tool-button" id="im-child-back"><SettingsIcon name="left" />返回消息接入</button></div>
  </template>
</template>

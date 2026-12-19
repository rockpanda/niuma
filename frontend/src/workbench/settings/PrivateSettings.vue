<script setup lang="ts">
import type { PrivateSettingsModel } from './types'
defineProps<{ model: PrivateSettingsModel }>()
</script>
<template>
  <div id="private-settings-content" class="private-settings-content">
    <p class="settings-note private-settings-intro">这是同一所有者的跨设备同步，不会邀请或共享给其他人。两台设备需打开同一个 HTTPS 工作台。</p>
    <details class="private-sync-help"><summary>连接和恢复怎么操作？</summary><details class="tool-tile operation-steps"><summary>私有同步操作步骤</summary><ol>
      <li>两台设备打开同一个私网 HTTPS 地址。127.0.0.1 只在当前设备可用，不需要把端口暴露到公网。</li>
      <li>主设备用所有者口令连接并同步一次，然后生成配对码。第二台在这个页面输入配对码，不需要所有者口令。</li>
      <li>第二台已有不同数据时先导出备份，再手动选「恢复最新版本」。配对不会自动恢复或覆盖数据。</li>
      <li>如果两台设备都改过任务，可先尝试合并不同任务。同一任务互有改动时，不自动覆盖；可以保留本机备份后再选择版本。</li>
    </ol></details></details>
    <p v-if="model.localOnly" class="settings-note private-sync-local">当前是本机地址。要配对另一台设备，需先在两台设备上打开同一个私网 HTTPS 地址。</p>
    <section v-if="!model.connected" class="tool-tile">
      <form id="private-pair-login" class="collab-form">
        <label class="field full"><span>设备名称</span><input name="name" maxlength="80" required placeholder="例如：我的笔记本"></label>
        <label class="field full"><span>一次性配对码</span><input name="code" maxlength="40" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="由主设备生成"></label>
        <button class="primary" type="submit">配对本设备</button>
      </form>
      <details v-if="!model.remote" class="private-sync-help"><summary>在主设备使用所有者口令</summary>
        <p v-if="model.ownerKeyHint" class="settings-note">{{ model.ownerKeyHint }}</p>
        <form id="private-login" class="collab-form"><label class="field full"><span>所有者口令</span><input name="secret" type="password" required autocomplete="current-password"></label><button class="secondary" type="submit">连接所有者账户</button></form>
      </details>
      <p class="tool-empty" role="status">{{ model.status }}</p>
    </section>
    <template v-else>
      <p v-if="model.deviceName" class="settings-note">当前设备：{{ model.deviceName }} · 已配对</p>
      <section class="tool-tile collab-card">
        <form id="private-settings" class="collab-form"><label class="field full"><span>设备名称</span><input name="device" maxlength="80" :value="model.editName"></label><label class="toggle-field"><input type="checkbox" name="auto" :checked="model.auto">联网时自动同步</label><button class="secondary">保存同步设置</button></form>
        <p class="tool-empty" role="status">{{ model.status }}</p>
        <div class="tool-controls"><button type="button" class="primary" id="private-sync">立即同步</button><button v-if="model.conflict" type="button" class="secondary" id="private-merge">合并不冲突的任务</button><button type="button" class="secondary" id="private-history">查看版本记录</button></div>
        <details class="private-sync-help"><summary>恢复或指定版本</summary><div class="tool-controls"><button v-if="model.hasVersion" type="button" class="secondary" id="private-restore">恢复最新版本</button><button type="button" class="secondary" id="private-force">以本机为准</button></div></details>
      </section>
      <section v-if="model.owner" class="tool-tile collab-card private-device-card">
        <h3>本人设备</h3><p class="settings-note">配对码十分钟内有效，仅能使用一次。设备只可读写你的私有同步，不会取得所有者后台权限。</p>
        <div v-if="model.pair" class="private-pair-code"><label class="field full"><span>一次性配对码</span><input id="private-pair-code" readonly autocomplete="off" :value="model.pair.code"></label><button type="button" class="secondary" id="private-copy-code">复制配对码</button></div>
        <div class="tool-controls"><button type="button" class="secondary" id="private-create-pair">{{ model.pair ? '重新生成' : '配对新设备' }}</button></div>
        <div v-if="model.devices.length" class="private-device-list">
          <div v-for="item in model.devices" :key="item.id" class="collab-row"><span>{{ item.name }}</span><small>到期 {{ item.expires }}</small><button type="button" class="secondary" :data-private-device-revoke="item.id">撤销</button></div>
        </div>
      </section>
      <section v-if="model.versions.length" class="tool-tile collab-card"><h3>版本记录</h3><div v-for="item in model.versions" :key="item.id" class="collab-row"><span>{{ item.device }}</span><small>{{ item.created }}</small><button class="secondary" :data-private-revision="item.id">恢复到本机</button></div><button v-if="model.more" class="secondary" id="private-older">加载更早版本</button></section>
    </template>
  </div>
  <div class="modal-foot"><button type="button" class="secondary" id="private-settings-back">返回个人设置</button></div>
</template>

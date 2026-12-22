<script setup lang="ts">
import type { OwnerCollaborationModel } from './entry'
import PageHeading from '../core/PageHeading.vue'
defineProps<{ model: OwnerCollaborationModel }>()
</script>

<template>
  <PageHeading title="按需协作" summary="选择接收人和共享正文，处理结果后由你写回本地任务。" glyph="spark" tone="project"/>
  <details class="tool-tile operation-steps">
    <summary>按需协作操作步骤</summary>
    <ol><li v-for="step in model.steps" :key="step">{{ step }}</li></ol>
  </details>
  <section v-if="!model.overview" class="tool-tile">
    <form id="collab-login" class="collab-form">
      <label class="field full"><span>所有者口令</span><input id="collab-key" type="password" required autocomplete="current-password"></label>
      <button class="primary">连接协作服务</button>
    </form>
    <p class="tool-empty" role="status">{{ model.error }}</p>
  </section>
  <template v-else>
    <section class="tool-tile collab-card">
      <div class="tool-controls">
        <button id="collab-compose" class="primary">发起协作</button>
        <button id="collab-add" class="secondary">邀请成员</button>
        <button id="collab-refresh" class="secondary">刷新回复</button>
      </div>
    </section>
    <section class="tool-tile collab-card">
      <h3>协作通讯录</h3>
      <div v-for="member in model.overview.members" :key="member.id" class="collab-row">
        <span>{{ member.label }}</span>
        <small>{{ member.feishuLinked ? '已绑定飞书' : member.active ? '已加入' : '待验证' }}</small>
        <button class="secondary" :data-collab-reinvite="member.id">生成邀请</button>
        <button v-if="member.active" class="secondary" :data-collab-revoke="member.id">撤销访问</button>
      </div>
      <p v-if="!model.overview.members.length" class="tool-empty">暂无成员，可以先邀请一位同事。</p>
    </section>
    <section class="tool-tile collab-card">
      <h3>协作请求</h3>
      <div v-for="request in model.overview.requests" :key="request.id" class="collab-row">
        <button class="tile-open" :data-collab-result="request.id">
          <strong>{{ request.title }}</strong>
          <small>{{ request.recipient }} · {{ request.statusLabel }}{{ request.feishu ? ' · 飞书已通知' : '' }}</small>
        </button>
        <button v-if="request.canGetLink" class="secondary" :data-collab-link="request.id">取链接</button>
      </div>
      <p v-if="!model.overview.requests.length" class="tool-empty">暂无协作请求。</p>
    </section>
    <p class="tool-empty">{{ model.overview.feishu ? '已接入飞书，需由成员本人在协作收件箱绑定。' : '飞书可由工作台服务端接入。' }}</p>
  </template>
</template>

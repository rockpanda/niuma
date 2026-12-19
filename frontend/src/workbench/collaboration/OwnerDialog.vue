<script setup lang="ts">
import type { OwnerDialogModel } from './entry'
defineProps<{ model: OwnerDialogModel }>()
</script>

<template>
  <div v-if="model.kind==='link'" class="collab-form">
    <label class="field full"><span>参与链接</span><input id="collab-link" readonly :value="model.url"></label>
    <label v-if="model.proof" class="field full"><span>单独转交的校验码</span><input id="collab-proof" readonly :value="model.proof"></label>
    <p class="tool-empty">{{ model.proof ? '邀请三天内可用。请把链接和校验码分别转交给指定的人。' : '把链接交给对方。对方用验证过的浏览器打开即可查看请求。' }}</p>
  </div>
  <form v-else-if="model.kind==='invite'" id="collab-invite" class="collab-form">
    <label class="field full"><span>姓名</span><input name="name" maxlength="80" required></label>
    <label class="field full"><span>项目</span><input name="project" maxlength="80" required></label>
    <label class="field full"><span>角色标签</span><input name="role" maxlength="80" placeholder="例如：网络，研发" required></label>
    <button class="primary">生成邀请</button>
  </form>
  <form v-else-if="model.kind==='compose'" id="collab-compose-form" class="collab-form">
    <label class="field full"><span>关联本地任务</span><select id="collab-task-select" name="taskId">
      <option v-for="task in model.tasks" :key="task.id" :value="task.id" :selected="task.id===model.selected">{{ task.title }}</option>
    </select></label>
    <label class="field full"><span>查找协作者</span><input id="collab-find" type="search" maxlength="150" placeholder="例如：找川航负责网络的同事"></label>
    <label class="field full"><span>接收人</span><select id="collab-people" name="memberId"></select></label>
    <label class="field full"><span>临时参与者姓名</span><input id="collab-guest-name" name="guestName" maxlength="80" required></label>
    <p class="tool-empty">对方可看到任务标题和下方正文。请先检查共享内容。</p>
    <label class="field full"><span>共享正文</span><textarea name="detail" required maxlength="3000" rows="7" placeholder="例如：请确认验证结果和当前卡点。"></textarea></label>
    <div class="tool-controls">
      <button id="collab-template" class="secondary" type="button">模板起草</button>
      <button v-if="model.ai" id="collab-ai" class="secondary" type="button">AI 起草</button>
      <button class="primary">预览请求</button>
    </div>
    <p v-if="model.ai" class="tool-empty">点击 AI 起草会将所选任务标题和当前共享正文提交给已配置的模型。</p>
    <p id="collab-draft-status" class="tool-empty" role="status"></p>
  </form>
  <form v-else-if="model.kind==='confirm'" id="collab-confirm" class="collab-form">
    <p>接收人 <strong>{{ model.recipient }}</strong></p>
    <p>共享标题 <strong>{{ model.title }}</strong></p>
    <p class="collab-message">{{ model.detail }}</p>
    <div class="tool-controls"><button id="collab-back" class="secondary" type="button">返回编辑</button><button class="primary">创建请求并取链接</button></div>
  </form>
  <template v-else-if="model.kind==='revoke'">
    <p>确认撤销 {{ model.person }} 的访问权限，并解除飞书绑定？</p>
    <div class="modal-foot"><button id="revoke-cancel" class="secondary">取消</button><button id="revoke-confirm" class="primary">确认撤销</button></div>
  </template>
  <template v-else-if="model.kind==='notify'">
    <p>将向 <strong>{{ model.person }}</strong> 的已绑定飞书账号发送协作入口。</p>
    <div class="modal-foot"><button id="collab-notify-cancel" class="secondary">取消</button><button id="collab-notify-confirm" class="primary">发送飞书通知</button></div>
  </template>
  <div v-else class="collab-form">
    <strong>{{ model.title }}</strong><small>{{ model.status }}</small>
    <p class="collab-message">{{ model.reply ?? '对方还未回复。' }}</p>
    <p v-if="model.notified" class="tool-empty">已发送飞书通知</p>
    <button v-if="model.canNotify" id="collab-notify" class="secondary">发送飞书通知</button>
    <template v-if="model.reply!==undefined">
      <label class="field full"><span>写回内容</span><textarea id="collab-result-text" maxlength="2800" rows="6" :value="model.reply"></textarea></label>
      <button v-if="model.ai" id="collab-summary" class="secondary">AI 归纳回复</button>
      <p v-if="model.ai" class="tool-empty">点击 AI 归纳会将任务标题和对方原始回复提交给已配置的模型。</p>
      <button id="collab-writeback" class="primary">确认写回任务备注</button>
    </template>
  </div>
</template>

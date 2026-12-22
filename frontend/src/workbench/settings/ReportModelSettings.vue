<script setup lang="ts">
import type { ReportModelSettingsModel } from './types'
defineProps<{ model: ReportModelSettingsModel }>()
const tabs = [['providers','接口管理'],['routing','功能分配']] as const
</script>
<template>
  <template v-if="model.state !== 'loaded'">
    <p v-if="model.state === 'unavailable'">当前工作台的 AI 模型由管理员配置。</p><p v-else id="report-model-loading" role="status">正在读取本机模型配置…</p>
    <div class="modal-foot"><button type="button" class="secondary" id="report-model-back">返回个人设置</button></div>
  </template>
  <div v-else id="model-settings-editor">
    <p v-if="model.editor.isolatedSettings" class="report-model-note">独立工作区：可保存接口和手动测试。设置不会自动发送任务、听记或报告。</p>
    <p v-if="model.editor.readError" class="report-model-note">旧配置读取失败，未启用模型。恢复本机配置文件后可继续设置。</p>
    <div class="model-settings-tabs" aria-label="模型设置分类">
      <button v-for="[id, label] in tabs" :key="id" type="button" class="secondary" :data-model-tab="id" :aria-pressed="id === model.editor.view">{{ label }}</button>
    </div>
    <template v-if="model.editor.view === 'providers'">
      <section v-if="!model.editor.current" class="model-settings-card model-empty">
        <h4>还没有模型接口</h4><p class="report-model-note">添加公司网关、云端服务或本机模型，然后为需要的功能选模型。</p>
        <button type="button" class="secondary" id="model-provider-add"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>新增接口</button>
      </section>
      <template v-else>
        <section class="model-provider-index">
          <div class="model-index-head"><h4>已添加接口 <small>{{ model.editor.providers.length }}</small></h4><button type="button" class="secondary" id="model-provider-add"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>新增接口</button></div>
          <div class="model-provider-cards" aria-label="选择接口">
            <button v-for="provider in model.editor.providers" :key="provider.id" type="button" class="model-provider-pick" :data-model-provider="provider.id" :aria-pressed="provider.selected"><strong>{{ provider.name }}</strong><small>{{ provider.meta }}<span v-if="provider.default"> 默认</span></small></button>
          </div>
        </section>
        <section class="model-settings-card">
          <h4>接口信息</h4>
          <div class="fields model-provider-fields">
            <label class="field"><span>接口名称</span><input id="model-provider-name" maxlength="60" placeholder="例如：本机模型" :value="model.editor.current.name"></label>
            <label class="field"><span>接口协议</span><select id="model-provider-format" :value="model.editor.current.format"><option v-for="[id, label] in model.editor.formats" :key="id" :value="id">{{ label }}</option></select></label>
            <label class="field full"><span>接口地址</span><input id="model-provider-url" type="url" maxlength="2048" autocomplete="off" spellcheck="false" :placeholder="model.editor.current.urlPlaceholder" :value="model.editor.current.url"></label>
            <label class="field full"><span>API Key</span><input id="model-provider-key" type="password" autocomplete="off" maxlength="4096" :value="model.editor.current.apiKey" :disabled="model.editor.current.noKey" :placeholder="model.editor.current.keyPlaceholder"></label>
            <label class="toggle-field model-no-key" id="model-no-key-wrap" :hidden="model.editor.current.hideNoKey"><input type="checkbox" id="model-provider-nokey" :checked="model.editor.current.noKey"> 本机接口免填密钥</label>
            <label class="field full"><span>模型 ID（每行一个）</span><textarea id="model-provider-models" rows="3" maxlength="5000" placeholder="粘贴服务商给出的模型 ID，可一次粘贴多行" spellcheck="false" :value="model.editor.current.modelText"></textarea></label>
          </div>
          <div class="model-card-controls model-card-actions">
            <label class="field"><span>测试或设为默认</span><select id="model-test-target" :disabled="!model.editor.current.testModels.length" :value="model.editor.current.testValue"><option v-for="value in model.editor.current.testModels" :key="value" :value="value">{{ value }}</option></select></label>
            <button class="secondary" type="button" id="model-test" :disabled="!model.editor.current.testModels.length">测试连接</button>
            <button class="secondary" type="button" id="model-make-default" :disabled="!model.editor.current.testModels.length">设为默认</button>
          </div>
          <p id="report-model-result" role="status" :data-tone="model.editor.tone">{{ model.editor.line }}</p><p class="report-model-note">测试只发送固定短句，不发送业务内容。</p>
          <div class="model-card-remove"><button class="text-button danger" type="button" id="model-provider-remove">{{ model.editor.removing ? '确认移除此接口' : '移除接口' }}</button><button v-if="model.editor.removing" type="button" class="text-button" id="model-cancel-remove">取消</button></div>
        </section>
      </template>
    </template>
    <template v-else>
      <section class="model-settings-card model-default-card">
        <h4>默认模型</h4>
        <div v-if="model.editor.routes[0]" class="model-route-row">
          <div class="model-route-copy"><strong>{{ model.editor.routes[0].label }}</strong><small>{{ model.editor.routes[0].note }}</small></div>
          <select data-model-route="default" :aria-label="model.editor.routes[0].label" :value="model.editor.routes[0].value">
            <option value="">{{ model.editor.routes[0].empty }}</option><option v-if="model.editor.routes[0].invalid" :value="model.editor.routes[0].value">原模型不可用，请重新选择</option>
            <optgroup v-for="group in model.editor.groups" :key="group.id" :label="group.label"><option v-for="option in group.options" :key="option.value" :value="option.value">{{ option.label }}</option></optgroup>
          </select>
        </div>
      </section>
      <section class="model-settings-card">
        <h4>按功能分配</h4>
        <div class="model-routing-grid">
          <div v-for="row in model.editor.routes.slice(1)" :key="row.id" class="model-route-row">
            <div class="model-route-copy"><strong>{{ row.label }}</strong><small>{{ row.note }}</small></div>
            <select :data-model-route="row.id" :aria-label="row.label" :value="row.value"><option value="">{{ row.empty }}</option><option v-if="row.invalid" :value="row.value">原模型不可用，请重新选择</option><optgroup v-for="group in model.editor.groups" :key="group.id" :label="group.label"><option v-for="option in group.options" :key="option.value" :value="option.value">{{ option.label }}</option></optgroup></select>
          </div>
        </div><p class="report-model-note">专用接口不可用时，不会切换到其他接口。</p>
      </section>
    </template>
    <p v-if="model.editor.view !== 'providers' || !model.editor.current" id="report-model-result" role="status" :data-tone="model.editor.tone">{{ model.editor.line }}</p>
    <div class="model-footer-fallback">
      <button type="button" class="secondary" id="report-model-back">返回个人设置</button>
      <div id="model-footer-actions" class="model-footer-actions"><small id="model-dirty" role="status">{{ model.editor.saveMessage || (model.editor.dirty ? '有未保存的修改' : '') }}</small><button type="button" class="primary" id="model-settings-save" :hidden="!model.editor.dirty" :disabled="!model.editor.dirty">保存设置</button></div>
    </div>
  </div>
</template>

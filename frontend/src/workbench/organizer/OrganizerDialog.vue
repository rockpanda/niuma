<script setup lang="ts">
import type { OrganizerDialog } from './types'
defineProps<{ model: OrganizerDialog }>()
</script>
<template>
  <form v-if="model.kind==='template'" id="template-form">
    <div class="fields">
      <label class="field full"><span>模板名称</span><input name="templateName" required maxlength="60" :value="model.value.name"></label>
      <label class="field full"><span>默认任务名称</span><input name="taskTitle" maxlength="120" placeholder="留空时使用模板名称" :value="model.value.title"></label>
      <label class="field"><span>默认清单</span><select name="list" :value="model.value.list"><option v-for="[id,name] in model.lists" :key="id" :value="id">{{ name }}</option></select></label>
      <label class="field"><span>默认项目</span><select name="projectId" :value="model.value.projectId"><option v-for="[id,name] in model.projects" :key="id" :value="id">{{ name }}</option></select></label>
      <label class="field"><span>默认优先级</span><select name="priority" :value="model.value.priority"><option v-for="[id,name] in model.priorities" :key="id" :value="id">{{ name }}</option></select></label>
      <label class="field"><span>套用后几天截止</span><input name="dueAfter" type="number" min="0" max="365" step="1" placeholder="0 表示当天，可留空" :value="model.value.dueAfter??''"></label>
      <label class="field full"><span>标签</span><input name="tags" maxlength="100" placeholder="多个标签用逗号分隔" :value="model.value.tags"></label>
      <label class="field full"><span>默认备注</span><textarea name="notes" maxlength="3000" placeholder="可填写交付物和检查要求" :value="model.value.notes"></textarea></label>
      <label class="field full"><span>子任务</span><textarea name="steps" maxlength="3630" placeholder="每行一项，最多 30 项" :value="model.value.steps"></textarea></label>
    </div>
    <div class="modal-foot">
      <button v-if="model.editing" type="button" class="secondary danger" id="delete-template">删除模板</button>
      <button type="submit" class="primary">保存模板</button>
    </div>
  </form>
  <form v-else-if="model.kind==='note'" id="note-form">
    <div class="fields">
      <label class="field full"><span>标题</span><input name="title" maxlength="120" required :value="model.value.title"></label>
      <label class="field"><span>分类</span><select name="noteType" :value="model.value.type"><option v-for="[id,name] in model.categories" :key="id" :value="id">{{ name }}</option></select></label>
      <label class="field"><span>标签</span><input name="tags" maxlength="100" :value="model.value.tags"></label>
      <label class="field full"><span>来源链接</span><input type="url" name="url" placeholder="https://…" :value="model.value.url"></label>
      <label class="field full"><span>内容</span><textarea name="text" maxlength="4000" :value="model.value.text"></textarea></label>
    </div>
    <div class="modal-foot">
      <button v-if="model.editing" type="button" id="note-delete" class="secondary danger">删除记录</button>
      <button class="primary">保存记录</button>
    </div>
  </form>
  <template v-else-if="model.kind==='categories'">
    <form id="note-category-add" class="tool-controls">
      <label class="field"><span>新分类名称</span><input name="categoryName" maxlength="30" required></label>
      <button class="primary">新建分类</button>
    </form>
    <div class="note-category-list">
      <div v-for="{id,name,count} in model.rows" :key="id" class="note-category-row">
        <span>{{ name }} <small>{{ count }} 条</small></span>
        <div class="tool-controls">
          <button class="secondary" :data-edit-note-category="id" :aria-label="'重命名分类 '+name">重命名</button>
          <button class="secondary danger" :data-delete-note-category="id" :aria-label="'删除分类 '+name">删除</button>
        </div>
      </div>
    </div>
  </template>
  <form v-else id="note-category-edit">
    <p v-if="model.remove">删除「{{ model.name }}」后，{{ model.count }} 条记录将移到「未分类」。</p>
    <label v-else class="field"><span>分类名称</span><input name="categoryName" maxlength="30" required :value="model.name"></label>
    <div class="modal-foot">
      <button class="secondary" type="button" id="note-category-back">返回</button>
      <button :class="model.remove?'secondary danger':'primary'">{{ model.remove?'删除分类':'保存名称' }}</button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { TaskTagSettingsModel } from './types'
import SettingsIcon from './SettingsIcon.vue'

const { model } = defineProps<{ model: TaskTagSettingsModel }>()
const items = ref(model.inventory())
const edit = ref(model.edit)
const term = ref(model.query)
const page = ref(model.page)
const pending = ref(model.pending)
const search = ref<HTMLInputElement>()
const previous = ref<HTMLButtonElement>()
const nextPage = ref<HTMLButtonElement>()
const root = ref<HTMLElement>()
const formName = ref(model.edit)
const pageSize = 5
const needle = computed(() => term.value.normalize('NFKC').trim().toLowerCase())
const matches = computed(() => needle.value ? items.value.filter(([name]) => name.normalize('NFKC').toLowerCase().includes(needle.value)) : items.value)
const pages = computed(() => Math.max(1, Math.ceil(matches.value.length / pageSize)))
const visible = computed(() => matches.value.slice((page.value - 1) * pageSize, page.value * pageSize))
function clampPage() { page.value = Math.max(1, Math.min(page.value, pages.value)) }
watch(pages, clampPage, { immediate: true })
function editing(name = '') { edit.value = name; pending.value = ''; formName.value = name }
function searchChanged() { page.value = 1; pending.value = '' }
async function paginate(by: number) {
  page.value += by
  pending.value = ''
  clampPage()
  await nextTick()
  if (by < 0 && page.value === 1) nextPage.value?.focus()
  if (by > 0 && page.value === pages.value) previous.value?.focus()
}
async function askRemove(name: string) {
  pending.value = name
  await nextTick()
  root.value?.querySelector<HTMLButtonElement>("#tag-remove-cancel")?.focus({ preventScroll: true })
  root.value?.querySelector<HTMLElement>('#tag-remove-impact')?.scrollIntoView?.({ block: 'nearest' })
}
async function declineRemove() {
  const old = pending.value
  pending.value = ''
  await nextTick()
  Array.from(root.value?.querySelectorAll<HTMLButtonElement>('[data-remove-task-tag]') ?? [])
    .find(button => button.dataset.removeTaskTag === old)?.focus({ preventScroll: true })
}
async function remove() {
  const name = pending.value
  if (!model.inventory().some(([value]) => value === name)) {
    items.value = model.inventory()
    pending.value = ''
    return
  }
  if (!model.onUpdate(name, '')) return
  items.value = model.inventory()
  if (edit.value === name) editing()
  else { pending.value = ''; await nextTick(); search.value?.focus({ preventScroll: true }) }
}
function submit(event: SubmitEvent) {
  const form = event.currentTarget as HTMLFormElement
  const input = form.elements.namedItem('tagName') as HTMLInputElement
  const name = input.value.trim()
  if (!model.onValidate(input, name, edit.value) || !model.onUpdate(edit.value, name)) return
  items.value = model.inventory()
  editing()
}
</script>
<template>
  <div class="task-tag-manager" ref="root">
    <p class="settings-note">更名或移除会同步到使用该标签的任务。</p>
    <!-- The legacy field name tagName shadows HTMLFormElement.tagName; write the form ID as an attribute. -->
    <form :id.attr="'task-tag-form'" class="tag-manage-form" @submit.prevent="submit">
      <label class="field"><span>{{ edit ? '更名标签' : '新增标签' }}</span><input name="tagName" required maxlength="100" v-model="formName" placeholder="例如：客户跟进"></label>
      <button class="primary" type="submit">{{ edit ? '保存名称' : '添加标签' }}</button>
      <button v-if="edit" class="secondary" type="button" id="cancel-task-tag" @click="editing()">取消</button>
    </form>
    <div class="tag-manage-toolbar"><label class="field"><span>搜索标签</span><input type="search" id="task-tag-search" ref="search" placeholder="按标签名称搜索" maxlength="100" v-model="term" @input="searchChanged"></label><span class="tag-manage-count" id="task-tag-count" role="status">{{ needle ? '找到 ' + matches.length + ' / ' + items.length : '共 ' + items.length + ' 个' }}</span></div>
    <div id="task-tag-list" class="tag-manage-list">
      <div v-for="[name, count] in visible" :key="name" class="tag-manage-row" :data-tag-confirming="name === pending ? 'true' : null">
        <strong :title="name">{{ name }}</strong>
        <template v-if="name === pending">
          <div class="tag-remove-actions"><button class="secondary" type="button" id="tag-remove-cancel" @click="declineRemove">取消</button><button class="secondary danger" type="button" id="tag-remove-confirm" aria-describedby="tag-remove-impact" @click="remove">确认移除</button></div>
          <p class="tag-remove-impact" id="tag-remove-impact" role="status">{{ count ? '会从 ' + count + ' 项任务中移除此标签，任务不会删除。' : '没有任务使用此标签。' }}</p>
        </template>
        <template v-else>
          <small>{{ count }} 项任务</small><button type="button" class="secondary" :data-edit-task-tag="name" :aria-label="'更名标签 ' + name" @click="editing(name)">更名</button><button type="button" class="secondary" :data-remove-task-tag="name" :aria-label="'移除标签 ' + name" @click="askRemove(name)">移除</button>
        </template>
      </div>
      <p v-if="!matches.length" class="tool-empty">{{ needle ? '没有匹配的标签。' : '暂无标签，创建后可在任务里选择。' }}</p>
    </div>
    <div class="tag-manage-footer"><button type="button" class="secondary" id="task-tags-back" @click="model.onBack">返回</button>
      <div class="tag-manage-pages" id="task-tag-pages" aria-label="标签分页" :hidden="pages === 1">
        <button type="button" class="icon-btn" id="task-tag-prev" ref="previous" aria-label="上一页" :disabled="page <= 1" @click="paginate(-1)"><SettingsIcon name="left" /></button><span id="task-tag-page">{{ page }} / {{ pages }}</span><button type="button" class="icon-btn" id="task-tag-next" ref="nextPage" aria-label="下一页" :disabled="page >= pages" @click="paginate(1)"><SettingsIcon name="right" /></button>
      </div>
    </div>
  </div>
</template>

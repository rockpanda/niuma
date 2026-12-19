<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import type { ReportItem, ReportKind, Review } from '../api/types'
import { today, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
import UiSelect from '../components/UiSelect.vue'
import UiDate from '../components/UiDate.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'

const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const draft = ref('')
const revision = ref(0)
const dirty = ref(false)
const selectedKind = ref<ReportKind>(store.kind)
const selectedDay = ref(store.day)
const materials = computed(() => store.data?.report.materials)
const groups = computed(() => {
  const result = new Map<string, { name: string; items: ReportItem[] }>()
  for (const item of materials.value?.items ?? []) {
    const name = item.projectName || item.listName || '未分配'
    const key = item.projectId ? 'project:' + item.projectId : item.listId ? 'list:' + item.listId : 'unassigned'
    if (!result.has(key)) result.set(key, { name, items: [] })
    result.get(key)!.items.push(item)
  }
  return [...result].map(([key, group]) => ({ key, ...group }))
})
const reviews = computed(() => store.data?.reviews ?? [])
const periodText = computed(() => materials.value
  ? [materials.value.periodStart, materials.value.periodEnd].filter((day,index,days) => index === 0 || day !== days[0]).map(day => day.replaceAll('-', '/')).join(' 至 ')
  : '')
function syncDraft() {
  if (dirty.value) return
  draft.value = store.data?.report.draft?.body ?? ''
  revision.value = store.data?.report.draft?.revision ?? 0
}
watch(() => store.data, syncDraft, { immediate: true })
function change() {
  dirty.value = true
  store.editing = true
}
async function selectPeriod(kind: ReportKind, day: string) {
  if (!day || dirty.value || store.busy) {
    selectedKind.value = store.kind
    selectedDay.value = store.day
    return
  }
  if (await store.setPeriod(kind, day)) {
    selectedKind.value = store.kind
    selectedDay.value = store.day
    await router.replace({ query: { kind, day } })
  } else {
    selectedKind.value = store.kind
    selectedDay.value = store.day
  }
}
function clearDirty() { dirty.value = false; store.editing = false }
async function save() {
  await store.write(() => api.saveReport(store.kind, store.day, draft.value, revision.value), '报告草稿已保存。', clearDirty)
}
async function copyDraft(){
  try{await navigator.clipboard.writeText(draft.value);store.tell('报告正文已复制。')}
  catch{store.tell('复制失败，请选中正文后手动复制。',true)}
}
async function discard() {
  clearDirty()
  await store.refresh(true, true)
  syncDraft()
}
function reviewText(review: Review) {
  if (typeof review.body === 'string') return review.body
  if (review.body && typeof review.body === 'object') {
    return Object.entries(review.body).map(([key,value]) => key + '：' + (typeof value === 'string' ? value : JSON.stringify(value))).join('\n')
  }
  return '复盘记录'
}
watch(() => route.query, () => {
  const kind = route.query.kind === 'weekly' ? 'weekly' : route.query.kind === 'daily' ? 'daily' : store.kind
  const day = typeof route.query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.day) ? route.query.day : store.day
  if (kind !== store.kind || day !== store.day) void selectPeriod(kind, day)
  else if (route.query.kind !== kind || route.query.day !== day) void router.replace({ query: { kind, day } })
}, { immediate: true })
</script>

<template>
  <section class="page">
    <div class="page-heading"><div><h1>日报 / 周报</h1><p class="muted">检查工作素材，整理报告草稿</p></div><UiButton :disabled="dirty || store.busy" @click="selectPeriod(store.kind,today())">当前周期</UiButton></div>
    <div class="content-panel report-controls">
      <UiSelect label="报告类型" v-model="selectedKind" :disabled="dirty || store.busy" :options="[{value:'daily',label:'日报'},{value:'weekly',label:'周报'}]" @update:model-value="selectPeriod(selectedKind, selectedDay)" />
      <UiDate label="报告日期" v-model="selectedDay" :clearable="false" :disabled="dirty || store.busy" @update:model-value="selectPeriod(selectedKind, selectedDay)" />
      <div class="period-readout"><span>统计周期</span><strong>{{ periodText }}</strong></div>
    </div>
    <div class="report-layout">
      <section class="content-panel">
        <div class="section-heading"><h2>工作素材 <small>{{ materials?.items.length ?? 0 }} 项</small></h2></div>
        <EmptyState v-if="!groups.length" title="本期暂无工作素材" detail="任务进展会自动汇总在这里。" />
        <section v-for="group in groups" :key="group.key" class="report-group">
          <h3>{{ group.name }} <small>{{ group.items.length }}</small></h3>
          <article v-for="item in group.items" :key="item.itemKey" class="report-item">
            <div class="task-title"><strong>{{ item.title }}</strong><StatusBadge :status="item.status" /></div>
            <p class="muted">{{ item.occurredOn }} <span v-if="item.listName">{{ item.listName }}</span></p>
            <p v-for="activity in item.activities.filter(a => a.detail)" :key="activity.id" class="evidence">{{ activity.detail }}</p>
            <RouterLink class="text-link" :to="{ name: 'tasks', query: { q: '#' + item.number } }">查看 #{{ item.number }}</RouterLink>
          </article>
        </section>
      </section>
      <form class="content-panel report-draft" @submit.prevent="save">
        <div class="section-heading"><h2>报告草稿</h2><span v-if="dirty" class="scope-label">未保存</span><span v-else class="muted">{{ revision ? '已保存' : '新草稿' }}</span></div>
        <UiField label="报告正文"><textarea v-model="draft" rows="12" :disabled="store.busy" maxlength="300000" placeholder="整理本期工作内容…" @input="change"></textarea></UiField>
        <footer class="form-footer"><UiButton :disabled="!draft.trim()||store.busy" @click="copyDraft">复制正文</UiButton><UiButton v-if="dirty" :disabled="store.busy" @click="discard">放弃编辑</UiButton><UiButton variant="primary" type="submit" :disabled="store.busy || !dirty">保存草稿</UiButton></footer>
      </form>
    </div>
    <section class="content-panel">
      <div class="section-heading"><h2>本期复盘 <small>{{ reviews.length }} 项</small></h2></div>
      <EmptyState v-if="!reviews.length" title="本期暂无复盘" />
      <article v-for="review in reviews" :key="review.id" class="review-row"><strong>{{ review.projectName || '每日复盘' }}</strong><span class="muted">{{ review.occurredOn }}</span><p>{{ reviewText(review) }}</p></article>
    </section>
  </section>
</template>

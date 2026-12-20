<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import type { ReportItem, ReportKind, Review } from '../api/types'
import { today, useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiDate from '../components/UiDate.vue'
import UiSelect from '../components/UiSelect.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import PaginationBar from '../components/PaginationBar.vue'

const store = useWorkspace()
const route = useRoute()
const router = useRouter()
const draft = ref('')
const revision = ref(0)
const dirty = ref(false)
const kindOptions:{value:ReportKind;label:string}[]=[{value:'daily',label:'日报'},{value:'weekly',label:'周报'}]
const groupKey = ref('')
const groupPage = ref(1)
const groupSize = 8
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
const activeGroup = computed(() => groups.value.find(group => group.key === groupKey.value) ?? groups.value[0])
const pageCount = computed(() => Math.max(1, Math.ceil((activeGroup.value?.items.length ?? 0) / groupSize)))
const pageItems = computed(() => activeGroup.value?.items.slice((groupPage.value - 1) * groupSize, groupPage.value * groupSize) ?? [])
const doneCount = computed(() => materials.value?.items.filter(item => item.status === 'done').length ?? 0)
const isCurrent = computed(() => store.kind === 'daily' ? store.day === today()
  : (materials.value?.periodStart ?? store.day) <= today() && today() <= (materials.value?.periodEnd ?? store.day))
watch(() => activeGroup.value?.key, () => { groupPage.value = 1 })
watch(pageCount, value => { groupPage.value = Math.min(groupPage.value, value) })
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
    selectedDay.value = store.day
    return
  }
  if (await store.setPeriod(kind, day)) {
    selectedDay.value = store.day
    groupPage.value = 1
    await router.replace({ query: { kind, day } })
  } else {
    selectedDay.value = store.day
  }
}
function clearDirty() { dirty.value = false; store.editing = false }
onBeforeUnmount(() => { if (dirty.value) clearDirty() })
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
    const raw = review.body as Record<string, unknown>
    return [['summary', 'wins', '成果与收获'], ['risks', 'issues', '卡点与改进'], ['nextSteps', 'next', '下一步']]
      .map(([key, legacy, label]) => [label, raw[key] ?? raw[legacy]])
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([label, value]) => label + '：' + value).join('\n') || '复盘记录'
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
  <section class="page legacy-reports">
    <div class="page-heading"><div><h1>日报 / 周报</h1><p class="muted">检查工作素材，整理报告草稿</p></div><UiButton :disabled="dirty||store.busy||isCurrent" @click="selectPeriod(store.kind,today())">当前周期</UiButton></div>
    <div class="period-bar">
      <UiSelect label="报告类型" :model-value="store.kind" :options="kindOptions" :disabled="dirty||store.busy" @update:model-value="selectPeriod($event,store.day)" />
      <UiDate label="报告日期" v-model="selectedDay" :clearable="false" :disabled="dirty||store.busy" @update:model-value="selectPeriod(store.kind, selectedDay)" />
      <div class="report-range"><span class="muted">统计周期</span><strong>{{ periodText }}</strong></div>
    </div>
    <div class="report-columns">
    <section id="report-materials" class="content-panel">
      <div class="section-heading">
        <div><h2>工作素材 <small>{{ materials?.items.length ?? 0 }} 项</small></h2><p v-if="materials?.items.length" class="muted">{{ doneCount }} 已完成 · {{ materials.items.length - doneCount }} 未完成</p></div>
      </div>
      <EmptyState v-if="!activeGroup" title="本期暂无工作素材" detail="任务进展会自动汇总在这里。" />
      <div v-else class="materials-layout" :class="{ 'has-index': groups.length > 1 }">
        <div v-if="groups.length > 1" class="materials-index" role="group" aria-label="报告分类">
          <UiButton v-for="group in groups" :key="group.key" :aria-pressed="group.key === activeGroup.key" @click="groupKey = group.key">
            <span>{{ group.name }}</span><small>{{ group.items.length }}</small>
          </UiButton>
        </div>
        <section class="materials-list">
          <h3>{{ activeGroup.name }} <small>{{ activeGroup.items.length }} 项</small></h3>
          <article v-for="item in pageItems" :key="item.itemKey" class="report-item">
            <div class="task-title">
              <span class="task-number">#{{ item.number }}</span><RouterLink class="text-link" :to="{ name: 'tasks', query: { q: '#' + item.number } }">{{ item.title }}</RouterLink>
              <StatusBadge :status="item.status" />
            </div>
            <p class="muted">{{ item.occurredOn }} <span v-if="item.listName">{{ item.listName }}</span></p>
            <p v-for="activity in item.activities.filter(a => a.detail)" :key="activity.id" class="evidence">{{ activity.detail }}</p>
          </article>
          <PaginationBar :page="groupPage" :pages="pageCount" :total="activeGroup.items.length" @change="groupPage = $event" />
        </section>
      </div>
      <section v-if="reviews.length" class="report-reviews">
        <div class="section-heading"><h3>本期复盘 <small>{{ reviews.length }} 项</small></h3></div>
        <article v-for="review in reviews" :key="review.id" class="review-row"><strong>{{ review.projectName || '每日复盘' }}</strong><span class="muted">{{ review.occurredOn }}</span><p>{{ reviewText(review) }}</p></article>
      </section>
    </section>
    <form id="report-write" class="content-panel legacy-writing" @submit.prevent="save">
      <div class="section-heading"><h2>报告草稿</h2><span class="muted" role="status">{{ dirty?'未保存':revision?'已保存':'新草稿' }}</span></div>
      <label class="ui-field"><span>报告正文</span><textarea v-model="draft" aria-label="报告正文" rows="14" :disabled="store.busy" maxlength="300000" placeholder="整理本期工作内容…" @input="change"></textarea></label>
      <footer class="legacy-actions"><UiButton v-if="dirty" :disabled="store.busy" @click="discard">放弃编辑</UiButton><UiButton :disabled="!draft.trim()||store.busy" @click="copyDraft">复制正文</UiButton><UiButton variant="primary" type="submit" :disabled="store.busy||!dirty">保存草稿</UiButton></footer>
    </form>

    </div>
  </section>
</template>

<style scoped>
.period-bar{display:grid;grid-template-columns:minmax(130px,190px) minmax(140px,190px) minmax(0,1fr);gap:14px;align-items:end;padding:18px;border:1px solid var(--line);background:var(--surface);border-radius:var(--radius)}
.report-range{display:grid;gap:10px;min-width:0;padding-bottom:8px}.report-range strong{overflow-wrap:anywhere;font-size:14px}
.report-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:16px}.report-columns>#report-materials{grid-column:1;grid-row:1}.report-columns>#report-write{grid-column:2;grid-row:1}
.legacy-writing{display:grid;gap:16px}.legacy-writing textarea{width:100%;min-height:clamp(270px,44vh,550px);display:block;resize:vertical}.legacy-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:9px}
.materials-layout{display:grid;gap:12px;min-width:0;margin-top:12px}.materials-index{display:flex;flex-wrap:wrap;gap:6px}.materials-index button{gap:8px;min-width:0;max-width:100%;overflow-wrap:anywhere;text-align:left}.materials-index :deep(button[aria-pressed="true"]){color:var(--accent);background:var(--surface-raised);border-color:var(--accent)}.materials-list{min-width:0}.report-reviews{border-top:1px solid var(--line);margin-top:16px;padding-top:12px}
@media(max-width:1050px){.report-columns{grid-template-columns:minmax(0,1fr)}.report-columns>#report-materials,.report-columns>#report-write{grid-column:1;grid-row:auto}.report-columns>#report-materials{order:-1}}
@media(max-width:600px){.period-bar{grid-template-columns:repeat(2,minmax(0,1fr));padding:12px;gap:9px}.report-range{grid-column:1/-1}}
</style>

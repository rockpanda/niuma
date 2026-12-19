<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '../api/client'
import type { CatalogKind } from '../api/types'
import { useWorkspace } from '../stores/workspace'
import UiButton from '../components/UiButton.vue'
import UiField from '../components/UiField.vue'
import EmptyState from '../components/EmptyState.vue'

const props = defineProps<{ kind: CatalogKind }>()
const store = useWorkspace()
const name = ref('')
const open = ref(false)
const isProject = computed(() => props.kind === 'projects')
const title = computed(() => isProject.value ? '项目' : '清单')
const rows = computed(() => (store.data?.[props.kind] ?? []).map(entry => {
  const tasks = store.data?.tasks.filter(task => (isProject.value ? task.projectId : task.listId) === entry.id) ?? []
  const completed = tasks.filter(task => task.status === 'done').length
  const pending = tasks.filter(task => !['done','closed'].includes(task.status)).length
  return { ...entry, total: tasks.length, completed, pending, ratio: tasks.length ? Math.round(completed / tasks.length * 100) : 0 }
}))
function start() { open.value = true; store.editing = true }
function cancel() { open.value = false; name.value = ''; store.editing = false }
async function create() {
  await store.write(() => api.createCatalog(props.kind, name.value.trim()), title.value + '已创建。', cancel)
}
</script>

<template>
  <section class="page">
    <div class="page-heading"><div><h1>{{ isProject ? '项目总览' : '清单管理' }}</h1><p class="muted">{{ rows.length }} 个{{ title }}</p></div><UiButton variant="primary" :disabled="store.editing || store.busy" @click="start">＋ 新建{{ title }}</UiButton></div>
    <form v-if="open" class="content-panel catalog-form" @submit.prevent="create"><UiField :label="title + '名称'"><input v-model="name" :disabled="store.busy" required maxlength="60" autofocus></UiField><UiButton variant="primary" type="submit" :disabled="store.busy || !name.trim()">创建{{ title }}</UiButton><UiButton :disabled="store.busy" @click="cancel">取消</UiButton></form>
    <EmptyState v-if="!rows.length" :title="'还没有' + title" :detail="'创建' + title + '后可在任务中分配归属。'" />
    <div class="catalog-grid">
      <article v-for="row in rows" :key="row.id" class="catalog-card">
        <div class="section-heading"><h2>{{ row.name }}</h2><span class="catalog-mark" aria-hidden="true">{{ isProject ? '▣' : '▱' }}</span></div>
        <div class="catalog-metrics"><div><span>待完成</span><strong>{{ row.pending }}</strong></div><div><span>已完成</span><strong>{{ row.completed }}</strong></div><div><span>全部</span><strong>{{ row.total }}</strong></div></div>
        <div class="progress-label"><span>完成进度</span><strong>{{ row.ratio }}%</strong></div><progress :value="row.ratio" max="100">{{ row.ratio }}%</progress>
        <RouterLink class="card-link" :to="{ name: 'tasks', query: { [isProject ? 'project' : 'list']: row.id } }">查看任务 <span aria-hidden="true">›</span></RouterLink>
        <RouterLink v-if="isProject" class="card-link" :to="{path:'/board',query:{project:row.id}}">项目看板 <span aria-hidden="true">›</span></RouterLink>
        <RouterLink v-if="isProject" class="card-link" :to="{name:'reviews',query:{kind:'project',projectId:row.id}}">项目复盘 <span aria-hidden="true">›</span></RouterLink>
      </article>
    </div>
  </section>
</template>

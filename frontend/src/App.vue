<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import UiButton from './components/UiButton.vue'
import { useWorkspace } from './stores/workspace'

const store = useWorkspace()
const key = ref('')
let timer: ReturnType<typeof setInterval>
const refresh = () => { if (store.authenticated) void store.refresh(false, true) }
const beforeUnload = (event: BeforeUnloadEvent) => {
  if (store.editing) { event.preventDefault(); event.returnValue = '' }
}
onMounted(() => {
  void store.refresh(true, true)
  timer = setInterval(refresh, 10000)
  window.addEventListener('focus', refresh)
  window.addEventListener('beforeunload', beforeUnload)
  document.addEventListener('visibilitychange', refresh)
})
onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('focus', refresh)
  window.removeEventListener('beforeunload', beforeUnload)
  document.removeEventListener('visibilitychange', refresh)
})
async function connect() {
  if (await store.login(key.value)) key.value = ''
}
</script>

<template>
  <main v-if="!store.authenticated" class="auth-layout">
    <section class="auth-card">
      <div class="brand-lockup"><span class="brand-mark">⌖</span><strong>牛马罗盘</strong></div>
      <h1>{{ store.checking ? '正在连接工作台' : '连接本机工作台' }}</h1>
      <form v-if="!store.checking" class="auth-form" @submit.prevent="connect">
        <label class="ui-field"><span>预览口令</span><input v-model="key" type="password" autocomplete="current-password" required autofocus></label>
        <UiButton type="submit" variant="primary" :disabled="store.busy">{{ store.busy ? '连接中…' : '连接' }}</UiButton>
      </form>
      <p v-if="store.notice" role="status" class="auth-notice">{{ store.notice }}</p>
      <span class="version-label">v1.3.0 · 独立预览</span>
    </section>
  </main>
  <div v-else class="workspace-shell">
    <aside class="sidebar" aria-label="主导航">
      <div class="brand-lockup"><span class="brand-mark">⌖</span><div><strong>牛马罗盘</strong><small>个人工作台</small></div></div>
      <nav class="nav-links">
        <p>任务管理</p>
        <RouterLink :to="{ name: 'tasks' }"><span aria-hidden="true">▤</span> 任务清单 <b>{{ store.data?.tasks.filter(task => !['done','closed'].includes(task.status)).length ?? 0 }}</b></RouterLink>
        <p>项目与清单</p>
        <RouterLink :to="{ name: 'projects' }"><span aria-hidden="true">▣</span> 项目总览</RouterLink>
        <RouterLink :to="{ name: 'lists' }"><span aria-hidden="true">▱</span> 清单管理</RouterLink>
        <p>知识与复盘</p>
        <RouterLink :to="{ name: 'reports' }"><span aria-hidden="true">▧</span> 日报 / 周报</RouterLink>
      </nav>
      <div class="sidebar-footer"><span class="connection-dot"></span> 本机预览 <span class="version-label">v1.3.0</span></div>
    </aside>
    <main class="workspace-main">
      <header class="workspace-toolbar">
        <p class="workspace-notice" :class="{ 'is-error': store.error }" role="status" aria-live="polite">{{ store.notice }}</p>
        <UiButton :disabled="store.busy" @click="store.requestRefresh">↻ 刷新</UiButton>
      </header>
      <RouterView :key="$route.name?.toString()" />
    </main>
  </div>
</template>

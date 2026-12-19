<script setup lang="ts">
import { onMounted, onUnmounted, ref,watch } from 'vue'
import { RouterLink, RouterView,useRoute } from 'vue-router'
import UiButton from './components/UiButton.vue'
import { useWorkspace } from './stores/workspace'
import { usePreferences } from './stores/preferences'

const store = useWorkspace(),preferences=usePreferences(),route=useRoute()
const key = ref('')
const connected=ref(false)
let timer: ReturnType<typeof setInterval>
let stream:EventSource|null=null
let pending=false
async function refresh() {
  if(store.authenticated) {
    if(store.editing||store.busy){pending=true;return}
    pending=!(await store.refresh(false,true))
  }
}
function disconnect() {stream?.close();stream=null;connected.value=false}
function subscribe() {
  disconnect()
  if(!store.authenticated||typeof EventSource==='undefined') return
  const source=new EventSource('/api/events')
  stream=source
  source.addEventListener('ready',()=>{if(stream===source){connected.value=true;void refresh()}})
  source.addEventListener('changed',()=>{if(stream===source)void refresh()})
  source.onerror=()=>{if(stream===source){connected.value=false;void refresh()}}
}
const beforeUnload = (event: BeforeUnloadEvent) => {
  if (store.editing) { event.preventDefault(); event.returnValue = '' }
}
watch(()=>store.authenticated,authenticated=>authenticated?subscribe():disconnect())
watch([()=>store.editing,()=>store.busy],()=>{if(pending&&!store.editing&&!store.busy)void refresh()})
const nav = {
  tasks: { label: '任务管理', links: [
    { name: 'today', label: '今日', icon: '◷' },
    { name: 'upcoming', label: '近七天', icon: '▦' },
    { name: 'inbox', label: '收集箱', icon: '▱' },
    { name: 'tasks', label: '任务清单', icon: '▤' },
    { name: 'quadrants', label: '四象限', icon: '⊞' },
    { name: 'templates', label: '任务模板', icon: '▥' },
    { name: 'meetings', label: 'AI 听记', icon: '▧' },
    { name: 'messages', label: '消息收件箱', icon: '✉' },
  ] },
  projects: { label: '项目与排程', links: [
    { name: 'projects', label: '项目总览', icon: '▣' },
    { name: 'board', label: '项目看板', icon: '▥' },
    { name: 'lists', label: '清单管理', icon: '▱' },
    { name: 'week-plan', label: '周计划', icon: '▤' },
    { name: 'calendar', label: '日历', icon: '▦' },
  ] },
  knowledge: { label: '知识与复盘', links: [
    { name: 'reports', label: '日报 / 周报', icon: '▤' },
    { name: 'reviews', label: '复盘记录', icon: '◫' },
    { name: 'ideas', label: '灵感管理', icon: '✦' },
  ] },
  settings: { label: '工作台设置', links: [
    { name: 'operations', label: '提醒与运行', icon: '◴' },
    { name: 'settings', label: '个人设置', icon: '⚙' },
  ] },
} as const
const sections = Object.keys(nav) as (keyof typeof nav)[]
watch(()=>route.name,name=>{
  const section=sections.find(key=>nav[key].links.some(link=>link.name===name))
  if(section) preferences.expand(section)
},{immediate:true})
onMounted(() => {
  void store.refresh(true, true)
  timer = setInterval(()=>{if(!connected.value||pending)void refresh()},10000)
  window.addEventListener('focus', refresh)
  window.addEventListener('beforeunload', beforeUnload)
  document.addEventListener('visibilitychange', refresh)
})
onUnmounted(() => {
  disconnect()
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
      <div class="brand-lockup"><span class="brand-mark">⌖</span><div><strong>牛马罗盘</strong><small>{{ preferences.settings.workspaceName }}</small></div></div>
      <nav class="nav-links">
        <template v-for="section in sections" :key="section">
          <button type="button" class="nav-section" :aria-controls="'nav-'+section" :aria-expanded="!preferences.settings.collapsed[section]" @click="preferences.toggle(section)">{{ nav[section].label }} <span aria-hidden="true">{{ preferences.settings.collapsed[section]?'›':'⌄' }}</span></button>
          <div v-show="!preferences.settings.collapsed[section]" :id="'nav-'+section" class="nav-group">
            <RouterLink v-for="link in nav[section].links" :key="link.name" :to="{name:link.name}"><span aria-hidden="true">{{ link.icon }}</span> {{ link.label }} <b v-if="link.name==='tasks'&&preferences.settings.showCounts" aria-label="未完成任务">{{ store.data?.tasks.filter(task => !task.deletedAt&&!['done','closed'].includes(task.status)).length ?? 0 }}</b></RouterLink>
          </div>
        </template>
      </nav>
      <div class="sidebar-footer"><span class="connection-dot" :class="{'connection-retry':!connected&&store.online,'connection-lost':!store.online}"></span>{{ connected?'实时同步':store.online?'轮询同步':'连接中断' }} <span class="version-label">v1.3.0</span></div>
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

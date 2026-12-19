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
watch(()=>route.name,name=>{
  const section=name==='meetings'||name==='messages'||name==='tasks'?'tasks':name==='projects'||name==='lists'||name==='calendar'?'projects':name==='reports'||name==='reviews'?'knowledge':'settings'
  preferences.expand(section)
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
        <button type="button" class="nav-section" :aria-expanded="!preferences.settings.collapsed.tasks" @click="preferences.toggle('tasks')">任务管理 <span>{{ preferences.settings.collapsed.tasks?'›':'⌄' }}</span></button>
        <div v-show="!preferences.settings.collapsed.tasks" class="nav-group">
          <RouterLink :to="{name:'meetings'}"><span aria-hidden="true">▧</span> AI 听记</RouterLink>
          <RouterLink :to="{name:'messages'}"><span aria-hidden="true">▱</span> 消息收件箱</RouterLink>
          <RouterLink :to="{ name: 'tasks' }"><span aria-hidden="true">▤</span> 任务清单 <b v-if="preferences.settings.showCounts">{{ store.data?.tasks.filter(task => !['done','closed'].includes(task.status)).length ?? 0 }}</b></RouterLink>
        </div>
        <button type="button" class="nav-section" :aria-expanded="!preferences.settings.collapsed.projects" @click="preferences.toggle('projects')">项目与排程 <span>{{ preferences.settings.collapsed.projects?'›':'⌄' }}</span></button>
        <div v-show="!preferences.settings.collapsed.projects" class="nav-group">
          <RouterLink :to="{ name: 'projects' }"><span aria-hidden="true">▣</span> 项目总览</RouterLink>
          <RouterLink :to="{ name: 'lists' }"><span aria-hidden="true">▱</span> 清单管理</RouterLink>
          <RouterLink :to="{name:'calendar'}"><span aria-hidden="true">▦</span> 日历</RouterLink>
        </div>
        <button type="button" class="nav-section" :aria-expanded="!preferences.settings.collapsed.knowledge" @click="preferences.toggle('knowledge')">知识与复盘 <span>{{ preferences.settings.collapsed.knowledge?'›':'⌄' }}</span></button>
        <div v-show="!preferences.settings.collapsed.knowledge" class="nav-group">
          <RouterLink :to="{ name: 'reports' }"><span aria-hidden="true">▧</span> 日报 / 周报</RouterLink>
          <RouterLink :to="{name:'reviews'}"><span aria-hidden="true">▤</span> 复盘记录</RouterLink>
        </div>
        <button type="button" class="nav-section" :aria-expanded="!preferences.settings.collapsed.settings" @click="preferences.toggle('settings')">工作台设置 <span>{{ preferences.settings.collapsed.settings?'›':'⌄' }}</span></button>
        <div v-show="!preferences.settings.collapsed.settings" class="nav-group">
          <RouterLink :to="{name:'operations'}"><span aria-hidden="true">◴</span> 提醒与运行</RouterLink>
          <RouterLink :to="{name:'settings'}"><span aria-hidden="true">⚙</span> 个人设置</RouterLink>
        </div>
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

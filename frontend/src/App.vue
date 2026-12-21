<script setup lang="ts">
import { computed,nextTick,onMounted,onUnmounted,ref,shallowRef,watch } from 'vue'
import { RouterLink,RouterView,useRoute,useRouter,type RouteLocationNormalizedLoaded } from 'vue-router'
import UiButton from './components/UiButton.vue'
import WorkspaceIcon from './components/WorkspaceIcon.vue'
import WorkspaceTodayRail from './components/WorkspaceTodayRail.vue'
import SettingsPage from './pages/SettingsPage.vue'
import { useWorkspace } from './stores/workspace'
import { createWorkspaceRefreshQueue,subscribeWorkspaceEvents } from './api/workspace-live'
import { usePreferences } from './stores/preferences'
import { workspaceNav } from './workspace-navigation'
import { scopeTask,taskIsOpen } from './composables/task-views'
import { shiftDay,today,validDay } from './composables/dates'

const store=useWorkspace(),preferences=usePreferences(),route=useRoute(),router=useRouter()
const localLaunch=typeof document!=='undefined'&&document.body.dataset.niumaLocalLaunch==='true'
const version=typeof document!=='undefined'?document.body.dataset.niumaVersion??'v1.3.0-rc.6':'v1.3.0-rc.6'
const key=ref(''), connected=ref(false), navigationOpen=ref(false),navRef=ref<HTMLElement>()
const searchBox=ref<HTMLDialogElement>(), searchInput=ref<HTMLInputElement>(), searchQuery=ref('')
const settingsDialog=ref<HTMLDialogElement>()
const priorRoute=shallowRef<RouteLocationNormalizedLoaded>()
const activeRoute=computed(()=>route.name==='settings'?priorRoute.value:router.currentRoute.value)
const activeName=computed(()=>String(activeRoute.value?.name??'today'))
const query=computed(()=>activeRoute.value?.query??{})
const isTasks=computed(()=>activeName.value==='tasks')
const listId=computed(()=>isTasks.value&&typeof query.value.list==='string'?query.value.list:'')
const navId=computed(()=>isTasks.value?(listId.value?'list:'+listId.value:query.value.filters==='1'?'filters':query.value.status==='done'&&!query.value.q?'done':'tasks'):activeName.value)
const navSections=Object.keys(workspaceNav) as (keyof typeof workspaceNav)[]
const sectionId=computed(()=>navId.value.startsWith('list:')||navId.value==='lists'?'tasks':navSections.find(section=>workspaceNav[section].links.some(link=>link.id===navId.value)))
const currentTitle=computed(()=>listId.value?store.data?.lists.find(list=>list.id===listId.value)?.name??'我的清单':
  query.value.scheduled==='1'&&validDay(query.value.day)?query.value.day:
  navSections.flatMap(section=>workspaceNav[section].links).find(link=>link.id===navId.value)?.label??
  ({operations:'提醒中心',lists:'清单管理'} as Record<string,string>)[navId.value]??'工作台')
const showRail=computed(()=>activeName.value==='today'&&preferences.settings.showSidebar)
const lists=computed(()=>(store.data?.lists??[]).filter(list=>list.deletedAt==null&&list.archivedAt==null))
const palette=['#ad9aff','#8fa9ff','#efb783','#71dabe','#df9fdb','#f58fa8']
const tasks=computed(()=>(store.data?.tasks??[]).filter(task=>task.deletedAt===null))
const navCounts=computed(()=>{
  const day=today(),through=shiftDay(day,6)
  const listIndex=new Map((store.data?.lists??[]).map(list=>[list.id,list]))
  const scoped=(task:typeof tasks.value[number],view:string)=>scopeTask(task,view,day,through,listIndex.get(task.listId??''))
  return {
    today:tasks.value.filter(task=>taskIsOpen(task)&&scoped(task,'today')).length,
    upcoming:tasks.value.filter(task=>taskIsOpen(task)&&scoped(task,'upcoming')).length,
    inbox:tasks.value.filter(task=>scoped(task,'inbox')).length,
    tasks:tasks.value.filter(task=>taskIsOpen(task)&&scoped(task,'all')).length,
    done:tasks.value.filter(task=>scoped(task,'done')).length,
  } as Record<string,number>
})
const hits=computed(()=>{const words=searchQuery.value.trim().normalize('NFKC').toLowerCase();if(!words)return []
  return tasks.value.filter(task=>/^#\d+$/.test(words)?'#'+task.number===words:
    [task.title,task.notes,'#'+task.number].some(value=>value.normalize('NFKC').toLowerCase().includes(words))).slice(0,12)
})
let timer: ReturnType<typeof setInterval>
let subscription:ReturnType<typeof subscribeWorkspaceEvents>=null
let queue:ReturnType<typeof createWorkspaceRefreshQueue>|null=null
function refresh() {queue?.notify()}
function disconnect() {subscription?.close();subscription=null;queue?.stop();queue=null;connected.value=false}
function subscribe() {
  disconnect()
  if(!store.authenticated)return
  queue=createWorkspaceRefreshQueue({
    canRefresh:()=>store.authenticated&&!store.editing&&!store.busy&&!document.hidden&&!document.activeElement?.matches('input, textarea, select')&&!document.activeElement?.closest('.ui-popover,.picker-panel'),
    refresh:()=>store.refresh(false,true)
  })
  subscription=subscribeWorkspaceEvents({
    onReady:()=>{connected.value=true;refresh()},
    onChanged:refresh,
    onOffline:()=>{connected.value=false;queue?.notify(3000)}
  })
}
const beforeUnload=(event:BeforeUnloadEvent)=>{if(store.editing){event.preventDefault();event.returnValue=''}}
watch(()=>store.authenticated,authenticated=>authenticated?subscribe():disconnect())
watch([()=>store.editing,()=>store.busy],()=>{if(queue?.pending&&!store.editing&&!store.busy)refresh()})
watch(()=>store.data?.legacyLayout,value=>preferences.seedLegacy(value),{immediate:true})
watch([navId,()=>store.authenticated],()=>{
 if(sectionId.value) preferences.expand(sectionId.value)
 if(listId.value||navId.value==='lists')preferences.expandLists()
},{immediate:true})
watch([()=>route.fullPath,()=>store.authenticated],async()=>{
 navigationOpen.value=false
 if(route.name!=='settings'){
   priorRoute.value=router.currentRoute.value
   settingsDialog.value?.close()
 }
 if(!store.authenticated)return
 await nextTick()
 if(route.name==='settings'&&!settingsDialog.value?.open) settingsDialog.value?.showModal()
},{immediate:true})
watch(navId,async()=>{await nextTick();const panel=navRef.value;const button=panel?.querySelector('[aria-current=page]');if(!panel||!button)return
  const nav=panel.getBoundingClientRect(),active=button.getBoundingClientRect()
  if(active.bottom>nav.bottom)panel.scrollTop+=active.bottom-nav.bottom+5
  if(active.top<nav.top)panel.scrollTop-=nav.top-active.top+5
})
function closeSettings(){
 if(store.editing||store.busy){store.tell('请先保存或取消当前设置。',true);return}
 void router.replace(priorRoute.value?.fullPath??{name:'today'})
}
function openSearch(){
 if(!store.authenticated||store.busy||store.editing)return
 searchQuery.value=''
 if(!searchBox.value?.open)searchBox.value?.showModal()
 searchInput.value?.focus()
}
function openTaskSearch(number?:number){
 searchBox.value?.close()
 void router.push({name:'tasks',query:{q:number?'#'+number:searchQuery.value.trim()}})
}
function keyboard(event:KeyboardEvent){
 if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();openSearch()}
 if(event.key==='Escape'&&navigationOpen.value)navigationOpen.value=false
}
onMounted(()=>{
 void store.refresh(true,true)
 timer=setInterval(()=>{if(!connected.value||queue?.pending)refresh()},10000)
 window.addEventListener('focus',refresh)
 window.addEventListener('beforeunload',beforeUnload)
 window.addEventListener('keydown',keyboard)
 document.addEventListener('visibilitychange',refresh)
})
onUnmounted(()=>{
 disconnect();clearInterval(timer)
 window.removeEventListener('focus',refresh);window.removeEventListener('beforeunload',beforeUnload)
 window.removeEventListener('keydown',keyboard);document.removeEventListener('visibilitychange',refresh)
})
async function connect(){if(await store.login(key.value))key.value=''}
</script>

<template>
  <main v-if="!store.authenticated" class="auth-layout">
    <section class="auth-card">
      <div class="brand-lockup"><img v-if="localLaunch" class="brand-mark" :src="'/compass-mark.svg'" alt=""><span v-else class="brand-mark">⌖</span><strong>牛马罗盘</strong>
        <RouterLink class="classic-profile" :to="{name:'settings'}" aria-label="个人设置" title="个人设置">
          <WorkspaceIcon name="settings"/>
        </RouterLink>
      </div>
      <h1>{{ store.checking ? '正在连接工作台' : '连接本机工作台' }}</h1>
      <p v-if="!store.checking&&localLaunch" class="muted">请通过桌面「启动牛马罗盘」重新打开工作台。</p>
      <form v-if="!store.checking&&!localLaunch" class="auth-form" @submit.prevent="connect">
        <label class="ui-field"><span>预览口令</span><input v-model="key" type="password" autocomplete="current-password" required autofocus></label>
        <UiButton type="submit" variant="primary" :disabled="store.busy">{{ store.busy ? '连接中…' : '连接' }}</UiButton>
      </form>
      <p v-if="store.notice" role="status" class="auth-notice">{{ store.notice }}</p>
      <span class="version-label">{{ version }}{{ localLaunch?'':' · 独立测试' }}</span>
    </section>
  </main>
  <div v-else class="classic-shell" :class="{'nav-open':navigationOpen}">
    <button v-if="navigationOpen" type="button" class="classic-scrim" aria-label="关闭导航" @click="navigationOpen=false"/>
    <aside class="classic-side" aria-label="工作台导航">
      <div class="classic-brand"><img v-if="localLaunch" class="brand-mark" :src="'/compass-mark.svg'" alt=""><span v-else class="brand-mark"><WorkspaceIcon name="panels"/></span><strong>牛马罗盘</strong>
        <RouterLink class="classic-profile" :to="{name:'settings'}" aria-label="个人设置" title="个人设置">
          <WorkspaceIcon name="settings"/>
        </RouterLink>
      </div>
      <button class="classic-search" type="button" :disabled="store.editing||store.busy" @click="openSearch"><WorkspaceIcon name="search"/>搜索任务<kbd>⌘ K</kbd></button>
      <nav id="sidebar-navigation" ref="navRef" class="classic-nav" aria-label="功能模块，可上下滚动" tabindex="0">
        <details v-for="section in navSections" :key="section" class="classic-module" :open="!preferences.settings.collapsed[section]" :data-current="sectionId===section?'':undefined">
          <summary @click.prevent="preferences.toggle(section)"><span>{{ workspaceNav[section].label }}</span><WorkspaceIcon name="right"/></summary>
          <RouterLink v-for="link in workspaceNav[section].links" :key="link.id" :to="link.to" custom v-slot="{href,navigate}"><a class="classic-nav-link" :href="href" :aria-current="navId===link.id?'page':undefined" @click="navigate"><WorkspaceIcon :name="link.icon"/><span>{{ link.label }}</span><small v-if="preferences.settings.showCounts&&link.id in navCounts">{{ navCounts[link.id] }}</small></a></RouterLink>
          <div v-if="section==='tasks'" class="classic-list-section">
            <details class="classic-module" :open="!preferences.settings.listsCollapsed" :data-current="listId||navId==='lists'?'':undefined">
              <summary @click.prevent="preferences.toggleLists()"><span>我的清单</span><WorkspaceIcon name="right"/></summary>
              <RouterLink :to="{name:'lists'}" custom v-slot="{href,navigate}"><a class="classic-nav-link" :href="href" :aria-current="navId==='lists'?'page':undefined" @click="navigate"><WorkspaceIcon name="layers"/><span>清单管理</span></a></RouterLink>
              <RouterLink v-for="(list,index) in lists" :key="list.id" :to="{name:'tasks',query:{list:list.id}}" custom v-slot="{href,navigate}"><a class="classic-nav-link" :href="href" :aria-current="listId===list.id?'page':undefined" @click="navigate"><i class="classic-dot" aria-hidden="true" :style="{color:list.color||palette[index%palette.length]}"/><span>{{ list.name }}</span><small v-if="preferences.settings.showCounts">{{ tasks.filter(task=>task.listId===list.id&&taskIsOpen(task)).length }}</small></a></RouterLink>
            </details>
            <RouterLink class="classic-icon classic-list-new" :to="{name:'lists',query:{create:'1'}}" aria-label="新建清单" title="新建清单"><WorkspaceIcon name="plus"/></RouterLink>
          </div>
        </details>
      </nav>
      <div class="classic-side-foot">
        <div class="classic-connection" role="status" :title="connected ? '实时同步' : store.online ? '轮询同步' : '连接中断'">
          <span class="connection-dot" :class="{offline:!store.online&&!connected}"/>
          <span>{{ connected || store.online ? '本机已连接' : '连接中断' }}</span>
          <span class="version-label" title="当前版本">{{ version }}</span>
        </div>
      </div>
    </aside>
    <main class="classic-main" :data-page="activeName">
      <header class="classic-topbar">
        <div class="classic-crumb"><button class="classic-icon classic-mobile-toggle" aria-label="切换导航" aria-controls="sidebar-navigation" :aria-expanded="navigationOpen" type="button" @click="navigationOpen=!navigationOpen"><WorkspaceIcon name="menu"/></button><span class="classic-crumb-icon"><WorkspaceIcon name="panels"/></span><span class="classic-crumb-root">工作台</span><span class="classic-crumb-divider">/</span><strong>{{ currentTitle }}</strong></div>
        <div class="classic-top-actions"><RouterLink class="classic-icon" :to="{name:'operations'}" aria-label="提醒中心" title="提醒与运行"><WorkspaceIcon name="bell"/></RouterLink></div>
      </header>
      <p class="classic-notice workspace-notice" :class="{'is-error':store.error}" role="status" aria-live="polite">{{ store.notice }}</p>
      <div class="classic-canvas" :class="{'has-right-rail':showRail}">
        <div><RouterView v-if="activeRoute" :route="activeRoute" :key="activeName"/></div>
        <WorkspaceTodayRail v-if="showRail"/>
      </div>
    </main>
    <dialog ref="searchBox" class="classic-dialog" aria-labelledby="classic-search-title">
      <div class="section-heading"><h2 id="classic-search-title">搜索任务</h2><button class="classic-icon" type="button" aria-label="关闭" @click="searchBox?.close()"><WorkspaceIcon name="close"/></button></div>
      <form @submit.prevent="openTaskSearch()"><input ref="searchInput" v-model="searchQuery" type="search" aria-label="搜索任务" placeholder="任务名称、编号、描述" maxlength="240"></form>
      <div class="classic-search-results"><a v-for="task in hits" :key="task.id" :href="router.resolve({name:'tasks',query:{q:'#'+task.number}}).href" @click.prevent="openTaskSearch(task.number)">#{{ task.number }} {{ task.title }}</a><p v-if="searchQuery.trim()&&!hits.length" class="muted">没有匹配的任务</p></div>
    </dialog>
    <dialog ref="settingsDialog" class="classic-dialog is-settings" aria-label="个人设置" @cancel.prevent="closeSettings">
      <SettingsPage v-if="route.name==='settings'" @close="closeSettings"/>
    </dialog>
  </div>
</template>

import { createRouter, createWebHashHistory } from 'vue-router'
import TasksPage from './pages/TasksPage.vue'
import CatalogPage from './pages/CatalogPage.vue'
import ReportsPage from './pages/ReportsPage.vue'
import MeetingsPage from './pages/MeetingsPage.vue'
import MessagesPage from './pages/MessagesPage.vue'
import CalendarPage from './pages/CalendarPage.vue'
import OperationsPage from './pages/OperationsPage.vue'
import ReviewsPage from './pages/ReviewsPage.vue'
import SettingsPage from './pages/SettingsPage.vue'
import { useWorkspace } from './stores/workspace'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/tasks' },
    { path: '/meetings', name: 'meetings', component: MeetingsPage },
    { path: '/messages', name: 'messages', component: MessagesPage },
    { path: '/calendar', name: 'calendar', component: CalendarPage },
    { path: '/operations', name: 'operations', component: OperationsPage },
    { path: '/reviews', name: 'reviews', component: ReviewsPage },
    { path: '/settings', name: 'settings', component: SettingsPage },
    { path: '/tasks', name: 'tasks', component: TasksPage },
    { path: '/projects', name: 'projects', component: CatalogPage, props: { kind: 'projects' } },
    { path: '/lists', name: 'lists', component: CatalogPage, props: { kind: 'lists' } },
    { path: '/reports', name: 'reports', component: ReportsPage },
    { path: '/:pathMatch(.*)*', redirect: '/tasks' },
  ],
})

router.beforeEach((to, from) => {
  const store = useWorkspace()
  if (from.name && to.fullPath !== from.fullPath && (store.editing || store.busy)) {
    store.tell('请先保存或取消当前编辑，再切换页面。', true)
    return false
  }
})

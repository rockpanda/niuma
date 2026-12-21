import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import {connectDesktopLaunch} from './api/desktop-session'
import './style.css'
import './classic-shell.css'

async function start(){
  await connectDesktopLaunch(window.location,window.history,document.body.dataset.niumaLocalLaunch==='true')
  const {router}=await import('./router')
  createApp(App).use(createPinia()).use(router).mount('#app')
}
void start()

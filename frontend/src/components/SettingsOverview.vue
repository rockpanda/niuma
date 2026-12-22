<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {channelApi,wechatStates,type ChannelConnections} from '../api/channel-commands'
import {modelSettingsApi,type ModelSettings} from '../api/model-commands'
import {notificationPlanApi,type NotificationPlanSettings} from '../api/notification-commands'
import WorkspaceIcon from './WorkspaceIcon.vue'

defineProps<{name:string}>()
defineEmits<{select:[key:'connections'|'ai'|'notify'|'reports'|'workspace'|'backup']}>()
const channels=ref<ChannelConnections>()
const models=ref<ModelSettings>()
const plan=ref<NotificationPlanSettings>()
const loading=ref(true)
async function refresh(){
  loading.value=true
  const [c,m,p]=await Promise.allSettled([channelApi.read(),modelSettingsApi.read(),notificationPlanApi.read()])
  channels.value=c.status==='fulfilled'?c.value:undefined
  models.value=m.status==='fulfilled'?m.value:undefined
  plan.value=p.status==='fulfilled'?p.value:undefined
  loading.value=false
}
onMounted(refresh)
const services=computed(()=>{
  const c=channels.value,m=models.value,p=plan.value,a=p?.reportAuthorization
  const unavailable=loading.value?'读取中…':'读取失败'
  return [
    {key:'connections',title:'个人微信',icon:'chat',tone:'var(--green)',value:c?.wechat?wechatStates[c.wechat.state]??'待核对':!c||c.unavailable?.includes('wechat')?unavailable:'未启用'},
    {key:'ai',title:'AI 模型',icon:'bolt',tone:'var(--accent)',value:!m||m.readError?unavailable:m.configured?'已配置':'未配置'},
    {key:'reports',title:'自动报告',icon:'report',tone:'var(--aqua)',value:!p?unavailable:!p.reports.daily&&!p.reports.weekly?'计划已关闭':p.reportDeliveryMode!=='local'?'仅保存计划':a?.enabled?a.connected?'已授权 · 连接就绪':'已授权 · 等待连接':'未授权发送'}
  ] as const
})
const rows=computed(()=>{
  if(!plan.value)return []
  const {settings:s,reports:r}=plan.value
  const hours=[...new Set([s.first,s.second])].join('、')
  return [
    {key:'notify',title:'任务截止提醒',icon:'bell',on:s.enabled&&s.deadline,time:'提前 '+hours+' 小时'},
    {key:'notify',title:'每日任务简报',icon:'sun',on:s.enabled&&s.brief,time:plan.value.briefSuppressed?'同一时段由日报替代':'每天 '+s.clock},
    {key:'reports',title:'自动日报',icon:'report',on:r.daily,time:'每天 '+r.dailyClock},
    {key:'reports',title:'自动周报',icon:'calendar',on:r.weekly,time:'周'+'日一二三四五六'[r.weeklyDay]+' '+r.weeklyClock}
  ] as const
})
</script>
<template>
  <div class="overview">
    <header class="cover">
      <svg viewBox="0 0 460 130" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="sky167"><stop stop-color="#302945"/><stop offset="1" stop-color="#4864a0"/></linearGradient>
          <linearGradient id="ridge167" x2=".9" y2="1"><stop stop-color="#ada4ec"/><stop offset="1" stop-color="#565492"/></linearGradient>
        </defs>
        <path fill="url(#sky167)" d="M0 0h460v130H0z"/>
        <circle cx="328" cy="56" r="35" fill="#f9cbaf" opacity=".13"/>
        <circle cx="328" cy="56" r="26" fill="#ffdbb7"/>
        <path fill="url(#ridge167)" d="M0 116 92 88 145 93 226 46 252 63 271 57 339 90 413 34 460 60V130H0Z"/>
        <path fill="#e1d6ff" opacity=".8" d="m195 64 31-18 26 17-22-8-6 8-3-8zM381 58l32-24 25 14-22-5-4 8-6-6Z"/>
        <path fill="#404377" d="M0 109 160 72 260 104 315 77 369 91 460 52v78H0Z"/>
        <path fill="#252942" d="M0 88 129 117 236 92 343 118 460 74v56H0Z"/>
        <path d="M65 98Q180 -7 190 47T282 33" fill="none" stroke="#ece1ff" stroke-dasharray="4 5" opacity=".7"/>
        <path fill="#faf3ff" d="m269 30 27-6-14 22-2-11z"/><path fill="#b4afff" d="m280 35 16-11-18 9-2 9z"/>
        <g fill="#fff" opacity=".78"><circle v-for="i in 22" :key="i" :cx="i*193%460" :cy="i*73%54" :r="i%3===0?1.2:.6"/></g>
      </svg>
      <div><h2>设置概览</h2><button @click="$emit('select','workspace')">{{ name }} <WorkspaceIcon name="right"/></button></div>
    </header>
    <div class="services">
      <button v-for="item in services" :key="item.key" :style="{'--tone':item.tone}" @click="$emit('select',item.key)">
        <WorkspaceIcon :name="item.icon"/><span>{{item.title}}</span><strong>{{item.value}}</strong><WorkspaceIcon name="right"/>
      </button>
    </div>
    <div class="title"><h3>提醒与报告计划</h3><small>北京时间</small>
      <button :disabled="loading" @click="refresh"><WorkspaceIcon name="review"/>刷新状态</button>
    </div>
    <div v-if="rows.length" class="schedules">
      <button v-for="row in rows" :key="row.title" @click="$emit('select',row.key)">
        <WorkspaceIcon :name="row.icon"/>{{row.title}}
        <span :class="{on:row.on}">{{row.on?row.time:'已关闭'}}</span><WorkspaceIcon name="right"/>
      </button>
    </div>
    <p v-else role="status">{{loading?'正在读取计划…':'无法读取计划，请刷新重试。'}}</p>
    <button class="backup" @click="$emit('select','backup')"><WorkspaceIcon name="archive"/>导出或恢复工作区备份<WorkspaceIcon name="right"/></button>
  </div>
</template>
<style scoped>
.overview{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
button{background:none;border:0;padding:0;display:flex;align-items:center;gap:10px;color:var(--text);text-align:left;cursor:pointer;font-size:13px}
button:hover{color:var(--accent)}
button svg{width:16px;height:16px;flex:none}
.cover{border-radius:13px;background:#302945;position:relative;isolation:isolate;overflow:hidden}
.cover>svg{position:absolute;right:0;height:100%;width:min(100%,460px);z-index:-2;mask-image:linear-gradient(90deg,transparent,#000 30%)}
.cover:before{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#302945 10%,transparent 74%);z-index:-1}
.cover div{padding:22px 24px;width:65%}
.cover div h2{font-size:23px;margin:0 0 8px;color:#fff}
.cover button{color:#ded6fe;overflow-wrap:anywhere;gap:4px}
.services{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.services button,.schedules{border-radius:11px;background:var(--surface);border:1px solid var(--line)}
.services button{display:grid;grid-template-columns:auto 1fr auto;gap:5px 10px;padding:16px 12px;background:linear-gradient(125deg,color-mix(in srgb,var(--tone) 9%,var(--surface)),var(--surface))}
.services svg:first-child{grid-row:1/3;color:var(--tone);background:color-mix(in srgb,var(--tone) 12%,transparent);padding:8px;width:36px;height:36px;border-radius:11px}
.services svg:last-child{grid-column:3;grid-row:1/3;color:var(--muted)}
.services strong{grid-column:2;font-size:14px}
.services span,.title small,.schedules span,.title button,.backup{font-size:12px;color:var(--muted)}
.title{display:flex;align-items:center;gap:10px;margin-top:6px;flex-wrap:wrap}
.title button,.schedules span{margin-left:auto}
.schedules button{width:100%;padding:13px 16px}
.schedules button+button{border-top:1px solid var(--line)}
.schedules svg:first-child{color:var(--amber)}
.schedules button:nth-child(n+3) svg:first-child{color:var(--aqua)}
.schedules span.on{color:var(--text);font-variant-numeric:tabular-nums}
.schedules svg:last-child{color:var(--muted)}
.services button:hover{border-color:var(--tone)}
.schedules button:hover{background:color-mix(in srgb,var(--accent) 7%,transparent)}
@container settings (max-width:625px){
  .services{grid-template-columns:1fr;gap:6px}
  .services button{display:flex;padding:9px}
  .services strong{margin-left:auto;font-size:12px}
  .services svg:first-child{width:28px;height:28px;padding:5px}
  .cover div{padding:16px}
  .cover>svg{width:100%;right:-42px}
  .schedules button{padding:12px 8px;gap:6px;flex-wrap:wrap}
}
</style>

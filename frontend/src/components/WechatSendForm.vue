<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import {computed,onUnmounted,ref} from 'vue'
import {channelApi,wechatReceipts,type WechatReceipt} from '../api/channel-commands'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
const props=defineProps<{initialText?:string;reportLabel?:string}>()
const markTest=ref(!!props.reportLabel)
const emit=defineEmits<{close:[]}>()
const store=useWorkspace()
const text=ref(props.initialText??''),feedback=ref(''),uncertain=ref(false),failed=ref(false)
const contentText=computed(()=>(props.reportLabel&&markTest.value?'【牛马罗盘｜'+props.reportLabel+'发送测试】\n':'')+text.value.trim())
const tooLong=computed(()=>contentText.value.length>2000)
const disabled=computed(()=>store.busy||uncertain.value)
let alive=true
onUnmounted(()=>{alive=false})
async function send(test=false){
  if(disabled.value||(!test&&(!text.value.trim()||tooLong.value)))return
  if(!await confirmAction(test?'向当前绑定的本人微信发送固定测试消息？':'确认将当前消息仅发送给已绑定的本人微信？'))return
  const id=crypto.randomUUID(),content=test?undefined:contentText.value
  let result:WechatReceipt|undefined
  feedback.value='正在发送…';failed.value=false
  const ok=await store.write(async()=>{result=await channelApi.send(id,content,true)},'已提交微信发送请求。')
  if(!alive)return
  store.editing=true
  if(!ok||!result){
    feedback.value=(store.notice||'未能确认发送状态。')+' 请先核对微信，不要重复发送。';uncertain.value=true;failed.value=true;return
  }
  feedback.value=wechatReceipts[result.status]??wechatReceipts.unknown
  failed.value=result.status!=='accepted'
  uncertain.value=!['accepted','rejected'].includes(result.status)
  if(result.status==='accepted'&&!test)text.value=''
}
</script>
<template>
  <form class="wechat-compose" @submit.prevent="send()">
    <div class="section-heading"><h2>发到微信</h2><UiButton :disabled="store.busy" @click="emit('close')">关闭</UiButton></div>
    <p class="muted">仅发给当前绑定的本人微信。</p>
    <label class="ui-field"><span>消息内容</span><textarea v-model="text" :disabled="disabled" rows="6" maxlength="2000" placeholder="输入消息内容"/></label>
    <label v-if="reportLabel" class="muted"><input v-model="markTest" type="checkbox" :disabled="disabled"> 标记为报告发送测试（不会改变已保存的草稿）</label>
    <p v-if="tooLong" role="alert">微信单条消息最多 2000 字（含测试标记）。请缩短待发送内容，不会修改报告草稿。</p>
    <p v-if="feedback" :role="failed?'alert':'status'">{{ feedback }}</p>
    <div class="form-footer"><UiButton v-if="!reportLabel" :disabled="disabled" @click="send(true)">发送测试</UiButton><UiButton variant="primary" type="submit" :disabled="disabled||!text.trim()||tooLong">{{ reportLabel&&markTest?'发送报告测试':'发送到微信' }}</UiButton></div>
  </form>
</template>
<style scoped>.wechat-compose{display:grid;gap:12px;min-width:0}</style>

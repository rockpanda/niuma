<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { MeetingDetail } from '../api/types'
import { renderMeetingImage } from '../composables/meeting-image.js'
import UiButton from './UiButton.vue'
const props=defineProps<{meeting:MeetingDetail}>()
const emit=defineEmits<{close:[]}>()
const dialog=ref<HTMLDialogElement>(),host=ref<HTMLDivElement>()
const error=ref(''),size=ref('')
let canvas:HTMLCanvasElement|null=null
onMounted(()=>{
  dialog.value?.showModal()
  try{
    canvas=renderMeetingImage(props.meeting)
    if(!canvas)throw Error('当前浏览器无法生成图片')
    canvas.setAttribute('role','img')
    canvas.setAttribute('aria-label',props.meeting.title+'纪要图片')
    host.value?.append(canvas)
    size.value=canvas.width+' × '+canvas.height
  }catch(cause){error.value=cause instanceof Error?cause.message:'图片生成失败'}
})
function download(){
  if(!canvas)return
  canvas.toBlob(blob=>{
    if(!blob){error.value='图片生成失败，请重试';return}
    const url=URL.createObjectURL(blob),link=document.createElement('a')
    link.href=url;link.download=props.meeting.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,90)+'.png'
    document.body.append(link);link.click();link.remove()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  },'image/png')
}
</script>
<template>
  <dialog ref="dialog" class="meeting-download-dialog" @cancel.prevent="emit('close')" @close="emit('close')">
    <div class="section-heading"><h2>纪要下载</h2><UiButton @click="emit('close')">关闭</UiButton></div>
    <p v-if="error" role="alert" class="workspace-notice is-error">{{ error }}</p>
    <div ref="host" class="meeting-download-preview"></div>
    <div class="form-footer"><span class="muted" v-if="size">PNG · {{ size }}</span><UiButton variant="primary" :disabled="!size" @click="download">下载 PNG</UiButton></div>
  </dialog>
</template>

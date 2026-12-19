import { h, defineComponent } from 'vue'
import { button, field, glyph } from './shared'

export type IntakeModalModel =
  | {kind:'source';url:string}
  | {kind:'proofread';title:string;summary:string}
  | {kind:'delete-hearing';title:string}
  | {kind:'download';width:number;height:number}
  | {kind:'wechat-composer';prefill:string;report:boolean}
const footer=(children:ReturnType<typeof h>[],className='modal-foot')=>h('div',{class:className},children)
const textarea=(label:string,attrs:Record<string,unknown>)=>h('label',{class:'field full'},[h('span',label),h('textarea',attrs)])
export const IntakeModal=defineComponent((props:{model:IntakeModalModel})=>()=>{
  const m=props.model
  if(m.kind==='source') return h('form',{id:'hearing-source-form'},[
    field('上游听记的原文地址',{name:'source',type:'url',required:true,maxlength:2048,value:m.url},true),
    footer([button('保存原文链接',{class:'primary',type:'submit'})])])
  if(m.kind==='proofread') return h('form',{id:'hearing-edit-form'},[h('div',{class:'fields'},[
    field('会议标题',{name:'title',required:true,maxlength:120,value:m.title},true),
    textarea('会议纪要',{name:'summary',class:'hearing-edit-summary',required:true,maxlength:12000,value:m.summary})]),
    footer([button('保存纪要',{class:'primary',type:'submit'})])])
  if(m.kind==='delete-hearing') return [h('div',{class:'hearing-delete-copy'},[
    h('strong',m.title),h('p','此纪要将从听记移除，并停止后续同步。已经创建的任务会继续保留在任务清单。')]),
    footer([button('取消',{class:'secondary',id:'hearing-delete-cancel',autofocus:true}),
      button('删除纪要',{class:'secondary danger',id:'hearing-delete-confirm'})],'modal-foot hearing-delete-foot')]
  if(m.kind==='download') return [
    h('div',{class:'hearing-image-preview',id:'hearing-image-preview',tabindex:0,'aria-label':'图片预览'}),
    footer([h('span','PNG · '+m.width+' × '+m.height),button('下载 PNG',{class:'primary hearing-download',id:'hearing-image-download'},'download')],'modal-foot hearing-download-foot')]
  return h('form',{class:'collab-form',id:'im-weixin-send'},[
    h('p',{class:'settings-note'},'只发送给当前绑定的本人微信，不发群、不发给联系人。'),
    textarea('消息内容',{name:'text',rows:m.report?12:4,readonly:m.report,maxlength:2000,disabled:true,value:m.prefill}),
    h('p',{role:'status',id:'im-send-status',class:'settings-note'},'正在检查微信连接…'),
    footer([m.report?h('label',{class:'toggle-field'},[h('input',{type:'checkbox',name:'markTest',disabled:true}),'标记为测试']):button('发送测试',{class:'secondary',id:'im-send-test',disabled:true}),
      h('button',{class:'primary',type:'submit',disabled:true},[glyph('chat'),'发送到微信'])])])
},{props:['model']})

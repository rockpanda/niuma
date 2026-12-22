import EmptyState from "../../components/EmptyState.vue"
import {h,defineComponent} from 'vue'
import {button,field,glyph,heading,optionNodes} from './shared'

type Action={label:string;icon?:string;id?:string;kind?:string;group?:string;style?:string}
interface Empty {icon:string;title:string;detail:string;action?:Action}
interface Row {id:string;title:string;source:string;wechat:boolean;meta:string;day:string;stamp:string;match?:{label:string;text:string}}
interface Detail {id:string;source:string;wechat:boolean;stamp:string;text:string;taskFirst:boolean;mode:'review'|'archive'|'task'
  reason?:string; draft?:{title:string;date:string;time:string;remindAt:string}; title?:string;context?:string;due?:string
  caption?:string;statusIcon?:string;statusTone?:string; actions:Action[];related?:{id:string;title:string;number:number;status:string;open:boolean}[]}
export interface ImInboxModel {
  intro?:string; loading:boolean;notice?:Empty;outbound?:boolean
  tabs:{id:string;label:string;count:number;icon:string}[]; group:string; selected:string
  rows:Row[];showDetail:boolean; detail?:Detail;page:number;pages:number
  search?:{query:string;month:string;source:string;months:[string,string][];sources:[string,string][];status:string}
}
const mark=(wx:boolean)=>h('span',{class:'im-mark '+(wx?'im-wechat':'im-ding'),'aria-hidden':'true'},[glyph(wx?'chat':'bolt')])
function action(a:Action,row?:Detail) {
  return button(a.label,{class:a.style||'secondary',id:a.id,'data-im-group':a.group,'data-im-task-action':a.kind,'data-im-row':a.kind?row?.id:undefined},a.icon,a.kind==='locate'&&row?.mode==='archive')
}
function empty(m:Empty) {
  return h('section',{class:'im-first'},[h(EmptyState,{title:m.title,detail:m.detail}),m.action?h('div',{class:'im-empty-action'},[action(m.action)]):null])
}
function search(m:NonNullable<ImInboxModel['search']>) {
  return [h('form',{class:'im-search',id:'im-search-form',role:'search','aria-label':'搜索消息'},[
    h('div',{class:'im-search-box'},[h('label',[h('input',{type:'search',name:'query','aria-label':'搜索消息内容',placeholder:'搜索消息原文或任务标题',maxlength:120,value:m.query})]),
      button('',{class:'icon-btn im-search-submit',type:'submit','aria-label':'搜索消息',title:'搜索消息'},'search')]),
    h('select',{name:'month','aria-label':'消息月份','data-control-icon':'calendar',value:m.month},optionNodes(m.months)),
    h('select',{name:'source','aria-label':'消息来源',value:m.source},optionNodes(m.sources))]),
    m.status?h('div',{class:'hearing-search-status im-search-status'},[h('span',{role:'status'},m.status),button('清除搜索',{class:'hearing-search-clear','data-im-clear':''})]):null]
}
function detail(m:Detail) {
  const caption=m.caption?h('span',{class:['im-task-status',m.statusTone]},[glyph(m.statusIcon),m.caption]):null
  const actions=m.actions.map(a=>action(a,m))
  const d=m.draft
  const aside=m.mode==='review'&&d?[
    m.reason?h('p',{class:'settings-note im-ai-outcome'},[glyph('spark'),m.reason]):null,
    h('form',{id:'im-convert-form','data-message':m.id},[
      h('div',{class:'fields'},[field('任务名称',{name:'title',maxlength:120,required:true,value:d.title},true),
        field('截止日期',{name:'date',type:'date',value:d.date}),field('截止时间',{name:'time',type:'time',value:d.time}),
        field('提醒时间',{name:'remindAt',type:'datetime-local',value:d.remindAt},true)]),
      h('div',{class:'im-actions'},[...actions,button('转成任务',{type:'submit',class:'primary'},'checkcircle')])])
  ]:m.mode==='archive'?[h('div',{class:'im-result im-archived-result'},[caption,h('footer',{class:'im-actions im-archive-actions'},actions)])]:
    [h('div',{class:'im-result'},[h('h2',m.title),h('p',{class:'im-task-context'},m.context),
      m.due?h('p',{class:'im-task-due'},[glyph('calendar'),h('span',m.due)]):null,
      h('div',{class:'im-actions im-task-footer'},[caption,h('div',{class:'im-task-buttons'},actions)])])]
  if(m.related?.length) aside.push(h('section',{class:'im-result','aria-label':'该消息关联的任务'},[
    h('h3','关联任务 '+m.related.length),h('ul',{class:'hearing-record-tasks'},m.related.map(t=>h('li',{class:'hearing-task-row',key:t.id},[
      h('span',{class:'hearing-task-status'},t.status),h('span',{class:'hearing-task-label'},'#'+t.number+' '+t.title),
      t.open?button('查看任务',{class:'hearing-task-action','data-im-linked-task':t.id},'right',true):null
    ])))
  ]))
  const original=h('blockquote',{class:'im-original'},m.text)
  return h('section',{class:'im-detail','aria-label':'消息详情'},[
    button('消息列表',{class:'im-back secondary',id:'im-back'},'left'),
    h('div',{class:'im-meta'},[mark(m.wechat),m.source,h('time',m.stamp)]),
    ...(m.taskFirst?[...aside,h('details',{class:'im-task-source','data-source-message':m.id},[h('summary',[glyph('note'),'消息原文',glyph('down')]),original])]:
      [h('h2',{class:'im-original-title'},'消息原文'),original,...aside])
  ])
}
export const ImInbox=defineComponent((props:{model:ImInboxModel})=>()=>{
  const m=props.model
  let previous=''
  const rows=m.rows.flatMap(r=>{
    const day=r.day!==previous?h('h3',{class:'im-day'},r.day):null;previous=r.day
    return [day,h('button',{type:'button',key:r.id,class:'im-row','data-im-select':r.id,'aria-pressed':String(m.selected===r.id)},[
      mark(r.wechat),h('span',{class:'im-copy'},[h('strong',r.title),h('span',{class:'im-snippet'},r.meta),
        r.match?h('span',{class:'hearing-search-match im-match'},[h('b',r.match.label),' '+r.match.text]):null]),h('time',r.stamp)])]
  })
  return [heading('消息收件箱',m.intro,m.outbound?action({label:'发到微信',id:'im-weixin-compose',icon:'chat',style:'primary tool-button'}):null,{icon:'chat',tone:'neutral'}),
    m.loading?h('p',{class:'tool-empty',role:'status'},'正在读取消息…'):m.tabs.length?
      h('div',{class:'im-workbench'},[
        h('div',{class:'im-toolbar'},[h('div',{class:'im-tabs',role:'group','aria-label':'消息分类'},m.tabs.map(t=>h('button',{
          type:'button',key:t.id,'data-im-group':t.id,'aria-pressed':String(t.id===m.group)},[
            h('span',{class:'im-tab-icon'},[glyph(t.icon)]),h('span',{class:'im-tab-label'},t.label),
            h('small',{'data-empty':t.count===0?'true':undefined,'data-attention':t.id==='inbox'&&t.count>0?'true':undefined},String(t.count))]))),
          button('',{class:'icon-btn',id:'im-refresh','aria-label':'刷新消息',title:'刷新消息'},'restore')]),
        ...(m.search?search(m.search):[]),
        m.detail?h('div',{class:['im-columns',m.showDetail&&'im-show-detail']},[
          h('section',{class:'im-list','aria-label':'消息列表'},[h('div',{class:'im-rows'},rows),
            m.pages>1?h('div',{class:'im-pagination'},[
              button('',{class:'secondary',id:'im-prev','aria-label':'上一页',disabled:m.page===1},'left'),
              h('span','第 '+m.page+' / '+m.pages+' 页'),button('',{class:'secondary',id:'im-next','aria-label':'下一页',disabled:m.page===m.pages},'right')]):null]),
          detail(m.detail)]):m.notice?empty(m.notice):null]):
      m.notice?empty(m.notice):null]
},{props:['model']})

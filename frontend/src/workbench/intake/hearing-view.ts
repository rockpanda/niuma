import EmptyState from "../../components/EmptyState.vue"
import {h, defineComponent, type VNodeChild} from 'vue'
import {button,field,glyph,heading,optionNodes} from './shared'

export interface ArchiveRow {id:string; title:string; stamp:string; datetime:string; match?:{label:string;text:string}}
export interface HearingResults {groups:{month:string;rows:ArchiveRow[]}[]; detailNotice:string; searchStatus:string; more:string;loading:boolean; selected:string}
interface Chapter{id:string;title:string;ranges?:string[];lines:string[]}
interface Evidence {id:string;title:string;text:string}
export interface HearingAnswer {title:string;question?:string;items?:Evidence[];empty?:string; modelText?:string;groups?:{title:string;items:Evidence[]}[]}
export interface HearingModel {
  title:string; intro:string; needsOwner:boolean; countText:string; notice:string; narrow:boolean
  search:string;month:string;months:[string,string][];results:HearingResults
  detail?:{title:string; stamp:string; datetime:string; url:string; sourceEdit:string; canEdit:boolean
    intro:Chapter;lead?:Chapter; body:Chapter[]; tasks:{id:string;title:string; status:string;tone:string;meta:string; local?:string;create?:string}[]
    answer?:HearingAnswer; draft:string;model?:string;localOnly?:boolean;presets:{mode:string;label:string;question:string;active:boolean}[]}
}
const inline=(raw:string)=>raw.split(/(\*\*[^*\n]+\*\*)/g).map(text=>/^\*\*/.test(text)?h('strong',text.slice(2,-2)):text)
function paragraph(text:string) {
  const lead=text.match(/^([^*：:]{1,18}：)(\S.*)$/)
  return lead?[h('strong',lead[1]),...inline(lead[2])]:inline(text)
}
function blocks(lines:string[]) {
  const result:(string|string[])[]=[]
  for(const line of lines) {
    const m=line.match(/^(?:[•●]\s*|[-*+]\s+)(.+)$/)
    if(!m) result.push(line)
    else {
      const last=result.at(-1)
      if(Array.isArray(last)) last.push(m[1]);else result.push([m[1]])
    }
  }
  return result.map(block=>Array.isArray(block)?h('ul',block.map(item=>h('li',paragraph(item)))):h('p',{class:/^(?:回听位置|回听参考)[:：]/.test(block)?'hearing-listening-note':''},paragraph(block)))
}
function range(chapter:Chapter) {
  return chapter.ranges?.length?h('small',{class:'hearing-chapter-time'},[glyph('clock'),h('span','回听'),h('span',{class:'hearing-time-ranges'},chapter.ranges.map(value=>h('span',value)))]):null
}
function evidence(items:Evidence[]) {
  return h('ul',items.map(item=>h('li',[h('p',paragraph(item.text)),h('button',{type:'button',class:'hearing-answer-source','data-hearing-chapter':item.id,'aria-controls':item.id},[glyph('right'),h('span',inline(item.title))])])))
}
export function hearingAnswerNodes(answer?:HearingAnswer):VNodeChild[] {
  if(!answer) return []
  return [h('h4',answer.title),answer.question?h('p',{class:'hearing-answer-question'},answer.question):null,
    answer.groups?h('div',{class:'hearing-insight-grid'},answer.groups.map(group=>h('section',[h('h5',group.title),group.items.length?evidence(group.items):h('p',{class:'tool-empty'},'纪要暂无相关依据。')]))):
    answer.modelText?h('p',{class:'hearing-model-result'},answer.modelText):answer.items?.length?evidence(answer.items):h('p',{class:'tool-empty'},answer.empty)]
}
export function hearingResultsNodes(m:HearingResults):VNodeChild[] {
  return [m.searchStatus?h('div',{class:'hearing-search-status'},[h('span',{role:'status'},m.searchStatus),button('清除搜索',{class:'hearing-search-clear',id:'hearing-search-clear'})]):null,
    h('div',{class:'hearing-records'},m.groups.map(g=>h('section',{class:'hearing-month','aria-label':g.month,key:g.month},[
      h('h4',g.month),...g.rows.map(r=>h('button',{type:'button',class:'hearing-record',title:r.title,key:r.id,'data-hearing-record':r.id,'aria-pressed':String(m.selected===r.id)},[
        h('strong',r.title),h('time',{class:'hearing-record-meta',datetime:r.datetime},r.stamp),
        r.match?h('span',{class:'hearing-search-match'},[h('b',r.match.label),' '+r.match.text]):null]))]))),
    m.more?button(m.more,{class:'secondary',id:'hearing-more',disabled:m.loading}):null]
}
function hearingDetail(m:NonNullable<HearingModel['detail']>) {
  const tasks=h('section',{class:'hearing-detail-section hearing-actions-section',id:'hearing-tasks',tabindex:-1},[
    h('header',{class:'hearing-task-section-head'},[h('h3',['会议待办 ',h('small',String(m.tasks.length))]),h('button',{type:'button',class:'secondary hearing-create-manual',id:'hearing-manual-task'},[glyph('plus'),h('span','手动创建任务')])]),
    m.tasks.length?h('ul',{class:'hearing-record-tasks'},m.tasks.map(t=>h('li',{class:'hearing-task-row',key:t.id},[
      h('span',{class:'hearing-task-status','data-tone':t.tone},t.status),h('div',{class:'hearing-task-label'},[h('strong',t.title),t.meta?h('small',t.meta):null]),
      t.local?button('查看任务',{class:'hearing-task-action','data-hearing-task':t.local,title:'查看任务'},'right',true):
        t.create?button(t.create,{class:'hearing-task-action','data-hearing-create':t.id},'plus',true):null]))):
      h(EmptyState,{title:'暂无关联任务'})])
  const assistant=h('section',{class:'hearing-assistant','aria-labelledby':'hearing-assistant-title'},[
    h('div',{class:'hearing-assistant-head'},[h('h3',{id:'hearing-assistant-title'},'提炼与问询'),button('收起结果',{class:'hearing-dismiss',id:'hearing-dismiss',hidden:!m.answer,'aria-controls':'hearing-answer'})]),
    m.localOnly?h('small',{class:'hearing-record-meta'},'本地查找纪要依据，不调用模型。'):null,
    h('div',{class:'hearing-assistant-shortcuts'},m.presets.map(p=>button(p.label,{'data-hearing-assist':p.mode,'data-question':p.question||undefined,'aria-pressed':String(p.active),'aria-controls':'hearing-answer'}))),
    h('form',{id:'hearing-question-form'},[h('input',{id:'hearing-question',name:'question',required:true,maxlength:200,'aria-label':'向当前听记提问',placeholder:'向当前听记提问',value:m.draft}),button('提问',{class:'primary',type:'submit'})]),
    m.model?h('div',{class:'hearing-model-control'},[button('用模型提炼',{class:'secondary',id:'hearing-model-summary'}),h('small','仅发送当前纪要标题与正文给 '+m.model+'，不修改原文。')]):null,
    h('div',{id:'hearing-answer',role:'status','aria-live':'polite'},hearingAnswerNodes(m.answer))
  ])
  return [
    h('header',{class:'hearing-detail-head'},[h('div',{class:'hearing-detail-date'},[glyph('calendar'),h('time',{class:'hearing-record-meta',datetime:m.datetime},m.stamp)]),h('h2',m.title),
      h('div',{class:'hearing-detail-actions'},[h('div',{class:'hearing-source-actions'},[
        m.url?h('a',{class:'hearing-control',href:m.url,target:'_blank',rel:'noopener noreferrer'},[glyph('external'),'查看原文']):h('span',{class:'hearing-record-meta'},'上游未提供原文链接'),
        m.sourceEdit?button(m.sourceEdit,{class:'hearing-control',id:'hearing-source-edit'},'edit'):null]),
        m.canEdit?button('校对纪要',{class:'hearing-control',id:'hearing-edit'},'edit'):null,
        button('删除纪要',{class:'hearing-control hearing-delete',id:'hearing-delete'},'trash'),button('纪要下载',{class:'primary hearing-control hearing-download',id:'hearing-image'},'download')])]),
    m.lead?h('section',{class:'hearing-lead',id:m.lead.id,tabindex:-1},[h('h3',inline(m.lead.title)),range(m.lead),...blocks(m.lead.lines)]):null,
    h('div',{class:'hearing-document-grid'},[h('aside',{class:'hearing-document-side','aria-label':'会议跟进'},[tasks,assistant]),
      m.intro.lines.length||m.body.length?h('section',{class:'hearing-detail-section hearing-minutes-body'},[h('h3','纪要正文'),h('div',{class:'hearing-record-summary'},[
        m.body.length>1?h('nav',{class:'hearing-outline','aria-labelledby':'hearing-outline-title'},[h('h4',{id:'hearing-outline-title'},'章节目录'),h('ul',m.body.map(c=>h('li',[h('button',{type:'button','data-hearing-chapter':c.id,'aria-controls':c.id},[h('span',{class:'hearing-outline-item'},[h('span',{class:'hearing-outline-title'},inline(c.title)),range(c)]),glyph('right')])])))]):null,
        m.intro.lines.length?h('div',{class:'hearing-summary-intro',id:m.intro.id,tabindex:-1},blocks(m.intro.lines)):null,
        ...m.body.map(c=>h('section',{class:'hearing-chapter',id:c.id,tabindex:-1,key:c.id},[h('header',[h('h4',inline(c.title)),range(c)]),...blocks(c.lines)]))
      ])]):null])
  ]
}
export const HearingPanel=defineComponent((props:{model:HearingModel})=>()=>{
  const m=props.model
  return [heading(m.title,m.intro,undefined,{icon:"note",tone:"hearing"}),m.needsOwner?
    h('section',{class:'tool-tile'},[h('form',{class:'collab-form',id:'hearing-login'},[field('所有者口令',{name:'key',type:'password',required:true,autocomplete:'current-password'},true),button('连接并查看听记',{class:'primary',type:'submit'})])]):
    [h('div',{class:'hearing-toolbar'},[h('span',{class:'hearing-counts',role:'status'},m.countText)]),
      m.notice?h('p',{class:'hearing-notice',role:'status'},m.notice):null,
      h('div',{class:['hearing-layout',m.narrow&&'hearing-detail-current']},[
        h('section',{class:'tool-tile hearing-meetings','aria-label':'会议记录'},[h('h3','会议记录'),
          h('form',{id:'hearing-search-form',class:'hearing-search'},[h('div',{class:'hearing-search-input'},[
            h('input',{type:'search',id:'hearing-search',name:'query',maxlength:120,'aria-label':'搜索会议内容',placeholder:'搜索纪要、待办或标题',value:m.search}),
            button('',{type:'submit',class:'icon-btn','aria-label':'搜索会议',title:'搜索会议'},'search')]),
            h('select',{name:'month',id:'hearing-archive-month','aria-label':'按会议月份筛选','data-control-icon':'calendar',value:m.month},optionNodes(m.months))]),
          h('div',{id:'hearing-meeting-results'},hearingResultsNodes(m.results))]),
        button('会议记录',{class:'secondary hearing-list-back',id:'hearing-list-back'},'left'),
        h('section',{class:'tool-tile hearing-detail',id:'hearing-detail','aria-label':'听记详情',tabindex:-1},m.detail?hearingDetail(m.detail):[h('p',{class:'hearing-placeholder',role:'status'},m.results.detailNotice)])
      ])]]
},{props:['model']})

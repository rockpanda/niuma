import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {createSSRApp,h} from 'vue'
import {renderToString} from '@vue/server-renderer'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const vite=await createServer({root,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false},appType:'custom'})
try {
  const load=async path=>(await vite.ssrLoadModule('/src/'+path)).default
  const render=async(component,props)=>renderToString(createSSRApp({render:()=>h(component,props)}))
  const assertHeader=(html,title,tone)=>{
    const header=html.match(/<header class="page-heading workbench-page-heading"[\s\S]*?<\/header>/)?.[0]
    assert.ok(header,title+' uses the common page header')
    assert.match(header,new RegExp('<h1>'+title+'<\/h1>'))
    assert.match(header,/class="visual-mark visual-mark-module"/)
    assert.match(header,new RegExp('data-visual-tone="'+tone+'"'))
    assert.match(header,/<svg[^>]*aria-hidden="true"[^>]*>[\s\S]+?<\/svg>/)
    return header
  }
  const region=await load('workbench/core/CoreRegion.vue')
  const hero={kind:'hero',title:'全部任务',summary:'',date:'',glyph:'layers',tone:'neutral'}
  assertHeader(await render(region,{model:hero}),'全部任务','neutral')
  assertHeader(await render(region,{model:{...hero,title:'已完成',glyph:'checkcircle',tone:'success'}}),'已完成','success')
  const template=assertHeader(await render(region,{model:{...hero,title:'任务模板',templateAction:true}}),'任务模板','neutral')
  assert.match(template,/class="page-heading-actions"[^>]*>[\s\S]*id="template-add"/)
  const today=assertHeader(await render(region,{model:{...hero,title:'今日任务',date:'2026年12月20日'}}),'今日任务','neutral')
  assert.ok(today.indexOf('<h1>')<today.indexOf('hero-date'))
  const hearing=(await vite.ssrLoadModule('/src/workbench/intake/hearing-view.ts')).HearingPanel
  assertHeader(await render(hearing,{model:{title:'AI 听记',intro:'查看会议纪要',needsOwner:true}}),'AI 听记','hearing')
  const im=(await vite.ssrLoadModule('/src/workbench/intake/im-view.ts')).ImInbox
  const inbox=assertHeader(await render(im,{model:{intro:'消息自动转任务',outbound:true,loading:true,tabs:[],rows:[]}}),'消息收件箱','neutral')
  assert.match(inbox,/class="page-heading-actions"[^>]*>[\s\S]*id="im-weixin-compose"/)
  const reports=await load('workbench/reporting/ReportsWorkspace.vue')
  const base={kind:'day',day:'2026-12-20',start:'2026-12-20',end:'2026-12-20',min:'2020-01-01',isCurrent:true,hearingNotice:'',updateNotice:'',writing:true,text:'',bodyNotice:'',hasText:false,generationLabel:'生成日报',generating:false,canUndo:false,updating:false,sqlite:true,saveStatus:'新草稿',bodyReadOnly:false,saveDisabled:true,canSaveSupplement:false,included:0,tasks:0,done:0,excluded:0,categories:[],group:null}
  const empty=await render(reports,{model:base})
  assertHeader(empty,"日报 / 周报","report")
  assert.match(empty,/report-split-grid/);assert.match(empty,/本期暂无工作素材/);assert.match(empty,/empty-mark/);assert.match(empty,/id="report-save-draft"[^>]*disabled/)
  assert.ok(empty.indexOf('工作素材')<empty.indexOf('报告草稿'));assert.doesNotMatch(empty,/id="report-write-step"|id="report-review-step"|id="report-week-send"/)
  assert.doesNotMatch(empty,/report-candidate-card/)
  const candidate={state:'ready',body:'候选正文 <不解析为 HTML>',stale:false,busy:false,canAdopt:true,canGenerate:false,notice:'',guard:'采用到空白草稿'}
  const ready=await render(reports,{model:{...base,candidate}})
  assert.match(ready,/模拟候选稿/);assert.match(ready,/候选正文 &lt;不解析为 HTML&gt;/);assert.match(ready,/id="report-candidate-adopt"/)
  assert.doesNotMatch(ready,/id="report-candidate-adopt"[^>]*disabled/)
  const stale=await render(reports,{model:{...base,candidate:{...candidate,stale:true,canAdopt:false,guard:'素材已变化'}}})
  assert.match(stale,/候选已过期/);assert.match(stale,/id="report-candidate-adopt"[^>]*disabled/)
  const manual=await render(reports,{model:{...base,text:'人工稿',candidate:{...candidate,canAdopt:false,guard:'已有人工正文'}}})
  assert.match(manual,/id="report-candidate-adopt"[^>]*disabled/);assert.match(manual,/已有人工正文/)
  const row={id:'fixture',taskId:'task',number:6,title:'【跟进引导】合成任务',original:'合成任务',source:['任务'],tone:'waiting',status:'等反馈',dueDate:'2027-01-29',date:'2026-12-20',merged:[]}
  const group={id:'presales',glyph:'flag',title:'售前项目支撑',count:1,rows:[row],page:0,pages:1,first:0}
  const populated=await render(reports,{model:{...base,kind:'week',end:'2026-12-26',text:'合成正文',hasText:true,included:1,tasks:1,categories:[group],group,saveDisabled:false}})
  assert.match(populated,/#6/);assert.match(populated,/status-waiting/);assert.match(populated,/截止 <time datetime="2027-01-29">2027-01-29/);assert.doesNotMatch(populated,/本期暂无工作素材/)
  const legacy=await render(reports,{model:{...base,sqlite:false}})
  assert.match(legacy,/id="report-week-generate"/);assert.match(legacy,/id="report-review-step"/);assert.doesNotMatch(legacy,/id="report-save-draft"/)
  const operations=await load('workbench/operations/OperationsWorkspace.vue')
  const ops=await render(operations,{tasks:[{id:'t',number:6,title:'合成任务',status:'waiting',date:'2027-01-29',time:'',late:false}],load:async()=>{throw Error('SSR must not fetch')}})
  assertHeader(ops,"提醒与运行","planning")
  assert.match(ops,/提醒与运行/);assert.match(ops,/#6/);assert.match(ops,/status-waiting/);assert.match(ops,/通知回执/);assert.match(ops,/自动化作业/);assert.doesNotMatch(ops,/暂无通知回执/)
  console.log('Workspace layout render: shared headers, module actions, reports and operations passed.')
} finally {await vite.close()}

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
  const reports=await load('workbench/reporting/ReportsWorkspace.vue')
  const base={kind:'day',day:'2026-12-20',start:'2026-12-20',end:'2026-12-20',min:'2020-01-01',isCurrent:true,hearingNotice:'',updateNotice:'',writing:true,text:'',bodyNotice:'',hasText:false,generationLabel:'生成日报',generating:false,canUndo:false,updating:false,sqlite:true,saveStatus:'新草稿',bodyReadOnly:false,saveDisabled:true,canSaveSupplement:false,included:0,tasks:0,done:0,excluded:0,categories:[],group:null}
  const empty=await render(reports,{model:base})
  assert.match(empty,/report-split-grid/);assert.match(empty,/本期暂无工作素材/);assert.match(empty,/empty-mark/);assert.match(empty,/id="report-save-draft"[^>]*disabled/)
  assert.ok(empty.indexOf('工作素材')<empty.indexOf('报告草稿'));assert.doesNotMatch(empty,/id="report-write-step"|id="report-review-step"|id="report-week-send"/)
  const row={id:'fixture',taskId:'task',number:6,title:'【跟进引导】合成任务',original:'合成任务',source:['任务'],tone:'waiting',status:'等反馈',dueDate:'2027-01-29',date:'2026-12-20',merged:[]}
  const group={id:'presales',glyph:'flag',title:'售前项目支撑',count:1,rows:[row],page:0,pages:1,first:0}
  const populated=await render(reports,{model:{...base,kind:'week',end:'2026-12-26',text:'合成正文',hasText:true,included:1,tasks:1,categories:[group],group,saveDisabled:false}})
  assert.match(populated,/#6/);assert.match(populated,/status-waiting/);assert.match(populated,/截止 <time datetime="2027-01-29">2027-01-29/);assert.doesNotMatch(populated,/本期暂无工作素材/)
  const legacy=await render(reports,{model:{...base,sqlite:false}})
  assert.match(legacy,/id="report-week-generate"/);assert.match(legacy,/id="report-review-step"/);assert.doesNotMatch(legacy,/id="report-save-draft"/)
  const operations=await load('workbench/operations/OperationsWorkspace.vue')
  const ops=await render(operations,{tasks:[{id:'t',number:6,title:'合成任务',status:'waiting',date:'2027-01-29',time:'',late:false}],load:async()=>{throw Error('SSR must not fetch')}})
  assert.match(ops,/提醒与运行/);assert.match(ops,/#6/);assert.match(ops,/status-waiting/);assert.match(ops,/通知回执/);assert.match(ops,/自动化作业/);assert.doesNotMatch(ops,/暂无通知回执/)
  console.log('Workspace layout render: empty and populated reports, legacy report controls and operations task status passed.')
} finally {await vite.close()}

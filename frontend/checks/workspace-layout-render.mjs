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
  const {inToday}=await vite.ssrLoadModule('/src/composables/task-focus.ts')
  const pausedTask={status:'doing',snoozeUntil:'2026-12-23T09:00'}
  const before='2026-12-23T08:59',wake='2026-12-23T09:00'
  assert.equal(inToday(pausedTask,true,before),false)
  assert.equal(inToday(pausedTask,false,wake),true)
  const overdueTask={...pausedTask,dueDate:'2026-12-23',dueTime:'08:30'}
  assert.equal(inToday(overdueTask,true,before),true)
  const midnight={status:'doing',startDate:'2026-12-22',dueDate:'2026-12-23',dueTime:'00:00'}
  assert.equal(inToday(midnight,false,'2026-12-23T00:00'),false)
  assert.equal(inToday(midnight,false,'2026-12-23T00:01'),true)
  const nav=await load('workbench/core/WorkbenchNavigation.vue')
  const {workspaceNav,formalNavModules}=await vite.ssrLoadModule('/src/workspace-navigation.ts')
  const groupLabels=['任务管理','项目与排程','知识与复盘']
  const navigation=await render(nav,{model:{groups:formalNavModules.map(([id,ids],i)=>({id,label:groupLabels[i],open:i===0,current:i===0,buttons:ids.filter(x=>x!=='collab').map(key=>({id:key,label:Object.values(workspaceNav).flatMap(g=>g.links).find(x=>x.formalId===key)?.label??key,current:key==='im',count:key==='im'?2:undefined}))})),lists:{open:false,current:false,buttons:[{id:'lists',label:'清单管理',current:false}]}}})
  assert.match(navigation,/id="task-module"[^>]*open/);assert.match(navigation,/data-view="im"[^>]*aria-current="page"/)
  assert.match(navigation,/data-im-nav-count[^>]*>2<\/small>/);assert.match(navigation,/id="add-list"/)
  assert.ok(navigation.indexOf('AI 听记')<navigation.indexOf('今日'))
  for(const id of ['task','project','knowledge','list'])assert.equal((navigation.match(new RegExp('id="'+id+'-module"','g'))??[]).length,1)
  const shell=await load('workbench/core/WorkbenchShell.vue')
  assert.match(await render(shell,{version:'v1.3.17',localDesktop:true}),/id="operations-nav-link"/)
  assert.doesNotMatch(await render(shell,{version:'v1.3.17'}),/id="operations-nav-link"/)
  const region=await load('workbench/core/CoreRegion.vue')
  const hero={kind:'hero',title:'全部任务',summary:'',date:'',glyph:'layers',tone:'neutral'}
  assertHeader(await render(region,{model:hero}),'全部任务','neutral')
  assertHeader(await render(region,{model:{...hero,title:'已完成',glyph:'checkcircle',tone:'success'}}),'已完成','success')
  const template=assertHeader(await render(region,{model:{...hero,title:'任务模板',templateAction:true}}),'任务模板','neutral')
  assert.match(template,/class="page-heading-actions"[^>]*>[\s\S]*id="template-add"/)
  const today=assertHeader(await render(region,{model:{...hero,title:'今日任务',date:'2026年12月20日'}}),'今日任务','neutral')
  assert.ok(today.indexOf('<h1>')<today.indexOf('hero-date'))
  const toolbar=await render(region,{model:{kind:'toolbar',filter:'any',sort:'date',filters:[['any','全部状态'],['open','待完成']],sorts:[['date','截止日期'],['newest','创建时间']]}})
  assert.match(toolbar,/<select id="task-status-filter"[^>]*data-vue-control[^>]*hidden/)
  assert.match(toolbar,/<button[^>]*id="task-status-filter-value"[^>]*aria-expanded="false"/)
  assert.match(toolbar,/<button[^>]*id="task-sort-order-value"[^>]*aria-haspopup="listbox"/)
  assert.equal((toolbar.match(/data-vue-control/g)??[]).length,2)
  const completed=await render(region,{model:{kind:'completed',result:{mode:'project',period:'week',page:1,pages:1,count:0,range:'本周',groupCount:0,title:'完成明细',totalChosen:0,groups:[],days:[]}}})
  assert.match(completed,/<select id="completed-period"[^>]*data-vue-control[^>]*hidden/)
  assert.match(completed,/这个时间范围内还没有已完成的任务/)
  const filterForm=await load('workbench/planning/FilterForm.vue')
  const {emptyFilter,filterFormModel}=await vite.ssrLoadModule('/src/workbench/planning/filter-model.ts')
  const filterModel=filterFormModel({...emptyFilter(),name:'自定义筛选',dateMode:'range'},[],true)
  const legacyForm=await render(filterForm,{model:filterModel})
  assert.match(legacyForm,/<select name="dateMode"/)
  assert.match(legacyForm,/name="from"/)
  const routedForm=await render(filterForm,{model:filterModel,managed:true})
  assert.match(routedForm,/aria-haspopup="listbox"/)
  assert.match(routedForm,/区间起始日/)
  assert.doesNotMatch(routedForm,/<select name="dateMode"/)
  assert.match(routedForm,/保存筛选器/)
  const extras=await load('components/TaskExtrasFields.vue')
  const {taskExtras}=await vite.ssrLoadModule('/src/workbench/core/task-extras-model.ts')
  const modelValue=taskExtras(undefined,{steps:[{id:'s',title:'核对',done:false}],reminders:[{id:'r',kind:'at',at:''}]})
  const stepsHtml=await render(extras,{modelValue,section:'steps'})
  const extrasHtml=await render(extras,{modelValue,section:'reminders'})
  assert.match(stepsHtml,/子任务名称 1/)
  assert.doesNotMatch(extrasHtml,/子任务名称 1/)
  assert.match(stepsHtml,/事项提醒日期/)
  assert.match(extrasHtml,/提醒日期/)
  assert.doesNotMatch(stepsHtml+extrasHtml,/08:30|17:30/)
  const attachments=await load('components/TaskAttachmentsField.vue')
  const file={taskId:'sample-task',id:'sample-file',name:'合成附件.txt',type:'text/plain',size:12}
  const attached=await render(attachments,{modelValue:{keep:[file.id],files:[]},files:[file],enabled:true})
  assert.match(attached,/type="file"/);assert.match(attached,/合成附件.txt/);assert.match(attached,/attachments\/download/)
  const locked=await render(attachments,{modelValue:{keep:[file.id],files:[]},files:[file],enabled:true,readOnly:true})
  assert.doesNotMatch(locked,/type="file"|移除/)
  const activity=await load('components/TaskActivityList.vue')
  const emptyHistory=await render(activity,{rows:[]})
  assert.match(emptyHistory,/暂无任务动态/)
  for(const section of ['steps','reminders']){
    const extrasReadonly=await render(extras,{section,modelValue:taskExtras(),readOnly:true})
    assert.doesNotMatch(extrasReadonly,/添加子任务|添加提醒/)
  }
  const taskEditor=await load('workbench/core/TaskEditor.vue')
  const editorModel={id:'fixture-task',title:'合成任务',existing:true,tags:'合成标签',notes:'合成备注',hearing:null,
    info:[{name:'projectId',label:'所属项目',value:'',options:[['','未分配项目']]}],
    schedule:[{name:'date',label:'截止日期',value:'2026-12-21',type:'date'}],stateFields:[],closed:false,personal:true,milestone:false,advanced:true,planner:true,
    steps:[{id:'step',title:'子任务',done:true}],reminders:[{id:'reminder',kind:'due',at:''}],reminderChoices:[['due','截止时']],reminderMode:'none',
    activity:[{message:'完成任务'}]}
  const openEditor=await render(taskEditor,{model:editorModel})
  assert.match(openEditor,/type="submit"[^>]*>保存任务/);assert.match(openEditor,/id="step-add"/);assert.match(openEditor,/id="editor-reminder-add"/)
  const completedEditor=await render(taskEditor,{model:{...editorModel,done:true,readOnly:true}})
  assert.match(completedEditor,/id="dismiss-task-detail"/);assert.match(completedEditor,/id="reopen-closed-task"/);assert.match(completedEditor,/状态：已完成/)
  assert.match(completedEditor,/name="notes"[^>]*readonly/);assert.doesNotMatch(completedEditor,/type="submit"|id="step-add"|id="editor-reminder-add"|id="finish-closed-task"/)
  const closedEditor=await render(taskEditor,{model:{...editorModel,closed:true,readOnly:true}})
  assert.match(closedEditor,/id="finish-closed-task"/);assert.match(closedEditor,/状态：已关闭/);assert.doesNotMatch(closedEditor,/保存任务/)
  const taskAttachments=await load('workbench/task-extras/TaskAttachments.vue')
  const readonlyFiles=await render(taskAttachments,{attachments:[{id:'file',name:'合成附件',sizeLabel:'1 KB'}],readOnly:true})
  assert.match(readonlyFiles,/data-download-file="file"/);assert.doesNotMatch(readonlyFiles,/data-remove-file/)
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
  const formalReport=await render(reports,{model:{...base,localDesktop:true,hasText:true,text:'合成正文',saveDisabled:false}})
  assert.match(formalReport,/id="report-assist"[^>]*type="button"/)
  const settingsComponent=await load('workbench/settings/WechatReminderSettings.vue')
  const localSettings={failed:false,back:true,localDesktop:true,previewMode:'off',backgroundIntake:false,enabled:true,deadline:true,brief:true,first:24,second:2,clock:'22:00',status:'已保存',weeklyDay:0,reports:[{kind:'daily',label:'日报',enabled:false,clock:'22:00',template:'',status:''},{kind:'weekly',label:'周报',enabled:true,clock:'22:00',template:'',status:''}],reportAuthorization:{ready:false,enabled:false,reason:'WECHAT_UNCONFIGURED'}}
  const settings=await render(settingsComponent,{model:localSettings})
  assert.match(settings,/id="weekly-release-plan-form"/);assert.match(settings,/id="report-delivery-plan-form"/);assert.match(settings,/name="dailyTemplate"/);assert.match(settings,/name="weeklyTemplate"/)
  assert.match(settings,/id="report-delivery-authorize"[^>]*disabled/);assert.match(settings,/请先绑定微信/)
  const authorized=await render(settingsComponent,{model:{...localSettings,briefSuppressed:true,reportAuthorization:{ready:true,enabled:true,connected:true}}})
  assert.match(authorized,/id="report-delivery-revoke"/);assert.match(authorized,/将替代该时段简报/)
  const operations=await load('workbench/operations/OperationsWorkspace.vue')
  const ops=await render(operations,{load:async()=>{throw Error('SSR must not fetch')}})
  assertHeader(ops,"提醒与运行","planning")
  assert.match(ops,/提醒与运行/);assert.doesNotMatch(ops,/待完成任务/);assert.match(ops,/通知回执/);assert.match(ops,/自动化作业/);assert.doesNotMatch(ops,/暂无通知回执/)
  console.log('Workspace layout render: shared headers, module actions, reports and operations passed.')
} finally {await vite.close()}

import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {openDatabase} from '../../database/sqlite.mjs'
import {createPreviewServer} from '../../database/preview-server.mjs'
const {startDesktopCandidate}=await import(process.env.NIUMA_CHECK_WORKBENCH
  ? pathToFileURL(join(process.env.NIUMA_CHECK_WORKBENCH,'database/rc-desktop-entry.mjs')).href
  : '../../database/rc-desktop-entry.mjs')

const root=await mkdtemp(join(tmpdir(),'niuma-router-check-'))
const key='synthetic-router-browser-credential'
const acceptance=process.env.NIUMA_ROUTER_ACCEPTANCE==='1'
const tryout=process.env.NIUMA_ROUTER_TRYOUT==='1'
const formal=tryout||acceptance||process.env.NIUMA_ROUTER_FORMAL==='1'
const workspaceDirectory=join(root,'workspace')
const db=formal?null:openDatabase(':memory:')
let desktop,server,address
if(formal){
  desktop=await startDesktopCandidate({workspace:workspaceDirectory,key,localRelease:true,routed:true,acceptance,tryout,port:0})
  address=desktop.origin
}else{
  await mkdir(workspaceDirectory,{mode:0o700})
  server=createPreviewServer({db,key,workspaceDirectory,frontendDirectory:fileURLToPath(new URL('../build/',import.meta.url))})
  server.listen(0,'127.0.0.1');await once(server,'listening');address='http://127.0.0.1:'+server.address().port
}
const chrome=process.env.CHROME_BIN||(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome')
const child=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+root,'about:blank'],{stdio:'ignore'})
let startupError,socket
child.on('error',e=>startupError=e)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function waitFor(fn,label='condition'){
  const until=Date.now()+8000
  while(Date.now()<until){
    if(startupError||child.exitCode!==null||child.signalCode!==null)throw Error('Chrome 启动失败：'+(startupError?.message??child.exitCode??child.signalCode))
    const value=await Promise.resolve().then(fn).catch(()=>null)
    if(value)return value
    await sleep(80)
  }
  throw Error('Timed out: '+label)
}
try{
  const endpoint=(await waitFor(()=>readFile(join(root,'DevToolsActivePort'),'utf8'),'CDP startup')).split('\n')[0]
  const [target]=await (await fetch('http://127.0.0.1:'+endpoint+'/json/list')).json()
  socket=new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  let id=0
  const pending=new Map()
  socket.addEventListener('message',e=>{const message=JSON.parse(e.data);pending.get(message.id)?.(message)})
  async function command(method,params={}){
    const next=++id
    let timer
    try{
      const response=await new Promise((resolve,reject)=>{pending.set(next,resolve);timer=setTimeout(()=>reject(Error(method+' timed out')),5000);socket.send(JSON.stringify({id:next,method,params}))})
      if(response.error)throw Error(JSON.stringify(response.error))
      return response.result
    }finally{clearTimeout(timer);pending.delete(next)}
  }
  async function evaluate(expression){
    const result=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text)
    return result.result.value
  }
  const click=(selector)=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`)
  const textClick=(label,selector='button')=>waitFor(()=>evaluate(
    `(()=>{const button=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>!e.disabled&&e.textContent.trim()===${JSON.stringify(label)});if(!button)return false;button.click();return true})()`
  ),'enabled button '+label)
  const fill=(selector,value)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
  const waitText=(selector,value)=>waitFor(()=>evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`),value)
  await command('Page.navigate',{url:formal?address+'/#niuma-open='+desktop.issueDesktopLaunch():address})
  if(!formal){
    await waitFor(()=>evaluate("document.querySelector('input[type=password]')!==null"),'login')
    await fill('input[type=password]',key)
    await click('form button[type=submit]')
  }
  await waitFor(()=>evaluate("document.querySelector('.classic-nav-link')!==null"),'workspace')
  if(formal){
    assert.equal(await evaluate("location.hash.includes('niuma-open')"),false)
    assert.equal(await evaluate("!!document.querySelector('input[type=password]')"),false)
    await click('.classic-profile')
    await waitText('dialog[open] h1','个人设置')
    await click('#classic-setting-agents')
    await waitText('.agent-settings','当前授权（0）')
    assert.equal(await evaluate("[...document.querySelectorAll('.agent-settings input[type=checkbox]')].every(e=>e.offsetWidth===16&&e.offsetHeight===16)"),true)
    await command('Emulation.setDeviceMetricsOverride',{width:375,height:600,deviceScaleFactor:1,mobile:false})
    assert(await evaluate(`(()=>{
      const pane=document.querySelector('.settings-pane'),tab=document.querySelector('.settings-nav')
      const top=tab.getBoundingClientRect().top
      pane.scrollTop=pane.scrollHeight
      return pane.scrollTop>0&&top===tab.getBoundingClientRect().top&&document.querySelector('.settings-footer').getBoundingClientRect().bottom<=innerHeight
    })()`))
    await command('Emulation.clearDeviceMetricsOverride')
    await fill('.agent-settings input[placeholder]','browser-test')
    await textClick('生成临时凭证','.agent-settings button')
    await textClick('确认','.ui-confirm button')
    await waitText('.agent-settings','当前授权（1）')
    assert.equal(await evaluate("document.querySelector('.agent-settings input[readonly]').value.length"),43)
    await textClick('隐藏凭证','.agent-settings button')
    await textClick('撤销授权','.agent-settings button')
    await textClick('确认','.ui-confirm button')
    await waitText('.agent-settings','当前授权（0）')
    await click('#classic-setting-backup')
    await waitText('.backup-settings','恢复备份')
    await evaluate("(()=>{const input=document.querySelector('.backup-settings input[type=file]');const dt=new DataTransfer();dt.items.add(new File([JSON.stringify({tasks:[],lists:[]})],'synthetic.json',{type:'application/json'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
    await waitText('.backup-preview','旧版 JSON 备份')
    await textClick('取消','.backup-preview button')
    await waitFor(()=>evaluate("!document.querySelector('.backup-preview')"),'backup cancelled')
    await textClick('关闭','.settings-footer button')
    await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'settings closed')
  }
  // The desktop shell keeps one settings shortcut and a status-only footer.
  assert.equal(await evaluate("document.querySelectorAll('.classic-brand a[aria-label=个人设置]').length"),1)
  assert.equal(await evaluate("document.querySelectorAll('.classic-side-foot a,.classic-side-foot button').length"),0)
  const version=await evaluate("document.querySelector('.classic-connection .version-label')?.textContent")
  assert.ok(version?.startsWith('v'))
  if(tryout)assert.equal(version,'v1.6.0-dev')
  if(formal&&!tryout&&!acceptance){
    const {localDesktopRelease}=await import('../../database/desktop-local-release.mjs')
    assert.equal(version,'v'+localDesktopRelease.version)
  }
  if(acceptance){
    const {acceptanceRelease}=await import('../../database/acceptance-release.mjs')
    assert.equal(version,'v'+acceptanceRelease.version)
  }
  await click('.classic-top-actions a[aria-label=提醒中心]')
  await waitText('main h1','提醒与运行')
  const routes=['today','upcoming','inbox','quadrants','board','week-plan','templates','ideas','tasks','projects','lists','reports','messages','meetings','calendar','reviews','operations']
  async function checkPages(width){
    await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
    for(const route of routes){
      await evaluate("location.hash='#/"+route+"';true")
      await waitFor(()=>evaluate(`document.querySelector('main[data-page="${route}"] h1')?.textContent`),route)
      await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
      if(width<=390&&route==='calendar'){
        assert(await evaluate("document.querySelector('.month-frame').scrollHeight<=340&&document.querySelector('.month-frame').scrollWidth<=document.querySelector('.month-frame').clientWidth"))
      }
      if(!await evaluate('document.documentElement.scrollWidth<=innerWidth+1')){
        const overflow=await evaluate("Array.from(document.querySelectorAll('main *')).filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(e=>[e.tagName,e.className,e.getBoundingClientRect().right])")
        assert.fail(route+' overflow at '+width+' '+JSON.stringify(overflow))
      }
      await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',windowsVirtualKeyCode:9})
      await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',windowsVirtualKeyCode:9})
    }
  }
  await checkPages(320)
  await checkPages(390)
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("document.readyState==='complete' && document.querySelector('main[data-page=operations] h1')?.textContent"),'reload')
  // All data is synthetic; seed through the same authenticated HTTP API.
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const seed=await evaluate(`(async()=>{const result=await fetch('/api/tasks/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'合成川航工作',dueDate:${JSON.stringify(day)},tags:'合规'})});return result.status})()`)
  assert.equal(seed,201)
  await checkPages(800)
  await checkPages(1440)
  const resize=async(width,height)=>{
    await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
  }
  const inView=selector=>evaluate(`(()=>{
    const el=document.querySelector(${JSON.stringify(selector)})
    if(!el)return false
    const b=el.getBoundingClientRect()
    return b.width>0&&b.height>0&&b.left>=0&&b.right<=innerWidth+1&&b.top>=0&&b.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))
  })()`)
  await resize(1280,800)
  await evaluate("location.hash='#/templates';true")
  await textClick('新建模板','main button')
  await waitFor(()=>inView('.template-editor .form-footer .ui-button--primary'),'desktop template save above fold')
  await textClick('取消','.template-editor button')
  await resize(375,680)
  await evaluate("location.hash='#/projects';true")
  await textClick('＋ 新建项目','main button')
  await waitFor(()=>inView('.project-editor-actions button'),'project save visible')
  await click('.project-editor [aria-haspopup=dialog]')
  await waitFor(()=>inView('.project-editor [data-calendar-apply]'),'calendar footer visible')
  await click('.project-editor [data-picker-close]')
  await fill('.project-editor input[required]','   ')
  await evaluate("document.querySelector('.project-editor input[required]').focus();document.querySelector('.project-editor input[required]').blur();true")
  await waitText('.project-editor [role=alert]','请输入项目名称')
  await click('.project-editor [aria-label=取消]')
  await waitText('.ui-confirm','未保存')
  await textClick('确认','.ui-confirm button')
  for(const [route,label] of [['templates','新建模板'],['ideas','新建记录']]){
    await evaluate("location.hash='#/"+route+"';true")
    await textClick(label,'main button')
    await waitFor(()=>evaluate("!!document.querySelector('main form.editor-panel .picker-trigger')"),route+' shared picker')
    await evaluate("document.querySelector('main form.editor-panel .picker-trigger').scrollIntoView({block:'center'});true")
    await click('main form.editor-panel .picker-trigger')
    await waitFor(()=>inView('[role=option][aria-selected=true]'),route+' selected option')
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',windowsVirtualKeyCode:40})
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
    await waitFor(()=>evaluate("document.activeElement.matches('.picker-trigger[aria-expanded=false]')"),route+' focus restored')
    await textClick('取消','form.editor-panel button')
  }
  await resize(1440,850)
  await evaluate("location.hash='#/tasks?filters=1';true")
  await waitText('h1','筛选器')
  await textClick('＋ 新建筛选器')
  await waitFor(()=>evaluate("document.querySelector('dialog[open] #custom-filter-form')!==null"),'filter form')
  assert.equal(await evaluate("document.querySelectorAll('#custom-filter-form label .ui-field').length"),0)
  await fill('#custom-filter-form input[name=name]','合成筛选')
  await fill('#custom-filter-form input[name=query]','川航')
  await textClick('保存筛选器','#custom-filter-form button')
  await waitFor(()=>evaluate("location.hash.includes('filter=saved')||location.hash.includes('filter=saved%3A')"),'saved selection')
  await waitText('.legacy-task-list','合成川航工作')
  await textClick('编辑规则')
  await fill('#custom-filter-form input[name=name]','改名筛选')
  await textClick('保存筛选器','#custom-filter-form button')
  await waitText('.filter-manager','改名筛选')
  await evaluate("location.hash='#/calendar';true")
  await waitText('h1','日历月视图')
  await click('.planner-secondary [aria-haspopup=listbox]')
  await textClick('改名筛选','[role=option]')
  await waitFor(()=>evaluate("location.hash.includes('filter=saved')"),'calendar filter')
  await evaluate("location.hash='#/reports?kind=daily&day="+day+"';true")
  await waitText('h1','日报 / 周报')
  await waitFor(()=>evaluate("!!document.querySelector('details.materials-list')"),'report materials')
  await click('.materials-list summary')
  assert.equal(await evaluate("document.querySelector('.materials-list').open"),false)
  await click('.materials-list summary')
  await textClick('专注编辑')
  await waitFor(()=>evaluate("document.activeElement.matches('#report-write textarea')&&!document.querySelector('#report-materials').offsetWidth"),'focus writing')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitFor(()=>evaluate("!!document.querySelector('#report-materials').offsetWidth"),'restore materials')
  await textClick('生成正文')
  if(formal){await waitFor(()=>evaluate("document.querySelector('dialog[open]')!==null"),'report preparation');await textClick('按素材生成','dialog[open] button')}
  await waitFor(()=>evaluate("document.querySelector('[aria-label=报告正文]')?.value.includes('合成川航工作')"),'generated report')
  await textClick('撤销更新')
  await waitFor(()=>evaluate("document.querySelector('[aria-label=报告正文]')?.value===''"),'undone draft')
  for(const width of [1440,800,390]){
    await command('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false})
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'page overflow at '+width)
  }
  await evaluate("location.hash='#/tasks?filters=1';true")
  await waitText('h1','筛选器')
  await click('.filter-manager [aria-haspopup=listbox]')
  await textClick('改名筛选','[role=option]')
  await textClick('编辑规则')
  await click('#delete-custom-filter')
  await textClick('取消','.ui-confirm button')
  await click('#delete-custom-filter')
  await textClick('确认','.ui-confirm button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')&&!location.hash.includes('filter=saved')"),'filter removed')
  const state=await evaluate("(async()=>{const r=await fetch('/api/filters');return await r.json()})()")
  assert.equal(state.filters.length,0)
  await evaluate("location.hash='#/tasks';true")
  await waitText('h1','任务清单')
  await click('.legacy-task-more button')
  await waitFor(()=>inView('.task-action-menu button'),'task actions visible')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitFor(()=>evaluate("document.activeElement.matches('.legacy-task-more button')"),'task menu focus')
  await click('.legacy-task-open')
  await waitFor(()=>evaluate("document.querySelector('dialog[open] .task-editor-fields')!==null"),'task editor')
  await waitFor(()=>evaluate("document.activeElement.matches('.task-editor-fields input[required]')"),'task title focused')
  await textClick('时间安排','dialog[open] summary')
  await waitFor(()=>evaluate("document.querySelector('.task-schedule').closest('details').open===false&&!document.querySelector('.task-schedule').checkVisibility()"),'schedule collapsed')
  await textClick('时间安排','dialog[open] summary')
  await resize(375,680)
  await evaluate("document.querySelector('dialog[open]').scrollTop=320;true")
  await waitFor(()=>inView('dialog[open] .editor-panel > .form-footer button'),'sticky task save')
  assert(await inView('dialog[open] .editor-panel > .section-heading button'))
  await evaluate("document.querySelector('dialog[open]').scrollTop=0;true")
  await resize(1440,850)
  await fill('input[placeholder="输入标签，逗号分隔"]','合规,回归')
  await textClick('＋ 添加子任务','dialog[open] button')
  await fill('input[aria-label="子任务名称 1"]','确认要求')
  await evaluate("(()=>{const input=document.querySelector('dialog[open] input[type=file]');const transfer=new DataTransfer();transfer.items.add(new File(['synthetic bytes'],'synthetic.txt',{type:'text/plain'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
  await waitText('.task-files','待保存')
  await textClick('保存任务','dialog[open] button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'task saved')
  await waitFor(()=>inView('.classic-notice button'),'save notice')
  await click('.classic-notice button')
  assert.equal(await evaluate("!!document.querySelector('.classic-notice')"),false)
  const savedTask=await evaluate("(async()=>{const r=await fetch('/api/workspace');return (await r.json()).tasks.find(t=>t.title==='合成川航工作')})()")
  assert.equal(savedTask.tags,'合规,回归')
  assert.equal(savedTask.steps[0].title,'确认要求')
  assert.equal(savedTask.steps[0].alert,undefined)
  const attachment=await evaluate("(async()=>{const r=await fetch('/api/workspace');return (await r.json()).taskAttachments.find(a=>a.name==='synthetic.txt')})()")
  assert.ok(attachment?.id)
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/attachments/download?id="+encodeURIComponent(attachment.id)+"');return r.text()})()"),'synthetic bytes')
  await click('.legacy-task-open')
  await waitText('.task-history','任务动态')
  await click('dialog[open] button[aria-label="移除 synthetic.txt"]')
  await textClick('保存任务','dialog[open] button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'attachment removed')
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/attachments/download?id="+encodeURIComponent(attachment.id)+"');return r.status})()"),404)
  await click('.legacy-task-open')
  await waitFor(()=>evaluate("!!document.querySelector('dialog[open] .task-editor-fields')"),'conflict editor')
  await fill('input[placeholder="输入标签，逗号分隔"]','保留输入')
  assert.equal(await evaluate(`(async()=>{
    const task=(await (await fetch('/api/workspace')).json()).tasks[0]
    return (await fetch('/api/tasks/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:task.id,expectedRevision:task.revision,text:'并发进度'})})).status
  })()`),200)
  await textClick('保存任务','dialog[open] button')
  await waitText('dialog[open] [role=alert]','保留当前输入')
  assert.equal(await evaluate(`document.querySelector('input[placeholder="输入标签，逗号分隔"]').value`),'保留输入')
  await textClick('取消','dialog[open] button')
  await waitText('.ui-confirm','未保存')
  await textClick('取消','.ui-confirm button')
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27})
  await waitText('.ui-confirm','未保存')
  await textClick('确认','.ui-confirm button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'editor cancelled')
  await click('.classic-profile')
  await waitText('dialog[open] h1','个人设置')
  await click('#classic-setting-notify')
  await waitFor(()=>evaluate("document.querySelector('.notice-form input[type=number]')!==null"),'notification plans')
  assert.equal(await evaluate("document.querySelectorAll('.notice-form details:not([open])').length"),2)
  await click('.notice-form summary')
  await fill('.notice-form textarea','一、合成工作进展')
  await fill('.notice-form input[type=number]',36)
  await textClick('保存计划','dialog[open] button')
  await waitText('.notice-settings','计划已保存')
  const rules=await evaluate("(async()=>{const r=await fetch('/api/settings/notifications');return (await r.json()).settings})()")
  assert.equal(rules.first,36)
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/settings/notifications');return (await r.json()).reports.dailyTemplate})()"),'一、合成工作进展')
  await textClick('消息接入','.settings-subnav button')
  if(formal){
    await waitFor(()=>evaluate("document.querySelectorAll('.connection-settings .connection-card').length===3"),'formal channel settings')
    if(tryout){
      await waitText('.connection-settings','未启用真实接入')
      assert.equal(await evaluate("[...document.querySelectorAll('.connection-settings button')].some(b=>/扫码连接|配置机器人/.test(b.textContent))"),false)
    }else await waitText('.connection-settings','仅接收本人单聊')
    await waitText('.connection-settings','暂无外部导入回执')
    // Never bind, generate credentials or send real messages during the test.
  }else{
    await waitText('.connection-settings','不启用真实渠道')
    assert.ok(await evaluate("document.querySelectorAll('.connection-settings .connection-card').length===3"))
    assert.equal(await evaluate("[...document.querySelectorAll('.connection-settings button')].some(b=>/扫码连接|保存并连接|生成接收凭证|发送测试/.test(b.textContent))"),false)
  }
  await click('#classic-setting-ai')
  await waitText('.model-settings','尚未配置模型接口')
  await textClick('新增接口','dialog[open] button')
  await fill('.model-settings input[placeholder="例如：硅基流动"]','合成接口')
  await fill('.model-settings input[placeholder="https://example.com/v1"]','https://example.com/v1')
  await fill('.model-settings input[type=password]','synthetic-credential')
  await fill('.model-settings textarea','synthetic-model')
  if(formal&&!tryout){
    await evaluate("const defaultPicker=[...document.querySelectorAll('.model-settings .ui-field')].find(e=>e.firstElementChild.textContent==='默认模型').querySelector('button');defaultPicker.scrollIntoView({block:'center'});defaultPicker.click();true")
    await waitFor(()=>evaluate(`(()=>{const option=[...document.querySelectorAll('[role=option]')].find(o=>o.textContent.includes('synthetic-model'));if(!option)return false;option.click();return true})()`),'choose synthetic model')
  }
  await textClick('保存模型设置','dialog[open] button')
  await waitText('.model-settings','未发送模型请求')
  const model=await evaluate("(async()=>{const r=await fetch('/api/settings/ai-models');return await r.json()})()")
  assert.equal(model.providers[0].hasKey,true)
  if(formal&&!tryout){
    assert.deepEqual(model.automation.map(row=>row.enabled),[false,false])
    await textClick('授权自动处理','.model-settings button')
    await textClick('确认','.ui-confirm button')
    await textClick('停止自动处理','.model-settings button')
    await textClick('确认','.ui-confirm button')
    await waitFor(()=>evaluate("!document.querySelector('.model-settings').textContent.includes('停止自动处理')"),'revoke permission')
  }else assert.equal(model.automation,undefined)
  assert.doesNotMatch(JSON.stringify(model),/synthetic-credential/)
  await textClick('关闭','.settings-footer button')
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'close model settings')
  for(let start=0;start<200;start+=20){
    assert.ok(await evaluate(`(async()=>{
      for(let n=${start};n<${start+20};n++){
        const r=await fetch('/api/tasks/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'批量任务'+n+'长标题'.repeat(40),dueDate:'${day}'})})
        if(r.status!==201)return false
      }
      return true
    })()`))
  }
  // Bulk inserts bypass the UI store. Wait for the full snapshot before paging.
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("document.readyState==='complete' && document.querySelector('main[data-page=tasks] .legacy-task-toolbar small')?.textContent.includes('201')"),'all seeded tasks')
  await checkPages(390)
  await evaluate("location.hash='#/tasks';true")
  await waitFor(()=>evaluate("!!document.querySelector('.legacy-show-more')"),'long task list')
  const visible=()=>evaluate("document.querySelectorAll('.legacy-task-row').length")
  const initialCount=await visible()
  await click('.legacy-show-more')
  assert.equal(await visible(),initialCount+20)
  const press=(key,code,modifiers=0)=>command('Input.dispatchKeyEvent',{type:'keyDown',key,windowsVirtualKeyCode:code,modifiers,...(key==='Enter'?{text:'\r'}:{})})
  await press('k',75,2)
  await waitFor(()=>evaluate("document.activeElement.matches('.task-search input')"),'search shortcut')
  await fill('.task-search input','确认要求')
  await waitText('#task-hits','合成川航工作')
  await fill('.task-search input','＃１')
  await waitFor(()=>evaluate("document.querySelectorAll('#task-hits [role=option]').length===1"),'exact normalized number')
  await fill('.task-search input','批量任务')
  await waitText('.task-search .summary','找到 200 项任务')
  await press('ArrowUp',38)
  await waitFor(()=>inView('#task-hits [role=option]:last-child[aria-selected=true]'),'last search result in view')
  await press('ArrowDown',40)
  await waitFor(()=>inView('#task-hits [role=option]:first-child[aria-selected=true]'),'first search result in view')
  const selectedNumber=await evaluate("document.querySelector('#task-hits [aria-selected=true] .task-number').textContent")
  await press('Enter',13)
  await waitFor(()=>evaluate("document.querySelector('.legacy-task-filters input').value=== "+JSON.stringify(selectedNumber)),'selected search result')
  assert.equal(await visible(),1)
  await press('k',75,2)
  await fill('.task-search input','不应存在的任务名称')
  await waitText('.task-search .summary','没有匹配')
  await press('Escape',27)
  await waitFor(()=>evaluate("!document.querySelector('dialog[open]')"),'search dismissed')
  await press('k',75,2)
  await fill('.task-search input','批量任务')
  await click('.task-search footer button')
  await waitFor(()=>evaluate("!!document.querySelector('.legacy-show-more')"),'all search results')
  // Reopening a long menu must bring the current selection into view without scrolling the page.
  assert(await evaluate(`(async()=>{
    for(let i=0;i<12;i++){
      const r=await fetch('/api/projects/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'项目'+i+'长名称'.repeat(12)})})
      if(r.status!==201)return false
    }
    return true
  })()`))
  await command('Page.reload',{ignoreCache:true})
  await waitFor(()=>evaluate("document.readyState==='complete' && document.querySelectorAll('.legacy-task-row').length>0 && !document.querySelector('.legacy-task-row:nth-child(21)')"),'fresh project snapshot')
  await evaluate("location.hash='#/board';true")
  await waitFor(()=>inView('.board-filter button'),'board filter visible')
  await click('.board-filter button')
  await waitFor(()=>evaluate("document.querySelectorAll('[role=option]').length>=14"),'long project list')
  await waitFor(()=>evaluate("document.activeElement.matches('.picker-search input')"),'focus search')
  await fill('.picker-search input','不存在的项目')
  await waitText('.picker-panel','没有匹配项')
  await fill('.picker-search input','长名称')
  await waitFor(()=>evaluate("document.querySelectorAll('[role=option]').length>0&&[...document.querySelectorAll('[role=option]')].every(b=>b.innerText.includes('长名称'))"),'filtered options')
  await evaluate("document.querySelector('[role=option]').focus();true")
  await command('Input.dispatchKeyEvent',{type:'keyDown',key:'End',windowsVirtualKeyCode:35})
  const projectMenu="document.getElementById(document.querySelector('.board-filter button').getAttribute('aria-controls'))"
  assert(await evaluate(projectMenu+".clientWidth>document.querySelector('.board-filter button').offsetWidth"))
  await waitFor(()=>inView('[role=option]:last-child'),'keyboard last option')
  await click('[role=option]:last-child')
  await waitFor(()=>evaluate("document.querySelector('.board-filter button')?.textContent.includes('长名称')"),'selected long project')
  await click('.board-filter button')
  await waitFor(()=>inView('[role=option][aria-selected=true]'),'selected project visible')
  assert(await evaluate(`(()=>{const menu=${projectMenu};return document.documentElement.scrollWidth<=innerWidth+1&&menu.scrollWidth<=menu.clientWidth+1})()`))
  console.log((tryout?'Tryout Router':acceptance?'Acceptance Router':formal?'Formal Router':'Preview Router')+' workbench: filters, reports, task extras, attachments/history, notification plans, isolated channel controls, offline model settings and responsive layout passed.')
}finally{
  socket?.close()
  if(child.exitCode===null&&child.signalCode===null){child.kill();await Promise.race([once(child,'exit').catch(()=>{}),sleep(2000)])}
  if(desktop)await desktop.close()
  else{server.closeEventStreams();server.closeAllConnections();await new Promise(r=>server.close(r));db.close()}
  await rm(root,{recursive:true,force:true})
}

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../../server.mjs'
import { checkCatalogParity } from './catalog-parity.mjs'
import { assertSettingsParity } from './settings-browser-check.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-board-parity-'))
const start = async (handler) => {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}
const gateway = await start()
const address = 'http://127.0.0.1:' + gateway.address().port
const fixtureOwnerKey = 'synthetic-browser-test-credential'
const fixtureHearingKey = 'synthetic-browser-test-hearing-credential'
const app = createCollabServer({ dir: join(root, 'workspace'), ownerKey: fixtureOwnerKey, origin: address,
  env: { NIUMA_HEARING_TOKEN: fixtureHearingKey }, fetcher: async () => { throw Error('No external test traffic') } })
gateway.on('request', app.listeners('request')[0])
const chrome = process.env.CHROME_BIN || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome')
const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + root, 'about:blank'],
{ stdio: 'ignore' })
let startupError
child.on('error', error => { startupError = error })
let socket
try {
  const response = await fetch(address + '/workbench-board.js')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /javascript/)
  assert.match(await response.text(), /NiumaBoardUI/)
  const endpoint = (await poll(() => readFile(join(root, 'DevToolsActivePort'), 'utf8'))).split('\n')[0]
  const [target] = (await (await fetch('http://127.0.0.1:' + endpoint + '/json/list')).json())
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let next = 0
  const pending = new Map()
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  })
  const command = async (method, params = {}) => {
    const id = ++next
    let timer
    try {
      const response = await new Promise((resolve, reject) => {
        pending.set(id, resolve)
        timer = setTimeout(() => reject(Error('Chrome command timed out: ' + method)), 5000)
        socket.send(JSON.stringify({ id, method, params }))
      })
      if (response.error) throw Error(JSON.stringify(response.error))
      return response.result
    } finally {
      clearTimeout(timer)
      pending.delete(id)
    }
  }
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  const viewport = width => command('Emulation.setDeviceMetricsOverride', {
    width, height: 850, deviceScaleFactor: 1, mobile: false,
  })
  await command('Page.navigate', { url: address })
  await poll(() => evaluate("typeof NiumaBoardUI?.renderBoardGrid==='function'"))
  assert.equal(await evaluate("document.body.dataset.vueWorkbench"),'true')
  await evaluate('window.history.replaceState(null,"","/");')
  const snapshot = () => evaluate("(() => {const grid=document.querySelector('.board-grid'); return [...grid.children].map(s=>({stage:s.dataset.boardStage,title:s.innerText,display:getComputedStyle(s).display,geometry:[s.offsetWidth,s.offsetHeight],nodes:[...s.querySelectorAll('form,input,button,select,option,time,svg,path')].map(e=>[e.tagName,e.getAttribute('class'),e.getAttribute('aria-label'),e.getAttribute('d'),e.value??null])}));})()")
  await evaluate("data.projects=[{id:'example-project',name:'合成项目',status:'active'}];data.tasks=[{...defaultRow(),id:'vue-fixture',title:'【跟进引导】合成 <b>任务</b>',projectId:'example-project',date:today}];saveWorkspace();setBoardFilters('*','*');navigate('board');window.boardVueImpl=window.NiumaBoardUI;")
  assert.equal(await evaluate("Boolean(document.querySelector('[data-vue-board-grid]'))"), true)
  assert.equal(await evaluate("document.querySelector('[data-board-task=vue-fixture] b')===null"), true)
  for (const width of [1440, 800, 390]) {
    await viewport(width)
    const migrated = await snapshot()
    await evaluate("window.NiumaBoardUI=undefined;renderPanel();")
    const baseline = await snapshot()
    assert.match(migrated[0].title,/截止 今天/)
    const normalizeDateLabel=rows=>rows.map(row=>({...row,title:row.title.replace(/(^|\n)截止 /gu,'$1')}))
    assert.deepEqual(normalizeDateLabel(migrated), normalizeDateLabel(baseline), 'Original layout and controls at width ' + width)
    await evaluate("window.NiumaBoardUI=window.boardVueImpl;renderPanel();")
  }
  await checkCatalogParity(evaluate,viewport)
  await viewport(1440)
  const moved = await evaluate("(() => {const t=document.querySelector('[data-board-task=vue-fixture]');const d=new DataTransfer();t.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:d}));document.querySelector('[data-board-stage=done]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:d}));return document.querySelector('[data-board-task=vue-fixture]').closest('[data-board-stage]').dataset.boardStage})()")
  assert.equal(moved, 'done')
  assert.equal(await evaluate("document.querySelector('[data-task-stage=vue-fixture]').value"), 'done')
  await evaluate("(() => { const s=document.querySelector('[data-task-stage=vue-fixture]');s.value='waiting';s.dispatchEvent(new Event('change',{bubbles:true})); })()")
  assert.equal(await evaluate("data.tasks.find(t=>t.id==='vue-fixture').stage"), 'waiting')
  await evaluate("(() => { const form=document.querySelector('[data-board-add=doing]');form.elements.title.value='合成快捷任务';form.requestSubmit(); })()")
  assert.equal(await evaluate("data.tasks.filter(t=>t.title==='合成快捷任务'&&t.stage==='doing').length"), 1)
  await evaluate("(() => { const s=document.querySelector('#board-project');s.value='example-project';s.dispatchEvent(new Event('change',{bubbles:true})); })()")
  assert.equal(await evaluate("document.querySelectorAll('[data-board-task]').length"), 1)
  assert.equal(await evaluate("document.activeElement.id === 'board-project' || Boolean(document.activeElement.closest('.ui-control')?.querySelector('#board-project'))"), true)
  await evaluate("document.querySelector('[data-task=vue-fixture]').click()")
  assert.equal(await evaluate("document.querySelector('#dialog').open"), true)
  await evaluate("document.querySelector('#dialog').close();navigate('today');navigate('board');")
  assert.equal(await evaluate("document.querySelectorAll('[data-vue-board-grid] [data-board-stage]').length"), 4)
  await evaluate("navigate('all');")
  assert.equal(await evaluate("typeof window.NiumaBoardUI.renderWorkbenchCore"), 'function')
  // The classic bridge clips the native select while Vue hides it. Compare
  // visible trigger text and the complete backing options separately.
  const readCore = () => evaluate(`['task-nav','project-nav','list-nav','hero','metrics','task-actions','tasks'].map(id=>{
    const el=document.getElementById(id)
    const controls=[...el.querySelectorAll('button,select,time')]
    const text=id==='task-actions'?controls.filter(n=>n.tagName==='BUTTON').map(n=>n.innerText).join(' '):el.innerText
    return [text,controls.map(n=>[
      n.className==='ui-control-native'?'':n.className,n.title,n.getAttribute('aria-label'),
      n.getAttribute('aria-pressed'),n.getAttribute('data-task'),n.value??null,
      n.tagName==='SELECT'?[n.id,n.getAttribute('aria-hidden'),[...n.options].map(o=>[o.value,o.label,o.disabled])]:null
    ])]
  })`)
  const vueAll = await readCore()
  await evaluate("['task-nav','project-nav','knowledge-nav','list-nav','hero','metrics','task-actions','tasks','calendar','milestones'].forEach(id=>window.NiumaBoardUI.unmountWorkbenchCore(document.getElementById(id)));window.NiumaBoardUI=undefined;render();")
  const classicAll = await readCore()
  const normalise = value => JSON.parse(JSON.stringify(value, (_, field) => typeof field === 'string' ? field.trim().replace(/\s+/g, ' ') : field))
  const taskTextOrderIndependent=value=>normalise(value).map(([text,controls],i)=>[i===6?text.split(' ').sort():text,controls]);
  assert.deepEqual(taskTextOrderIndependent(vueAll), taskTextOrderIndependent(classicAll), 'Task shell and list controls')
  await evaluate("window.NiumaBoardUI=window.boardVueImpl;render();document.querySelector('[data-task=vue-fixture]').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('#task-vue-editor #task-form'))"), true)
  const readForm = () => evaluate("[...document.querySelector('#task-form').querySelectorAll('input,select,textarea')].map(e=>[e.tagName,e.type,e.name,e.value,e.checked,e.required,e.disabled])")
  const vueForm=await readForm()
  await evaluate("document.querySelector('#dialog').close();window.NiumaBoardUI.unmountWorkbenchCore(document.querySelector('#task-vue-editor'));window.NiumaBoardUI=undefined;document.querySelector('[data-task=vue-fixture]').click();")
  assert.deepEqual(await readForm(), vueForm, 'Original task form values and constraints')
  await evaluate("document.querySelector('#dialog').close();window.NiumaBoardUI=window.boardVueImpl;document.querySelector('[data-task=vue-fixture]').click();")
  await evaluate("(() => {const f=document.querySelector('#task-form');f.elements.notes.value='合成任务备注';document.querySelector('#step-add').click();f.querySelector('.step-title').value='新子任务';f.requestSubmit();})()")
  await poll(()=>evaluate("data.tasks.find(t=>t.id==='vue-fixture')?.notes==='合成任务备注'"))
  assert.equal(await evaluate("data.tasks.find(t=>t.id==='vue-fixture').steps[0].title"), '新子任务')
  await evaluate("navigate('done');")
  assert.equal(await evaluate("Boolean(document.querySelector('.completion-archive'))"), true)
  await evaluate("navigate('today');")
  assert.equal(await evaluate("document.querySelectorAll('#calendar .day').length >= 28"), true)
  const fixture = await fetch(address + '/api/collab/hearing/records', {
    method: 'POST', headers: { Authorization: 'Bearer ' + fixtureHearingKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ idempotencyKey: 'test:ui-parity-hearing', title: '合成听记 <img src=x>',
      recordedAt: new Date().toISOString(), summary: '仅为浏览器验收。\\n\\n## 会议决定\\n- 要核对演示环境。' }),
  })
  assert.equal(fixture.status, 201)
  const {id:recordId}=await fixture.json()
  await evaluate('collabApi("owner/login",{key:'+JSON.stringify(fixtureOwnerKey)+'})')
  await evaluate("navigate('hearing');loadHearingRecords()")
  await poll(()=>evaluate("Boolean(document.querySelector('[data-hearing-record]'))"))
  await evaluate('document.querySelector("[data-hearing-record=\\"'+recordId+'\\"]").click()')
  await poll(()=>evaluate("Boolean(document.querySelector('#hearing-edit'))"))
  assert.equal(await evaluate("document.querySelector('.hearing-detail').innerText.includes('合成听记 <img src=x>')"), true)
  assert.equal(await evaluate("Boolean(document.querySelector('.hearing-detail img'))"), false)
  await evaluate("document.querySelector('#hearing-edit').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('#hearing-edit-form'))"), true)
  await evaluate("document.querySelector('#dialog').close()")
  await evaluate("collabApi('im/auto-create',{enabled:false})")
  await evaluate("collabApi('im/paste',{clientId:'workbench-smoke-1',text:'验收消息，使用合成内容。'})")
  await evaluate("navigate('im');showImGroup('inbox')")
  await poll(()=>evaluate("Boolean(document.querySelector('[data-im-select]'))"))
  await evaluate("document.querySelector('[data-im-select]').click()")
  assert.equal(await evaluate("document.querySelector('#advanced-panel').innerText.includes('验收消息')"), true)
  assert.equal(await evaluate("Boolean(document.querySelector('#im-search-form'))"), true)
  await evaluate("navigate('board')")
  assert.equal(await evaluate("document.querySelectorAll('[data-vue-board-grid] [data-board-stage]').length"), 4)
  await assertSettingsParity({ evaluate, viewport, poll })
  process.stdout.write('Original workbench: Vue board parity at 1440/800/390; filter, focus, task editor, drag, status, quick add, intake, settings and remount passed.\n')
} finally {
  socket?.close()
  if (child.pid && child.exitCode === null) {
    const ended = once(child, 'exit')
    child.kill()
    await ended
  }
  gateway.closeAllConnections()
  await new Promise(resolve => gateway.close(resolve))
  await rm(root, { recursive: true, force: true })
}

async function poll(check) {
  const deadline = Date.now() + 10_000
  let last
  while (Date.now() < deadline) {
    if (startupError) throw startupError
    try { const result = await check(); if (result) return result } catch (error) { last = error }
    await new Promise(resolve => setTimeout(resolve, 80))
  }
  throw Error('Chrome or workbench did not become ready', { cause: last })
}

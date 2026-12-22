import {pickerId} from './picker-parity.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../../server.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-report-parity-'))
const start = async (handler) => {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}
const gateway = await start()
const address = 'http://127.0.0.1:' + gateway.address().port
const app = createCollabServer({ dir: join(root, 'workspace'), ownerKey: 'synthetic-browser-test-credential', origin: address })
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
  await poll(() => evaluate("typeof NiumaBoardUI?.renderReports==='function'"))
  await evaluate("window.parityRenderer=window.NiumaBoardUI; data.projects=[{id:'report-project',name:'合成项目',status:'active'}];data.tasks=[{...defaultRow(),id:'report-fixture',title:'合成任务',projectId:'report-project',date:today}];saveWorkspace();navigate('reports')")
  const setInput = (selector, value) => evaluate(`(() => { const f=document.querySelector(${JSON.stringify(selector)}); f.value=${JSON.stringify(value)}; f.dispatchEvent(new Event('input',{bubbles:true})); })()`)
  await setInput('#report-text','合成正文 <img src=x>')
  assert.equal(await evaluate('reportState.text'), '合成正文 <img src=x>')
  assert.equal(await evaluate('document.querySelector(".reports-workspace img")'), null)
  await evaluate("Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async()=>{throw new Error('synthetic clipboard denial')}});document.querySelector('#copy-report').click()")
  await poll(()=>evaluate("Boolean(document.querySelector('#vue-reporting-editor #report-copy'))"))
  assert.equal(await evaluate("document.querySelector('#report-copy').value"),'合成正文 <img src=x>')
  assert.equal(await evaluate("document.querySelector('#report-copy').selectionEnd"),'合成正文 <img src=x>'.length)
  await evaluate("dialog.close();const editor=document.querySelector('#report-text');editor.setSelectionRange(0,4);reportAi.suggestion={job:makeReportJob('polish',editor,reportState),text:'确认稿'};previewReportSuggestion()")
  assert.equal(await evaluate("document.querySelector('#vue-reporting-editor #report-ai-output').value"),'确认稿')
  await evaluate("document.querySelector('#report-ai-preview').requestSubmit()")
  assert.equal(await evaluate("reportState.text"),'确认稿 <img src=x>')
  await evaluate("window.reportOriginalFetch=window.fetch;window.reportNetwork=[];window.fetch=(input,init)=>{const url=String(input);if(url.includes('im/weixin')){reportNetwork.push([url,init?.method??'GET']);return Promise.resolve(new Response(JSON.stringify({outbound:'needs-message'}),{status:200,headers:{'Content-Type':'application/json'}}))}return reportOriginalFetch(input,init)};document.querySelector('#report-week-send').click()")
  await poll(()=>evaluate("Boolean(document.querySelector('#vue-reporting-editor #im-weixin-send'))"))
  assert.equal(await evaluate("document.querySelector('#im-weixin-send textarea').readOnly"),true)
  assert.equal(await evaluate("document.querySelector('#im-weixin-send textarea').value"),'确认稿 <img src=x>')
  await poll(()=>evaluate("document.querySelector('#im-send-status').textContent.includes('ClawBot')"))
  assert.deepEqual(await evaluate("reportNetwork.map(([,method])=>method)"),['GET'])
  await evaluate("dialog.close();window.fetch=window.reportOriginalFetch")
  async function compare(selector) {
    const snapshot=()=>evaluate(`(() => { const root=document.querySelector(${JSON.stringify(selector)});return {head:root.querySelector('h1')?.textContent??'',width:root.offsetWidth,height:root.offsetHeight,controls:[...root.querySelectorAll('button,input,select,textarea')].map(e=>[${pickerId},e.tagName==="TEXTAREA"?"":e.textContent.trim(),e.value,e.hidden,getComputedStyle(e).display])}; })()`)
    for(const width of [1440,800,390]){
      await viewport(width)
      const migrated=await snapshot()
      await evaluate("window.NiumaBoardUI=undefined;renderPanel()")
      const original=await snapshot()
      assert.deepEqual(migrated,original,selector+" width "+width)
      await evaluate("window.NiumaBoardUI=window.parityRenderer;renderPanel()")
    }
  }
  await compare('.reports-workspace')
  await evaluate("document.querySelector('#report-review-step').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('[data-vue-reporting=reports] .report-review'))"),true)
  await evaluate("document.querySelector('#report-add').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('#vue-reporting-editor #report-entry-form'))"),true)
  await setInput('#report-entry-form textarea','核对记录')
  await evaluate("document.querySelector('#report-entry-form').requestSubmit()")
  assert.equal(await evaluate("reportState.extras.some(item=>item.text==='核对记录')"), true)
  await compare('.reports-workspace')
  await evaluate("navigate('review')")
  assert.equal(await evaluate("Boolean(document.querySelector('[data-vue-reporting=daily-review] #review-form'))"),true)
  await compare('.daily-review-page')
  await setInput('#review-form textarea[name=wins]','合成复盘')
  await evaluate("document.querySelector('#review-form').requestSubmit()")
  assert.equal(await evaluate("data.reviews.some(item=>item.wins==='合成复盘')"),true)
  await evaluate("document.querySelector('#review-pane-history').click()")
  assert.equal(await evaluate("document.querySelector('[data-vue-review-history] details')?.textContent.includes('合成复盘')"),true)
  await setInput('#review-query','无匹配')
  assert.equal(await evaluate("document.querySelector('#review-history-count').textContent"),'0 条')
  await evaluate("navigate('project:report-project');document.querySelector('#project-review-add').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('#vue-reporting-editor #project-review-form'))"),true)
  await setInput('#project-review-form textarea[name=wins]','合成项目复盘')
  await evaluate("document.querySelector('#project-review-form').requestSubmit()")
  assert.equal(await evaluate("data.projectReviews.some(item=>item.wins==='合成项目复盘')"),true)
  assert.equal(await evaluate("document.querySelector('[data-vue-reporting=project-review] details')?.textContent.includes('合成项目复盘')"),true)
  await evaluate("navigate('today');navigate('reports')")
  assert.equal(await evaluate("document.querySelectorAll('[data-vue-reporting=reports]').length"),1)
  process.stdout.write('Report and daily review original layout parity at 1440/800/390; report drafts, corrections, daily save/search, project save and remount passed.\n')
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

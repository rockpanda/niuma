import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCollabServer } from '../../server.mjs'
import { createPreviewServer } from '../../database/preview-server.mjs'
import { openDatabase } from '../../database/sqlite.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-report-parity-'))
const start = async (handler) => {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}
const db=openDatabase(':memory:')
const secret='synthetic-report-browser-preview-key'
const server=createPreviewServer({db,key:secret,notificationSimulation:true,workbenchDirectory:fileURLToPath(new URL('../../dist/',import.meta.url))})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const backend='http://127.0.0.1:'+server.address().port
const gateway = await start()
const address = 'http://127.0.0.1:' + gateway.address().port
const app = createCollabServer({ dir: join(root, 'workspace'), ownerKey: 'synthetic-browser-test-credential', origin: address })
const serveOriginal=app.listeners('request')[0]
// A test-only gateway serves the original UI, routing data requests to the real SQLite preview.
gateway.on('request',(req,res)=>{
  if(!req.url.startsWith('/api/')||req.url.startsWith('/api/collab/')) return serveOriginal(req,res)
  const headers={...req.headers,host:new URL(backend).host}
  if(headers.origin) headers.origin=backend
  const outgoing=request(backend+req.url,{method:req.method,headers},result=>{
    res.writeHead(result.statusCode,result.headers);result.pipe(res)
  })
  outgoing.on('error',()=>{res.writeHead(502);res.end()})
  req.pipe(outgoing)
})
const login=await fetch(backend+'/api/session',{method:'POST',headers:{origin:backend,'content-type':'application/json'},body:JSON.stringify({key:secret})})
assert.equal(login.status,200)
const cookie=login.headers.get('set-cookie').split(';')[0]
async function api(path,body) {
  const result=await fetch(backend+path,{headers:{cookie,...(body?{origin:backend,'content-type':'application/json'}:{})},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})})
  return {status:result.status,...await result.json()}
}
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
  await poll(()=>evaluate("typeof NiumaBoardUI?.renderReports==='function'"))
  const day=await evaluate('currentDay()')
  const {project}=await api('/api/projects/create',{name:'SQLite 联调项目'})
  const task=await api('/api/tasks/create',{title:'SQLite 联调任务',projectId:project.id,dueDate:day})
  assert.equal(task.status,201)
  await evaluate(`(async()=>{window.isWorkbenchSqlite=()=>true;window.workbenchSqliteRequest=async(path,body)=>{
    const response=await fetch(path,{credentials:'same-origin',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const result=await response.json();if(!response.ok) throw Object.assign(Error(result.error),{status:response.status});return result;
  };await workbenchSqliteRequest('/api/session',{key:${JSON.stringify(secret)}});data.projects=[${JSON.stringify(project)}];navigate('reports')})()`)
  const setInput=(selector,value)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`)
  await poll(()=>evaluate("!document.querySelector('#report-text')?.readOnly"))
  assert.equal(await evaluate("document.querySelector('#report-week-generate')?.textContent.includes('更新正文')"),true)
  assert.equal(await evaluate("document.querySelector('#report-week-send')===null"),true)
  await poll(()=>evaluate("document.querySelector('#report-candidate-generate')?.disabled===false"))
  await evaluate("document.querySelector('#report-candidate-generate').click()")
  await poll(()=>evaluate("document.querySelector('#report-candidate-text')?.value.includes('SQLite 联调项目')"))
  assert.equal(await evaluate("document.querySelector('#report-text').value"),'')
  await evaluate("document.querySelector('#report-candidate-adopt').click()")
  await poll(()=>evaluate("document.querySelector('#report-text')?.value.includes('SQLite 联调任务')"))
  assert.equal((await api('/api/reports/candidate?kind=daily&day='+day)).state,'adopted')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,0)
  await setInput('#report-text','SQLite 日报手写正文')
  await poll(()=>evaluate("document.querySelector('#weekly-save-status')?.textContent==='已保存到 SQLite'"))
  let daily=await api('/api/workspace?kind=daily&day='+day)
  assert.equal(daily.report.draft.body,'SQLite 日报手写正文')
  assert.equal(daily.report.materials.items[0].taskId,task.task.id)
  await evaluate("document.querySelector('#report-week-generate').click()")
  await poll(()=>evaluate("document.querySelector('#report-text')?.value.includes('【本期工作汇总】')"))
  assert.match((await api('/api/workspace?kind=daily&day='+day)).report.draft.body,/^SQLite 日报手写正文[\s\S]*SQLite 联调任务/)
  await evaluate("document.querySelector('#report-body-undo').click()")
  await poll(()=>evaluate("document.querySelector('#report-text')?.value==='SQLite 日报手写正文'"))
  assert.equal((await api('/api/workspace?kind=daily&day='+day)).report.draft.body,'SQLite 日报手写正文')

  assert.equal(await evaluate("Boolean(document.querySelector('.report-split-grid #report-text')&&document.querySelector('.report-split-grid .report-review'))"),true)
  await poll(()=>evaluate("document.querySelector('.report-review')?.textContent.includes('SQLite 联调任务')"))
  await evaluate("document.querySelector('#weekly-update').click()")
  await poll(()=>evaluate("document.querySelector('.report-period-bar')?.textContent.includes('正文未改动')"))
  await evaluate("(()=>{const s=document.querySelector('#report-type');s.value='week';s.dispatchEvent(new Event('change',{bubbles:true}))})()")
  await poll(()=>evaluate("document.querySelector('#report-text')&&!document.querySelector('#report-text').readOnly"))
  await setInput('#report-text','SQLite 周报手写正文')
  await poll(()=>evaluate("document.querySelector('#weekly-save-status')?.textContent==='已保存到 SQLite'"))
  // Background generation leaves the manual draft untouched.
  assert.equal((await api('/api/reports/candidate',{action:'generate',kind:'weekly',day})).state,'ready')
  await evaluate("document.querySelector('#report-candidate-refresh').click()")
  await poll(()=>evaluate("document.querySelector('#report-candidate-text')?.value.includes('SQLite 联调任务')"))
  assert.equal(await evaluate("document.querySelector('#report-candidate-adopt')?.disabled"),true)
  await viewport(390)
  await poll(()=>evaluate("document.querySelector('.report-candidate-card').getBoundingClientRect().width>0"))
  assert.equal(await evaluate("document.querySelector('.report-candidate-card').scrollWidth<=document.querySelector('.report-candidate-card').clientWidth+1"),true)
  await viewport(1360)
  await evaluate("document.querySelector('#report-candidate-discard').click()")
  await poll(()=>evaluate("document.querySelector('.report-candidate-header')?.textContent.includes('已忽略')"))
  const weekly=await api('/api/workspace?kind=weekly&day='+day)
  assert.equal(weekly.report.draft.body,'SQLite 周报手写正文')
  assert.equal(weekly.report.materials.items[0].taskId,task.task.id)
  const newer=await api('/api/reports/save',{kind:'weekly',day,body:'另一个窗口保存的版本',expectedRevision:weekly.report.draft.revision})
  assert.equal(newer.status,200)
  await setInput('#report-text','旧窗口待保留版本')
  await poll(()=>evaluate("document.querySelector('#weekly-save-status')?.textContent.includes('未覆盖服务器')"))
  assert.equal(await evaluate("document.querySelector('#report-text').value"),'旧窗口待保留版本')
  assert.equal((await api('/api/workspace?kind=weekly&day='+day)).report.draft.body,'另一个窗口保存的版本')
  await evaluate("navigate('review')")
  await poll(()=>evaluate("document.querySelector('#review-form button:not([type=button])')?.disabled===false"))
  await setInput('#review-form textarea[name=wins]','SQLite 每日复盘')
  await evaluate("document.querySelector('#review-form').requestSubmit()")
  await poll(()=>evaluate("document.querySelector('.review-save-state')?.textContent==='已保存到 SQLite'"))
  const dailyQuery='/api/reviews?kind=daily&from='+day+'&to='+day
  const read=await api(dailyQuery), old=read.items[0]
  assert.equal(old.body.wins,'SQLite 每日复盘')
  await evaluate("document.querySelector('#review-pane-history').click()")
  await poll(()=>evaluate("document.querySelector('.review-history-results details')?.textContent.includes('SQLite 每日复盘')"))
  await evaluate("document.querySelector('#review-pane-write').click()")
  const fresh=await api('/api/reviews/save',{id:old.id,kind:'daily',occurredOn:day,body:{...old.body,wins:'另一个窗口修改的复盘'},expectedBody:old.body})
  assert.equal(fresh.status,200)
  await setInput('#review-form textarea[name=wins]','旧窗口复盘内容')
  await evaluate("document.querySelector('#review-form').requestSubmit()")
  await poll(()=>evaluate("document.body.textContent.includes('当前编辑未覆盖服务器')"))
  assert.equal((await api(dailyQuery)).items[0].body.wins,'另一个窗口修改的复盘')
  await evaluate(`navigate('project:'+ ${JSON.stringify(project.id)})`)
  await poll(()=>evaluate("document.querySelector('#project-review-add')?.disabled===false"))
  await evaluate("document.querySelector('#project-review-add').click()")
  await setInput('#project-review-form textarea[name=wins]','SQLite 项目复盘')
  await evaluate("document.querySelector('#project-review-form').requestSubmit()")
  await poll(()=>evaluate("document.querySelector('.project-review-section details')?.textContent.includes('SQLite 项目复盘')"))
  assert.equal((await api('/api/reviews?kind=project&projectId='+project.id)).items[0].body.wins,'SQLite 项目复盘')
  assert.equal(await evaluate("JSON.parse(localStorage.getItem(key)||'{}').reportDrafts?.['week-'+reportPeriod('week',currentDay()).start]?.text??null"),null)
  process.stdout.write('SQLite reporting browser: daily/weekly summaries, saved drafts, conflicts, daily/project review, no production data or send.\n')
} finally {
  socket?.close()
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    const ended = once(child, 'exit')
    child.kill()
    await ended
  }
  gateway.closeAllConnections()
  await new Promise(resolve => gateway.close(resolve))
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
  db.close()
  await rm(root, { recursive: true, force: true })
}

async function poll(check) {
  const deadline = Date.now() + 10_000
  let last
  while (Date.now() < deadline) {
    if (startupError) throw startupError
    if(child.exitCode!==null||child.signalCode!==null)throw Error("Chrome exited before workbench: "+(child.signalCode??child.exitCode))
    try { const result = await check(); if (result) return result } catch (error) { last = error }
    await new Promise(resolve => setTimeout(resolve, 80))
  }
  throw Error('Chrome or workbench did not become ready', { cause: last })
}

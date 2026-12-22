import {pickerId} from './picker-parity.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../../server.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-planning-parity-'))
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
  await poll(() => evaluate("typeof NiumaBoardUI?.renderWorkbenchPlanning==='function'"))
  await evaluate('window.history.replaceState(null,"","/");')
  const evaluatePage = () => evaluate(`(() => {
    const panel=document.querySelector('#advanced-panel');
    return [...panel.querySelectorAll('.page-heading,.week-plan,.planner-nav,.planner-controls,.month-grid,.month-cell,.month-day,.month-more,.month-task,.timeline-grid,.timeline-slot,.timeline-event,.all-day,.planner-agenda,.agenda-row,.week-dates,.week-date,.week-agenda,.task-group,.task,.task-open,.matrix-grid,.matrix-tile,.matrix-items,.matrix-count,select,input,button,option,time')].map(e=>[
      e.tagName,e.getAttribute('class')?.trim().replace(/\\s+/g,' ')??null,${pickerId},e.innerText?.trim().replace(/\\s+/g,' '),
      e.getAttribute('aria-label'),e.getAttribute('aria-pressed'),e.getAttribute('aria-current'),e.getAttribute('data-task'),
      e.value??null,[e.offsetWidth,e.offsetHeight]
    ]);
  })()`)
  await evaluate(`(() => {
    window.planningVue=NiumaBoardUI;
    const d='2027-01-31';
    data.tasks=[
      {...defaultRow(),id:'planned-0',priority:'high',title:'合成 <em>九点</em>',date:d,time:'10:00',startDate:d,startTime:'09:00'},
      {...defaultRow(),id:'planned-1',title:'重叠',date:d,time:'11:00',startDate:d,startTime:'09:15'},
      {...defaultRow(),id:'planned-2',title:'全天工作',date:d},
      {...defaultRow(),id:'planned-3',title:'跨午夜',date:d,time:'01:30',startDate:'2027-01-30',startTime:'21:30'},
      {...defaultRow(),id:'planned-4',title:'完成',date:d,done:true,completedDate:d},
    ];
    data.customFilters=[{...emptyRule,id:'sample',name:'样例筛选',query:'重叠'}];
    saveWorkspace();
    plannerDay=d;weekDay=d;
  })()`)
  for (const width of [1440,800,390]) {
    await viewport(width)
    for (const panel of ['month','timeline','week','matrix','filters']) {
      await evaluate(`navigate(${JSON.stringify(panel)}); plannerDay='2027-01-31';weekDay='2027-01-31';renderPanel()`)
      const migrated = await evaluatePage()
      assert.ok(migrated.length)
      assert.equal(await evaluate("Boolean(mountedPlanningPanel)"), true)
      assert.equal(await evaluate("document.querySelector('[data-task=planned-0] em')===null"), true)
      await evaluate("window.NiumaBoardUI=undefined;renderPanel();")
      const original = await evaluatePage()
      assert.equal(migrated.length,original.length, 'Original control count: '+panel+' at width '+width)
      migrated.forEach((node,index)=>assert.deepEqual(node,original[index], 'Original layout and controls: '+panel+' at width '+width+' row '+index))
      await evaluate("window.NiumaBoardUI=window.planningVue;renderPanel();")
    }
  }
  await viewport(1440)
  await evaluate("navigate('month');plannerDay='2027-01-31';renderPanel();document.querySelector('#planner-next').click()")
  assert.equal(await evaluate('plannerDay'), '2027-02-28')
  await evaluate("document.querySelector('#planner-prev').click();plannerDay='2027-01-31';renderPanel();")
  await evaluate(`(() => {const input=document.querySelector('#planner-filter');input.value='saved:sample';input.dispatchEvent(new Event('change',{bubbles:true}));})()`)
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.month-task'),el=>el.dataset.task)"), ['planned-1'])
  await evaluate("plannerFilter='';navigate('timeline');plannerDay='2027-01-31';renderPanel()")
  assert.equal(await evaluate("document.querySelectorAll('.timeline-slot').length"), 24)
  assert.equal(await evaluate("document.querySelector('.timeline-event[data-task=planned-0]').style.getPropertyValue('--top')"), '37.5%')
  assert.equal(await evaluate("document.querySelector('.timeline-event[data-task=planned-1]').style.getPropertyValue('--lane')"), '50%')
  await evaluate("document.querySelector('[data-planner-hour=\"23\"]').click()")
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#dialog input[name=startDate],#dialog input[name=startTime],#dialog input[name=date],#dialog input[name=time]'),n=>[n.name,n.value]).sort()"),
    [['date','2027-02-01'],['startDate','2027-01-31'],['startTime','23:00'],['time','00:00']])
  await evaluate("document.querySelector('#dialog').close();navigate('week');weekDay='2027-01-31';renderPanel();document.querySelector('#week-next').click();")
  assert.equal(await evaluate('weekDay'), '2027-02-07')
  await evaluate("document.querySelector('#week-prev').click();document.querySelector('[data-task=planned-0]').click()")
  assert.equal(await evaluate("document.querySelector('#dialog').open"), true)
  await evaluate("document.querySelector('#dialog').close();navigate('today');")
  assert.equal(await evaluate("Boolean(mountedPlanningPanel)"), false)
  await evaluate("navigate('filters');document.querySelector('#new-custom-filter').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('[data-vue-filter-form] #custom-filter-form'))"), true)
  assert.equal(await evaluate("document.querySelector('#custom-filter-form [name=from]').disabled"), true)
  await evaluate(`(() => {
    const f=document.querySelector('#custom-filter-form');
    f.elements.name.value='验证 Vue 筛选';
    f.elements.query.value='重叠';
    f.elements.dateMode.value='range';
    f.elements.dateMode.dispatchEvent(new Event('change',{bubbles:true}));
    f.elements.from.value='2027-01-30';
    f.elements.to.value='2027-01-31';
    f.requestSubmit();
  })()`)
  assert.equal(await evaluate("data.customFilters.find(rule=>rule.name==='验证 Vue 筛选')?.from"), '2027-01-30')
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#advanced-panel .task-open'),el=>el.dataset.task)"), ['planned-1'])
  await evaluate("document.querySelector('#edit-custom-filter').click()")
  assert.equal(await evaluate("document.querySelector('#custom-filter-form [name=dateMode]').value"), 'range')
  await evaluate("document.querySelector('#delete-custom-filter').click()")
  assert.equal(await evaluate("data.customFilters.some(rule=>rule.name==='验证 Vue 筛选')"), false)
  process.stdout.write('Original workbench: Vue calendar, timeline, weekly plan, quadrant and filter parity at 1440/800/390; date navigation, saved filters, overlapping timeline, midnight task creation, filter creation/edit/delete and unmount passed.\n')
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

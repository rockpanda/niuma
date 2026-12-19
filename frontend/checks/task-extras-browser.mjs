import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../../server.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-task-extras-parity-'))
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
  await poll(() => evaluate("typeof NiumaBoardUI?.renderWorkbenchTaskTags==='function' && typeof NiumaBoardUI?.renderWorkbenchTaskAttachments==='function'"))
  await evaluate('window.history.replaceState(null,"","/");')
  await evaluate(`(() => {
    window.extrasUI=NiumaBoardUI;
    data.tasks=[
      {...defaultRow(),id:'extras-task',title:'编辑样例',tags:'已用标签',attachments:[{id:'old-file',name:'历史 <em>附件</em>.txt',size:45,type:'text/plain'}]},
      {...defaultRow(),id:'tag-seed',title:'标签目录',tags:'可选标签，技术支持'}
    ];
    saveWorkspace();
  })()`)
  const open = () => evaluate("taskEditor(data.tasks.find(t=>t.id==='extras-task'));document.querySelector('.task-tag-toggle').click()")
  const snapshot = () => evaluate(`(() => [...document.querySelectorAll('#task-tag-options [role=option],#editor-files .attachment-row,#editor-files button')].map(e=>[
    e.tagName,e.className,e.id,e.innerText.trim().replace(/\\s+/g,' '),e.getAttribute('aria-selected'),
    e.getAttribute('aria-label'),e.getAttribute('data-tag-option'),e.getAttribute('data-remove-file'),
    e.getAttribute('data-download-file'),e.offsetWidth,e.offsetHeight
  ]))()`)
  for (const width of [1440,390]) {
    await viewport(width)
    await open()
    const migrated = await snapshot()
    assert.equal(migrated.length,5,JSON.stringify(migrated))
    assert.equal(await evaluate("Boolean(document.querySelector('#task-tag-options')._vnode&&document.querySelector('#editor-files')._vnode)"), true)
    assert.equal(await evaluate("document.querySelector('#editor-files em')===null"),true)
    await evaluate("window.NiumaBoardUI={...extrasUI,renderWorkbenchTaskTags:undefined,renderWorkbenchTaskAttachments:undefined};")
    await open()
    assert.deepEqual(migrated,await snapshot(),'Task extras preserve original controls and widths at '+width)
    await evaluate("window.NiumaBoardUI=window.extrasUI;")
  }
  await open()
  await evaluate(`(() => {
    const input=document.querySelector('#task-tag-input');
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
  })()`)
  assert.equal(await evaluate("document.querySelector('[data-tag-option]').getAttribute('aria-selected')"),'true')
  await evaluate("document.querySelector('#task-tag-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))")
  assert.match(await evaluate("document.querySelector('#task-tag-input').value"),/^已用标签，.+$/)
  assert.equal(await evaluate("document.querySelector('#task-tag-options').hidden"),true)
  await evaluate(`(() => {
    const input=document.querySelector('#task-tag-input');
    input.value+='，新增标签';
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`)
  assert.equal(await evaluate("document.querySelector('#task-tag-options button').innerText"),'新建标签：新增标签')
  await evaluate("document.querySelector('#task-tag-options button').click()")
  assert.match(await evaluate("document.querySelector('#task-tag-input').value"),/新增标签$/)
  await evaluate(`(() => {
    const input=document.querySelector('#editor-file-add');
    const selected=new DataTransfer();
    selected.items.add(new File(['synthetic-local-text'],'替换附件.txt',{type:'text/plain'}));
    input.files=selected.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`)
  assert.equal(await evaluate("document.querySelectorAll('#editor-files .attachment-row').length"),2)
  await evaluate("document.querySelector('[data-remove-file=old-file]').click()")
  assert.equal(await evaluate("document.querySelectorAll('#editor-files .attachment-row').length"),1)
  await evaluate("document.querySelector('#task-form').requestSubmit()")
  await poll(()=>evaluate("!document.querySelector('#dialog').open&&data.tasks.find(t=>t.id==='extras-task').attachments[0]?.name==='替换附件.txt'"))
  await poll(()=>evaluate("!document.querySelector('#editor-files')?._vnode"))
  assert.match(await evaluate("data.tasks.find(t=>t.id==='extras-task').tags"),/新增标签/)
  await open()
  await evaluate(`window.downloadEvidence=null;downloadBlob=async (blob,name)=>{window.downloadEvidence=[name,await blob.text()]};document.querySelector('[data-download-file]').click();`)
  assert.deepEqual(await poll(()=>evaluate('window.downloadEvidence')),['替换附件.txt','synthetic-local-text'])
  await evaluate("document.querySelector('#dialog').close()")
  await poll(()=>evaluate("!document.querySelector('#task-tag-options')?._vnode&&!document.querySelector('#editor-files')?._vnode"))
  process.stdout.write('Original task details: tag and attachment geometry match at 1440/390; ARIA keyboard selection, new tag, replacement, persisted bytes and unmount passed.\n')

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

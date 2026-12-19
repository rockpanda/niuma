import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../../server.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-collab-parity-'))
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
  await command('Page.navigate', { url: address })
  await poll(() => evaluate("typeof NiumaBoardUI?.renderBoardGrid==='function'"))
  await evaluate('window.history.replaceState(null,"","/");')

  await evaluate("navigate('collab');")
  await poll(() => evaluate("Boolean(document.querySelector('[data-vue-owner-collab] #collab-login'))"))
  await evaluate("document.querySelector('#collab-key').value='synthetic-browser-test-credential'; document.querySelector('#collab-login').requestSubmit();")
  await poll(() => evaluate("Boolean(document.querySelector('#collab-compose'))"))
  await evaluate("data.tasks=[{...defaultRow(),id:'collab-fixture',title:'合成协作任务'}]; saveWorkspace();document.querySelector('#collab-compose').click();")
  assert.equal(await evaluate("Boolean(document.querySelector('[data-vue-collab-dialog] #collab-compose-form'))"),true)
  await evaluate("(() => {const form=document.querySelector('#collab-compose-form');form.elements.guestName.value='合成访客';form.elements.detail.value='合成 <b>详情</b>';form.requestSubmit();})()")
  await evaluate("document.querySelector('#collab-confirm').requestSubmit();")
  await poll(() => evaluate("Boolean(document.querySelector('#collab-proof'))"))
  const url = await evaluate("document.querySelector('#collab-link').value")
  const proof = await evaluate("document.querySelector('#collab-proof').value")
  await command('Page.navigate',{url})
  await poll(() => evaluate("Boolean(document.querySelector('#invite-section:not([hidden])'))"))
  await evaluate("document.querySelector('#invite-proof').value="+JSON.stringify(proof)+";document.querySelector('#invite-form button').click();")
  await poll(() => evaluate("Boolean(document.querySelector('#guest-requests textarea'))"))
  assert.equal(await evaluate("document.querySelector('#guest-requests .collab-message').textContent"),'合成 <b>详情</b>')
  assert.equal(await evaluate("document.querySelector('#guest-requests .collab-message b')===null"),true)
  await evaluate("document.querySelector('#guest-requests textarea').value='已核对';document.querySelector('#guest-requests button').click();")
  await poll(() => evaluate("document.querySelector('#guest-requests')?.textContent.includes('已提交结果')"))
  assert.match(await evaluate("document.querySelector('#guest-requests').textContent"),/已核对/)
  await command('Page.navigate',{url:address})
  await poll(() => evaluate("typeof NiumaBoardUI?.renderCollaborationDialog==='function'&&typeof navigate==='function'"))
  await evaluate("navigate('collab');refreshCollab();")
  await poll(() => evaluate("Boolean(document.querySelector('[data-collab-result]'))"))
  await evaluate("document.querySelector('[data-collab-result]').click();")
  assert.equal(await evaluate("document.querySelector('[data-vue-collab-dialog] #collab-result-text').value"),'已核对')
  await evaluate("document.querySelector('#collab-writeback').click();")
  await poll(() => evaluate("data.tasks.find(t=>t.id==='collab-fixture')?.notes.includes('已核对')"))
  console.log('Owner and guest collaboration verified')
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

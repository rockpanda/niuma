import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../../server.mjs'

const root = await mkdtemp(join(tmpdir(), 'niuma-board-parity-'))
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

  await poll(() => evaluate("typeof NiumaBoardUI?.renderTemplateOrganizer==='function'"))
  await evaluate("navigate('templates');")
  await poll(() => evaluate("document.querySelectorAll('#template-vue-organizer .template-card').length>0"))
  await evaluate("document.querySelector('[data-template]').click();")
  assert.equal(await evaluate("document.querySelector('#dialog').open"), true)
  await evaluate("document.querySelector('#dialog').close();editTemplate();")
  assert.equal(await evaluate("document.activeElement.name"),'templateName')
  await evaluate("(() => {const form=document.querySelector('[data-vue-organizer-dialog] #template-form');form.elements.templateName.value='合成模板';form.elements.dueAfter.value='0';form.elements.steps.value='样本子任务';form.requestSubmit();})()")
  await poll(() => evaluate("document.querySelectorAll('#template-vue-organizer [data-edit-template]').length===1"))
  await evaluate("document.querySelector('[data-edit-template]').click();")
  assert.equal(await evaluate("document.querySelector('#template-form').elements.dueAfter.value"),'0')
  await evaluate("document.querySelector('#delete-template').click();navigate('notes');")
  assert.equal(await evaluate("Boolean(document.querySelector('#note-vue-organizer #note-quick'))"),true)
  await evaluate("(() => {const form=document.querySelector('#note-quick');form.elements.title.value='合成 <b>灵感</b>';form.requestSubmit();})()")
  assert.equal(await evaluate("document.querySelector('#note-results h3').textContent"),'合成 <b>灵感</b>')
  assert.equal(await evaluate("document.querySelector('#note-results h3 b')===null"),true)
  await evaluate("(() => {const q=document.querySelector('#note-query');q.focus();q.value='不匹配';q.dispatchEvent(new Event('input',{bubbles:true}));})()")
  assert.equal(await evaluate("document.querySelector('#note-results').textContent"),'没有匹配的记录')
  assert.equal(await evaluate("document.activeElement.id"),'note-query')
  await evaluate("document.querySelector('#note-categories').click();")
  await evaluate("(() => {const form=document.querySelector('[data-vue-organizer-dialog] #note-category-add');form.elements.categoryName.value='合成分类';form.requestSubmit();})()")
  await evaluate("document.querySelector('[aria-label=\"重命名分类 合成分类\"]').click();")
  await evaluate("(() => {const form=document.querySelector('[data-vue-organizer-dialog] #note-category-edit');form.elements.categoryName.value='改名分类';form.requestSubmit();})()")
  await evaluate("document.querySelector('#dialog').close();document.querySelector('#note-add').click();")
  await evaluate("(() => {const form=document.querySelector('[data-vue-organizer-dialog] #note-form');form.elements.title.value='合成备注';form.elements.url.value='https://example.invalid/note';form.elements.text.value='需要保留';form.elements.noteType.value=[...form.elements.noteType.options].find(o=>o.text==='改名分类').value;form.requestSubmit();})()")
  assert.equal(await evaluate("document.querySelector('#note-results h3').textContent"),'合成备注')
  await evaluate("document.querySelector('[data-edit-note]').click();")
  assert.equal(await evaluate("document.querySelector('#note-form').elements.text.value"),'需要保留')
  await evaluate("document.querySelector('#note-delete').click();document.querySelector('#note-categories').click();document.querySelector('[aria-label=\"删除分类 改名分类\"]').click();")
  await evaluate("document.querySelector('[data-vue-organizer-dialog] #note-category-edit').requestSubmit();document.querySelector('#dialog').close();")
  await evaluate("data.tasks=[{...defaultRow(),id:'reminder-fixture',title:'合成提醒',date:shifted(-1),reminder:'due'}];saveWorkspace();document.querySelector('#reminder-open').click();")
  assert.equal(await evaluate("Boolean(document.querySelector('[data-vue-reminders] [data-task=reminder-fixture]'))"),true)
  assert.equal(await evaluate("Boolean(document.querySelector('[data-remind-weixin]'))"),true)
  await evaluate("document.querySelector('[data-read-alert]').click();")
  assert.equal(await evaluate("document.querySelector('[data-read-alert]')===null"),true)
  assert.match(await evaluate("document.querySelector('[data-vue-reminders] small').textContent"),/已读/)
  process.stdout.write('Original workbench: Vue organizer template/apply/edit/delete, notes/escaping/search/focus/edit, category/add/rename/delete and reminders/read passed.\n')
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

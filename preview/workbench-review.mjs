import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCollabServer } from '../server.mjs'

const input = process.argv.slice(2)
const portArg = input.find(arg => arg.startsWith('--port='))
const port = portArg === undefined ? 64131 : Number(portArg.slice(7))
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 64034 || port === 64130 ||
    input.some(arg => arg !== portArg && arg !== '--no-open')) {
  process.stderr.write('用法：node preview/workbench-review.mjs [--no-open] [--port=64131]。不能使用正式端口或上一版验收端口。\n')
  process.exit(2)
}
const base = 'http://127.0.0.1:' + port
const dir = await mkdtemp(join(tmpdir(), 'niuma-workbench-review-'))
const key = randomBytes(9).toString('base64url')
const meetingKey = randomBytes(32).toString('base64url')
// Never read the machine's real workspace, environment secrets, connected services or bindings.
const app = createCollabServer({
  dir, ownerKey: key, origin: base, loopbackReview: true,
  env: { NIUMA_BIND: '127.0.0.1', NIUMA_DESKTOP_PERSONAL: '1', NIUMA_HEARING_TOKEN: meetingKey },
  fetcher: async () => { throw Error('前端验收禁用外部通道，不会发出真实通知。') },
  imSocket: class BlockedReviewSocket { constructor() { throw Error('前端验收禁用外部通道。') } },
})
async function clean() {
  await rm(dir, { recursive: true, force: true })
}
app.once('error', async error => {
  await clean()
  process.stderr.write(error.code === 'EADDRINUSE' ? '验收端口已占用。请关闭旧验收窗口，或使用 --port=64132。\n' : '验收服务启动失败。\n')
  process.exitCode = 1
})
app.once('close', () => { void clean() })
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
  app.close()
  app.closeAllConnections()
})
async function seedReview() {
  const json = { 'Content-Type': 'application/json' }
  const recordedAt = new Date().toISOString()
  const result = await fetch(base + '/api/collab/hearing/records', {
    method: 'POST', redirect: 'error', headers: { ...json, Authorization: 'Bearer ' + meetingKey },
    body: JSON.stringify({ idempotencyKey: 'demo:hearing-record', title: '示例：云平台方案交流',
      recordedAt, summary: '本次仅用合成内容验收听记功能。\n\n## 讨论要点\n- 先确认客户的可观测性需求。\n\n## 会议决定\n- 整理演示环境和交付清单，下次交流前核对。' }),
  })
  if (!result.ok) throw Error('无法加载示例纪要')
  const session = await fetch(base + '/api/collab/owner/login', {
    method: 'POST', redirect: 'error', headers: { ...json, Origin: base }, body: JSON.stringify({ key }),
  })
  if (!session.ok) throw Error('无法初始化验收会话')
  const cookie = session.headers.get('set-cookie')?.split(';')[0]
  const message = await fetch(base + '/api/collab/im/paste', {
    method: 'POST', redirect: 'error', headers: { ...json, Origin: base, Cookie: cookie },
    body: JSON.stringify({ clientId: 'demo:im-message', text: '示例：请核对云平台演示环境和交付清单。' }),
  })
  if (!message.ok) throw Error('无法加载示例消息')
}

app.listen(port, '127.0.0.1', async () => {
  try { await seedReview() } catch { console.warn('示例服务数据未全部加载，仍可查看和编辑本机验收界面。') }
  console.log('牛马罗盘 · 原界面工程化验收：' + base + '/')
  console.log('临时预览口令：' + key)
  console.log('仅用验收数据，外部通道禁用。退出请按 Ctrl+C。')
  if (process.platform === 'darwin' && !input.includes('--no-open')) {
    const open = spawn('/usr/bin/open', [base + '/'], { stdio: 'ignore' })
    open.on('error', () => {})
  }
})

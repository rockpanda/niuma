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
// Never read the machine's real workspace, environment secrets, connected services or bindings.
const app = createCollabServer({
  dir, ownerKey: key, origin: base, loopbackReview: true,
  env: { NIUMA_BIND: '127.0.0.1', NIUMA_DESKTOP_PERSONAL: '1' },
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
app.listen(port, '127.0.0.1', () => {
  console.log('牛马罗盘 · 原界面工程化验收：' + base + '/')
  console.log('临时预览口令：' + key)
  console.log('仅用验收数据，外部通道禁用。退出请按 Ctrl+C。')
  if (process.platform === 'darwin' && !input.includes('--no-open')) {
    const open = spawn('/usr/bin/open', [base + '/'], { stdio: 'ignore' })
    open.on('error', () => {})
  }
})

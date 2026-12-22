import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createCollabServer } from '../server.mjs'

test('原界面验收模式只允许回环；生产仍拒绝短口令', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'niuma-review-auth-test-'))
  const env = { NIUMA_BIND: '127.0.0.1', NIUMA_DESKTOP_PERSONAL: '1' }
  const ownerKey = 'reviewKey_12'
  const gateway = createServer().listen(0, '127.0.0.1')
  await once(gateway, 'listening')
  t.after(async () => {
    gateway.closeAllConnections()
    await new Promise(resolve => gateway.close(resolve))
    await rm(dir, { recursive: true, force: true })
  })
  const origin = 'http://127.0.0.1:' + gateway.address().port
  assert.throws(() => createCollabServer({ dir, ownerKey, origin, env }), /24/)
  assert.throws(() => createCollabServer({ dir, ownerKey, origin: 'https://demo.example.org', env, loopbackReview: true }), /回环/)
  assert.throws(() => createCollabServer({ dir, ownerKey, origin, env: { ...env, NIUMA_BIND: '0.0.0.0' }, loopbackReview: true }), /回环/)
  const app = createCollabServer({ dir, ownerKey, origin, env, loopbackReview: true })
  gateway.on('request', app.listeners('request')[0])
  const html = await (await fetch(origin)).text()
  assert.match(html, /data-workbench-review="true"/)
  assert.match(html, /<script defer src="workbench-board\.js"/)
  assert.doesNotMatch(html, /data-niuma-desktop/)
  assert.equal((await fetch(origin + '/workbench-board.js')).status, 200)
  const login = await fetch(origin + '/api/collab/owner/login', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: ownerKey }),
  })
  assert.equal(login.status, 200)
  assert.match(login.headers.get('set-cookie'), /HttpOnly/)
})

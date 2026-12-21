import test from 'node:test'
import assert from 'node:assert/strict'
import {reportCommands,reportBodyNotice} from '../frontend/src/api/report-commands.ts'
test('report commands use a revision-checked context and a separate one-time AI authorization token',()=>{
  const context={kind:'weekly',day:'2026-12-20',expectedRevision:4}
  assert.deepEqual(reportCommands.body(context,'refresh'),{path:'/api/reports/body-update',body:{...context,action:'refresh'}})
  assert.deepEqual(reportCommands.body(context,'undo').body,{...context,action:'undo'})
  assert.deepEqual(reportCommands.prepare(context).body,{...context,action:'prepare'})
  assert.deepEqual(reportCommands.assist(context,'expand',2,7).body,{...context,action:'prepare-assist',mode:'expand',start:2,end:7})
  assert.deepEqual(reportCommands.generate('once').body,{action:'generate',token:'once'})
  assert.deepEqual(reportCommands.apply('once').body,{action:'apply',token:'once'})
  assert.match(reportBodyNotice('updated',true),/保留人工文字/)
  assert.match(reportBodyNotice('empty'),/正文未改/)
})

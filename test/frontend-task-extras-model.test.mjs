import test from 'node:test'
import assert from 'node:assert/strict'
import {taskExtras,taskExtrasPayload,taskRepeatOptions,taskReminderOptions} from '../frontend/src/workbench/core/task-extras-model.ts'
test('task extras preserve stored identities and optional reminders without presetting time',()=>{
 const fields={tags:' 合规 ',repeat:'weekly',steps:[{id:'first',title:'核对',done:true,alert:'2026-12-21T08:30'},{id:'second',title:'汇报',done:false}],reminders:[{id:'r1',kind:'at',at:'2026-12-21T11:00'},{id:'r2',kind:'due',at:''}]}
 const editor=taskExtras(undefined,fields)
 assert.deepEqual(editor.steps[1],{id:'second',title:'汇报',done:false,date:'',time:''})
 assert.deepEqual(taskExtrasPayload(editor,'','2026-12-21'),{...fields,tags:'合规'})
 assert.throws(()=>taskExtrasPayload(editor,'',''),/截止日期/)
 editor.steps[0].time=''
 assert.throws(()=>taskExtrasPayload(editor,'','2026-12-21'),/子任务提醒/)
 editor.steps[0].date=''
 assert.equal(taskExtrasPayload(editor,'','2026-12-21').steps[0].alert,undefined)
 editor.reminders[0].time=''
 assert.throws(()=>taskExtrasPayload(editor,'','2026-12-21'),/指定提醒/)
 assert.equal(taskRepeatOptions.length,5)
 assert.equal(taskReminderOptions.length,9)
})

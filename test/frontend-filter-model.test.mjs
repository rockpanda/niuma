import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyFilter,presetFilters,filterEntries,resolveFilter,filterFormModel,filterWrite} from '../frontend/src/workbench/planning/filter-model.ts'
import {calendarRuleMatches} from '../frontend/src/workbench/planning/schedule-model.ts'
test('the same filter identifiers, built-in rules and fields drive routed and classic workbenches',()=>{
  const rule={...emptyFilter(),name:' 川航任务 ',query:' 川航 ',tag:' 合规 ',dateMode:'range',from:'2026-12-01',to:'2026-12-31',attachment:true,list:'list:removed',id:'sample',revision:3}
  assert.equal(presetFilters().length,6)
  assert.equal(filterEntries([rule],false).length,8)
  assert.ok(!filterEntries([rule],true).some(option=>option.value==='preset:undated'))
  assert.deepEqual(resolveFilter([rule],'open'),resolveFilter([rule],'preset:open'))
  assert.deepEqual(resolveFilter([rule],'saved:sample'),rule)
  assert.equal(resolveFilter([],'saved:sample'),undefined)
  assert.ok(filterFormModel(rule,[],true).selects[0].options.some(([id,label])=>id===rule.list&&label==='已删除的清单'))
  assert.deepEqual(filterWrite(rule,rule),{...emptyFilter(),name:'川航任务',query:'川航',tag:'合规',dateMode:'range',from:rule.from,to:rule.to,attachment:true,list:rule.list,id:rule.id,expectedRevision:3})
  assert.equal(filterWrite({...rule,dateMode:'today'}).from,'')
  const task={title:'川航上线',tags:'合规',done:false,date:'2026-12-21',list:'removed',attachments:[{}]}
  assert.equal(calendarRuleMatches(task,rule,'2026-12-21'),true)
  assert.equal(calendarRuleMatches({...task,attachments:[]},rule,'2026-12-21'),false)
})

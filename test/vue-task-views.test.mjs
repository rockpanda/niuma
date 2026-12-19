import test from 'node:test'
import assert from 'node:assert/strict'
import { scopeTask, quadrantForTask } from '../frontend/src/composables/task-views.ts'

const day = '2026-12-19'
const task = (patch={}) => ({ status:'todo', listId:null, projectId:null, dueDate:null, startDate:null, completedDate:null, deletedAt:null, priority:'none', ...patch })

test('Vue 今日包含逾期、跨日安排与今天完成，不包括软删除和先前完成',()=>{
  const dueYesterday=task({dueDate:'2026-12-18'})
  const during=task({startDate:'2026-12-18',dueDate:'2026-12-20'})
  const doneToday=task({status:'done',completedDate:day})
  assert.ok([dueYesterday,during,doneToday,task({startDate:day})].every(t=>scopeTask(t,'today',day)))
  assert.ok([task(),task({deletedAt:1,dueDate:day}),task({status:'closed',dueDate:day}),task({status:'done',completedDate:'2026-12-18',dueDate:day})].every(t=>!scopeTask(t,'today',day)))
})

test('Vue 收集箱按清单而非项目归属，四象限只看未完成和实际截止日',()=>{
  assert.equal(scopeTask(task({projectId:'project-1'}),'inbox',day),true)
  assert.equal(scopeTask(task({listId:'list-1'}),'inbox',day),false)
  assert.equal(scopeTask(task({status:'done'}),'quadrants',day),false)
  assert.equal(quadrantForTask(task({priority:'high',dueDate:day}),day),'urgent-important')
  assert.equal(quadrantForTask(task({priority:'high',startDate:day}),day),'important')
  assert.equal(quadrantForTask(task({dueDate:'2026-12-18'}),day),'urgent')
  assert.equal(quadrantForTask(task({dueDate:'2026-12-20'}),day),'later')
})

test('Vue 今日在北京时间午夜滚动，当前日期不是主机的 UTC 日历日', async t => {
  const {today}=await import('../frontend/src/composables/dates.ts')
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-19T15:59:59Z')})
  const item=task({startDate:'2026-12-20'})
  assert.equal(today(),'2026-12-19')
  assert.equal(scopeTask(item,'today',today()),false)
  t.mock.timers.setTime(Date.parse('2026-12-19T16:00:00Z'))
  assert.equal(today(),'2026-12-20')
  assert.equal(scopeTask(item,'today',today()),true)
})

test('Vue 最近 7 天包含首末日与跨日重叠但不包括逾期和未安排',()=>{
  const through='2026-12-25'
  assert.equal(scopeTask(task({dueDate:through}),'upcoming',day,through),true)
  assert.equal(scopeTask(task({startDate:'2026-12-18',dueDate:'2026-12-30'}),'upcoming',day,through),true)
  assert.equal(scopeTask(task({dueDate:'2026-12-26'}),'upcoming',day,through),false)
  assert.equal(scopeTask(task({dueDate:'2026-12-18'}),'upcoming',day,through),false)
  assert.equal(scopeTask(task(),'upcoming',day,through),false)
})

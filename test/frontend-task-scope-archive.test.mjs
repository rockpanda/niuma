import test from 'node:test'
import assert from 'node:assert/strict'
import {taskOnCalendarDay,taskInWorkspaceScope} from '../frontend/src/composables/task-scope.ts'
import {scopeTask,taskViewFields} from '../frontend/src/composables/task-views.ts'
import {buildCompletedArchive,summarizeCompleted,completedWindow} from '../frontend/src/workbench/core/completed-model.ts'
const day='2027-01-03', through='2027-01-09'
const task=(patch={})=>({id:'task',title:'任务',listId:null,projectId:null,status:'todo',startDate:null,dueDate:null,dueTime:null,completedDate:null,closedAt:null,deletedAt:null,createdAt:1,...patch})
const lists=[{id:'active',name:'客户项目'},{id:'archived',name:'历史清单',archivedAt:1},{id:'removed',name:'已移除',deletedAt:1}]
const projects=[{id:'p',name:'川航'}]
const scope=(row,view)=>scopeTask(row,view,day,through,lists.find(list=>list.id===row.listId))

test('任务范围共享：归档保留完成历史，移除隐藏，收集箱与项目独立，关闭只在全部与指定清单',()=>{
  const archived=task({listId:'archived',status:'done',completedDate:day})
  assert.equal(scope(archived,'done'),true)
  assert.equal(scope(archived,'all'),false)
  assert.equal(scope(archived,'list:archived'),true)
  assert.equal(scope(archived,'today'),false)
  assert.equal(scope({...archived,listId:'removed'},'done'),false)
  assert.equal(scope({...archived,deletedAt:1},'done'),false)
  assert.equal(scope(task({projectId:'p'}),'inbox'),true)
  assert.equal(scope(task({status:'closed',projectId:'p'}),'inbox'),false)
  assert.equal(scope(task({status:'closed',listId:'active'}),'list:active'),true)
  assert.equal(scope(task({status:'closed'}),'all'),true)
  assert.equal(scope(task({status:'done'}),'quadrants'),false)
})
test('今日与日历依据实际完成日及跨日午夜边界，归档任务不混入日程',()=>{
  const cross=task({startDate:'2027-01-02',dueDate:day,dueTime:'00:00'})
  assert.equal(taskOnCalendarDay(taskViewFields(cross),day),false)
  assert.equal(taskOnCalendarDay(taskViewFields(cross),'2027-01-02'),true)
  assert.equal(taskOnCalendarDay(taskViewFields(task({dueDate:day,dueTime:'00:00'})),day),true)
  assert.equal(scope(cross,'today'),false)
  assert.equal(scope(task({dueDate:'2027-01-01'}),'today'),true)
  assert.equal(scope(task({status:'done',dueDate:day,completedDate:'2027-01-02'}),'today'),false)
  assert.equal(scope(task({status:'done',completedDate:day}),'today'),true)
  assert.equal(scope(task({dueDate:through}),'upcoming'),true)
  assert.equal(scope(task({dueDate:'2027-01-10'}),'upcoming'),false)
  for(const row of [cross,task({listId:'archived'}),task({status:'closed'}),task({status:'done',completedDate:day})]) {
    for(const view of ['today','upcoming','all','done','inbox','list:archived','date','quadrants']) {
      assert.equal(scopeTask(row,view,day,through,lists.find(list=>list.id===row.listId),day),
        taskInWorkspaceScope(taskViewFields(row),lists.find(list=>list.id===row.listId),{view,today:day,through,selectedDate:day}))
    }
  }
})
test('完成档案跨年周、月及未知完成日期，排除关闭和软删除',()=>{
  const rows=[
    task({id:'a',status:'done',listId:'archived',projectId:'p',completedDate:'2026-12-28'}),
    task({id:'b',status:'done',listId:'active',projectId:'p',completedDate:'2027-01-02'}),
    task({id:'unknown',status:'done',completedDate:null}),
    task({id:'invalid',status:'done',completedDate:'2027-02-30'}),
    task({id:'closed',status:'closed',completedDate:day}),
    task({id:'removed',status:'done',listId:'removed',completedDate:day}),
    task({id:'deleted',status:'done',deletedAt:1,completedDate:day}),
  ].map(taskViewFields)
  assert.deepEqual(completedWindow(day,'week'),['2026-12-28',day])
  assert.deepEqual(summarizeCompleted(rows,lists,projects,'project','week',day).rows.map(row=>row.id),['b','a'])
  assert.deepEqual(summarizeCompleted(rows,lists,projects,'list','month',day).rows.map(row=>row.id),['b'])
  const all=buildCompletedArchive(rows,lists,projects,{mode:'project',period:'all',group:null,page:1},day)
  assert.equal(all.model.count,4)
  assert.deepEqual(all.model.days.at(-1).rows.map(row=>row.id),['unknown','invalid'])
  assert.equal(all.model.days.at(-1).day,'')
  assert.equal(all.model.groups.find(group=>group.id==='g:p').count,2)
  assert.match(all.model.days[1].label,/2026/)
  const group=buildCompletedArchive(rows,lists,projects,{mode:'list',period:'all',group:'archived',page:1},day)
  assert.equal(group.model.title,'历史清单')
  assert.deepEqual(group.model.days[0].rows,[{id:'a',title:'任务',context:'川航'}])
})
test('完成档案全局分页、消失分组复位、页码钳制、清单与项目不混组且输入不变',()=>{
  const rows=Array.from({length:27},(_,i)=>taskViewFields(task({id:'t'+i,status:'done',listId:i<25?'active':null,
    projectId:i%2===0?'p':null,completedDate:day,createdAt:i})))
  const snapshot=structuredClone(rows)
  const state={mode:'list',period:'all',group:'active',page:3}
  const third=buildCompletedArchive(rows,lists,projects,state,day)
  assert.equal(third.model.pages,3);assert.equal(third.model.totalChosen,25)
  assert.deepEqual(third.model.days[0].rows.map(row=>row.id),['t0'])
  const remaining=buildCompletedArchive(rows.slice(0,5),lists,projects,state,day)
  assert.equal(remaining.model.page,1)
  const lost=buildCompletedArchive(rows,lists,projects,{...state,group:'missing'},day)
  assert.equal(lost.group,null);assert.equal(lost.model.page,1);assert.equal(lost.model.totalChosen,27)
  const empty=buildCompletedArchive([],lists,projects,state,day)
  assert.equal(empty.model.pages,1);assert.equal(empty.model.totalChosen,0);assert.deepEqual(empty.model.groups,[])
  assert.deepEqual(rows,snapshot)
})

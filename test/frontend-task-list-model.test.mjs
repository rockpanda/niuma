import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildTaskListGroups,taskListPage} from '../frontend/src/workbench/core/task-list-model.ts'
import {projectClassicWorkspace,classicLegacyPreferences} from '../frontend/src/workbench/workspace-projection.ts'

const context={view:'today',today:'2026-12-21',filter:'any',sort:'priority',priorityOrder:['high','medium','low','none']}
const task=(id,fields={})=>({id,done:false,priority:'none',created:1,...fields})

test('task list keeps overdue, open, completed and closed separate while respecting filters and stable sorting',()=>{
  const tasks=[task('later',{date:'2026-12-23'}),task('priority',{priority:'high'}),task('overdue',{date:'2026-12-20'}),task('done',{done:true,completedDate:'2026-12-21'}),
    task('old-done',{done:true,completedDate:'2026-12-20'}),task('closed1',{closedAt:1}),task('closed2',{closedAt:2}),task('milestone',{milestone:true})]
  const before=structuredClone(tasks)
  const group=filter=>Object.fromEntries(buildTaskListGroups(tasks,{...context,filter}).map(([id,,rows])=>[id,rows.map(row=>row.id)]))
  assert.deepEqual(group('any'),{overdue:['overdue'],open:['priority','later','milestone'],done:['done','old-done'],closed:['closed2','closed1']})
  assert.deepEqual(group('completed').done,['done'])
  assert.deepEqual(group('scheduled').open,['priority','later','milestone'])
  assert.deepEqual(group('high').open,['priority'])
  assert.deepEqual(group('milestone').open,['milestone'])
  assert.deepEqual(group('closed').closed,['closed2','closed1'])
  assert.deepEqual(tasks,before)
  const dates=buildTaskListGroups([task('late',{date:'2026-12-24'}),task('early',{date:'2026-12-22'}),task('empty')],{...context,sort:'date'})
  assert.deepEqual(dates[1][2].map(row=>row.id),['early','late','empty'])
})

test('large and collapsed groups preserve totals, and pagination includes closed tasks',()=>{
  const groups=buildTaskListGroups(Array.from({length:35},(_,i)=>task(String(i),{closedAt:i+1})),context)
  let [page]=taskListPage(groups,new Set(),new Map(),12)
  assert.equal(page.id,'closed');assert.equal(page.count,35);assert.equal(page.rows.length,12);assert.equal(page.more,12)
  ;[page]=taskListPage(groups,new Set(['closed']),new Map([['closed',24]]),12)
  assert.equal(page.rows.length,0);assert.equal(page.count,35)
  ;[page]=taskListPage(groups,new Set(),new Map([['closed',36]]),12)
  assert.equal(page.rows.length,35);assert.equal(page.more,0);assert.equal(page.show,35)
})

test('classic projection retains identity, source, schedules, attachment and revision; legacy display preference names map correctly',()=>{
 const base={id:'task-1',number:42,revision:9,title:'合成任务',priority:'high',status:'waiting',listId:'list',projectId:'project',
   dueDate:'2026-12-22',dueTime:null,startDate:'2026-12-21',startTime:null,notes:'原描述',tags:'测试',repeat:'monthly',repeatAnchor:22,
   reminders:[{id:'r',kind:'due',at:''}],steps:[{id:'s',title:'子任务',done:false,alert:''}],milestone:true,createdAt:123}
 const snapshot={lists:[{id:'list',name:'清单'}],projects:[{id:'project',name:'项目',aliases:['甲','乙']}],tasks:[base,{...base,id:'closed',number:43,status:'closed',closedAt:456}],
   taskOrigins:[{taskId:'task-1',hearingRecordId:'meeting',hearingRecordTitle:'会议'}],
   taskAttachments:[{taskId:'task-1',id:'file',name:'测试.txt',type:'text/plain',size:3}],
   taskActivities:[{taskId:'task-1',kind:'updated',detail:'board:waiting',whenAt:456},{taskId:'task-1',kind:'legacy',detail:'历史记录',whenAt:123}]}
 const original=structuredClone(snapshot)
 const projection=projectClassicWorkspace(snapshot,['#aaa'],['high','none'])
 const [row,closed]=projection.tasks
 assert.equal(row.number,42);assert.equal(row.sqliteRevision,9);assert.equal(row.stage,'waiting')
 assert.equal(row.list,'list');assert.equal(row.projectId,'project');assert.equal(row.startTime,'');assert.equal(row.time,'')
 assert.equal(row.hearingRecordId,'meeting');assert.equal(row.repeatAnchor,22);assert.deepEqual(row.reminders,base.reminders);assert.deepEqual(row.steps,base.steps)
 assert.deepEqual(row.attachments,[{id:'file',name:'测试.txt',type:'text/plain',size:3}])
 assert.deepEqual(row.activity,[{when:456,message:'更新任务：状态 → 等反馈'},{when:123,message:'历史记录'}])
 assert.equal(closed.closedAt,456);assert.equal(closed.done,false)
 assert.equal(projection.projects[0].aliases,'甲，乙');assert.equal(projection.lists[0].color,'#aaa')
 assert.deepEqual(snapshot,original)
 assert.deepEqual(classicLegacyPreferences({workspaceName:'工作',showStats:false,showSidebar:false,sort:'newest'}),{name:'工作',showMetrics:false,showSidebar:false,sort:'newest'})
 assert.deepEqual(classicLegacyPreferences(null),{})
})

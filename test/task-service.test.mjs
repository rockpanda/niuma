import assert from 'node:assert/strict';
import { test } from 'node:test';

let openDatabase, createTaskService;
try {
  ({openDatabase}=await import('../database/sqlite.mjs'));
  ({createTaskService}=await import('../database/task-service.mjs'));
} catch(error) {
  if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||!error.message.includes('node:sqlite')||Number(process.versions.node.split('.')[0])>=24) throw error;
}
const gate={skip:!openDatabase};
const fixture=t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  let next=0;
  const service=createTaskService(db,{clock:()=>Date.parse('2026-12-18T16:01:00Z'),id:()=>`test-${++next}`});
  return {db,service};
};
const expect=(task,more={})=>({expectedRevision:task.revision,...more});

test('统一建单按来源事项幂等、稳定短编号并且支持微信短编号读回',gate,t=>{
  const {db,service:s}=fixture(t);
  db.exec("INSERT INTO task_numbers VALUES('old-deleted',12)");
  const source={kind:'weixin',scope:'a',id:'message',itemKey:'item-a'};
  const a=s.create({title:'确认交付窗口',source});
  assert.equal(a.number,13);
  assert.deepEqual(s.getByNumber('#13'),a);
  assert.deepEqual(s.create({title:'重试',source}),a);
  assert.equal(s.activities(a.id).length,1);
  const b=s.create({title:'确认交付窗口',source:{...source,itemKey:'item-b'}});
  assert.equal(b.number,14);
  assert.equal(s.list().length,2);
});

test('进展自动转进行中，关闭和完成分开，以北京时间写入实际完成日',gate,t=>{
  const {service:s}=fixture(t);
  const a=s.create({title:'部署',notes:'初始要求'});
  const b=s.recordProgress(a.id,'环境已就绪',expect(a));
  assert.equal(b.status,'doing');
  assert.equal(b.notes,'初始要求');
  assert.throws(()=>s.update(a.id,{title:'旧改动'},expect(a)),{code:'CONFLICT',status:409});
  const c=s.transition(b.id,'close',expect(b,{result:'暂不做'}));
  assert.equal(c.completedDate,null);
  assert.equal(s.list().length,0);
  const d=s.transition(c.id,'complete',expect(c,{result:'补记：已部署'}));
  assert.equal(d.completedDate,'2026-12-19');
  assert.equal(d.closedAt,null);
  assert.equal(s.activities(d.id).at(-1).detail,'补记：已部署');
  const e=s.transition(d.id,'complete',expect(d,{occurredOn:'2026-12-17',result:'历史日期更正'}));
  assert.equal(e.completedDate,'2026-12-17');
  const f=s.transition(e.id,'reopen',expect(e));
  assert.equal(f.status,'todo');
  assert.equal(f.completedDate,null);
});

test('删除后不重建、仍保存原始编号，恢复后保留旧状态',gate,t=>{
  const {service:s}=fixture(t);
  const source={kind:'hearing',scope:'meeting-scope',id:'meeting',itemKey:'item'};
  const a=s.create({title:'准备材料',status:'waiting',source});
  const b=s.transition(a.id,'delete',expect(a));
  assert.equal(typeof b.deletedAt,'number');
  assert.deepEqual(s.create({title:'准备材料',source}),b);
  assert.deepEqual(s.list(),[]);
  assert.equal(s.list({includeDeleted:true})[0].number,a.number);
  assert.throws(()=>s.recordProgress(a.id,'不会写入',expect(b)),{code:'CONFLICT'});
  const c=s.transition(b.id,'restore',expect(b));
  assert.equal(c.status,'waiting');
  assert.equal(c.number,a.number);
});

test('项目与清单独立，拒绝无效时间、空标题和不存在的对象',gate,t=>{
  const {db,service:s}=fixture(t);
  db.exec("INSERT INTO projects(id,name) VALUES('p','项目'); INSERT INTO lists(id,name,archived_at) VALUES('archived','旧清单',1)");
  const a=s.create({title:'检查材料',projectId:'p',dueDate:'2026-12-25'});
  assert.equal(a.listId,null);
  assert.equal(s.list({listId:null,projectId:'p'}).length,1);
  assert.throws(()=>s.update(a.id,{listId:'archived'},expect(a)),{code:'INVALID_INPUT'});
  assert.throws(()=>s.update(a.id,{dueDate:'2026-02-30'},expect(a)),{code:'INVALID_INPUT'});
  assert.throws(()=>s.create({title:'a',dueTime:'10:00'}),{code:'INVALID_INPUT'});
  assert.throws(()=>s.create({title:'   '}),{code:'INVALID_INPUT'});
  assert.throws(()=>s.transition('missing','close',{expectedRevision:1}),{code:'NOT_FOUND'});
});

test('写活动失败时回滚任务、来源和编号',gate,t=>{
  const {db,service:s}=fixture(t);
  db.exec("CREATE TRIGGER reject_activity BEFORE INSERT ON task_activities BEGIN SELECT RAISE(ABORT,'simulated failure'); END");
  assert.throws(()=>s.create({title:'需要回滚',source:{kind:'web',scope:'owner',id:'x',itemKey:'1'}}),/simulated failure/);
  for(const name of ['tasks','task_sources','task_numbers']) assert.equal(db.prepare('SELECT COUNT(*) count FROM '+name).get().count,0);
  assert.equal(db.prepare('SELECT high_water FROM task_number_sequence').get().high_water,0);
});

test('历史已完成导入需提供实际日期；稳定 ID 只分配一次',gate,t=>{
  const {db,service:s}=fixture(t);
  db.exec("INSERT INTO task_numbers VALUES('old-id',41)");
  assert.throws(()=>s.create({id:'old-id',title:'不能复用'}),{code:'CONFLICT'});
  assert.throws(()=>s.create({title:'缺少事实',status:'done'}),{code:'INVALID_INPUT'});
  const a=s.create({id:'hearing-task-id',title:'完成测试',status:'done',completedDate:'2026-12-17',
    source:{kind:'weixin',scope:'a',id:'history',itemKey:'one'}});
  assert.equal(a.id,'hearing-task-id');
  assert.equal(a.completedDate,'2026-12-17');
  assert.equal(a.number,42);
  assert.equal(s.activities(a.id)[0].occurredAt,Date.parse('2026-12-17T00:00:00+08:00'));
  assert.throws(()=>s.create({id:a.id,title:'不是同一来源'}),{code:'CONFLICT'});
});

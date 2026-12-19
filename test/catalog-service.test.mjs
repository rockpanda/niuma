import assert from 'node:assert/strict';
import test from 'node:test';
let database,catalog;
try {
  database=await import('../database/sqlite.mjs');
  catalog=await import('../database/catalog-service.mjs');
} catch(error) {
  if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||!error.message.includes('node:sqlite')||Number(process.versions.node.split('.')[0])>=24) throw error;
}
const gate={skip:!database};
function fixture(t) {
  const db=database.openDatabase(':memory:');
  t.after(()=>db.close());
  const service=catalog.createCatalogService(db,{clock:()=>9000,id:()=>'generated'});
  service.createList({id:'customer',name:'客户项目'});
  service.createList({id:'proposal',name:'投标与方案'});
  service.createList({id:'personal',name:'个人事务'});
  service.createProject({id:'a',name:'示例甲',aliases:'甲方，别称'});
  service.createProject({id:'b',name:'示例乙',aliases:['乙方','别称']});
  return {db,service};
}
test('分类复用既有规则，项目与清单独立，人工赋值及清空优先',gate,t=>{
  const {service:s}=fixture(t);
  assert.deepEqual(s.matchAssignment({title:'甲方云平台迁移方案沟通'}),{projectId:'a',listId:'customer'});
  assert.deepEqual(s.matchAssignment({title:'甲方云平台迁移方案沟通',listId:'proposal',projectId:'b'}),{projectId:'b',listId:'proposal'});
  assert.deepEqual(s.matchAssignment({title:'明确投标要求',projectId:null}),{projectId:null,listId:'proposal'});
  assert.deepEqual(s.matchAssignment({title:'甲方云平台迁移方案沟通',listId:null}),{projectId:'a',listId:null});
  assert.deepEqual(s.matchAssignment({title:'别称：明确投标要求'}),{projectId:null,listId:'proposal'});
  assert.deepEqual(s.matchAssignment({title:'甲方交付',projectName:'示例乙',kind:'hearing'}),{projectId:null,listId:null});
  assert.deepEqual(s.matchAssignment({title:'确认报价',kind:'hearing',projectName:'示例甲',listName:'投标与方案'}),{projectId:'a',listId:'proposal'});
  assert.deepEqual(s.matchAssignment({title:'甲方资料准备',listId:'personal'}),{projectId:null,listId:'personal'});
  assert.throws(()=>s.matchAssignment({title:'明确投标要求',listId:'unknown'}),{status:400});
});
test('项目和清单归档不删除既有 ID；重复命名不猜归属',gate,t=>{
  const {service:s}=fixture(t);
  assert.equal(s.createList({name:'客户项目',position:2}).id,'generated');
  assert.deepEqual(s.matchAssignment({title:'客户现场部署'}),{projectId:null,listId:null});
  assert.equal(s.archiveList('generated').archivedAt,9000);
  assert.equal(s.listLists().length,3);
  assert.equal(s.listLists({includeArchived:true}).length,4);
  assert.equal(s.matchAssignment({title:'客户现场部署'}).listId,'customer');
  assert.equal(s.restoreList('generated').archivedAt,null);
  assert.deepEqual(s.updateProject('a',{aliases:['新别名','新别名'],status:'paused'}).aliases,['新别名']);
  assert.equal(s.archiveProject('a').archivedAt,9000);
  assert.equal(s.listProjects().length,1);
  assert.equal(s.listProjects({includeArchived:true}).length,2);
  assert.equal(s.restoreProject('a').status,'paused');
  assert.equal(s.getProject('a').id,'a');
});
test('原消息来源按范围、消息和事项定位，不复用已删除任务编号',gate,t=>{
  const {service:s,db}=fixture(t);
  db.exec("INSERT INTO task_numbers VALUES('task',12); INSERT INTO tasks(id,title,status,created_at,updated_at,deleted_at) VALUES('task','测试','todo',0,0,5); INSERT INTO task_sources VALUES('weixin','device-a','m','part-1','task','{}')");
  assert.equal(s.findSource({kind:'weixin',scope:'device-b',id:'m',itemKey:'part-1'}),null);
  assert.deepEqual(s.findSource({kind:'weixin',scope:'device-a',id:'m',itemKey:'part-1'}),{kind:'weixin',scope:'device-a',id:'m',itemKey:'part-1',taskId:'task',number:12,deletedAt:5,receipt:{}});
});

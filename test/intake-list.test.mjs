import test from "node:test";
import assert from "node:assert/strict";
import rules from "../dist/intake-rules.js";
import {createImIntake} from "../im-intake.mjs";
import {captureBackgroundTasks} from "../background-intake.mjs";

const lists=[
  {id:"project",name:"客户项目"},
  {id:"bid",name:"投标与方案"},
  {id:"poc",name:"POC 与测试"},
  {id:"knowledge",name:"周报与知识沉淀"},
  {id:"personal",name:"个人事务"},
];
test("微信或听记未匹配项目时，仍然可以按任务性质分清单",()=>{
  for(const [title,expected] of [
    ["630项目 确认超融合版本跟公网演示环境","project"],
    ["完成示例客户的大模型算力硬件、软件配置方案及 AI 基础知识介绍","bid"],
    ["川航-云平台-核对资源池配置","project"],
    ["执行容器平台复测","poc"],["整理本周周报","knowledge"]
  ]){
    assert.deepEqual(rules.imAssignment({draft:{title}},lists,[]),{list:expected,projectId:""});
    assert.deepEqual(rules.hearingAssignment({title},lists,[]),{list:expected,projectId:""});
  }
});
test("不覆盖已选清单，不猜冲突、歧义或不可用的清单",()=>{
  const task={title:"完成配置方案"};
  assert.equal(rules.matchTaskList({...task,list:"poc"},lists),"poc");
  assert.equal(rules.matchTaskList(task,[...lists,{id:"bid2",name:"投标与方案"}]),"");
  assert.equal(rules.matchTaskList(task,lists.map(list=>list.id==="bid"?{...list,archivedAt:1}:list)),"");
  assert.equal(rules.matchTaskList({title:"核对周报和投标方案"},lists),"");
  assert.equal(rules.matchTaskList({title:"记得明天沟通"},lists),"");
  assert.equal(rules.matchTaskList({title:"POC 与测试：核对验收方案"},lists),"poc");
});

test("客户迁移优先于通用方案关键词，明确投标和人工归类仍保留",()=>{
  const title="示例甲云平台迁移方案沟通";
  const row={draft:{title},text:"昨天示例甲云平台迁移方案沟通，今天准备示例甲云平台迁移汇报材料"};
  const index=rules.projectAssignmentIndex([{id:"sample-a",name:"示例甲项目",aliases:"示例甲"}]);
  assert.deepEqual(rules.imAssignment(row,lists,[]),{list:"project",projectId:""});
  assert.deepEqual(rules.imAssignment(row,lists,index),{list:"project",projectId:"sample-a"});
  assert.deepEqual(rules.hearingAssignment({title},lists,[]),{list:"project",projectId:""});
  const ambiguous=rules.projectAssignmentIndex([{id:"a",name:"示例甲一期",aliases:"示例甲"},{id:"b",name:"示例甲二期",aliases:"示例甲"}]);
  assert.deepEqual(rules.imAssignment(row,lists,ambiguous),{list:"project",projectId:""});
  assert.equal(rules.matchTaskList({title:"准备示例甲云平台迁移汇报材料"},lists),"project");
  assert.equal(rules.matchTaskList({title:"示例甲云平台迁移项目招标参数核对"},lists,{hasProject:true}),"bid");
  assert.equal(rules.matchTaskList({title:"示例甲云平台迁移验收方案"},lists,{hasProject:true}),"poc");
  assert.equal(rules.matchTaskList({title,list:"bid"},lists),"bid");
  assert.equal(rules.hearingAssignment({title,listName:"投标与方案"},lists,index).list,"bid");
  assert.equal(rules.matchTaskList({title:"整理产品资料"},lists),"bid");
  assert.equal(rules.matchTaskList({title},lists.filter(list=>list.id!=="project")),"");
});

test("微信原句拆分后两项均由后台归为客户项目",()=>{
  const text="昨天示例甲云平台迁移方案沟通，今天准备示例甲云平台迁移汇报材料";
  const state={weixin:{bot:"bot",user:"owner"},intakeContext:{revision:1,lists,projects:[]}};
  const intake=createImIntake({store:{read:()=>state,write:fn=>fn(state)},env:{}});
  assert.equal(intake.receiveWeixin(state,[{message_type:1,from_user_id:"owner",to_user_id:"bot",message_id:"customer-rule-regression",create_time_ms:Date.parse("2026-12-18T02:00:00Z"),item_list:[{type:1,text_item:{text}}]}]),2);
  captureBackgroundTasks(state);
  assert.deepEqual(state.imIntake.map(({intakeTask:t})=>[t.title,t.list,t.projectId]),[
    ["示例甲云平台迁移方案沟通","project",""],
    ["准备示例甲云平台迁移汇报材料","project",""],
  ]);
});

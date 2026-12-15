import test from "node:test";
import assert from "node:assert/strict";
import rules from "../dist/intake-rules.js";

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

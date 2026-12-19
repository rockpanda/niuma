import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createContext,runInContext} from 'node:vm';

function workspace(code) {
  const nodes=new Map(), handlers=new Map(), storage=new Map();
  const node=()=>({innerHTML:'',style:{},dataset:{},setAttribute(){},toggleAttribute(){},focus(){this.focused=true;},
    showModal(){this.open=true;},close(){this.open=false;},querySelector:()=>node(),
    classList:{toggle(){},contains(){return false}}});
  const document={getElementById(id){if(!nodes.has(id)) nodes.set(id,node());return nodes.get(id)},
    querySelector:selector=>document.getElementById('selector:'+selector),querySelectorAll:()=>[],
    addEventListener(type,handle){handlers.set(type,[...(handlers.get(type)??[]),handle]);}};
  const context=createContext({document,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
    crypto:webcrypto,TextEncoder,TextDecoder,Blob,assert,clearTimeout(){},setTimeout(){},setInterval(){},
    change(id,value){for(const fn of handlers.get('change')??[]) fn({target:{id,value,dataset:{}}});}});
  for(const name of ['intake-rules','app','advanced','planner','reports','collab','hearing','private']) {
    runInContext(readFileSync(new URL('../dist/'+name+'.js',import.meta.url),'utf8'),context);
  }
  return runInContext(code,context);
}

test('任务筛选和排序可在列表上立即修改，无需弹窗',()=>{
  workspace('\n'+[
    'data.tasks=[{...defaultRow(),id:"open",title:"待处理工作"},{...defaultRow(),id:"done",title:"已结项工作",done:true}];',
    'navigate("all");',
    'assert.match($("task-actions").innerHTML,/<select id="task-status-filter"/);',
    'assert.match($("task-actions").innerHTML,/<select id="task-sort-order"/);',
    'assert.doesNotMatch($("task-actions").innerHTML,/<label|data-action="(?:filter|sort)"/);',
    'assert.match($("task-actions").innerHTML,/data-control-icon="filter"/);',
    'assert.match($("task-actions").innerHTML,/data-control-icon="sort"/);',
    'change("task-status-filter","completed");',
    'assert.doesNotMatch($("tasks").innerHTML,/待处理工作/);',
    'assert.match($("tasks").innerHTML,/已结项工作/);',
    'change("task-sort-order","newest");',
    'assert.equal(data.settings.sort,"newest");',
    'assert.equal($("task-sort-order").focused,true);',
    'assert.notEqual(dialog.open,true);'
  ].join('\n'));
});

test('复盘按类型和日期下拉筛选，记录就地展开并保留编辑入口',()=>{
  workspace('\n'+[
    'data.projects=[{id:"one",name:"项目甲"}];',
    'data.projectReviews=[{id:"pr",projectId:"one",projectName:"项目甲",day:"2026-12-01",wins:"通过联调",issues:"等待确认",next:"提交<样本>",snapshot:{done:1,total:2}}];',
    'data.reviews=[{day:"2026-12-08",wins:"完成部署",issues:"",next:""}];',
    'navigate("review");',
    'assert.match($("advanced-panel").innerHTML,/<select id="review-type"/);',
    'assert.match($("advanced-panel").innerHTML,/<select id="review-sort"/);',
    'const history=$("review-history-results");',
    'assert.ok(history.innerHTML.indexOf("完成部署")<history.innerHTML.indexOf("通过联调"));',
    'change("review-sort","oldest");',
    'assert.ok(history.innerHTML.indexOf("通过联调")<history.innerHTML.indexOf("完成部署"));',
    'change("review-type","project");',
    'assert.match(history.innerHTML,/<details class="review-history-row"><summary>/);',
    'assert.match(history.innerHTML,/等待确认/);',
    'assert.match(history.innerHTML,/提交&lt;样本&gt;/);',
    'assert.match(history.innerHTML,/data-open-project-review="pr"/);',
    'assert.doesNotMatch(history.innerHTML,/完成部署/);',
    'assert.equal($("review-history-count").textContent,"1 条");',
    'assert.notEqual(dialog.open,true);'
  ].join('\n'));
});

test('项目详情仅显示复盘日期和摘要，不重复项目名称、类型和统计',()=>{
  workspace([
    'data.projects=[{id:"one",name:"项目甲"},{id:"two",name:"项目乙"}];',
    'data.projectReviews=[{id:"pr",projectId:"one",projectName:"项目甲",day:"2026-12-01",wins:"通过联调",issues:"等待确认",next:"提交样本",snapshot:{done:1,total:2}},{id:"other",projectId:"two",day:"2026-12-03",wins:"其他项目内容"}];',
    'navigate("project:one");',
    'const section=projectReviewSection(data.projects[0]);',
    'const compactSummary=section.split("<summary>")[1].split("</summary>")[0];',
    'assert.match(compactSummary,/2026-12-01/);',
    'assert.match(compactSummary,/通过联调/);',
    'assert.doesNotMatch(compactSummary,/项目甲|项目复盘|完成|其他项目内容/);',
    'assert.match(section,/等待确认/);',
    'assert.match(section,/data-open-project-review="pr"/);',
    'assert.doesNotMatch(section,/其他项目内容/);',
    'assert.match(reviewHistoryMarkup(data.projectReviews.slice(0,1)),/项目甲/);'
  ].join('\n'));
});

test('复盘历史跨页搜索，每日和项目历史各自分页',()=>{
  workspace([
    'data.projects=[{id:"one",name:"项目甲"}];',
    'data.reviews=Array.from({length:23},(_,i)=>({day:"2026-10-"+String(i+1).padStart(2,"0"),wins:"每日进展"+(i+1),issues:"",next:""}));',
    'data.projectReviews=Array.from({length:12},(_,i)=>({id:"r"+i,projectId:"one",projectName:"项目甲",day:"2026-11-"+String(i+1).padStart(2,"0"),wins:"项目进展"+(i+1),issues:"",next:"",snapshot:{done:1,total:2}}));',
    'navigate("review");',
    'const host=$("review-history-results");',
    'assert.equal((host.innerHTML.match(/class="review-history-row"/g)||[]).length,8);',
    'assert.match(host.innerHTML,/第 1 \\/ 5 页 · 1–8 条/);',
    'reviewPage=5;renderReviewHistory();',
    'assert.match(host.innerHTML,/第 5 \\/ 5 页 · 33–35 条/);',
    'reviewQuery="每日进展1";renderReviewHistory();',
    'assert.equal(reviewPage,2);',
    'change("review-type","project");',
    'assert.equal(reviewPage,1);',
    'assert.match(host.innerHTML,/暂无符合条件/);',
    'navigate("project:one");',
    'assert.match($("advanced-panel").innerHTML,/第 1 \\/ 2 页 · 1–8 条/);',
    'projectReviewPages.set("one",2);renderPanel();',
    'assert.match($("advanced-panel").innerHTML,/第 2 \\/ 2 页 · 9–12 条/);'
  ].join('\n'));
});

test('四象限长列表与空象限独立展示，清单操作集中在一个入口',()=>{
  workspace([
    'data.tasks=Array.from({length:14},(_,i)=>({...defaultRow(),id:"matrix"+i,title:"普通待办"+i,date:"",priority:"none",list:"project"}));',
    'navigate("matrix");',
    'const grid=$("advanced-panel").innerHTML;',
    'assert.equal((grid.match(/class="matrix-empty"/g)||[]).length,3);',
    'assert.match(grid,/class="matrix-items" tabindex="0" role="region" aria-labelledby="matrix-quadrant-4"/);',
    'assert.match(grid,/普通待办13/);',
    'navigate("lists");',
    'const lists=$("advanced-panel").innerHTML;',
    'assert.match(lists,/<details class="list-row-actions"><summary[^>]*操作清单：客户项目/);',
    'assert.match(lists,/<div class="list-row-menu">.*data-list-action="edit"[^>]*data-list-id="project".*data-list-action="transfer"[^>]*data-list-id="project".*data-list-action="archive"[^>]*data-list-id="project"/);',
    'assert.doesNotMatch(lists,/data-list-tab="trash"|data-list-action="trash"/);'
  ].join('\n'));
});

test('看板卡保持标题、来源和紧凑可切换状态，按正确色调分栏',()=>{
  workspace([
    'data.projects=[{id:"p",name:"工作项目甲"}];',
    'data.tasks=Object.keys(stages).map((id,i)=>({...defaultRow(),id:"task"+i,title:"看板工作"+i,list:"project",projectId:"p",date:today,stage:id,done:id==="done"}));',
    'navigate("board");',
    'const boardPanel=$("advanced-panel");',
    'assert.equal((boardPanel.innerHTML.match(/class="board-card board-task-card" draggable="true"/g)||[]).length,4);',
    'for(const [i,id] of Object.keys(stages).entries()){',
    '  const card=boardPanel.innerHTML.match(new RegExp("<article[^>]*data-board-task=\\\"task"+i+"\\\"[^>]*>(.*?)</article>"))[1];',
    '  assert.match(card,/class="board-task-title"|class="tile-open board-task-title"/);',
    '  assert.match(card,/工作项目甲/);',
    '  assert.match(card,/今天/);',
    '  assert.ok(card.includes("data-stage-tone=\\\""+id+"\\\""));',
    '  assert.ok(card.includes("data-task-stage=\\\"task"+i+"\\\""));',
    '}',
    'assert.match(boardPanel.innerHTML,/data-board-add="doing"/);'
  ].join('\n'));
});

test('单个清单不重复展示管理按钮，保留侧栏入口和筛选排序',()=>{
  workspace(`
    const primaryList=activeLists()[0];
    assert.ok(primaryList);
    navigate("list:"+primaryList.id);
    assert.doesNotMatch($("task-actions").innerHTML,/管理清单|edit-list/);
    assert.match($("task-actions").innerHTML,/task-status-filter/);
    assert.match($("task-actions").innerHTML,/task-sort-order/);
    assert.match($("list-nav").innerHTML,/data-view="lists"[^>]*>.*清单管理/);
  `);
});

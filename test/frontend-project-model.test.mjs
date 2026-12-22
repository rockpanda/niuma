import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarRuleMatches} from '../frontend/src/workbench/planning/schedule-model.ts';
import {catalogTasks,catalogOverviewModel,projectTaskSlices,boardTaskScope,groupBoardTasks} from '../frontend/src/workbench/catalog/project-model.ts';
const t=(id,extra={})=>({id,done:false,stage:'todo',projectId:'p',list:'l',date:'2026-12-20',...extra});
const tasks=[t('late',{milestone:true}),t('waiting',{stage:'waiting',date:'2026-12-25'}),t('done',{done:true,completedDate:'2026-12-20'}),t('closed',{closedAt:1}),t('archived',{list:'archive'}),t('removed',{deletedAt:1}),t('inbox',{projectId:null,list:null,date:null}),t('future',{date:'2026-12-24',milestone:true}),t('unknown',{projectId:'old'})];
const lists=[{id:'l'},{id:'archive',archivedAt:1}];
test('project metrics, risk slices and board lanes use the same active task scope',()=>{
  const active=catalogTasks(tasks,lists);assert.deepEqual(active.map(t=>t.id),['late','waiting','done','inbox','future','unknown']);
  const projects=[{id:'p',status:'active'},{id:'q',status:'completed'}];
  const view=catalogOverviewModel(projects,active,'2026-12-21');assert.equal(view.unassigned,1);assert.deepEqual(view.metrics,{all:2,active:1,completed:1,late:1});
  const row=view.rows[0];assert.deepEqual(row.progress,{done:1,total:4,percent:25});assert.equal(row.next.id,'future');
  const board=boardTaskScope(active,'p','*',()=>0),lanes=groupBoardTasks(board);assert.equal(Object.values(lanes).flat().length,row.progress.total);assert.equal(lanes.done.length,row.progress.done);
  const slices=projectTaskSlices(board,'2026-12-21',()=>0);assert.deepEqual(slices.risk.map(t=>t.id),['late','waiting']);assert.equal(slices.milestones.length,2);
  assert.deepEqual(boardTaskScope(active,'','',()=>0).map(t=>t.id),['inbox']);
  assert.equal(catalogOverviewModel(projects,active,'2026-12-21','completed').rows[0].project.id,'q');
  assert.equal(tasks.length,9);
});

test('截止分钟结束后项目和日历同时计入逾期，待反馈风险不重复',()=>{
  const rows=[t('late',{stage:'waiting',time:'14:29',milestone:true}),t('day',{milestone:true}),
    t('due',{time:'14:30',milestone:true}),t('done',{time:'14:20',done:true})];
  const snapshot=at=>projectTaskSlices(rows,at,()=>0);
  const at='2026-12-20T14:30';
  assert.deepEqual(snapshot(at).risk.map(x=>x.id),['late']);
  assert.equal(snapshot(at).next.id,'due');
  assert.equal(snapshot('2026-12-20T14:31').next.id,'day');
  for(const [time,count] of [[at,1],['2026-12-20T23:59',2],['2026-12-21T00:00',3]]){
    const late=snapshot(time).late;
    assert.equal(late.length,count);
    assert.deepEqual(rows.filter(x=>calendarRuleMatches(x,{dateMode:'late'},time)).map(x=>x.id).sort(),late.map(x=>x.id).sort());
  }
});

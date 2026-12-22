import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarInterval,calendarRuleMatches,placeCalendarIntervals} from '../frontend/src/workbench/planning/schedule-model.ts';
const task=(extra={})=>({done:false,date:'2026-12-21',startDate:'2026-12-21',startTime:'09:00',time:'10:00',title:'川航沟通',tags:'甲，乙',notes:'进度',priority:'high',stage:'waiting',list:'l',...extra});
test('calendar shares interval lanes, midnight handling and combined filter conditions',()=>{
  const day='2026-12-21';const rows=[task(),task({startTime:'09:30',time:'10:30'}),task({startTime:'10:30',time:'11:00'})];
  const result=placeCalendarIntervals(rows,day);assert.equal(result.laneCount,2);assert.deepEqual(result.events.map(e=>e.lane),[0,1,0]);
  assert.equal(calendarInterval(task({date:'2026-12-22',time:'00:00'}),'2026-12-22'),null);
  assert.deepEqual(calendarInterval(task({startDate:null,startTime:null,time:'00:00'}),day),{start:0,end:20,point:true});
  assert.equal(calendarRuleMatches(task(),{query:'川航',tag:'乙',priority:'high',state:'waiting',list:'list:l',dateMode:'today'},day),true);
  assert.equal(calendarRuleMatches(task(),{attachment:true},day),false);assert.equal(calendarRuleMatches(task(),{dateMode:'range',from:'2026-12-22'},day),false);
});

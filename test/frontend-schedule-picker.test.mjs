import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleDayAllowed,scheduleParts,scheduleValue,clockValues} from '../frontend/src/components/schedule-picker-model.ts';
test('shared schedule picker rejects invalid dates, respects limits and preserves optional blanks',()=>{
  assert.equal(scheduleDayAllowed('2026-02-29'),false);assert.equal(scheduleDayAllowed('2028-02-29'),true);
  assert.equal(scheduleDayAllowed('1899-12-31'),false);assert.equal(scheduleDayAllowed('2026-12-20',{min:'2026-12-21'}),false);
  assert.deepEqual(scheduleValue('date','2026/12/21','',''),{value:'2026-12-21'});
  assert.equal(scheduleValue('date','2026-12-22','','',{max:'2026-12-21'}).field,'date');
  assert.deepEqual(scheduleValue('time','','',''),{value:''});assert.equal(scheduleValue('time','','','',{required:true}).field,'hour');
  assert.equal(scheduleValue('time','','09','').field,'minute');assert.equal(scheduleValue('time','','24','00').field,'hour');
  assert.deepEqual(scheduleValue('time','','00','00'),{value:'00:00'});
  assert.equal(scheduleValue('time','','09','00',{min:'09:30'}).field,'hour');
  assert.deepEqual(scheduleValue('datetime-local','2026/12/21','23','59'),{value:'2026-12-21T23:59'});
  assert.deepEqual(scheduleParts('datetime-local','2026-12-21T09:45'),{day:'2026-12-21',hour:'09',minute:'45'});
  assert.equal(clockValues(24).length,24);assert.equal(clockValues(60).at(-1),'59');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {intakeDay,intakeMonth,archiveMonths,groupIntakeRows} from '../frontend/src/composables/intake-archive.ts';
test('archive grouping uses Beijing dates and only observed months',()=>{
  const stamp='2026-12-31T16:00:00Z';assert.equal(intakeDay(stamp),'2027-01-01');assert.equal(intakeMonth(stamp),'2027-01');
  assert.deepEqual(archiveMonths(['2026-10','2026-12','invalid'],[stamp,'2026-12-10T00:00:00Z',null]),['2027-01','2026-12','2026-10']);
  const rows=[{id:1,stamp},{id:2,stamp:'2027-01-01T01:00:00Z'},{id:3,stamp:null}];
  const groups=groupIntakeRows(rows,r=>r.stamp,'month');assert.equal(groups.length,2);assert.equal(groups[0].key,'2027-01');assert.deepEqual(groups[0].rows.map(r=>r.id),[1,2]);assert.equal(groups[1].label,'日期待核对');
});

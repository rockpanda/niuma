import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../database/sqlite.mjs';
import {createIntakeService} from '../database/intake-service.mjs';
import {createHearingSummaryService} from '../database/hearing-summary-service.mjs';
function setup(t){
  const db=openDatabase(':memory:');t.after(()=>db.close());
  db.prepare('INSERT INTO meetings(id,source_key,title,summary) VALUES(?,?,?,?)').run('demo','demo','合成会议','需要确认迁移范围。后续整理部署清单。');
  const intake=createIntakeService(db),row=intake.getMeeting('demo');
  const args={id:row.id,revision:row.revision,target:'fixture-hearing'};
  const make=assist=>createHearingSummaryService(db,{assist});
  return {db,intake,row,args,make};
}
test('听记提炼只展示原文证据，不写任务、纪要或报告',async t=>{
  const f=setup(t);
  const svc=f.make(async frame=>{assert.equal(frame.summary,f.row.summary);return {items:[{category:'待确认',excerpt:'需要确认迁移范围'},{category:'待办',excerpt:'整理部署清单'}]};});
  const result=await svc.summarize(f.args);assert.match(result.text,/迁移范围/);assert.match(result.text,/部署清单/);
  assert.deepEqual(f.intake.getMeeting('demo'),f.row);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tasks').get().n,0);
  await assert.rejects(f.make(async()=>({items:[{category:'关键结论',excerpt:'已完成客户验收'}]})).summarize(f.args),{status:502});
});
test('纪要修改后，迟到模型结果不再展示',async t=>{
 const f=setup(t);
 const svc=f.make(async()=>{f.intake.updateMeeting({id:'demo',expectedRevision:f.row.revision,title:'新标题',summary:'新纪要'});return {items:[{category:'待办',excerpt:'整理部署清单'}]};});
 await assert.rejects(svc.summarize(f.args),{status:409});
});

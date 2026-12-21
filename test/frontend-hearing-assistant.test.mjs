import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hearingEvidence} from '../frontend/src/composables/hearing-assistant.ts';
const meeting={summary:'# 会议结论\n项目按试点方案推进。\n# 计费模式\n费用按授权数量计算。\n# 待确认事项\n负责人尚未确认。\n# 后续事项\n整理试点材料。',tasks:[{title:'发送试点材料',status:'todo',dueDate:'2026-12-23',deletedAt:null},{title:'历史完成事项',status:'done',deletedAt:null}]};
test('本机听记提炼仅展示选中纪要、未完成关联任务与可定位原文',()=>{
  const fol=hearingEvidence(meeting,'followups').flatMap(group=>group.items);
  assert.ok(fol.some(item=>item.text.includes('发送试点材料')&&item.id==='meeting-tasks'));
  assert.ok(fol.some(item=>item.text==='整理试点材料。'));
  assert.ok(!fol.some(item=>item.text.includes('历史完成事项')));
  const insight=hearingEvidence(meeting,'insights');
  assert.ok(insight.find(group=>group.title==='风险与待确认').items.some(item=>item.text.includes('负责人尚未确认')));
  const answer=hearingEvidence(meeting,'question','费用如何计算');
  assert.equal(answer[0].items[0].text,'费用按授权数量计算。');
  assert.ok(answer[0].items[0].id.startsWith('hearing-chapter-'));
  assert.deepEqual(hearingEvidence(meeting,'question','火星天气')[0].items,[]);
});

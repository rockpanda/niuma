import {test} from 'node:test'
import assert from 'node:assert/strict'
import {meetingReading} from '../frontend/src/composables/meeting-reading.ts'

test('会议总结优先采用明确的原文结论，保留原章节定位与限定词',()=>{
  const model=meetingReading('## 巡检报告：从全量展示改为结论优先\n不是总结\n## 会议总结\n> - 方案尚未确认。')
  assert.equal(model.original,true)
  assert.deepEqual(model.points.map(p=>p.text),['方案尚未确认。'])
  assert.equal(model.points[0].id,model.sections[1].id)
})
test('议题导读保留标签和时长，跳过时间及编号，摘录方案和跟进',()=>{
  const model=meetingReading('*技术评审*\n## 云资源\n> 确认资产归属\n【云平台】 【运维】\n**议题数**: 2 | **听记时长**: 1小时\n1. 统计\n> 计划导出。\n2. 方案\n> 倾向自建。\n## 详细记录\n14:00 – 15:00')
  assert.equal(model.sections.length,2)
  assert.deepEqual(model.tags,['技术评审','云平台','运维'])
  assert.equal(model.stats.length,2)
  assert.equal(model.original,false)
  assert.deepEqual(model.points.map(p=>p.text),['确认资产归属','倾向自建。','计划导出。'])
})
test('空纪要和只有时间的纪要不虚构总结',()=>{
  for(const raw of ['','## 议题\n🕒 10:00 – 11:00'])assert.equal(meetingReading(raw).points.length,0)
})

test('只有一个强调标题时保留内容，短分类不绑定特定名称',()=>{
  assert.equal(meetingReading('*产品评审*').sections[0].title,'产品评审')
  assert.deepEqual(meetingReading('## 设计讨论\n## 议题\n确认范围').tags,['设计讨论'])
})

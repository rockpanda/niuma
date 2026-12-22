import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderMeetingImage,hearingSections} from '../frontend/src/composables/meeting-image.js';

test('Vue 纪要图片沿用分类色块，删除任务不再计入且正文章节保持可读',t=>{
  const painted=[];
  const context={measureText:text=>({width:text.length*16}),scale(){},fillRect(){},fillText:(text,x,y)=>painted.push({text,x,y})};
  const canvas={getContext:()=>context};
  const previous=globalThis.document;
  globalThis.document={createElement:()=>canvas};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  const summary='会议结论\n同意先开展验证\n## 后续事项\n• 汇总验证材料\n• 核对现场支持安排\n## 待确认事项\n• 现场时间待确认';
  const result=renderMeetingImage({title:'合成测试纪要',recordedAt:'2026-12-19T10:00:00+08:00',summary,tasks:[
    {title:'汇总验证材料',status:'done',deletedAt:null,dueDate:'2026-12-22'},
    {title:'核对验收范围',status:'todo',deletedAt:null},
    {title:'已删除任务',status:'todo',deletedAt:0},
  ]});
  const lines=painted.map(row=>row.text);
  assert.equal(result.className,'hearing-image-compact');
  assert.ok(result.width>0&&result.height>0);
  assert.ok(lines.includes('未完成')&&lines.includes('已完成'));
  assert.ok(lines.includes('共 2 项'));
  assert.ok(!lines.includes('已删除任务'));
  assert.ok(lines.filter(line=>line.includes('汇总验证材料')).length===1);
  assert.ok(lines.includes('同意先开展验证'));
  assert.equal(hearingSections(summary).filter(section=>section.lines.length).length,3);
});

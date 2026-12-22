import {meetingTimeRange} from './meeting-text.ts'
import {hearingSections} from './meeting-image.js'
import type {MeetingDetail} from '../api/types'
type Evidence={title:string;text:string;id:string}
const actions=/后续|行动项|待办|下一步|跟进|待确认/
const groups=[['收费','计费','定价','费用','价格','报价','成本','买断','授权','坐席'],['责任人','负责人','分工','对接人'],['试用','试点','验证']]
export type HearingMode='summary'|'insights'|'followups'|'question'
export function hearingEvidence(row:MeetingDetail,mode:HearingMode,question=''):{title:string;items:Evidence[]}[]{
  const entries=hearingSections(row.summary).flatMap(section=>section.lines
    .map(line=>line.replace(/^>\s*/,'').replace(/^(?:[•●]\s*|[-+*]\s+)/,'').replaceAll('**','').trim())
    .filter(text=>text&&!/^回听|^(?:-{3,}|_{3,}|\*+)$/.test(text)&&!meetingTimeRange.test(text))
    .map(text=>({id:section.id,title:section.title||'会议纪要',text})))
  const tasks=row.tasks.filter(t=>!t.deletedAt&&!['done','closed'].includes(t.status)).map(t=>({id:'meeting-tasks',title:'会议待办',text:t.title+(t.dueDate?' · '+t.dueDate:'')}))
  const distinct=(items:Evidence[],n:number)=>[...new Map(items.map(item=>[item.text,item])).values()].slice(0,n)
  const followups=distinct([...tasks,...entries.filter(e=>actions.test(e.title)||actions.test(e.text))],7)
  if(mode==='followups')return [{title:'后续事项',items:followups}]
  if(mode==='insights')return [{title:'结论与共识',items:distinct(entries.filter(e=>/结论|决定|共识/.test(e.title)||/已确认|一致同意|达成共识/.test(e.text)),5)},
    {title:'风险与待确认',items:distinct(entries.filter(e=>/尚未|未定|待确认|风险|仍需|依赖|门槛/.test(e.title+' '+e.text)),5)},{title:'行动与跟进',items:followups}]
  if(mode==='summary'){
    const firstByChapter=new Map<string,Evidence>();for(const e of entries)if(!firstByChapter.has(e.id))firstByChapter.set(e.id,e)
    return [{title:'重点提炼',items:distinct(firstByChapter.size>1?[...firstByChapter.values()]:entries,5)}]
  }
  const segmenter=new Intl.Segmenter('zh',{granularity:'word'})
  const query=question.normalize('NFKC').toLowerCase().replace(/帮我|请问|本次|这次|有哪些|什么|怎么|如何|是否|有没有|会议|纪要|提到/g,' ')
  const terms=[...new Set([...query.matchAll(/[\p{L}\p{N}]+/gu)].flatMap(m=>[m[0],...[...segmenter.segment(m[0])].filter(w=>w.isWordLike).map(w=>w.segment)]).filter(s=>s.length>1))]
  const scores=[...entries,...tasks].map(item=>{const source=(item.title+' '+item.text).normalize('NFKC').toLowerCase()
    return {item,score:terms.reduce((sum,t)=>sum+(source.includes(t)?Math.min(t.length,8):groups.some(g=>g.includes(t)&&g.some(w=>source.includes(w)))?1:0),0)}
  }).filter(a=>a.score>0).sort((a,b)=>b.score-a.score)
  return [{title:'纪要依据',items:distinct(scores.map(s=>s.item),4)}]
}

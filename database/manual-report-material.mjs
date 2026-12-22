import {isEvidence,correctedMaterials} from './report-proof.mjs';
import {createHash} from 'node:crypto';
import {dailyTemplate,effectiveWeeklyTemplate} from '../ai/report-template.mjs';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const line=(value,max=280)=>String(value??'').replace(/[\s\x00-\x1f]+/gu,' ').trim().slice(0,max);
const directions=[
  ['presales',/售前|项目支撑|客户支撑|交付|实施|验收/u],
  ['product',/产品需求|产品迭代|功能优化|版本迭代|需求|迭代/u],
  ['solution',/方案|架构|规划/u],
  ['training',/培训|赋能/u],['knowledge',/沉淀|复用|资料库/u],
  ['industry',/行业|市场/u],['risk',/风险|阻塞|卡点/u],['next',/下周|下一步|后续|计划/u]
];
const patterns=[
  ['product',/版本迭代|产品(?:需求|迭代|修复|优化)|功能优化|缺陷|界面优化|UI优化|需求澄清|使用痛点/iu],
  ['training',/培训|试讲|授课|赋能|技术宣讲/u],
  ['industry',/行业交流|行业趋势|竞品|市场调研|行业洞察/u],
  ['knowledge',/知识沉淀|案例库|操作指南|手册|复用|成果归档/u],
  ['solution',/方案|架构|资源规划|算力规划/u],
];
const hazard=/明确阻塞|发生阻塞|受阻|卡点|延期|失败|待解决|不通过|无法|风险/u;
const next=/^(?:下一步|下周|计划|后续|拟于|明日|明天)\s*[:：]?\s*\S/u;
function listText(value) {
  return (Array.isArray(value)?value:[value]).flatMap(x=>typeof x==='string'?x.split(/\n+/u):[])
    .map(x=>line(x.replace(/^\s*[-•]\s*/,''))).filter(Boolean);
}
export function reportHeadings(template){
  return template.split(/\r?\n/u).map(text=>text.trim()).filter(text=>/^(?:#{2,6}\s+|[一二三四五六七八九十]+[、.．)]|\d{1,2}[、.．)])\s*\S/u.test(text))
    .map(text=>text.replace(/^#+\s+/u,''));
}
function chooseCategory(value){
  return patterns.find(([,match])=>match.test(value))?.[0]??'presales';
}
export function makeManualReportMaterial(reports,kind,day,template,currentDaily,proof=false){
  const raw=reports.getMaterials(kind,day);
  const material=proof?correctedMaterials(reports,raw):raw;
  const resolved=template||(material.kind==='weekly'?effectiveWeeklyTemplate():dailyTemplate);
  const items=material.items.filter(r=>!r.closedInPeriod&&!/^(?:测试任务|演示任务|占位任务)(?:\s*\d+)?$/u.test(r.title.trim()))
    .map(r=>{
      const title=line(r.title,r.section?Infinity:160).replace(/^【跟进引导】\s*/u,'');
      const project=line(r.projectName,80);
      const category=r.section??chooseCategory(title+' '+line(r.listName,60));
      const evidence=r.activities.filter(a=>a.kind!=='close'&&isEvidence(a)).slice(-3).map(a=>line(a.detail)).filter(Boolean);
      const status=r.completedInPeriod?'本期完成':r.status==='done'?'此前完成，本期有跟进':r.status==='doing'?'进行中':r.status==='waiting'?'等反馈':'待推进';
      return {number:r.number,title,project,category,status,evidence};
    });
  const reviews=proof?[]:reports.listReviews({kind:'daily',from:material.periodStart,to:material.periodEnd}).flatMap(r=>
    [['wins',null],['issues','risk'],['next','next']].flatMap(([key,cat])=>listText(r.body?.[key]).map(text=>({text,category:cat??chooseCategory(text)}))));
  return {kind:material.kind,start:material.periodStart,end:material.periodEnd,template:resolved,
    items,reviews:[...reviews,...(material.notes??[])],dailyNotes:currentDaily?.(material)??[]};
}
export const materialSignature=material=>digest(material);
export function renderManualReport(material){
  const headings=reportHeadings(material.template).map(label=>({label,key:directions.find(([,regex])=>regex.test(label))?.[0],entries:new Map()}));
  const base=(row)=>headings.find(h=>h.key===row.category)??headings.find(h=>!['risk','next'].includes(h.key));
  function add(section,project,text){
    if(!section||!text)return;
    const key=project||text, entry=section.entries.get(key)??{project,rows:new Set()};
    entry.rows.add(text);section.entries.set(key,entry);
  }
  for(const item of material.items){
    const title=item.project&&item.title.startsWith(item.project+'：')?item.title.slice(item.project.length+1):item.title;
    const factual=item.evidence.filter(note=>!next.test(note)&&!hazard.test(note));
    add(base(item),item.project,title+'（'+item.status+'）'+(factual.length?'；'+factual.join('；'):''));
    item.evidence.filter(note=>hazard.test(note)&&!/(?:风险解除|已解决|无风险|没有风险|无阻塞)/u.test(note))
      .forEach(note=>add(headings.find(h=>h.key==='risk'),item.project,note));
    item.evidence.filter(note=>next.test(note)).forEach(note=>add(headings.find(h=>h.key==='next'),item.project,note));
  }
  for(const row of [...material.reviews,...material.dailyNotes]){
    const exact=headings.find(h=>h.key===row.category);
    add(exact??(['risk','next'].includes(row.category)?null:base(row)),'',row.text);
  }
  return headings.filter(h=>h.entries.size).map(({label,entries})=>label+'\n'+[...entries.values()].map(({project,rows})=>
    '• '+(project?project+'：':'')+[...rows].join('；')).join('\n')
  ).join('\n\n');
}
export function manualDailyNotes(db,reports,period){
  if(period.kind!=='weekly')return [];
  const rows=[];
  // Exactly the seven days in the chosen week, no scan of historical drafts.
  for(let offset=0;offset<7;offset++){
    const day=new Date(Date.parse(period.periodStart+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
    const draft=reports.getReport('daily',day);
    if(!draft?.body)continue;
    const generated=db.prepare('SELECT generated_block FROM report_body_history WHERE report_id=?').get(draft.id)?.generated_block;
    const adopted=db.prepare("SELECT body FROM report_candidates WHERE kind='daily' AND period_start=? AND state='adopted'").get(day)?.body;
    // A scheduled daily candidate is generated from the same task material as
    // the weekly report. Remove its unchanged generated region, not user notes.
    let content=adopted&&draft.body.includes(adopted)?draft.body.replace(adopted,''):draft.body;
    if(generated)content=content.replace(generated,'');
    content=content.replace(/【本期工作汇总】[\s\S]*?【工作汇总结束】/gu,'');
    let category;
    for(const value of listText(content)){
      const heading=reportHeadings(value)[0];
      if(heading){category=directions.find(([,pattern])=>pattern.test(heading))?.[0];continue;}
      if(/^日报[｜|]|^(?:无|暂无|无事项)[。！]?$/u.test(value))continue;
      rows.push({text:value,category:category??chooseCategory(value)});
    }
  }
  return rows;
}

// Identical evidence and template contract for manual and scheduled writing.
export function reportModelInput({kind,start,end,items,reviews,dailyNotes,template}){
  return {type:kind==='daily'?'day':'week',start,end,template,
    projectNames:[...new Set(items.map(item=>item.project).filter(Boolean))],
    text:JSON.stringify({items,reviews,dailyNotes},null,2)};
}

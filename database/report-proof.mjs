// Only the explicit report editor reads these corrections. Raw tasks, automatic
// dispatch and existing legacy snapshots stay independent.
import {createHash,randomUUID} from 'node:crypto';

export const sections=[
  ['presales','售前项目支撑','flag',/客户|投标|招标|标书|\bPOC\b|测试|验收|项目跟进|项目支撑/i],
  ['product','产品需求与迭代','settings',/产品需求|需求反馈|缺陷|使用痛点|产品迭代|功能优化|需求澄清|版本迭代|界面优化|UI优化/i],
  ['solution','产品方案建设','layers',/方案建设|方案设计|方案编制|方案评审|设计方案|架构设计|配置规划|资源规划/],
  ['training','内外部赋能／培训','sun',/培训|试讲|分享会|授课|赋能|技术宣讲/],
  ['knowledge','成果沉淀与复用','note',/知识|沉淀|归档|手册|案例库|操作指南|复用/],
  ['industry','行业交流与市场','external',/行业洞察|行业交流|行业趋势|行业动态|技术趋势|竞品|市场调研|行业观察/],
  ['risk','风险与阻塞','flag',/风险|阻塞/],
  ['next','下一步计划','calendar',/下一步|下周计划/],
  ['other','待归类','inbox']
];
const classify=text=>[1,2,3,4,5,6,7,0].map(i=>sections[i]).find(([,label,,rx])=>text.includes(label)||rx.test(text))?.[0];
const invalid=message=>{throw Object.assign(new Error(message),{status:400})};
const prefix='proof:';
const corrections=draft=>(draft?.items??[]).filter(x=>x.itemKey.startsWith(prefix)).map(x=>x.snapshot);
export const isEvidence=a=>['progress','complete','close'].includes(a.kind)&&a.detail?.trim()&&!/^board:(todo|doing|waiting|done|closed)$/.test(a.detail.trim());

export function proofSheet(reports,material,draft){
  const edits=corrections(draft);
  const asOf=reports.asOf(material.periodEnd);
  const rows=material.items.filter(r=>!r.closedInPeriod&&!/^(?:测试任务|演示任务|占位任务)(?:\s*\d+)?$/u.test(r.title.trim())).map(r=>({
    id:r.itemKey,text:r.title,number:r.number,status:r.status,date:r.occurredOn,project:r.projectName,list:r.listName,projectId:r.projectId,listId:r.listId,
    category:r.dueDate&&r.dueDate<asOf&&['todo','waiting','doing'].includes(r.status)
      ?'risk':classify(r.title+' '+(r.projectName??''))??classify(r.listName??'')??'other',
    evidence:r.activities.filter(isEvidence).slice(-3).map(a=>a.detail)
  }));
  for(const review of reports.listReviews({kind:'daily',from:material.periodStart,to:material.periodEnd})){
    for(const [modern,field,category] of [['summary','wins',null],['risks','issues','risk'],['nextSteps','next','next']]){
      const values=[typeof review.body==='string'&&field==='wins'?review.body:review.body?.[modern]??review.body?.[field]].flat().filter(v=>typeof v==='string');
      for(const text of new Set(values.flatMap(v=>v.split(/\n+/)).map(v=>v.replace(/^\s*[-•]\s*/,'').trim()).filter(Boolean))){
        const id=createHash('sha256').update(JSON.stringify([review.id,field,text])).digest('hex');
        rows.push({id:'review:'+id,date:review.occurredOn,source:'每日复盘',text,category:category??classify(text)??'other'});
      }
    }
  }
  for(const edit of edits)if(edit.id.startsWith('extra:'))rows.push({id:edit.id,date:edit.date,text:edit.text,category:edit.category,source:'手动补充'});
  if(material.kind==='weekly'){
    for(let i=0;i<7;i++){
      const date=new Date(Date.parse(material.periodStart)+86400000*i).toISOString().slice(0,10);
      for(const e of corrections(reports.getReport('daily',date))){
        if(e.id.startsWith('extra:')&&e.weekly&&!e.excluded)rows.push({id:'daily:'+e.id,date,text:e.text,category:e.category,source:'日报补充',mergeInto:e.mergeInto});
      }
    }
  }
  const byId=new Map(edits.map(e=>[e.id,e]));
  for(const row of rows){
    const edit=byId.get(row.id);
    if(edit)Object.assign(row,{original:row.text,text:edit.text,category:edit.category,excluded:edit.excluded,mergeInto:edit.mergeInto,weekly:edit.weekly});
  }
  const roots=new Set(rows.filter(r=>!r.excluded&&!r.mergeInto).map(r=>r.id));
  for(const row of rows)if(!roots.has(row.mergeInto))row.mergeInto='';
  return {rows,sections:sections.map(([id,label,glyph])=>({id,label:id==='next'&&material.kind==='weekly'?'下周计划':label,glyph}))};
}

export function saveProof(reports,{kind,day,expectedRevision,edit}={}){
  if(!day)invalid('请选择报告日期');
  const draft=reports.getReport(kind,day);
  const material=reports.getMaterials(kind,day);
  const {rows}=proofSheet(reports,material,draft);
  if(typeof edit?.text!=='string'||!edit.text.trim()||edit.text.length>4000||!sections.some(([id])=>edit.category===id))invalid('请核对素材内容和分类');
  const id=edit.id||'extra:'+randomUUID();
  if(edit.id&&!rows.some(r=>r.id===id))invalid('本期素材已变化，请刷新');
  const excluded=edit.excluded===true, mergeInto=excluded?'':edit.mergeInto||'';
  if(mergeInto&&(mergeInto===id||!rows.some(r=>r.id===mergeInto&&!r.excluded&&!r.mergeInto)))invalid('请选择可合并的独立条目');
  if((mergeInto||excluded)&&rows.some(r=>r.mergeInto===id))invalid('请先将合并条目移出此项');
  const snapshot={id,text:edit.text.trim(),category:edit.category,excluded,mergeInto,date:day,
    weekly:material.kind==='daily'&&id.startsWith('extra:')&&edit.weekly===true};
  const items=(draft?.items??[]).filter(x=>x.itemKey!==prefix+id);
  items.push({itemKey:prefix+id,occurredOn:day,snapshot});
  return reports.saveReport({kind,day,expectedRevision,body:draft?.body??'',items});
}

export function correctedMaterials(reports,material){
  const sheet=proofSheet(reports,material,reports.getReport(material.kind,material.periodStart));
  const tasks=new Map(material.items.map(r=>[r.itemKey,r]));
  const items=[],notes=[],merged=new Map();
  for(const r of sheet.rows)if(r.mergeInto&&!r.excluded){
    if(!merged.has(r.mergeInto))merged.set(r.mergeInto,[]);
    merged.get(r.mergeInto).push(r);
  }
  for(const row of sheet.rows){
    if(row.excluded||row.mergeInto)continue;
    const children=merged.get(row.id)??[];
    const text=[row,...children].map(r=>r.text).join('；');
    const source=tasks.get(row.id);
    if(source)items.push({...source,title:text,section:row.category,
      activities:[...source.activities,...children.flatMap(r=>tasks.get(r.id)?.activities??[])]});
    else notes.push({text,category:row.category});
  }
  return {...material,items,notes};
}

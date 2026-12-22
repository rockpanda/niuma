import {hearingSections} from './meeting-image.js'
import {meetingTimeRange} from './meeting-text.ts'

const summaryHeading=/^(?:[一二三四五六七八九十]+、\s*)?(?:(?:会议|关键|核心|本次会议)?(?:总结|小结|摘要|结论|决议|共识)|结论与共识)[：:]?$/
const numberPrefix=/^\d{1,3}(?:[.．](?!\d)|[、)）])\s*/
const clean=(text:string)=>text.replace(/^>\s*/,'').replace(/^(?:[-+*]\s+|[•●]\s*)/,'').replaceAll('**','').trim()

export function meetingReading(raw:string){
  const tags:string[]=[]
  const stats:string[]=[]
  const sections=hearingSections(raw).map(section=>{
    const lines=section.lines.filter(line=>!/^(-{3,}|\*{3,}|_{3,})$/.test(line))
    const intro=!section.title&&lines[0]?.match(/^\*{1,2}([^*]+)\*{1,2}$/)?.[1]
    if(intro)lines.shift()
    return {...section,lines,title:section.title.replaceAll('**','')||intro||'会议概述'}
  }).filter((section,index,all)=>{
    if(section.lines.length||section.ranges?.length)return true
    if(section.id==='hearing-summary-intro'&&section.title==='会议概述')return false
    // A short standalone heading before the first populated chapter is a category.
    if(index<=1&&section.title.length<=12&&all[index+1]?.lines.length&&
        !all[0].lines.length&&!summaryHeading.test(section.title)){
      tags.push(section.title)
      return false
    }
    return true
  })

  // Only move recognisable metadata before the first numbered topic.
  const first=sections[0]
  let overview=''
  if(first){
    let preamble=true
    first.lines=first.lines.filter(line=>{
      const text=clean(line)
      if(numberPrefix.test(text))preamble=false
      if(!preamble)return true
      if(/^(?:【[^】]+】\s*)+$/.test(text)){
        tags.push(...Array.from(text.matchAll(/【([^】]+)】/g),match=>match[1]))
        return false
      }
      if(/^议题数\s*[:：]\s*\d+\s*[|｜]\s*听记时长\s*[:：].+$/.test(text)){
        stats.push(...text.split(/[|｜]/).map(s=>s.trim()))
        return false
      }
      return true
    })
    if(stats.length&&first.lines[0]?.startsWith('>')&&numberPrefix.test(first.lines[1]??'')){
      overview=clean(first.lines[0])
    }
  }

  const entries=sections.flatMap(section=>{
    let title=section.title
    return section.lines.map(clean).map(text=>{
      if(summaryHeading.test(text))title=text
      return {text,id:section.id,title}
    })
  })
    .filter(({text})=>text&&!summaryHeading.test(text)&&!meetingTimeRange.test(text)&&!/^回听(?:位置|参考)/.test(text))
  const original=entries.filter(item=>summaryHeading.test(item.title)||/^(?:会议总结|会议摘要|会议结论)[:：]/.test(item.text))
  const points:{label:string;text:string;id:string}[]=[]
  function add(label:string,item?:typeof entries[number]){
    if(item&&!points.some(p=>p.text===item.text))points.push({label,text:item.text,id:item.id})
  }
  if(original.length){
    for(const item of original)add('',item)
  }else{
    const prose=entries.filter(e=>!numberPrefix.test(e.text)||e.text.length>24)
    const pool=prose.length?prose:entries
    if(overview){
      first.lines.shift()
      add('主题',{...first,text:overview})
    }
    else add('重点',pool[0])
    const pick=(pattern:RegExp)=>pool.find(e=>pattern.test(e.text)&&!points.some(p=>p.text===e.text))
    add('方案',pick(/倾向|决定|达成共识|一致同意|拟采用|建议采用|确定采用/))
    add('跟进',pick(/计划|下一步|待确认|仍需|后续|负责落实|推进策略/))
    for(const item of pool){
      if(points.length>=3)break
      if(!points.some(p=>p.id===item.id))add('要点',item)
    }
  }
  return {sections,tags:[...new Set(tags)],stats,points,original:original.length>0}
}

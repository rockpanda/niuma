// The validated classic meeting image layout is carried into the independent Vue preview.
// The input is now a server meeting detail, with task status and date read from SQLite.
const hearingDateFormat=new Intl.DateTimeFormat("zh-CN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Shanghai"});
const hearingWordSegmenter=typeof Intl.Segmenter==="function"?new Intl.Segmenter("zh",{granularity:"word"}):null;
const hearingActionTitle=/后续|行动项|待办|下一步|跟进事项|待确认事项/;
const clipHearingText=(text,max)=>text.length>max?text.slice(0,max)+"…":text;
const hearingBullet=/^(?:[•●]\s*|[-*+]\s+)(.+)$/;
const hearingListeningNote=/^(?:回听位置|回听参考)[:：]/;
const hearingTimeRange=/^(?:\d{1,3}:)?\d{1,3}:\d{2}\s*[-–—－~～至]\s*(?:\d{1,3}:)?\d{1,3}:\d{2}$/;
const hearingConclusionTitle=/^(?:[一二三四五六七八九十百]+、\s*)?(?:(?:会议|关键|核心)?(?:结论|共识|决议|摘要)|结论与共识)[：:]?$/;

export function hearingSections(summary) {
  let current={id:"hearing-summary-intro",title:"",lines:[]};
  const sections=[current];
  for(const raw of summary.split(/\r?\n/)) {
    const line=raw.trim();
    if(!line) continue;
    const heading=line.match(/^#{1,6}\s+(.+)$/)?.[1] ||
      (/^[一二三四五六七八九十百]+、\s*\S/.test(line)?line:"") ||
      (hearingConclusionTitle.test(line)||/^(?:会议概况|会议要点|讨论要点|后续事项|行动项|待确认事项)[：:]?$/.test(line)?line.replace(/[：:]$/,""):"");
    if(!heading) {
      current.lines.push(line);
      continue;
    }
    const suffix=heading.match(/\s*[（(]([^（）()]+)[）)]$/);
    const ranges=suffix?.[1].split(/\s*[、，,；;]\s*/).map(range=>range.trim())??[];
    const hasTimes=ranges.length>0&&ranges.every(range=>hearingTimeRange.test(range));
    current={
      id:"hearing-chapter-"+(sections.length-1),
      title:hasTimes?heading.slice(0,suffix.index).trimEnd():heading,
      ranges:hasTimes?ranges:[],
      lines:[]
    };
    sections.push(current);
  }
  return sections;
}

function hearingImagePoint(value) {
  const labeled=value.match(/^\*\*([^*：:\n]{1,28})[：:]\*\*\s*(\S.*)$/u)
    ??value.match(/^\*\*([^*：:\n]{1,28})\*\*\s*[：:]\s*(\S.*)$/u)
    ??value.match(/^([^*：:\n，。！？；、]{1,28})[：:]\s*(\S.*)$/u);
  if(!labeled||!/\p{L}/u.test(labeled[1])||labeled[2].startsWith("//")||
    /\d$/.test(labeled[1])&&/^\d/.test(labeled[2])) return {title:"",detail:value};
  return {title:labeled[1].trim(),detail:labeled[2]};
}

function hearingImageContent(row) {
  const excerpts=hearingSections(row.summary).flatMap(section=>section.lines.filter(line=>!hearingListeningNote.test(line))
    .map(line=>({title:section.title||"会议纪要",text:line.match(hearingBullet)?.[1]??line,action:hearingActionTitle.test(section.title)})));
  const conclusionTitle=/结论|共识|决议|摘要/,pendingTitle=/风险|待确认|待决/;
  const conclusions=excerpts.filter(item=>conclusionTitle.test(item.title)&&!pendingTitle.test(item.title));
  const intro=excerpts.find(item=>/^(会议纪要|会议概况|会议要点)$/.test(item.title)&&!hearingImagePoint(item.text).title);
  const lead=(conclusions.length?conclusions.slice(0,2):intro?[intro]:[]).map(item=>item.text);
  const normalize=value=>String(value??"").normalize("NFKC").replace(/^\s*[【\[]跟进引导[】\]]\s*/,"").replace(/\s+/g,"").replace(/[。.!！?？]+$/,"").toLowerCase();
  const seen=new Set(lead.map(normalize));
  const tasks=row.tasks.filter(task=>task.deletedAt===null).map(task=>({
    title:task.title,date:task.dueDate,status:task.status==='done'?'已完成':task.status==='closed'?'已关闭':'待完成'
  }));
  const taskTitles=new Set(tasks.map(task=>normalize(task.title)));
  const followups=[],pending=[],topics=new Map();
  for(const item of excerpts) {
    const key=normalize(item.text);
    if(seen.has(key)||taskTitles.has(key)||/^(?:暂无|目前没有|无新增)/.test(item.text)) continue;
    seen.add(key);
    if(pendingTitle.test(item.title)) pending.push(item.text);
    else if(conclusionTitle.test(item.title)) continue;
    else if(item.action) followups.push(item.text);
    else {
      if(!topics.has(item.title)) topics.set(item.title,[]);
      topics.get(item.title).push(item.text);
    }
  }
  return {lead,leadTitle:conclusions.length?"关键结论":"会议要点",tasks,followups,pending,topics};
}

export function renderMeetingImage(row) {
  const canvas=document.createElement("canvas"), context=canvas.getContext("2d");
  if(!context) return null;
  const colors={
    navy:"#132b50", ink:"#223954", body:"#38516c", muted:"#566881"
  };
  const tones={
    open:{icon:"clock",accent:"#1857cf",badge:"#dceaff",fill:"#ebf3ff",border:"#dbe8fd"},
    done:{icon:"check",accent:"#0c7250",badge:"#d9f1e5",fill:"#eff9f3",border:"#e0f0e7"},
    muted:{icon:"archive",accent:"#566881",badge:"#edf1f7",fill:"#f7f9fc",border:"#e9edf4"},
    lead:{icon:"flag",accent:"#1c619a",badge:"#deedfc",fill:"#f0f7ff",border:"#dfecf9"},
    risk:{icon:"warning",accent:"#8b5509",badge:"#fbe8bb",fill:"#fff7e6",border:"#f3e5c5"},
    topic:{icon:"discussion",accent:"#6352a2",badge:"#eee8fc",fill:"#f7f5fe",border:"#eee9f8"},
    followup:{icon:"arrow",accent:"#0d6870",badge:"#d9f0ed",fill:"#edf8f7",border:"#e0f0ee"}
  };
  const pointTones=[
    {accent:"#087c59",fill:"#f3faf7",border:"#e7f1ed"},
    {accent:"#215ed8",fill:"#f4f8fe",border:"#e9eff9"},
    {accent:"#6946c0",fill:"#f8f6fd",border:"#eeeaf7"}
  ];
  const backgrounds=[], shapes=[], labels=[];
  const font=(size,weight)=>weight+" "+size+'px -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  function rect(x,y,w,h,fill,radius=0,{border,layer=shapes}={}) {
    layer.push(()=>{
      context.fillStyle=fill;
      if(radius&&context.roundRect) {
        context.beginPath();
        context.roundRect(x,y,w,h,radius);
        context.fill();
        if(border) {
          context.strokeStyle=border;
          context.lineWidth=1;
          context.stroke();
        }
      } else context.fillRect(x,y,w,h);
    });
  }
  function measure(value,size,weight) {
    context.font=font(size,weight);
    return Math.ceil(context.measureText(value).width);
  }
  const textTokens=paragraph=>paragraph.match(/[a-z\d]+(?:[./_-][a-z\d]+)*|./giu)??[];
  function text(value,x,y,w,size,weight,fill,leading=1.5,tokenize=textTokens) {
    context.font=font(size,weight);
    const lines=[];
    for(const paragraph of value.replace(/\*\*/g,"").split("\n")) {
      let line="";
      const pieces=tokenize(paragraph).flatMap(token=>context.measureText(token).width>w?[...token]:[token]);
      for(const piece of pieces) {
        const measured=context.measureText(line+piece).width;
        const hanging=/^[，。；：！？、）】》」』…,.!?;:)]$/.test(piece)&&measured<=w+size;
        if(line&&measured>w&&!hanging) {
          const opening=/[（【《「『(]$/.test(line)&&line.length>1?line.slice(-1):"";
          lines.push((opening?line.slice(0,-1):line).trimEnd());
          line=opening;
        }
        if(line||piece.trim()) line+=piece;
      }
      lines.push(line.trimEnd());
    }
    const step=Math.ceil(size*leading);
    labels.push(()=>{
      context.font=font(size,weight);
      context.fillStyle=fill;
      lines.forEach((line,index)=>context.fillText(line,x,y+index*step));
    });
    return y+lines.length*step;
  }
  function pill(label,x,y,fill,ink) {
    const w=measure(label,16,600)+22;
    rect(x,y,w,27,fill,10);
    text(label,x+11,y+3,w-22,16,600,ink);
  }
  function bullet(value,x,y,w,ink) {
    rect(x,y+11,5,5,ink,2.5);
    return text(clipHearingText(value,220),x+15,y,w-15,19,400,colors.body,1.48)+6;
  }
  const glyphPaths={
    tasks:[[[8,5],[5,5],[5,21],[19,21],[19,5],[16,5]],[[8,3],[16,3],[16,7],[8,7],[8,3]],[[8,12],[16,12]],[[8,16],[14,16]]],
    clock:[[[12,7],[12,12],[16,12]]],
    check:[[[8,12],[11,15],[16,9]]],
    archive:[[[4,9],[20,9],[20,20],[4,20],[4,9]],[[3,5],[21,5],[21,9],[3,9],[3,5]],[[9,13],[15,13]]],
    flag:[[[6,21],[6,4],[19,4],[16,8],[19,12],[6,12]]],
    warning:[[[12,3],[22,20],[2,20],[12,3]],[[12,9],[12,13]],[[12,16],[12,16.3]]],
    discussion:[[[3,4],[21,4],[21,17],[11,17],[6,21],[6,17],[3,17],[3,4]],[[7,9],[17,9]],[[7,12],[14,12]]],
    arrow:[[[4,18],[4,13],[7,10],[20,10]],[[15,5],[20,10],[15,15]]]
  };
  function glyph(type,x,y,d,ink) {
    shapes.push(()=>{
      if(!context.save||!context.lineTo) return;
      context.save();
      context.translate(x,y);
      context.scale(d/24,d/24);
      context.lineWidth=1.7;
      context.strokeStyle=ink;
      context.lineCap=context.lineJoin="round";
      context.beginPath();
      if(type==="clock"||type==="check") {
        context.arc(12,12,9.2,0,Math.PI*2);
      }
      for(const [start,...points] of glyphPaths[type]) {
        context.moveTo(...start);
        for(const point of points) context.lineTo(...point);
      }
      context.stroke();
      context.restore();
    });
  }
  function iconTile(type,x,y,size,fill,ink) {
    rect(x,y,size,size,fill,9);
    const inset=(size-22)/2;
    glyph(type,x+inset,y+inset,22,ink);
  }

  const {lead,leadTitle,tasks,followups,pending,topics}=hearingImageContent(row);
  const taskDetail=task=>[task.assignee&&"负责人 "+task.assignee,task.date&&"截止 "+task.date].filter(Boolean).join(" · ");
  const openStatuses=new Set(["待完成","待创建","待同步"]);
  const open=tasks.filter(task=>openStatuses.has(task.status));
  const done=tasks.filter(task=>task.status==="已完成");
  const closed=tasks.filter(task=>!openStatuses.has(task.status)&&task.status!=="已完成");
  const topicCards=[...topics].slice(0,5).map(([topic,items])=>({
    title:topic==="会议纪要"||topic==="会议要点"?"讨论要点":topic.replace(/^[一二三四五六七八九十]+、\s*/,""),
    kind:"topic",items:items.slice(0,3).map(hearingImagePoint)
  }));
  const followupCards=followups.length?[{title:"后续事项",kind:"followup",items:followups.slice(0,5).map(hearingImagePoint)}]:[];
  const allCards=[...followupCards,...topicCards];
  const compactWidth=860, compactMargin=36;
  const readingWidth=compactWidth-compactMargin*2-78;
  const lineCount=(line,size,weight)=>Math.ceil(measure(line,size,weight)/readingWidth);
  const lengths=allCards.map(card=>card.items.reduce((sum,{title,detail})=>
    sum+lineCount(detail,18,400)+(title?lineCount(title,21,700):0),0));
  const totalLines=lengths.reduce((sum,count)=>sum+count,0);
  // Switch to two columns when enough cards carry a balanced amount of text.
  const wide=allCards.length>=4&&totalLines>=24&&Math.max(...lengths)<=totalLines*.55;
  const width=wide?1120:compactWidth, margin=wide?44:compactMargin, contentWidth=width-margin*2, gutter=wide?20:15;
  const sections=wide||topicCards.length<=1?allCards:
    [...followupCards,{title:"讨论要点",kind:"discussion",items:topicCards}];
  if(!wide) canvas.className="hearing-image-compact";

  const date=row.recordedAt?new Date(row.recordedAt):null;
  const dateValid=date&&Number.isFinite(date.getTime());
  const prefix=row.title.match(/^(\d{1,2})[-/](\d{1,2})\s+(.+)$/s);
  const title=dateValid&&prefix&&Number(prefix[1])===date.getMonth()+1&&Number(prefix[2])===date.getDate()?prefix[3]:row.title;
  const tag="牛马罗盘  ·  会议纪要", tagY=wide?38:32;
  rect(margin,tagY,measure(tag,14,600)+36,24,tones.open.fill,12);
  rect(margin+10,tagY+9,5,5,tones.open.accent,2.5);
  text(tag,margin+21,tagY+1,210,14,600,tones.open.accent);
  const titleTokens=hearingWordSegmenter?paragraph=>Array.from(hearingWordSegmenter.segment(paragraph),part=>part.segment):textTokens;
  let y=text(title,margin,tagY+34,contentWidth,wide?50:43,700,colors.navy,1.14,titleTokens)+8;
  y=text(dateValid?hearingDateFormat.format(date):"日期待核对",margin,y,contentWidth,18,500,colors.muted,1.35)+19;

  function sectionHeading(title,x,top,w,tone,{icon=tone.icon,note=""}={}) {
    const noteWidth=note?measure(note,16,500)+14:0;
    iconTile(icon,x,top,34,tone.badge,tone.accent);
    if(note) text(note,x+w-noteWidth+14,top+7,noteWidth,16,500,colors.muted);
    const bottom=text(title,x+46,top+3,w-46-noteWidth,22,700,colors.navy,1.32);
    return Math.max(top+34,bottom)+12;
  }

  function metric(label,count,x,top,w,tone) {
    rect(x,top,w,90,tone.fill,12,{border:tone.border});
    text(label,x+15,top+10,w-70,16,600,tone.accent,1.24);
    text(String(count),x+15,top+33,w-70,38,700,tone.accent,1.1);
    iconTile(tone.icon,x+w-49,top+12,35,tone.badge,tone.accent);
  }

  if(tasks.length) {
    const top=y, x=margin+18, w=contentWidth-36;
    const total="共 "+tasks.length+(closed.length?" 项记录":" 项");
    y=sectionHeading("会议待办",x,top+16,w,tones.open,{icon:"tasks",note:total});
    const metricWidth=(w-12)/2;
    metric("未完成",open.length,x,y,metricWidth,tones.open);
    metric("已完成",done.length,x+metricWidth+12,y,metricWidth,tones.done);
    y+=102;
    const ordered=[...open,...done,...closed];
    for(const task of ordered.slice(0,10)) {
      const tone=openStatuses.has(task.status)?tones.open:task.status==="已完成"?tones.done:tones.muted;
      const rowY=y, labelWidth=measure(task.status,16,600)+22, detail=taskDetail(task);
      const titleEnd=text(task.title,x+17,rowY+10,w-labelWidth-45,20,600,colors.ink,1.38);
      const end=detail?text(detail,x+17,titleEnd+2,w-34,16,400,colors.muted,1.35):titleEnd;
      const rowHeight=Math.max(44,end+9-rowY);
      rect(x,rowY,w,rowHeight,"#fff",10,{border:tone.border});
      rect(x+5,rowY+9,3,rowHeight-18,tone.accent,1.5);
      pill(task.status,x+w-labelWidth-11,rowY+9,tone.fill,tone.accent);
      y+=rowHeight+6;
    }
    if(ordered.length>10) y=text("另有 "+(ordered.length-10)+" 项任务可在听记中查看",x+1,y+2,w-2,16,500,colors.muted,1.35);
    rect(margin,top,contentWidth,y+10-top,"#f9fbff",16,{border:"#dce8f9",layer:backgrounds});
    y+=10+gutter;
  }

  function callout(title,items,top,tone,asBullets) {
    const x=margin+18, w=contentWidth-36;
    let cursor=sectionHeading(title,x,top+14,w,tone)-4;
    for(const line of items) cursor=asBullets?bullet(line,x,cursor,w,tone.accent)
      :text(clipHearingText(line,290),x,cursor,w,20,400,colors.body,1.48)+5;
    const bottom=cursor+10;
    rect(margin,top,contentWidth,bottom-top,tone.fill,15,{border:tone.border,layer:backgrounds});
    return bottom+gutter;
  }
  if(lead.length) y=callout(leadTitle,lead,y,tones.lead,false);
  if(pending.length) y=callout("待确认与风险",pending.slice(0,4),y,tones.risk,true);

  function pointCards(items,x,top,w) {
    let y=top;
    for(const [index,{title,detail}] of items.entries()) {
      const tone=pointTones[index%pointTones.length], size=34, inset=19, contentX=x+inset+size+13;
      const contentWidth=x+w-inset-contentX, number=String(index+1);
      const titleY=y+16;
      const detailY=title?text(title,contentX,titleY,contentWidth,21,700,colors.navy,1.24)+4:titleY+2;
      const end=text(detail,contentX,detailY,contentWidth,18,400,colors.muted,1.52,titleTokens);
      const bottom=Math.max(y+64,end+15);
      rect(x,y,w,bottom-y,tone.fill,12,{border:tone.border,layer:backgrounds});
      rect(x+inset,y+15,size,size,tone.accent,size/2);
      text(number,x+inset+(size-measure(number,16,700))/2,y+21,size,16,700,"#fff",1.2);
      y=bottom+15;
    }
    return y;
  }

  function card(section,x,top,w) {
    const {kind,items}=section, innerX=x+18, innerW=w-36;
    const tone=kind==="followup"?tones.followup:tones.topic;
    let cursor=sectionHeading(section.title,innerX,top+8,innerW,tone);
    if(kind!=="discussion") return pointCards(items,innerX,cursor,innerW)-3;
    for(const group of items) {
      cursor=text(group.title,innerX,cursor+3,innerW,20,700,colors.navy,1.31)+7;
      cursor=pointCards(group.items,innerX,cursor,innerW)+8;
    }
    return cursor-11;
  }
  const columns=wide?2:1, cardWidth=(contentWidth-gutter*(columns-1))/columns;
  const bottoms=Array(columns).fill(y);
  for(const section of sections) {
    const column=bottoms.indexOf(Math.min(...bottoms));
    const x=margin+column*(cardWidth+gutter);
    bottoms[column]=card(section,x,bottoms[column],cardWidth)+gutter;
  }
  y=Math.max(...bottoms);

  const height=y+18;
  const density=Math.min(2,Math.sqrt(12_000_000/(width*height)));
  canvas.width=Math.ceil(width*density);
  canvas.height=Math.ceil(height*density);
  context.scale(density,density);
  context.fillStyle="#fff";
  context.fillRect(0,0,width,height);
  context.textBaseline="top";
  backgrounds.forEach(paint=>paint());
  shapes.forEach(paint=>paint());
  labels.forEach(paint=>paint());
  return canvas;
}

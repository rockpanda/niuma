import {archiveSearchTerms,matchArchiveFields} from './archive-search.mjs';
import {createHash, randomUUID} from 'node:crypto';

const topic='/v1.0/im/bot/messages/get';
const maxText=4000;
const timeZone='Asia/Shanghai';
const calendar=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
const monthFormat=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit'});
const archiveMonth=value=>{
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())) return '';
  const parts=monthFormat.formatToParts(date);
  return parts.find(x=>x.type==='year').value+'-'+parts.find(x=>x.type==='month').value;
};
const dayText=date=>date.toISOString().slice(0,10);
const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&
  Number.isFinite(Date.parse(value))&&dayText(new Date(value))===value;
const validTime=value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const inputError=message=>Object.assign(new Error(message),{status:400});
const marks=/^(?:帮我|请帮我|请|帮忙)?(?:记个待办|记一下|建个任务|新建任务|记录任务|#待办)[：:\s]*/;
const wxStages=new Map([['待处理','todo'],['进行中','doing'],['等反馈','waiting'],['等待反馈','waiting'],['完成','done'],['已完成','done']]);
export function parseWechatTaskUpdate(text) {
  if(typeof text!=='string'||!/^更新\s*[#＃]/u.test(text)) return null;
  const match=text.match(/^更新\s*[#＃]\s*([1-9１-９][0-9０-９]{0,14})(?![0-9０-９])([\s\S]*)$/u);
  if(!match||match[2]&&!/^[\s:：\p{Script=Han}]/u.test(match[2]))
    return {error:'请带任务编号，例如：更新#6 客户已确认范围'};
  const number=Number(match[1].normalize('NFKC')), body=match[2].trim().replace(/^[:：]\s*/u,'');
  if(!Number.isSafeInteger(number)||!body||body.length>3000) return {number,error:'请填写 1 至 3000 字的更新内容'};
  const status=body.match(/^状态(?:改为|设为|更新为|[:：])\s*(待处理|进行中|等待反馈|等反馈|已完成|完成)(?:\s*[。；;，,、\n]\s*|$)([\s\S]*)$/u);
  if(status) return {number,stage:wxStages.get(status[1]),progress:status[2].trim()};
  if(/^状态(?:改为|设为|更新为|[:：])/u.test(body)) return {number,error:'状态可选：待处理、进行中、等反馈、已完成；补充进展前加句号'};
  const notes=body.match(/^(?:把任务描述改为|任务描述改为|描述改为|备注改为|改描述[:：]|改备注[:：]|描述[:：]|备注[:：])\s*([\s\S]*)$/u);
  if(notes) {
    const value=notes[1].trim().replace(/^「([\s\S]*)」$/u,'$1').trim();
    return value?{number,notes:value}:{number,error:'新描述不能为空'};
  }
  return {number,progress:body};
}
export function parseWechatTaskCommand(text) {
  if(typeof text!=='string') return null;
  if(/^(?:确认删除|删除)\s*[#＃]/u.test(text)) return {error:'微信不再提供删除，请发送「关闭 #12」。'};
  const page=text.match(/^查询(?:\s+第?([1-9]\d{0,3})\s*页)?$/u);
  if(page) return {action:'query-all',page:Number(page[1]??1)};
  const clean=text.replace(/[\u200B\u200C\u200D\u2060\uFEFF]/gu,'').normalize('NFKC');
  const request=clean.match(/^(关闭|完成|查询)(?=\s*[#＃0-9０-９])/u);
  if(!request) return parseWechatTaskUpdate(text);
  const verb=request[1],action=verb==='关闭'?'close':verb==='完成'?'finish':'query';
  const cmd=clean.match(/^(?:关闭|完成|查询)\s*#?\s*([1-9]\d{0,14})(?!\d)([\s\S]*)$/u);
  if(!cmd) return {error:'请带一个任务编号，例如：'+verb+'#12'};
  const number=Number(cmd[1]), tail=cmd[2].trim();
  if(/^(?:号?\s*任务|号)?[\s。.!！:：]*$/u.test(tail)) return {action,number};
  const copied=tail.match(/^\|\s*([^|\n#]+)(?:\|[^\n#]*)?$/u);
  if(copied?.[1].trim()) return {action,number,copiedTitle:copied[1].trim()};
  if(action==='close'||action==='finish') {
    const raw=text.match(/^(?:关闭|完成)\s*[#＃]?\s*[0-9０-９]+\s*(?:号?\s*任务|号)?([\s\S]*)$/u);
    const note=raw?.[1].trim().replace(/^[:：]\s*/u,'')??'';
    // Accept a result, not a second target or a question about closing.
    if(note&&note.length<=1500&&!/^[-–—/、，,]\s*[0-9０-９]/u.test(note)&&!/^[\s|｜#＃0-9０-９.。?!！?？]|^(?:吗|么|要不要|是否|先别|不要|取消关闭|和\s*[#＃]|\u3001\s*[#＃])|(?:[?？]\s*$)/u.test(note)&&
      !/[#＃]\s*[0-9０-９]/u.test(note)) return {action,number,...(action==='close'?{closeNote:note}:{finishNote:note})};
  }
  return {error:'请只发一个编号，例如：'+verb+'#12'+(action==='close'?' 已完成部署':'')};
}
export const wechatTaskBinding=state=>state.weixin?.token?digest(JSON.stringify([state.weixin.bot,state.weixin.user,state.weixin.token])):'';
const forwardMark=/^(?:转发:|#转发(?:\s+|:))\s*/;
const dates=/(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}(?:\s*[日号])?|今天|明天|后天|(?:下|本|这)?(?:周|星期)\s*[一二三四五六日天1-7](?!\d)|(?:下|本|这)(?:周|星期)(?:末)?(?!\s*\d)|周末)/g;
const cutoffSuffix=/^\s*(?:之前|以前|以内|前|内)(?!后)/;
const cutoffSuffixAtEnd=/\s*(?:之前|以前|以内|前|内)$/;
const wholeWeek=/^(?:(?:本|这|下)(?:周|星期)(?:末)?|周末)$/;
const timeOfDay=/^\s*(?:(上午|早上|中午|下午|晚上)\s*)?(\d{1,2})(?::(\d{2})|\s*[点时](?:\s*(半|(\d{1,2})(?:\s*分)?))?)?/;

function resolveDay(value,reference) {
  const parts=Object.fromEntries(calendar.formatToParts(reference).map(p=>[p.type,p.value]));
  const day=new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  const offset=['今天','明天','后天'].indexOf(value);
  if(offset>=0) return dayText(new Date(day.getTime()+offset*86400000));
  if(/周|星期/.test(value)) {
    const current=(day.getUTCDay()+6)%7;
    const last=value.at(-1);
    const weekday=wholeWeek.test(value)?6:/^[1-7]$/.test(last)?Number(last)-1:'一二三四五六日'.indexOf(last.replace('天','日'));
    const delta=weekday-current;
    day.setUTCDate(day.getUTCDate()+delta+(value.startsWith('下')?7:/^[本这]/.test(value)?0:delta<0?7:0));
    return dayText(day);
  }
  const numbers=value.match(/\d+/g).map(Number);
  const [year,month,date]=numbers.length===3?numbers:[Number(parts.year),...numbers];
  const result=[year,String(month).padStart(2,'0'),String(date).padStart(2,'0')].join('-');
  return validDay(result)?result:'';
}

function resolveTime(value) {
  const match=value.match(timeOfDay);
  if(!match||!/[点时:]/.test(match[0])) return {length:0,time:''};
  let hour=Number(match[2]);
  if(['中午','下午','晚上'].includes(match[1])&&hour<12) hour+=12;
  if(['上午','早上'].includes(match[1])&&hour===12) hour=0;
  const minute=match[3]??(match[4]==='半'?'30':match[5]??'00');
  const time=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
  return {length:match[0].length,time:validTime(time)?time:''};
}

export function parseImMessage(text,{forwarded=false,reference=new Date()}={}) {
  const original=text.normalize('NFKC').trim().replace(marks,'').trim();
  const needsReview=forwarded||forwardMark.test(original);
  const clean=original.replace(forwardMark,'').trim();
  const first=clean.split(/\r?\n/).find(line=>line.trim())?.trim()??'';
  const plainTitle=first.slice(0,120);
  const draft={title:plainTitle||'待整理的消息',date:'',time:'',remindAt:''};
  if(clean.includes('\n')||clean.length>120||!plainTitle||/^(?:好[的呀]?|收到|谢谢|了解|可以|在吗|OK)[。!！?？]*$/i.test(clean)) {
    return {...draft,review:true};
  }
  const reminder=/提醒(?:我|一下)?/.test(clean);
  const matches=[...clean.matchAll(dates)];
  const tails=matches.map(match=>{
    const end=match.index+match[0].length;
    const clock=resolveTime(clean.slice(end));
    const suffix=clean.slice(end+clock.length).match(cutoffSuffix)?.[0]??'';
    return {match,end,clock,suffix};
  });
  const deadline=/截止|到期/.test(clean)||tails.some(({suffix})=>suffix);
  if(!reminder&&!deadline) return {...draft,review:needsReview};
  if(tails.length!==1||reminder&&deadline||/提前|之前提醒|每[天周月]/.test(clean)) return {...draft,review:true};
  const {match,end,clock,suffix}=tails[0],date=resolveDay(match[0],reference);
  if(!date||clock.length&&!clock.time) return {...draft,review:true};
  const prefix=clean.slice(0,match.index).replace(/(?:^|\s)在\s*$/,'');
  const title=(prefix+clean.slice(end+clock.length+suffix.length))
    .replace(/提醒(?:我|一下)?|截止(?:日期)?|到期/g,'')
    .replace(/^[\s,，:：。;；前]+|[\s,，:：。;；前]+$/g,'').trim();
  if(!title) return {...draft,review:true};
  return {title,date:deadline||reminder&&!clock.time?date:'',time:deadline?clock.time:'',
    remindAt:reminder&&clock.time?date+'T'+clock.time:'',review:needsReview};
}

const taskAction=/^(?:核对|跟进|确认|提交|发送|发给|整理|准备|补充|更新|完成|安排|参加|预约|联系|沟通|检查|复核|测试|修复|修改|撰写|编写|起草|编制|制作|部署|安装|上传|下载|交付|交|回复|提醒|给[^，。！？\s]{1,20}(?:发|发送|打电话))\s*(\S[\s\S]*)$/;

// An unambiguous dated customer appointment may start with the organization, not the verb.
const shortScheduledAction=/^(?:开会|参会|值班|出差|面试|考试|提交|汇报|对接|复盘)(?:[\s：:]*[^，。！？]*)?$/u;
// A dated on-site filming instruction is a planned activity, not a deadline.
const scheduledMedia=/^(?:去[^，,。!?！？；;\s]{2,28}\s*)?(?:拍摄|录制|拍)\s*([^，,。!?！？；;]{2,60})$/u;
const isScheduledMedia=value=>scheduledMedia.test(value)&&/(?:视频|照片|合影|素材|短片|宣传片|花絮|成片|镜头)/u.test(value)
  &&!/(?:能不能|可不可以|要不要|行不行|怎么样|什么时候|再说|打算|可能|考虑|是否|听说|据说|后续看)/u.test(value);
const personalAppointment=/^(?:体检|吃烧烤|吃饭|聚餐|聚会)$/u;
const vaguePeriodHead=/^(早上|上午|中午|下午|晚上|凌晨|傍晚|清晨)\s*/;
const actionReminderHead=/^(?:别忘了|记得|需要|要去)\s*/;
const datedCustomerName='(?:与|和|跟)?(?:川航|[\\p{Script=Han}A-Za-z0-9·（）()]{1,22}(?:航空|银行|集团|公司|大学|学院|医院|研究院|研究所|客户|团队))';
const customerOnly=new RegExp('^'+datedCustomerName+'$','u');
const datedCustomerAction=new RegExp('^'+datedCustomerName+'[\\s，、:：]*(?:交流|沟通|对接|开会|汇报|讨论|联调|评审|拜访)\\s*[^，。！？\\s][^，。！？]*$','u');
// A customer/project label followed by a concrete instruction is a single task.
const labeledWork=/^([\p{Script=Han}A-Za-z][\p{Script=Han}A-Za-z0-9·._()/-]{1,21})(?:\s*[:：]\s*|\s+)((?:准备|整理|补充|制作|编写|起草|跟进|核对|复核|安排|提交|发送|发给|部署|检查|测试|更新|修复|修改|交付)\s*\S.*)$/u;
function labeledTaskTitle(candidate) {
  const parts=candidate.match(labeledWork);
  if(!parts) return '';
  const [,label,work]=parts;
  if(/^(?:我|你|他|她|它|咱|大家|客户(?:说|反馈|建议|希望)|同事(?:说|反馈|建议|希望)|听说|据说|关于|比如|示例|会议纪要|历史记录)|(?:说|建议|表示|提到|反馈|希望|打算|计划|考虑|可能|需要|预计|要求|应该|还没|未完成|昨天|前天|今天|明天|上周|下周|已|正在)$/u.test(label)) return '';
  const action=work.split(/(?:\s+|[，,]\s*)(?=(?:多|再|顺手)(?:准备|补充|带上|加上|整理))/u,1)[0].trim();
  const subject=action.match(taskAction)?.[1]?.trim();
  if(!subject||/^(?:一下|下|这个|那个|这事|那事|一下这个|一下那个|一些|事情|任务|情况)$/u.test(subject)||!/[\p{L}\p{N}]/u.test(subject)) return '';
  return label+'：'+action;
}

// Compact project follow-ups are commonly sent as titles, with the action last.
// Require a subject and a specific object; a bare project name or topic is not a task.
const projectFollowup=/^[\p{Script=Han}A-Za-z0-9·（）() _-]{2,32}(?:项目|客户|现场|交付|验收|迁移)[\s:：、-]*[\p{Script=Han}A-Za-z0-9·（）() _-]{2,32}(?:沟通|对接|确认|核对|协调|跟进|评审|复核|联调|排查|验证|整改)$/u;
function isProjectFollowup(candidate) {
  return projectFollowup.test(candidate)&&!/(?:^|[\s:：])(?:我|你|他|她|我们|他们|如果|关于|据说|昨天|前天|上周)(?=\S)|(?:说|反馈称|表示|建议|计划|刚刚|正在|正在进行|已|过了|做过|需要吗|什么时候|怎么样|进展如何|供参考|纪要|记录|通知|周报)/u.test(candidate);
}

export function classifyMessage(text,options) {
  const draft=parseImMessage(text,options);
  const clean=text.normalize('NFKC').trim();
  const explicit=/^(?:#待办(?:\s|:)|(?:请帮我|帮我|请|帮忙)?(?:记个待办|建个任务|新建任务|记录任务))/.test(clean);
  if(draft.review||/[吗么呢][。!！]*$/.test(clean)||/[?？]|https?:\/\/|[；;]|(?:已完成|已提交|已发送|已经|完成了|提交了|发送了|好了|不用|不要|取消|暂不|是否|能否|如果|有空|尽快|稍后|待定|左右|之后|或是|或者|另外|然后|以及)/.test(clean)) {
    return {draft,eligible:false};
  }
  let datedAppointment=false;
  let candidate=draft.title
    .replace(/^(?:请帮我|帮我|请|帮忙|我要|我需要)\s*/, '')
    .replace(/(?:一下吧|一下|吧)?[。！!]*$/, '').trim();
  const mentionedDate=[...clean.matchAll(dates)];
  if(!draft.date&&!draft.remindAt&&mentionedDate.length) {
    // A date before an action specifies when it should be done.
    const leading=mentionedDate[0];
    const taskText=clean.replace(marks,'').replace(/^(?:请帮我|请|帮我|我需要|我要)?\s*在?\s*/,'').trim();
    const date=resolveDay(leading[0],options.reference);
    const pos=taskText.indexOf(leading[0]);
    const party=pos>0?taskText.slice(0,pos).trim().replace(/[，、:：]+$/,'').trim():'';
    if(mentionedDate.length!==1||!date||pos<0||party&&!customerOnly.test(party)) return {draft,eligible:false};
    const remaining=taskText.slice(pos+leading[0].length);
    const clock=resolveTime(remaining);
    if(clock.length&&!clock.time) return {draft,eligible:false};
    const span=remaining.trimStart().match(vaguePeriodHead);
    const period=!clock.length&&span?span[1]:'';
    candidate=(period?remaining.trimStart().slice(span[0].length):remaining.slice(clock.length))
      .replace(/^[\s,，:：]+/,'').replace(actionReminderHead,'').replace(/[。！!]+$/,'').trim();
    if(party) candidate=party+"："+candidate;
    const media=!party&&!wholeWeek.test(leading[0])&&isScheduledMedia(candidate);
    datedAppointment=media||datedCustomerAction.test(candidate)||!party&&
      (shortScheduledAction.test(candidate)||!wholeWeek.test(leading[0])&&personalAppointment.test(candidate));
    if(!taskAction.test(candidate)&&!datedAppointment) return {draft,eligible:false};
    Object.assign(draft,media?{title:candidate,startDate:date,startTime:clock.time,...(period?{period}:{})}:
      {title:candidate,date,time:clock.time,...(period?{period}:{})});
  }
  if(/(?:周末|月底|月初|(?:下|本|这)(?:周|星期))|[零一二三四五六七八九十两\d]+\s*[点时](?!间)|(?:上午|早上|下午|晚上|中午)(?=\s|[零一二三四五六七八九十两\d])/.test(candidate)) {
    return {draft,eligible:false};
  }
  if((draft.date||draft.remindAt)&&(shortScheduledAction.test(candidate)||personalAppointment.test(candidate))) datedAppointment=true;
  const labelTitle=!explicit&&!mentionedDate.length&&!draft.date&&!draft.remindAt&&
    !/(?:可能|建议|打算|计划先|还没|没做|未完成|据说)/u.test(clean)&&labeledTaskTitle(candidate);
  if(labelTitle) {
    draft.title=labelTitle;
    return {draft,eligible:true};
  }
  if(!explicit&&!mentionedDate.length&&!draft.date&&!draft.remindAt&&isProjectFollowup(candidate)) {
    draft.title=candidate;
    return {draft,eligible:true};
  }
  const subject=candidate.match(taskAction)?.[1];
  if(!explicit&&!datedAppointment&&(!subject||!/[^\p{P}\s]/u.test(subject)||
    /^(?:一下|下|这个|那个|这事|那事|一下这个|一下那个|一些|事情|任务|情况)$/.test(subject))) {
    return {draft,eligible:false};
  }
  if(!explicit) draft.title=candidate;
  return {draft,eligible:true};
}

export function verifyImSuggestion(text,created,output) {
  const clean=value=>typeof value==='string'?value.normalize('NFKC').replace(/\s+/g,' ').trim():'';
  const original=clean(text);
  const literal=(value,limit)=>{
    const guess=clean(value);
    return guess&&guess.length<=limit&&original.includes(guess)?guess:'';
  };
  const title=literal(output?.action,120);
  if(!title||/[？?]|(?:不要|不用|取消|暂不|已完成|已经完成)/.test(original)) return null;
  const ref=new Date(created);
  if(!Number.isFinite(ref.getTime())) return null;
  const allDays=[...original.matchAll(dates)];
  const dayEvidence=clean(output?.dayEvidence);
  const dayWord=allDays.length===1?allDays[0][0]:'';
  // A unique date found in the original can be calculated independently of AI.
  // Accept an exact citation or the complete literal phrase including a cutoff suffix.
  const groundedDay=dayWord&&(!dayEvidence||literal(dayEvidence,30)&&
    (dayEvidence===dayWord||dayEvidence.replace(cutoffSuffixAtEnd,'').trim()===dayWord));
  const date=groundedDay?resolveDay(dayWord,ref):'';
  const period=literal(output.period,8);
  const fuzzyPeriod=/^(?:早上|上午|中午|下午|晚上|凌晨|傍晚|清晨)$/.test(period)?period:'';
  const clocks=[...original.matchAll(/(?:上午|早上|中午|下午|晚上)?\s*\d{1,2}(?::\d{2}|[点时](?:半|\d{1,2}分?)?)/g)].map(match=>match[0].trim());
  const timeEvidence=literal(output.timeEvidence,20);
  const time=date&&clocks.length===1&&clocks[0]===timeEvidence?resolveTime(timeEvidence).time:'';
  const reminder=/提醒(?:我|一下)?/.test(original);
  return {title,date,time:reminder?'':time,remindAt:reminder&&time?date+'T'+time:'',period:fuzzyPeriod};
}

// Shared automatic admission gate: a model cannot supply a new action, date or
// a completion that is not grounded in the incoming message.
export function verifyAutomaticImSuggestion(text,created,output) {
  if(!aiCandidate(text)||output?.intent!=='task'||output?.confidence!=='high'||
    /(?:还没定|没定下来|不确定|可能要|有可能|待定|尚未确定|的话|视情况|条件允许)|[吗么呢][。!！]*$/.test(text.trim()))return null;
  const draft=verifyImSuggestion(text,created,output);
  const mentionsDay=[...text.normalize('NFKC').matchAll(dates)].length>0;
  return draft&&(!mentionsDay||draft.date||draft.remindAt)?draft:null;
}

function readDraft(body) {
  const title=typeof body.title==='string'?body.title.trim():'';
  const {date='',time='',remindAt=''}=body;
  const validReminder=typeof remindAt==='string'&&remindAt.length===16&&remindAt[10]==='T'&&
    validDay(remindAt.slice(0,10))&&validTime(remindAt.slice(11));
  if(!title||title.length>120||typeof date!=='string'||date&&!validDay(date)||
    typeof time!=='string'||time&&(!date||!validTime(time))||remindAt!==''&&!validReminder) {
    throw inputError('请核对任务名称、截止日期和提醒时间');
  }
  return {title,date,time,remindAt};
}

const receiveDingText=message=>{
  if(message.msgtype==='text') return message.text?.content;
  if(message.msgtype==='richText'&&Array.isArray(message.content?.richText)) {
    return message.content.richText.flatMap(part=>typeof part?.text==='string'?[part.text]:[]).join('\n');
  }
};
const digest=text=>createHash('sha256').update(text).digest('hex');
const publicRow=({key,intakeTask,...row})=>({...row,...(intakeTask?{taskCreated:true}:{})});
const messageGroups={inbox:['review'],tasks:['ready','imported'],archive:['archived']};
const transitions={ready:'review',imported:'ready'};
const malformed=value=>typeof value!=='string'||value.length>256||!value.trim();

export function aiCandidate(text) {
  const value=text.normalize('NFKC').trim();
  return value.length>=4&&value.length<=1500&&!/[\r\n；;？?]|https?:\/\//i.test(value)&&
    !/^(?:#转发|转发[:：])|(?:不要|不用|取消|暂不|已完成|已经|完成了|如果|是否|或者)/.test(value)&&
    (taskAction.test(value)||[...value.matchAll(dates)].length>0||/(?:记得|别忘|提醒|请帮|帮我|需要|得把|要把|开会|对接|跟进|沟通|安排|提交|发给|完成|弄一下|看一下|碰一下|跟一下|过一遍)/.test(value));
}

function insert(state,{key,source,text,draft,created,taskText,aiPending=false,status='review'}) {
  const existing=(state.imIntake??[]).find(row=>row.key===key);
  if(existing) return {row:publicRow(existing),created:false};
  if((state.imDeleted??[]).some(row=>row.key===key)) {
    return {row:{deleted:true},created:false};
  }
  const row={id:randomUUID(),key,source,text,draft,created:created??new Date().toISOString(),status};
  if(status==='ready') row.automatic=true;
  if(taskText) row.taskText=taskText;
  if(aiPending&&status==='review') row.aiPending=true;
  (state.imIntake??=[]).push(row);
  return {row:publicRow(row),created:true};
}

// A dated daily log may contain several distinct actions. Keep each source clause
// together with the complete message, and only accept clear, independent activities.
function workLogIdentity(draft) {
  return JSON.stringify([draft.title.normalize('NFKC').replace(/\s+/gu,'').trim(),draft.date,draft.time,
    draft.remindAt,draft.completedDate??'']);
}
export function datedWorkLog(text,reference) {
  if(typeof text!=='string'||!Number.isFinite(reference.getTime())||
    /[?？]|https?:\/\/|^(?:#转发|转发[:：])|(?:不要|不用|取消|计划|考虑|待定|如果|是否|或者)/.test(text)) return null;
  const normalized=text.normalize('NFKC').trim();
  // An explicit date or a new concrete action starts another item. A following
  // action without its own date inherits the previous item's day.
  const fragments=normalized.split(/[,，;；。！\n]+(?=\s*(?:前天|昨天|今天|明天|后天|核对|跟进|确认|提交|发送|发给|整理|准备|补充|更新|完成|安排|参加|预约|联系|沟通|检查|复核|测试|修复|修改|撰写|编写|起草|编制|制作|部署|安装|上传|下载|交付|回复))/u);
  if(fragments.length<2||fragments.length>12||!/^(?:前天|昨天|今天|明天|后天)/u.test(normalized)) return null;
  const drafts=[],seen=new Set();
  let label='';
  for(const [index,fragment] of fragments.entries()) {
    const clause=fragment.trim().replace(/[。！!]+$/u,'');
    const match=clause.match(/^(前天|昨天|今天|明天|后天)\s*(.+)$/u);
    if(match) label=match[1];
    if(!label) return null;
    const content=match?match[2]:clause;
    let draft;
    if(label==='昨天'||label==='前天') {
      const title=content.replace(/^(?:已完成(?:了)?|已经完成(?:了)?|进行了|已)/u,'').trim();
      const explicit=/^(?:已完成|已经完成|进行了)/u.test(content);
      const unfinished=/(?:未通过|没通过|不通过|没有通过|未完成|没完成|还没|尚未|未能|没能|未提交|未解决|没有完成|失败|未达标|未验收|未确认|没做)/u.test(content);
      if(!title||title.length>120||/[，,；;。\n]|准备|打算|等待|待定/u.test(content)||
        !unfinished&&!explicit&&!taskAction.test(title)&&!/(?:沟通|交流|对接|讨论|评审|联调|汇报|会议|测试|培训|验收|拜访)$/u.test(title)) return null;
      // Other negated outcomes need human review before recording a completion.
      if(!unfinished&&/(?:未|没有|没|不|无法|否决|拒绝|中断|受阻|延期|暂停)/u.test(content)&&!explicit) return null;
      const date=dayText(new Date(Date.parse(resolveDay('今天',reference))-(label==='昨天'?1:2)*86400000));
      draft={title,date,time:'',remindAt:'',...(unfinished?{}:{completedDate:date})};
    } else {
      const result=classifyMessage(label+content,{reference});
      if(!result.eligible) return null;
      draft=result.draft;
    }
    const identity=workLogIdentity(draft);
    if(seen.has(identity)) continue;
    seen.add(identity);
    drafts.push({index,taskText:clause,draft});
  }
  return drafts;
}

function insertWorkLog(state,entry,parts,primary) {
  let added=0;
  const previous=(state.imIntake??[]).filter(row=>row.key===entry.key||row.key.startsWith(entry.key+':worklog:'));
  const seen=new Set(previous.map(row=>workLogIdentity(row.draft)));
  for(const part of parts) {
    const identity=workLogIdentity(part.draft);
    if(seen.has(identity)) continue;
    const key=part.index===primary?entry.key:entry.key+':worklog:'+part.index;
    if(insert(state,{...entry,...part,key,status:'ready'}).created) {
      added++;
      seen.add(identity);
    }
  }
  return added;
}

// Repair existing automatic imports when a previous parser kept just one clause.
// A matching title/date is required, and original task IDs and deletion receipts are retained.
export function recoverWorkLogs(state) {
  if(state.imAutoCreate===false) return 0;
  let added=0;
  for(const row of [...(state.imIntake??[])]) {
    if(row.source!=='weixin'||!row.automatic||!['ready','imported'].includes(row.status)||row.key.includes(':worklog:')) continue;
    const parts=datedWorkLog(row.text,new Date(row.created));
    if(!parts) continue;
    const primary=parts.find(({draft})=>workLogIdentity(draft)===workLogIdentity(row.draft));
    if(!primary) continue;
    added+=insertWorkLog(state,{key:row.key,source:row.source,text:row.text,created:row.created},parts,primary.index);
  }
  return added;
}

export function createImIntake({store,env,fetcher,Socket=globalThis.WebSocket,aiService,autoAiByDefault=false,trustedDingReceive}) {
  const {NIUMA_DING_CLIENT_ID:clientId,NIUMA_DING_CLIENT_SECRET:clientSecret,
    NIUMA_DING_CORP_ID:corpId,NIUMA_DING_OWNER_USER_ID:userId}=env;
  const configured=[clientId,clientSecret,corpId,userId].every(value=>typeof value==='string'&&value.trim());
  let connection=configured?'connecting':'unconfigured';
  let stopped=false,socket,timer,watchdog,aiTimer,retries=0,aiBusy=false;
  const aiQueue=new Set();
  const autoAiAllowed=()=>store.read().imAutoCreate!==false&&(store.read().imAutoAi??autoAiByDefault)===true;
  function enqueueAi(row) {
    if(!aiService||!row?.aiPending||row.status!=='review'||(row.aiRetryAt??0)>Date.now()||aiQueue.has(row.id)) return;
    aiQueue.add(row.id);
    queueMicrotask(drainAi);
  }
  function scanAi() {
    if(stopped||!autoAiAllowed()) return;
    for(const row of store.read().imIntake??[]) enqueueAi(row);
  }
  async function drainAi() {
    if(aiBusy||stopped) return;
    aiBusy=true;
    try {
      for(const id of aiQueue) {
        let outcome;
        try {
          const row=(store.read().imIntake??[]).find(item=>item.id===id);
          if(stopped||!autoAiAllowed()||row?.status!=='review'||!row.aiPending||(row.aiRetryAt??0)>Date.now()) continue;
          const service=aiService();
          if(!service?.ai) {outcome='unconfigured';continue;}
          const output=await service.imTaskAssist({text:row.text,receivedAt:row.created,automatic:true});
          if(output?.intent!=='task'||output?.confidence!=='high'||/(?:还没定|没定下来|不确定|可能要|有可能|待定|尚未确定)|[吗么呢][。!！]*$/.test(row.text.trim())) {
            outcome='unclear';
            continue;
          }
          const draft=verifyImSuggestion(row.text,row.created,output);
          const mentionsDay=[...row.text.normalize('NFKC').matchAll(dates)].length>0;
          if(!draft||mentionsDay&&!draft.date&&!draft.remindAt) {outcome='evidence';continue;}
          const current=(store.read().imIntake??[]).find(item=>item.id===id);
          if(stopped||!autoAiAllowed()||current?.status!=='review') continue;
          store.write(state=>{
            const target=state.imIntake.find(item=>item.id===id);
            target.draft=draft;target.status='ready';target.automatic=true;target.automaticMethod='ai';target.aiOutcome='accepted';
            delete target.aiPending;
            delete target.aiRetryAt;
          });
        } catch {outcome='failed';}
        finally {
          aiQueue.delete(id);
          if(outcome&&!stopped&&autoAiAllowed()&&(store.read().imIntake??[]).some(row=>row.id===id&&row.status==='review')) {
            try {
              store.write(state=>{
                const row=state.imIntake.find(row=>row.id===id);
                row.aiOutcome=outcome;
                row.aiAttempts=(row.aiAttempts??0)+1;
                if(outcome==='failed'&&row.aiAttempts<3) row.aiRetryAt=Date.now()+row.aiAttempts*60000;
                else {
                  delete row.aiPending;
                  delete row.aiRetryAt;
                }
              });
            } catch { /* A metadata write failure must not block later messages. */ }
          }
        }
      }
    } finally {aiBusy=false;}
  }
  function record(message) {
    return store.write(state=>insert(state,message));
  }
  function receiveWeixin(state,messages) {
    const {bot,user}=state.weixin;
    let added=0;
    for(const message of messages) {
      if(message?.message_type!==1||message.from_user_id!==user||message.group_id||message.delete_time_ms||
        message.to_user_id&&message.to_user_id!==bot||!Array.isArray(message.item_list)) continue;
      const text=message.item_list.map(item=>item?.type===1?item.text_item?.text:item?.type===3?item.voice_item?.text:null)
        .filter(part=>typeof part==='string'&&part.trim()).join('\n').trim();
      if(!text) continue;
      const stamp=Number(message.create_time_ms);
      const reference=Number.isFinite(stamp)&&stamp>0&&stamp<8640000000000000?new Date(stamp):new Date();
      const identity=message.message_id||message.client_id||[message.seq,message.create_time_ms,text];
      const key='weixin:'+digest(JSON.stringify([bot,user,String(identity)]));
      const update=parseWechatTaskCommand(text);
      if(update) {
        if(!message.item_list.every(item=>item?.type===1)) continue;
        const account=wechatTaskBinding(state);
        if(!account) continue;
        const queue=(state.weixinTaskUpdates??=[]);
        if(queue.some(item=>item.id===key)) continue;
        const entry=Object.entries(state.taskNumberRegistry?.entries??{}).find(([,number])=>number===update.number);
        const row={id:key,account,created:reference.toISOString(),taskId:entry?.[0]??null,...update};
        queue.push(row);
        added++;
        continue;
      }
      // Replayed messages must not change which task owns the original message ID.
      if((state.imIntake??[]).some(row=>row.key===key)||(state.imDeleted??[]).some(row=>row.key===key)) continue;
      const parts=state.imAutoCreate!==false?datedWorkLog(text,reference):null;
      if(parts) {
        const primary=parts.findLast(({draft})=>!draft.completedDate)??parts.at(-1);
        added+=insertWorkLog(state,{key,source:'weixin',text,created:reference.toISOString()},parts,primary.index);
        continue;
      }
      const {draft,eligible}=classifyMessage(text,{reference});
      const direct=state.imAutoCreate!==false&&eligible;
      const aiPending=Boolean(aiService&&!direct&&state.imAutoCreate!==false&&(state.imAutoAi??autoAiByDefault)===true&&
        message.item_list.every(item=>item?.type===1)&&aiCandidate(text));
      const result=insert(state,{key,source:'weixin',text,draft,created:reference.toISOString(),aiPending,status:direct?'ready':'review'});
      if(result.created) {
        added++;
        enqueueAi(result.row);
      }
    }
    return added;
  }
  function paste(body) {
    if(typeof body.text!=='string'||!body.text.trim()||body.text.length>maxText||
      typeof body.clientId!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(body.clientId)) throw inputError('请输入 1 至 4000 字的消息');
    const draft=body.draft?readDraft(body.draft):parseImMessage(body.text,{forwarded:true});
    return record({key:'wechat:'+body.clientId,source:'wechat',text:body.text.trim(),draft});
  }
  function update(id,status,draft) {
    const found=(store.read().imIntake??[]).find(row=>row.id===id);
    if(!found) throw Object.assign(new Error('没有找到这条 IM 消息'),{status:404});
    if(found.status===status&&(!draft||JSON.stringify(found.draft)===JSON.stringify(draft))) return publicRow(found);
    if(found.status!==transitions[status]) {
      throw Object.assign(new Error('这条消息的状态已更新，请刷新后再试'),{status:409});
    }
    return store.write(state=>{
      const row=state.imIntake.find(item=>item.id===id);
      if(draft) row.draft=draft;
      row.status=status;
      delete row.aiPending;
      delete row.aiRetryAt;
      return publicRow(row);
    });
  }
  function taskSource(id) {
    if(malformed(id)) throw inputError('消息编号无效');
    const row=(store.read().imIntake??[]).find(item=>item.id===id);
    if(!row||row.status!=='imported') {
      throw Object.assign(Error('只有已转任务且未归档的消息可以补建任务'),{status:409});
    }
    return publicRow(row);
  }
  function withRefreshedDraft(row) {
    if(row.status!=='review'||row.aiOutcome!=='evidence'||!['weixin','dingtalk'].includes(row.source)) return row;
    const reference=new Date(row.created);
    if(!Number.isFinite(+reference)) return row;
    const {draft,eligible}=classifyMessage(row.text,{reference});
    // A newer parser can improve the suggestion without re-importing an old message.
    return eligible?{...row,draft,aiOutcome:undefined}:row;
  }
  function archiveMessage(id,restore=false) {
    if(malformed(id)) throw inputError('消息编号无效');
    const current=(store.read().imIntake??[]).find(row=>row.id===id);
    if(!current) throw Object.assign(new Error('没有找到这条消息'),{status:404});
    if(!restore&&current.status==='archived') return publicRow(current);
    if(restore&&['review','imported'].includes(current.status)) return publicRow(current);
    if(restore&&current.archiveReason==='task-deleted') {
      throw Object.assign(new Error('关联任务已删除，不能直接恢复消息为任务'),{status:409});
    }
    if(restore&&current.archiveReason==='task-completed') {
      throw Object.assign(new Error('请在任务清单重新打开任务，消息会自动恢复'),{status:409});
    }
    if(restore?current.status!=='archived':!['review','imported'].includes(current.status)) {
      throw Object.assign(new Error('这条消息正在同步，完成后再归档'),{status:409});
    }
    return store.write(state=>{
      const row=state.imIntake.find(item=>item.id===id);
      if(restore) {
        row.status=row.archivedFrom==='imported'?'imported':'review';
        delete row.archivedFrom;
      } else {
        row.archivedFrom=row.status;
        row.status='archived';
        delete row.aiPending;
        delete row.aiRetryAt;
      }
      return publicRow(row);
    });
  }
  function syncCompleted(items) {
    if(!Array.isArray(items)||items.length>200||items.some(item=>!item||malformed(item.id)||
      !(item.deleted===true&&item.done===undefined||item.deleted===undefined&&typeof item.done==='boolean'))) {
      throw inputError('任务同步参数无效');
    }
    const states=new Map(items.map(item=>[item.id,item]));
    const automatic=row=>row.status==='archived'&&['task-completed','task-deleted'].includes(row.archiveReason);
    const target=(row,item)=>item.deleted?'task-deleted':item.done?'task-completed':'';
    const pending=(store.read().imIntake??[]).filter(row=>{
      const item=states.get(row.id);
      if(!item) return false;
      const reason=target(row,item);
      return automatic(row)?(row.archiveReason!==reason):row.status==='imported'&&Boolean(reason);
    });
    if(!pending.length) return {changed:0};
    const changes=new Map(pending.map(row=>[row.id,target(row,states.get(row.id))]));
    return store.write(state=>{
      for(const row of state.imIntake) {
        if(!changes.has(row.id)) continue;
        const reason=changes.get(row.id);
        if(reason) {
          row.status='archived';row.archivedFrom='imported';row.archiveReason=reason;
        } else {
          row.status='imported';delete row.archivedFrom;delete row.archiveReason;
        }
      }
      return {changed:changes.size};
    });
  }
  function removeArchived(id) {
    if(malformed(id)) throw inputError('消息编号无效');
    return store.write(state=>{
      if((state.imDeleted??[]).some(row=>row.id===id)) return {ok:true};
      const index=(state.imIntake??[]).findIndex(row=>row.id===id);
      if(index<0) throw Object.assign(new Error('没有找到这条消息'),{status:404});
      const row=state.imIntake[index];
      if(row.status!=='archived') throw Object.assign(new Error('只能删除已归档的消息'),{status:409});
      (state.imDeleted??=[]).push({id,key:row.key});
      state.imIntake.splice(index,1);
      return {ok:true};
    });
  }
  async function reply(message,text) {
    if(typeof message.sessionWebhook!=='string') return;
    let url;
    try {url=new URL(message.sessionWebhook);} catch {return;}
    if(url.origin!=='https://oapi.dingtalk.com'||url.pathname!=='/robot/sendBySession'||url.username||url.password) return;
    if(message.sessionWebhookExpiredTime&&Number(message.sessionWebhookExpiredTime)<=Date.now()) return;
    await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({msgtype:'text',text:{content:text}})});
  }
  async function receive(message) {
    if(!configured||message.conversationType!=='1'||message.chatbotCorpId!==corpId||
      message.senderStaffId!==userId||malformed(message.msgId)) return;
    if(trustedDingReceive)return trustedDingReceive(message);
    const source=receiveDingText(message);
    if(typeof source!=='string'||!source.trim()||source.length>maxText) {
      await reply(message,'请重新发送一条 4000 字以内的单聊文本。').catch(()=>{});
      return;
    }
    const timestamp=Number(message.createAt);
    const reference=Number.isFinite(timestamp)&&timestamp>0&&timestamp<=8640000000000000?new Date(timestamp):new Date();
    const {draft,eligible}=classifyMessage(source,{forwarded:message.msgtype!=='text',reference});
    const status=store.read().imAutoCreate!==false&&eligible?'ready':'review';
    const aiPending=Boolean(aiService&&status==='review'&&message.msgtype==='text'&&autoAiAllowed()&&aiCandidate(source));
    const result=record({key:'dingtalk:'+digest(message.msgId),source:'dingtalk',text:source.trim(),draft,created:reference.toISOString(),aiPending,status});
    if(result.created) {
      enqueueAi(result.row);
      const summary=status==='ready'?'已识别为待办，将自动同步到罗盘任务清单。':'消息已保存到罗盘「消息收件箱」，可转成任务或归档。';
      void reply(message,summary).catch(()=>{});
    }
  }
  function reconnect() {
    if(stopped||timer) return;
    connection='disconnected';
    const delay=Math.min(60000,2000*2**Math.min(retries++,5));
    timer=setTimeout(()=>{timer=null;void connect();},delay);
    timer.unref();
  }
  function resetWatchdog(active) {
    clearTimeout(watchdog);
    watchdog=setTimeout(()=>{if(socket===active) active.close();},90000);
    watchdog.unref();
  }
  async function connect() {
    if(stopped||!configured) return;
    if(typeof Socket!=='function') {connection='runtime-unavailable';return;}
    connection='connecting';
    try {
      const response=await fetcher('https://api.dingtalk.com/v1.0/gateway/connections/open',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},
        body:JSON.stringify({clientId,clientSecret,subscriptions:[{topic,type:'CALLBACK'}]})
      });
      if(!response.ok) throw Error('连接凭证申请失败');
      const {endpoint,ticket}=await response.json();
      if(stopped) return;
      const url=new URL(endpoint);
      if(url.protocol!=='wss:'||!url.hostname.endsWith('.dingtalk.com')||url.username||url.password||malformed(ticket)) throw Error('连接地址无效');
      url.searchParams.set('ticket',ticket);
      const active=socket=new Socket(url.href);
      resetWatchdog(active);
      active.addEventListener('open',()=>{if(socket===active){connection='connected';retries=0;resetWatchdog(active);}});
      active.addEventListener('close',()=>{
        if(socket!==active) return;
        clearTimeout(watchdog);socket=null;reconnect();
      });
      active.addEventListener('error',()=>{if(socket===active) active.close();});
      active.addEventListener('message',async event=>{
        if(socket!==active||typeof event.data!=='string'||event.data.length>128000) return;
        resetWatchdog(active);
        let packet,data;
        try {packet=JSON.parse(event.data);data=JSON.parse(packet.data??'{}');} catch {return;}
        if(!packet||!data||typeof data!=='object') return;
        const {topic:kind,messageId}=packet.headers??{};
        if(packet.type==='SYSTEM'&&kind==='disconnect') {active.close();return;}
        if(malformed(messageId)) return;
        let code=200,result={};
        if(packet.type==='SYSTEM'&&kind==='ping') result={opaque:data.opaque};
        else if(packet.type==='CALLBACK'&&kind===topic) {
          try {await receive(data);} catch {code=500;}
          result={response:{}};
        } else code=404;
        if(active.readyState===1) active.send(JSON.stringify({code,message:code===200?'OK':'Error',
          headers:{messageId,contentType:'application/json'},data:JSON.stringify(result)}));
      });
    } catch {reconnect();}
  }
  return {
    start(){
      clearInterval(aiTimer);
      if(aiService) {
        scanAi();
        aiTimer=setInterval(scanAi,30000);
        aiTimer.unref();
      }
      return connect();
    },
    stop(){stopped=true;aiQueue.clear();clearInterval(aiTimer);clearTimeout(timer);clearTimeout(watchdog);socket?.close();},
    status:()=>({dingtalk:connection,timeZone}),
    list:pending=>{
      const rows=store.read().imIntake??[];
      return (pending?rows.filter(row=>row.status==='ready').slice(0,50):rows.slice(-80).reverse()).map(publicRow);
    },
    inbox(group,page,{source="",search="",month=""}={}) {
      if(!Object.hasOwn(messageGroups,group)||!Number.isSafeInteger(page)||page<1) throw inputError('收件分类或页码无效');
      const rows=store.read().imIntake??[];
      const counts=Object.fromEntries(Object.entries(messageGroups).map(([key,statuses])=>[
        key,rows.filter(row=>statuses.includes(row.status)).length
      ]));
      if(source&&!['weixin','wechat','dingtalk'].includes(source)||search.length>120||
        month&&!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw inputError('来源、月份或搜索内容无效');
      const terms=archiveSearchTerms(search);
      const available=rows.filter(row=>messageGroups[group].includes(row.status)&&(!source||row.source===source));
      const months=[...new Set(available.map(row=>archiveMonth(row.created)).filter(Boolean))].sort().reverse();
      const matches=[];
      for(const row of available) {
        if(month&&archiveMonth(row.created)!==month) continue;
        const current=withRefreshedDraft(row);
        const found=terms.length?matchArchiveFields([['消息原文',row.text],['任务标题',current.draft.title]],terms):{};
        if(found) matches.push({...publicRow(current),...found});
      }
      matches.reverse().sort((a,b)=>b.created.localeCompare(a.created));
      const pageSize=25;
      const pages=Math.max(1,Math.ceil(matches.length/pageSize));
      page=Math.min(page,pages);
      return {counts,months,page,pages,total:matches.length,items:matches.slice((page-1)*pageSize,page*pageSize)};
    },
    paste,receiveWeixin,
    confirm:(body)=>update(body.id,'ready',readDraft(body)),
    archive:(body)=>archiveMessage(body.id),
    restore:(body)=>archiveMessage(body.id,true),
    removeArchived,syncCompleted,taskSource,
    acknowledge:(body)=>update(body.id,'imported')
  };
}

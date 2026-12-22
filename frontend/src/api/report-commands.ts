import type { ReportDraft, ReportKind, ReportItem } from './types'

export interface ReportContext {kind:ReportKind|'day'|'week';day:string;expectedRevision:number}
export type ReportWriteMode='polish'|'rewrite'|'expand'
export interface ReportBodyResult {
  report:ReportDraft|null
  canUndo:boolean
  state:'updated'|'unchanged'|'empty'|'undone'|'edited'
  materials?:{items:ReportItem[];periodStart:string;periodEnd:string}
}
export interface ReportDestination {label:string;host:string}
export interface ReportGenerationPlan {token:string;template:string;templateRevision:number;ai:boolean;material:string;destination:ReportDestination|null;count:number}
export interface ReportAssistPlan {token:string;text:string;material:string;destination:ReportDestination}
export const reportCommands={
  body:(context:ReportContext,action:'refresh'|'undo')=>({path:'/api/reports/body-update',body:{...context,action}}),
  prepare:(context:ReportContext)=>({path:'/api/reports/manual-ai',body:{...context,action:'prepare'}}),
  assist:(context:ReportContext,mode:ReportWriteMode,start:number,end:number)=>({path:'/api/reports/manual-ai',body:{...context,action:'prepare-assist',mode,start,end}}),
  generate:(token:string)=>({path:'/api/reports/manual-ai',body:{action:'generate',token}}),
  apply:(token:string)=>({path:'/api/reports/manual-ai',body:{action:'apply',token}}),
}
export function reportBodyNotice(state:ReportBodyResult['state'],formal=false) {
  return {updated:formal?'已按模板更新正文，保留人工文字，未发布。':'已更新正文，保留人工文字，未发送。',unchanged:formal?'素材与模板未变，正文未改。':'素材与上次一致，正文未改。',empty:'本期没有工作素材，正文未改。',undone:'已恢复上次更新前的正文。',edited:'已应用 AI 写作建议，其他段落保持不变。'}[state]??''
}

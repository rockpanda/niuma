export interface ReportItem {
  id: string; title: string; original: string; taskId?: string; number?:number; dueDate?:string; source: string[]; tone: string
  status: string; date?: string; dateLabel?: string; merged: ReportItem[]
}
export interface ReportCategory {id: string; glyph: string; title: string; count: number}
export interface ReportGroup extends ReportCategory {
  rows: ReportItem[]; page: number; pages: number; first: number
}
export interface ReportCandidateModel {
  state:string; body:string; stale:boolean; busy:boolean; canAdopt:boolean; canGenerate:boolean; notice:string; guard:string
}
export interface ReportModel {
  kind: 'day'|'week'; day: string; start: string; end: string; min: string; isCurrent: boolean
  hearingNotice: string; updateNotice: string; writing: boolean; text: string; bodyNotice: string
  localDesktop?: boolean;
  hasText: boolean; generationLabel: string; generating: boolean; canUndo: boolean; updating: boolean
  sqlite?:boolean; bodyReadOnly?:boolean; bodyUpdateDisabled?:boolean; saveStatus?:string; saveDisabled?:boolean; integrationNote?:string
  candidate?:ReportCandidateModel|null
  canSaveSupplement: boolean; included: number; tasks: number; done: number; excluded: number
  categories: ReportCategory[]; group: ReportGroup|null
}
export interface ReviewFields { wins: string; issues: string; next: string }
export const reviewLabels = {wins: '成果与收获', issues: '卡点与改进', next: '下一步'} as const
export interface ReviewHistoryRow {
  id: string; day: string; name: string; project: boolean; metric: string; preview: string
  fields: {key: string; label: string; text: string}[]; editable: boolean
}
export interface ReviewHistoryModel {
  rows: ReviewHistoryRow[]; page: number; pages: number; first: number; last: number
  total: number; projectId: string
}
export interface DailyReviewModel {
  day: string; current: boolean; writing: boolean; saved: boolean; snapshot: boolean; recordCount: number
  query: string; kind: string; sort: string; values: ReviewFields
  status?:string; saveDisabled?:boolean
  completed: {id: string; title: string; available: boolean}[]
}
export interface ProjectReviewModel {
  existingToday: boolean; history: ReviewHistoryModel; disabled?:boolean; status?:string
}
export interface ProjectReviewEditorModel {
  name: string; metric: string; day: string; existing: boolean; editable: boolean; values: ReviewFields
}
export interface ReportEntryEditorModel {
  original: string; text: string; editing: boolean; excluded: boolean
  category: string; categories: {value:string;label:string}[]
  mergeInto: string; targets: {value:string;label:string}[]
}

export type PlanningGlyph = 'calendar' | 'grid' | 'left' | 'right' | 'plus' | 'check' | 'flag' | 'repeat' | 'bell' | 'bolt' | 'chat' | 'clock' | 'filter'
export interface PlanningTask {
  id: string
  title: string
  list: string
  tone: string
  dueLabel: string
  scheduleLabel: string
  done: boolean
}
export interface WeekTask extends PlanningTask {
  priorityLabel: string
  priorityColor: string
  schedulePrefix: string
  schedule: { datetime: string; label: string }[]
  late: boolean
  repeated: string
  reminded: boolean
  statusLabel: string
  checklistLabel: string
  attachmentCount: number
  tags: string[]
}
interface BasePlanning { title: string; summary: string; glyph: PlanningGlyph; tone: string }
interface CalendarBase extends BasePlanning {
  day: string
  dayLabel: string
  bounds: [min: string, max: string]
  filter: string
  filters: { id: string; label: string }[]
  tasks: PlanningTask[]
}
export interface CalendarMonth extends CalendarBase {
  kind: 'month'
  days: { day: string; label: string; inMonth: boolean; today: boolean; tasks: PlanningTask[] }[]
}
export interface CalendarTimeline extends CalendarBase {
  kind: 'timeline'
  allDay: PlanningTask[]
  laneCount: number
  events: { task: PlanningTask; label: string; start: number; end: number; lane: number }[]
}
export interface WeekPlan extends BasePlanning {
  kind: 'week'
  day: string
  dayLabel: string
  today: boolean
  days: { day: string; weekday: string; label: string; today: boolean; count: number }[]
  tasks: WeekTask[]
  done: number
}
export interface Quadrants extends BasePlanning {
  kind: 'matrix'
  groups: { id: string; label: string; detail: string; color: string; glyph: PlanningGlyph; tasks: PlanningTask[] }[]
}
export type PlanningModel = CalendarMonth | CalendarTimeline | WeekPlan | Quadrants | FiltersPanel

export interface FiltersPanel extends BasePlanning {
  kind: 'filters'
  tasks: WeekTask[]
  filter: string
  filters: { id: string; label: string }[]
  editable: boolean
}

export interface FilterFormModel {
  rule: { name:string; query:string; tag:string; list:string; state:string; priority:string; dateMode:string; from:string; to:string; milestone:boolean; attachment:boolean }
  editing: boolean
  selects: { name:'list'|'state'|'priority'|'dateMode'; label:string; options:[string,string][] }[]
}

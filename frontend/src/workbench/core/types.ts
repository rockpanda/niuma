export type Options = [string, string][]
export type NavButton = { id: string; label: string; glyph?: string; count?: number; color?: string; current: boolean }
export type Badge = { icon?: string; text?: string; title?: string; chip?: boolean }
export type TaskCard = {
  id: string; title: string; number?: number; status?: "todo"|"doing"|"waiting"|"done"|"closed"; done: boolean; closed: boolean; priority: string; color: string
  list: string; listColor: string; tags: string[]; badges: Badge[]
  schedule: { label: string; late: boolean; times: { value: string; label: string }[] } | null
}
export type DateCell = { day: string; label: string; number: number; outside: boolean; today: boolean; scheduled: boolean; selected: boolean }
export type CompletedModel = {
  mode: string; period: string; page: number; pages: number; count: number; range: string; groupCount: number
  title: string; totalChosen: number
  groups: { id: string; label: string; count: number; pressed: boolean; glyph: string; tone: string; share: number }[]
  days: { day: string; label: string; rows: { id: string; title: string; context: string }[] }[]
}
export type CoreModel =
  | { kind: 'nav'; buttons: NavButton[] }
  | { kind: 'hero'; title: string; summary: string; date: string; glyph: string; tone: string; templateAction?: boolean }
  | { kind: 'metrics'; rows: { id: string; label: string; glyph: string; color: string; count: number; active: boolean }[] }
  | { kind: 'toolbar'; filter: string; sort: string; filters: Options; sorts: Options }
  | { kind: 'tasks'; empty: string; groups: { id: string; title: string; collapsed: boolean; count: number; show: number; more: number; cards: TaskCard[] }[] }
  | { kind: 'completed'; result: CompletedModel }
  | { kind: 'calendar'; year: number; month: number; cells: DateCell[] }
  | { kind: 'milestones'; count: number; items: { id: string; title: string; list: string; color: string; date: string; label: string }[] }
  | { kind: 'search'; items: { id: string; title: string; description: string }[]; empty: string }

export type NavigationGroup = { id:'task'|'project'|'knowledge';label:string;open:boolean;current:boolean;buttons:NavButton[] }
export type NavigationModel = {
  groups:NavigationGroup[]
  lists:{open:boolean;current:boolean;buttons:NavButton[]}
}

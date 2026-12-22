export type SettingsSection = 'workspace' | 'notify' | 'ai' | 'backup'
export type SettingsGlyph = 'panels' | 'bell' | 'spark' | 'archive' | 'download' | 'left' | 'right' | 'chat' | 'bolt' | 'checkcircle' | 'gear' | 'restore'
export interface PersonalSettingsModel {
  localDesktop?: boolean
  section: SettingsSection
  tabs: [id: SettingsSection, label: string, glyph: SettingsGlyph][]
  routes: Record<SettingsSection, [id: string, label: string][]>
  draft: { name: string; showMetrics: boolean; showSidebar: boolean }
}
export interface TaskTagSettingsModel {
  edit: string
  query: string
  page: number
  pending: string
  inventory: () => [name: string, count: number][]
  onBack: () => void
  onValidate: (input: HTMLInputElement, next: string, previous: string) => boolean
  onUpdate: (previous: string, next: string) => boolean
}
export interface HarnessSettingsModel { allowed: boolean }

export interface PrivateSettingsModel {
  localOnly: boolean
  remote: boolean
  ownerKeyHint: string
  connected: boolean
  owner: boolean
  deviceName: string
  editName: string
  auto: boolean
  status: string
  conflict: boolean
  hasVersion: boolean
  pair: { code: string } | null
  devices: { id: string; name: string; expires: string }[]
  versions: { id: string; device: string; created: string }[]
  more: boolean
}
export type WechatReminderSettingsModel = { failed: true; back: boolean } | {
  failed: false
  back: boolean
  localDesktop?: boolean
  livePush?: {enabled:boolean; bound:boolean; ready:boolean; channel:'weixin'; state:'off'|'waiting'|'live'|'unavailable'}
  reportAuthorization?: {ready:boolean;enabled:boolean;connected?:boolean;signature?:string;reason?:string;reports?:{kind:'daily'|'weekly';time:string;weekday:number|null;destination:string;host:string}[]}
  briefSuppressed?: boolean
  previewMode?: 'simulation' | 'off'
  backgroundIntake: boolean
  enabled: boolean
  deadline: boolean
  brief: boolean
  first: number
  second: number
  clock: string
  status: string
  weeklyDay: number | null
  reports: { kind: 'daily'|'weekly'; label: string; enabled: boolean; clock: string; template: string; status: string }[]
}
export interface ModelRouteRow {
  id: string
  label: string
  empty: string
  value: string
  note: string
  invalid: boolean
}
export interface ModelSettingsEditorView {
  view: 'providers' | 'routing'
  readError: boolean
  isolatedSettings?: boolean
  providers: { id: string; name: string; meta: string; selected: boolean; default: boolean }[]
  current: null | {
    name: string
    format: string
    url: string
    urlPlaceholder: string
    apiKey: string
    keyPlaceholder: string
    noKey: boolean
    hideNoKey: boolean
    modelText: string
    testModels: string[]
    testValue: string
  }
  formats: [id: string, label: string][]
  routes: ModelRouteRow[]
  groups: { id: string; label: string; options: { value: string; label: string }[] }[]
  removing: boolean
  line: string
  tone: string
  dirty: boolean
  saveMessage: string
}
export type ReportModelSettingsModel = { state: 'unavailable'|'loading' } | { state: 'loaded'; editor: ModelSettingsEditorView }
export type ImConnectionsSettingsModel =
  | { state: 'loading' }
  | { state: 'offline'; login: boolean; back: boolean }
  | { state: 'status'; back: boolean; wechat: string; wechatAction: 'connect'|'retry'|'manage'|''; dingtalk: string; dingAvailable?: boolean; dingActive?: boolean; device: boolean; isolated?: boolean; autoCreate?: boolean; autoAi?: boolean; aiConfigured: boolean }
  | { state: 'owner-login'; inline: boolean }
  | { state: 'ding'; back: boolean; clientId: string; hasSecret: boolean; corpId: string; userId: string }
  | { state: 'wechat'; back: boolean; wechat: string; isolated?: boolean; paused?: boolean }
  | { state: 'binding'; back: boolean; image?: string; status: string; action: 'empty'|'pin'|'retry' }

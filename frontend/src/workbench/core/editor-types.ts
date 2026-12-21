import type { Options } from './types'
export type SelectField = { name: string; label: string; value: string; options: Options }
export interface EditorModel {
  id: string
  title: string
  existing: boolean
  tags: string
  notes: string
  hearing: { title: string; deleted?: boolean; id?: string; remoteId?: string } | null
  info: SelectField[]
  schedule: { name: string; label: string; value: string; type: 'date' | 'time' }[]
  stateFields: SelectField[]
  closed: boolean
  done?: boolean
  readOnly?: boolean
  personal: boolean
  milestone: boolean
  advanced: boolean
  planner: boolean
  steps: { id?: string; title: string; done: boolean; alert?: string }[]
  reminders: { id: string; kind: string; at: string }[]
  reminderChoices: Options
  reminderMode: string
  activity: { message: string; date?: string; label?: string }[]
}

export type BoardStage = 'todo' | 'doing' | 'waiting' | 'done'
export type BoardGlyph = 'inbox' | 'clock' | 'note' | 'checkcircle' | 'plus' | 'layers' | 'calendar'

export interface BoardCardModel {
  id: string
  number?: number
  title: string
  shortTitle: string
  followUp: boolean
  project: string
  list: string
  listColor: string
  due: string
  dueLabel: string
  dueTitle: string
  overdue: boolean
}

export interface BoardModel {
  activeLane: BoardStage
  lanes: { id: BoardStage; label: string; glyph: BoardGlyph; cards: BoardCardModel[] }[]
}

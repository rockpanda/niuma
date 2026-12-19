import { h, render } from 'vue'
import TemplateOrganizer from './TemplateOrganizer.vue'
import NoteOrganizer from './NoteOrganizer.vue'
import NoteResults from './NoteResults.vue'
import ReminderOrganizer from './ReminderOrganizer.vue'
import OrganizerDialog from './OrganizerDialog.vue'
import type { TemplatesModel, NotesModel, NoteResultsModel, RemindersModel, OrganizerDialog as OrganizerDialogModel } from './types'

export function renderTemplateOrganizer(target: HTMLElement, model: TemplatesModel) {
  render(h(TemplateOrganizer, model), target)
}
export function renderNoteOrganizer(target: HTMLElement, model: NotesModel) {
  render(h(NoteOrganizer, model), target)
}
export function renderNoteResults(target: HTMLElement, model: NoteResultsModel) {
  render(h(NoteResults, model), target)
}
export function renderReminderOrganizer(target: HTMLElement, model: RemindersModel) {
  render(h(ReminderOrganizer, model), target)
}
export function unmountOrganizer(target: HTMLElement) {
  render(null, target)
}

export function renderOrganizerDialog(target: HTMLElement, model: OrganizerDialogModel) {
  render(h(OrganizerDialog, {model}), target)
}

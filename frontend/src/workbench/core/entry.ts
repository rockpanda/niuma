import { h, render } from 'vue'
import CoreRegion from './CoreRegion.vue'
import CoreTaskCard from './CoreTaskCard.vue'
import type { CoreModel, TaskCard } from './types'

const mounts = new WeakSet<HTMLElement>()
export function unmountWorkbenchCore(target: HTMLElement) {
  if (mounts.delete(target)) render(null, target)
}
export function renderWorkbenchCore(target: HTMLElement, model: CoreModel) {
  // Existing shared form controls progressively enhance native select/input in place.
  // Remount the region synchronously, matching the previously replaced DOM.
  unmountWorkbenchCore(target)
  target.replaceChildren()
  render(h(CoreRegion, { model }), target)
  mounts.add(target)
}
export function renderWorkbenchTaskCard(target: HTMLElement, model: TaskCard) {
  unmountWorkbenchCore(target)
  target.replaceChildren()
  render(h(CoreTaskCard, { row: model }), target)
  mounts.add(target)
}

import TaskEditor from './TaskEditor.vue'
import type { EditorModel } from './editor-types'
export function renderWorkbenchTaskEditor(target: HTMLElement, model: EditorModel) {
  unmountWorkbenchCore(target)
  target.replaceChildren()
  render(h(TaskEditor, { model }), target)
  mounts.add(target)
}

import CoreDialog from './CoreDialog.vue'
export function renderWorkbenchCoreDialog(target: HTMLElement, model: InstanceType<typeof CoreDialog>['$props']['model']) {
  unmountWorkbenchCore(target)
  target.replaceChildren()
  render(h(CoreDialog, { model }), target)
  mounts.add(target)
}

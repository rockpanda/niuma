import { h, render } from 'vue'
import CoreRegion from './CoreRegion.vue'
import CoreTaskCard from './CoreTaskCard.vue'
import type { CoreModel, TaskCard } from './types'

const mounts = new WeakSet<HTMLElement>()
const regionKinds = new WeakMap<HTMLElement, CoreModel['kind']>()
const patchable = new Set<CoreModel['kind']>(['tasks','hero','metrics','calendar','milestones','toolbar','completed'])
export function unmountWorkbenchCore(target: HTMLElement) {
  regionKinds.delete(target)
  if (mounts.delete(target)) render(null, target)
}
export function renderWorkbenchCore(target: HTMLElement, model: CoreModel) {
  // Preserve keyed task rows and passive controls across snapshot updates.
  // Toolbar and completed controls are Vue-owned; legacy change events are
  // bridged without mutating their DOM, so these regions are patchable too.
  if (patchable.has(model.kind) && regionKinds.get(target) === model.kind) {
    render(h(CoreRegion, { model }), target)
    return
  }
  unmountWorkbenchCore(target)
  target.replaceChildren()
  render(h(CoreRegion, { model }), target)
  mounts.add(target)
  regionKinds.set(target, model.kind)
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

import WorkbenchNavigation from './WorkbenchNavigation.vue'
import type { NavigationModel } from './types'
const navigationHosts = new WeakSet<HTMLElement>()
export function renderWorkbenchNavigation(target:HTMLElement,model:NavigationModel) {
  if(!navigationHosts.has(target)){
    target.replaceChildren()
    navigationHosts.add(target)
  }
  // Vue patches the keyed groups and links instead of remounting them on SSE.
  render(h(WorkbenchNavigation,{model}),target)
}

import { h, render } from 'vue'
import BoardGrid from './BoardGrid.vue'
import type { BoardModel } from './board-types'

export function renderBoardGrid(target: HTMLElement, model: BoardModel) {
  render(h(BoardGrid, model), target)
}

export function unmountBoardGrid(target: HTMLElement) {
  render(null, target)
}

export { renderWorkbenchCore, unmountWorkbenchCore, renderWorkbenchTaskCard, renderWorkbenchTaskEditor, renderWorkbenchCoreDialog } from "./core/entry"

export * from "./organizer/entry"
export * from "./catalog/entry"
export * from "./intake/entry"

export * from "./planning/entry"
export * from "./reporting/entry"

export { mountOriginalWorkbenchShell } from "./boot"

export * from "./collaboration/entry"

export * from "./task-extras/entry"
export * from "./settings/entry"

export * from "./operations/entry"

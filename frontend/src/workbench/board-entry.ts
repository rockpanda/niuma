import { h, render } from 'vue'
import BoardGrid from './BoardGrid.vue'
import type { BoardModel } from './board-types'

export function renderBoardGrid(target: HTMLElement, model: BoardModel) {
  render(h(BoardGrid, model), target)
}

export function unmountBoardGrid(target: HTMLElement) {
  render(null, target)
}

export { renderWorkbenchCore, unmountWorkbenchCore, renderWorkbenchTaskCard, renderWorkbenchTaskEditor } from "./core/entry"

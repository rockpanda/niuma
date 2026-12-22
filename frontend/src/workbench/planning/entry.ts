import { h, render } from 'vue'
import Planning from './Planning.vue'
import type { PlanningModel } from './model'

export function renderWorkbenchPlanning(target: HTMLElement, model: PlanningModel) {
  render(h(Planning,{model}),target)
}
export function unmountWorkbenchPlanning(target: HTMLElement) {
  render(null,target)
}

import FilterForm from './FilterForm.vue'
import type { FilterFormModel } from './model'

export function renderWorkbenchFilterForm(target: HTMLElement, model: FilterFormModel) {
  render(h(FilterForm,{model}),target)
}
export function unmountWorkbenchFilterForm(target: HTMLElement) {
  render(null,target)
}

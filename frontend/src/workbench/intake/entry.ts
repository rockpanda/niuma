import {h,render} from 'vue'
import {HearingPanel,type HearingModel} from './hearing-view'
import {ImInbox,type ImInboxModel} from './im-view'

export function renderHearingPanel(target:HTMLElement,model:HearingModel) {
  render(h(HearingPanel,{model}),target)
}
export function unmountHearingPanel(target:HTMLElement) { render(null,target) }
export function renderImInbox(target:HTMLElement,model:ImInboxModel) {
  render(h(ImInbox,{model}),target)
}
export function unmountImInbox(target:HTMLElement) { render(null,target) }

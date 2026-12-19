import { h, render } from 'vue'
import WorkbenchShell from './core/WorkbenchShell.vue'

// Called once from the original entry before the compatibility event adapters.
// Guest/standalone pages have no workbench shell and are deliberately not replaced.
export function mountOriginalWorkbenchShell() {
  const version = document.querySelector('#sidebar-version')?.textContent?.trim()
  if (!version || !document.querySelector('body > .shell') || document.body.dataset.vueWorkbench === 'true') return
  const template = document.createElement('template')
  render(h(WorkbenchShell, { version }), template.content as unknown as HTMLElement)
  document.body.replaceChildren(template.content)
  document.body.dataset.vueWorkbench = 'true'
}

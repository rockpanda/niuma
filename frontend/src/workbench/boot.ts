import { h, render } from 'vue'
import WorkbenchShell from './core/WorkbenchShell.vue'

// Called once from the original entry before the compatibility event adapters.
// Guest/standalone pages have no workbench shell and are deliberately not replaced.
export function mountOriginalWorkbenchShell() {
  const version = document.querySelector('#sidebar-version')?.textContent?.trim()
  if (!version || !document.querySelector('body > .shell') || document.body.dataset.vueWorkbench === 'true') return
  const template = document.createElement('template')
  const logo = document.querySelector<HTMLImageElement>('.sidebar .brand img.brand-mark-local')
  const brandLogo = logo?.getAttribute('src') === '/compass-mark.svg' ? '/compass-mark.svg' : undefined
  render(h(WorkbenchShell, { version, brandLogo, localDesktop:document.body.dataset.niumaLocalLaunch==='true' }), template.content as unknown as HTMLElement)
  document.body.replaceChildren(template.content)
  document.body.dataset.vueWorkbench = 'true'
}

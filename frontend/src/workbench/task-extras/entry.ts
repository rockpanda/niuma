import { h, render } from 'vue'
import TaskTags from './TaskTags.vue'
import TaskAttachments from './TaskAttachments.vue'

const mounted = new WeakSet<HTMLElement>()
function trackEditor(target: HTMLElement) {
  if (mounted.has(target)) return
  const dialog = target.closest('dialog')
  if (!dialog) return
  mounted.add(target)
  // Both the existing editor replacement and native dialog close retire these roots.
  const teardown = () => {
    observer.disconnect()
    dialog.removeEventListener('close', close)
    mounted.delete(target)
    render(null, target)
  }
  const close = () => {
    if (!dialog.open || !target.isConnected) teardown()
  }
  const observer = new MutationObserver(() => {
    if (!target.isConnected) teardown()
  })
  observer.observe(dialog,{childList:true,subtree:true})
  dialog.addEventListener('close', close)
}

export function renderWorkbenchTaskTags(target: HTMLElement, suggestions: { name: string; create: boolean }[], active: number) {
  trackEditor(target)
  render(h(TaskTags,{suggestions,active}),target)
}
export function renderWorkbenchTaskAttachments(target: HTMLElement, attachments: { id: string; name: string; sizeLabel: string }[], readOnly = false) {
  trackEditor(target)
  render(h(TaskAttachments,{attachments,readOnly}),target)
}

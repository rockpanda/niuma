import { h, onScopeDispose, render } from 'vue'
import UiButton from './UiButton.vue'

// Each caller owns its prompt. Leaving the page always cancels pending consent.
export function useConfirm() {
  let cancel: (() => void) | undefined
  onScopeDispose(() => cancel?.())
  return (message: string, dangerLabel?: string) => new Promise<boolean>(resolve => {
    if (cancel) return resolve(false)
    const host = document.createElement('div')
    document.body.append(host)
    const finish = (accepted: boolean) => {
      if (!cancel) return
      cancel = undefined
      dialog.close()
      render(null, host)
      host.remove()
      resolve(accepted)
    }
    cancel = () => finish(false)
    render(h('dialog', {
      class: 'classic-dialog ui-confirm', 'aria-label': '操作确认',
      onCancel: (event: Event) => { event.preventDefault(); finish(false) },
    }, [
      h('h2', '操作确认'),
      h('p', { style: { overflowWrap: 'anywhere' } }, message),
      h('div', { class: 'form-footer' }, [
        h(UiButton, { autofocus: true, onClick: () => finish(false) }, () => '取消'),
        h(UiButton, { variant: dangerLabel ? 'danger' : 'primary', onClick: () => finish(true) }, () => dangerLabel ?? '确认'),
      ]),
    ]), host)
    const dialog = host.querySelector('dialog')!
    dialog.showModal()
  })
}

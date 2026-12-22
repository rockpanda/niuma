// Event notifications only invalidate the snapshot; authorized reads remain the
// source of truth. One queue and one stream per mounted workspace.
type Timer = ReturnType<typeof setTimeout>
type QueueOptions = {
  canRefresh: () => boolean
  refresh: () => Promise<boolean | null>
  delay?: number
  retryDelay?: number
  failureDelay?: number
  setTimer?: (callback: () => void, delay: number) => Timer
  clearTimer?: (timer: Timer) => void
}

export function createWorkspaceRefreshQueue(options: QueueOptions) {
  const schedule = options.setTimer ?? ((callback, delay) => setTimeout(callback, delay))
  const cancel = options.clearTimer ?? (timer => clearTimeout(timer))
  let timer: Timer | undefined, pending = false, running = false, stopped = false

  function arm(delay: number) {
    if (stopped || running || timer !== undefined || !pending) return
    timer = schedule(flush, delay)
  }
  async function flush() {
    timer = undefined
    if (stopped || !pending) return
    if (!options.canRefresh()) { arm(options.retryDelay ?? 700); return }
    running = true
    pending = false
    let delay = options.delay ?? 160
    try {
      const result = await options.refresh()
      if (result !== true) {
        pending = true
        delay = result === null ? options.retryDelay ?? 700 : options.failureDelay ?? 3000
      }
    } catch {
      pending = true
      delay = options.failureDelay ?? 3000
    } finally {
      running = false
      if (stopped) pending = false
      else arm(delay)
    }
  }
  return {
    notify(delay = options.delay ?? 160) { if (!stopped) { pending = true; arm(delay) } },
    get pending() { return pending || running },
    stop() {
      stopped = true
      pending = false
      if (timer !== undefined) { cancel(timer); timer = undefined }
    }
  }
}

type StreamOptions = {
  onReady: (reconnected: boolean) => void
  onChanged: () => void
  onOffline: () => void
  EventSourceImpl?: typeof EventSource
}

export function subscribeWorkspaceEvents(options: StreamOptions) {
  const Source = options.EventSourceImpl ?? globalThis.EventSource
  if (!Source) return null
  const source = new Source('/api/events')
  let closed = false, ready = false
  source.addEventListener('ready', () => {
    if (closed) return
    const reconnected = ready
    ready = true
    options.onReady(reconnected)
  })
  source.addEventListener('changed', () => { if (!closed) options.onChanged() })
  source.onerror = () => { if (!closed) options.onOffline() }
  return { source, close() { if (!closed) { closed = true; source.close() } } }
}

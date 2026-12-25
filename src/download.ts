type Early = Record<string, { answer: Promise<Response>; control: AbortController }>

// What src/early.js has started. Set even when there is nothing, so that a late one
// starts nothing any more.
const started = () => ((window as { early?: Early }).early ??= {})
// Before a second try: what failed or hung the first time is no answer to it.
export function forget() {
  const early = started()
  for (const url in early) {
    early[url].control.abort()
    delete early[url]
  }
}
// Like fetch(), but takes over a download already started, once.
export function download(url: string, signal?: AbortSignal) {
  const early = started()
  const begun = early[url]
  if (!begun) return fetch(url, { signal })
  delete early[url]
  const stop = () => begun.control.abort(signal!.reason)
  if (signal?.aborted) stop()
  else signal?.addEventListener('abort', stop, { once: true })
  return begun.answer
}

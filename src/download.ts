type Early = Record<string, { answer: Promise<Response>; control: AbortController }>

// Like fetch(), but takes over the download src/early.js has already started, once.
export function download(url: string, signal?: AbortSignal) {
  const { early } = window as { early?: Early }
  const begun = early?.[url]
  if (!begun) return fetch(url, { signal })
  delete early[url]
  const stop = () => begun.control.abort(signal!.reason)
  if (signal?.aborted) stop()
  else signal?.addEventListener('abort', stop, { once: true })
  return begun.answer
}

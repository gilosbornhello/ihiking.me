// Starts the downloads of the first map while the main script is still on its way.
// A file of its own, because the site's security policy allows no script inside the page.
// The main script takes each download over (src/download.ts). Preload links would do in
// Chrome, but WebKit loads such a file a second time. An address it is not sure about is
// left alone.
// scripts/early.ts fills in the names in capitals. qa/retry.test.mjs holds the list against
// what the main script really asks for.
{
  const [, inPath] = /^\/r\/([a-z0-9-]+)(?:\/(?:index\.html)?)?$/.exec(location.pathname) || []
  const front = /^\/(index\.html)?$/.test(location.pathname)
  const q = new URLSearchParams(location.search)
  const plain = !['trail', 'view', 'at', 'spot', 'collection', 'province', 'city'].some((key) => q.has(key))
  const id = inPath || (front ? (plain ? HOME : q.get('trail')) : '')
  // Each route is " id " or, with a satellite picture too large for a shared page, " id! ".
  const routes = ROUTES
  const mate = MATES[id]
  const large = routes.includes(` ${id}! `)
  // Once the main script runs it has asked by itself.
  if (!window.early && /^[a-z0-9-]+$/.test(id) && (large || routes.includes(` ${id} `))) {
    const early = (window.early = {})
    const load = (url) => {
      const control = new AbortController()
      const answer = fetch(url, { signal: control.signal })
      early[url] = { answer, control }
      // The main script hears of a failure when it takes this over.
      answer.catch(() => {})
    }
    if (front && plain) load('/routes/index.json')
    load(`/routes/${id}.json`)
    // Photos come first there, and the map only once they are closed.
    if (!['real', '360'].includes(q.get('view'))) {
      if (inPath) load(`/routes/${id}.bin`)
      else {
        load(`/terrain/${id}.bin`)
        load(`/horizon/${id}.bin`)
      }
      load(`/tracks/${id}.json`)
      if (mate) load(`/tracks/${mate}.json`)
      if (!inPath || !large) {
        const link = document.createElement('link')
        link.rel = 'preload'
        link.as = 'image'
        link.href = `/sentinel/${id}.webp`
        document.head.append(link)
      }
    }
  }
}

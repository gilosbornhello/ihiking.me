import './hosted.css'
import { icon, pad } from './icons'
import { clamp, type Trail } from './model'
import { outlinksFor, stopsFor } from './panoramas'
import { indexOf, spotOf } from './stations'

export function hostedViews(
  trail: Trail,
  start: string | null,
  position: number,
  signal: AbortSignal,
  change: (spot: string, progress?: number) => void,
  close: (locate?: number) => void,
  photos: () => void,
  share: (button: HTMLButtonElement) => void,
  report: (button: HTMLButtonElement) => void,
  reply: () => void,
  facts = '',
) {
  const stops = stopsFor(trail.id)!
  // Here spot=360 never named a station. It has always meant the nearest panorama.
  const wanted = start === '360' ? null : start
  const named = indexOf(trail.id, '360', wanted, stops.map((s) => s.id))
  // Not in the list: the caller says so, and no player is loaded.
  if (wanted != null && named < 0) return false
  // One credit after each run of works by the same author.
  const outlinks = outlinksFor(trail.id)
  const works = outlinks.map((o, i) => {
    const credit = '© ' + o.author + ' · ' + o.site
    const last = outlinks[i + 1]?.author !== o.author
    return `<a target="_blank" rel="noopener" href="${o.source}" title="${credit}">${o.title}${o.note} ${icon('ArrowUpRight', 14)}</a>${last ? `<span>${credit}</span>` : ''}`
  })
  const box = document.createElement('dialog')
  box.className = 'hosted'
  box.setAttribute('aria-label', trail.name + ' · 360° 全景')
  box.innerHTML = `
    <div class="host-top">
      <button class="leave" aria-label="返回地图" autofocus>${icon('X', 20)}</button>
      <div class="host-origin">
        <strong></strong>
        <a target="_blank" rel="noopener"></a>
      </div>
      ${facts}
      ${trail.photoCount ? `<button class="switch-photos">${icon('Camera', 17)}照片</button>` : ''}
    </div>
    <div class="host-player"></div>
    ${
      works.length
        ? `<div class="host-valley"><span>周边画面在原网站看，会离开本站，许可不明</span>${works.join('')}</div>`
        : ''
    }
    <div class="host-panel">
      <div class="host-place" aria-live="polite">
        <span class="host-counter"></span>
        <span class="host-title"></span>
        <span class="host-distance"></span>
        <button class="locate" hidden>${icon('MapPin', 15)}在地图上看这里</button>
        <button class="share-spot">${icon('Share2', 15)}分享这一站</button>
        <button class="report-spot">报告问题</button>
        <button class="reply-spot" title="回一句话" aria-label="去不去，回一句话">去不去</button>
      </div>
      <div class="host-controls">
        <button class="prior" aria-label="上一站">${icon('ChevronLeft', 21)}</button>
        <div class="host-stops" role="group" aria-label="全景站点"></div>
        <button class="following" aria-label="下一站">${icon('ChevronRight', 21)}</button>
      </div>
      <div class="host-meta">
        <span role="status"></span>
        <button class="provider" hidden>切换至 720云</button>
        <span class="caution">仅供预览，不能用于导航</span>
        <button class="retry">${icon('RotateCcw', 13)}重载</button>
      </div>
    </div>`
  const get = <T extends HTMLElement = HTMLElement>(s: string) => box.querySelector<T>(s)!
  const origin = get<HTMLAnchorElement>('.host-origin a')
  const previous = get<HTMLButtonElement>('.prior'),
    next = get<HTMLButtonElement>('.following')
  const locate = get<HTMLButtonElement>('.locate')
  locate.onclick = () => close(clamp(stops[current].metres! / trail.length))
  const shareSpot = get<HTMLButtonElement>('.share-spot')
  shareSpot.onclick = () => share(shareSpot)
  const reportSpot = get<HTMLButtonElement>('.report-spot')
  reportSpot.onclick = () => report(reportSpot)
  get('.reply-spot').onclick = reply
  const strip = get('.host-stops'),
    status = get('.host-meta span')
  const player = get('.host-player')
  const otherProvider = get<HTMLButtonElement>('.provider')
  const alternate = stops.findIndex((s) => s.metres == null)
  otherProvider.onclick = () => show(alternate)
  const buttons = stops.map((s, i) => {
    const button = document.createElement('button')
    button.dataset.stop = String(i + 1)
    button.textContent = (s.metres == null ? '周边 · ' : '') + s.title.split(' · ').at(-1)
    button.onclick = () => show(i)
    strip.append(button)
    return button
  })
  let current = -1,
    timer = 0
  function show(index: number) {
    const s = stops[index]
    if (!s || signal.aborted) return
    const nearby = s.metres == null
    const brand = nearby ? '720云' : 'Google 地图'
    const url = new URL(s.embed)
    const permitted = nearby
      ? url.origin === 'https://www.720yun.com' && /^\/(t|vr)\//.test(url.pathname)
      : url.origin === 'https://www.google.com' && url.pathname === '/maps/embed'
    if (!permitted) throw Error('Unknown panorama provider')
    current = index
    locate.hidden = nearby
    clearTimeout(timer)
    otherProvider.hidden = nearby || alternate < 0
    previous.disabled = !index
    next.disabled = index === stops.length - 1
    buttons.forEach((b, i) => b.setAttribute('aria-current', String(i === index)))
    const button = buttons[index]
    strip.scrollLeft = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2
    get('.host-origin strong').textContent = trail.name + ' · ' + (nearby ? '周边全景' : '沿途全景')
    origin.href = s.source
    origin.textContent = '© ' + s.author + ' · ' + brand + ' ↗'
    get('.host-counter').textContent = pad(index + 1) + ' / ' + pad(stops.length)
    get('.host-title').textContent = s.title
    get('.host-distance').textContent =
      s.metres == null
        ? '周边'
        : '本段 ' +
          (s.metres / 1000).toFixed(2) +
          ' km · ' +
          ((s.offset ?? 0) < 1 ? '距线不足 1 m' : '距线约 ' + Math.round(s.offset!) + ' m')
    const coverage =
      trail.id === 'badu-wulong'
        ? '八都岕谷地 · 古道山路暂无实拍'
        : nearby
          ? '周边景观 · 拍摄点未定位'
          : s.date + ' · 拖动环顾'
    const note = coverage + (s.preview ? ' · 限时试看，之后可能有广告或收费' : '')
    status.textContent = note
    const frame = document.createElement('iframe')
    frame.title = s.title + ' · ' + brand + '全景'
    frame.allowFullscreen = true
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    frame.setAttribute('allow', 'fullscreen')
    frame.setAttribute(
      'sandbox',
      'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms',
    )
    frame.loading = 'lazy'
    frame.src = s.embed
    const hint = trail.photoCount
      ? '可看照片，或点作者链接查看原作'
      : '点作者链接查看原作'
    const slow = () => {
      status.textContent = nearby ? '加载慢？' + hint + ' · ' + note : '未能显示？' + hint
    }
    timer = window.setTimeout(slow, 9000)
    // The browser reports its own error page as loaded, so ask about the network.
    const offline = () => {
      if (navigator.onLine) return false
      status.textContent = '没有网络，联网后点「重载」。站名和里程仍可看'
      return true
    }
    frame.onload = () => {
      if (frame !== player.firstChild) return
      clearTimeout(timer)
      if (!offline()) status.textContent = note
    }
    frame.onerror = () => {
      if (frame === player.firstChild) slow()
    }
    // Replace the element to avoid adding an iframe navigation to browser history.
    player.replaceChildren(frame)
    offline()
    change(spotOf(trail.id, s.id, index), s.metres == null ? undefined : clamp(s.metres / trail.length))
  }
  previous.onclick = () => show(current - 1)
  next.onclick = () => show(current + 1)
  get('.leave').onclick = () => close()
  if (trail.photoCount) get('.switch-photos').onclick = photos
  get('.retry').onclick = () => show(current)
  box.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  box.onkeydown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      show(current + (e.key === 'ArrowRight' ? 1 : -1))
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
      player.replaceChildren()
      box.close()
      box.remove()
    },
    { once: true },
  )
  document.querySelector('#app')!.append(box)
  box.showModal()
  const distance = (i: number) => Math.abs((stops[i].metres ?? Infinity) - position * trail.length)
  const nearest = stops.reduce((best, _, i) => (distance(i) < distance(best) ? i : best), 0)
  show(wanted == null ? nearest : named)
  return true
}

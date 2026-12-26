import { outlinksFor, stopLabel, stopsFor } from './panoramas'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import './entry.css'
import { listState, locations, manualReport, open as openWindow, sharePanel, walksButton, type ListState } from './window'
import { checkLink, homeRoute, pagePath, readLink, routePath, unavailable, type Note } from './links'
import { cityOf, companionOf, domestic as local, localRoutes, rangeOf, regional, surroundOf, walkOf } from './places'
import { choicesOf, destinationOf } from './destinations'
import { Stage, type Place } from './stage'
import { choose as chooseFold, compact, followSize, profile, toggleFold } from './profile'
import { copyText, reportText, systemShare } from './report'
import { closureChecked, closureLine, closuresOf } from './closures'
import { absence, facts, figures, headline, shareText, sourcesButton, viewTitle } from './stations'
import { el, icon, meters, pad, tool } from './icons'
import { download, forget } from './download'
import type { Trail } from './model'
import type { Look, Portrait } from './look'
import type { Detail } from './routes'
import type { Fact } from './find'
import type { Found } from './discover'

const header = el('header'),
  route = el('#route'),
  status = el('#status')
header.innerHTML = `
  <a class="brand" href="/" aria-label="iHiking.me 首页"><img src="/mark.svg" width="44" height="36" alt="">iHiking<span>.me</span></a>
  <nav aria-label="主导航">
    <button data-act="home" class="active">${icon('MountainSnow', 19)}3D 探索</button>
    <button data-act="earth">${icon('Globe2', 18)}全球地图</button>
    <button data-act="saved">${icon('Bookmark', 18)}我的收藏</button>
  </nav>
  <div class="right">
    <button class="search" data-act="search" aria-label="搜索路线或地点">${icon('Search', 18)}<span>搜索路线或地点</span><kbd>/</kbd></button>
    ${tool('info', '使用说明与数据来源', 'CircleHelp', 'help', 22)}
  </div>`
el('footer').innerHTML =
  `<button data-act="info">${icon('Info', 13)} 仅供预览，不能用于导航</button>
  <button class="find" data-act="find">${icon('Compass', 15)}发现下一站</button>
  <span class="gestures">${icon('Move', 14)} 拖动旋转 <i></i> ${icon('Mouse', 14)} 滚轮缩放</span>
  <button data-act="info">© OpenStreetMap · Mapzen · Copernicus</button>`
el('#controls').innerHTML = `
  <button class="compass" data-act="north" title="朝向正北" aria-label="朝向正北">
    <div id="needle"><b>N</b><svg viewBox="0 0 24 36"><path fill="#ff704e" d="M12 1 20 21 12 17 4 21Z"/><path fill="white" d="M12 35 20 21 12 17 4 21Z"/></svg></div>
  </button>
  <div class="rack">${tool('in', '放大', 'Plus')}${tool('out', '缩小', 'Minus')}</div>
  <div class="rack">
    <button class="tool flat" data-act="flat" title="切换平面视图" aria-label="切换平面视图">2D</button>
    ${tool('contours', '等高线地形', 'Layers')}
    ${tool('reset', '恢复全景', 'LocateFixed')}
  </div>
  ${tool('full', '全屏', 'Maximize', 'solo', 18)}`
const stage = new Stage(el('#land'), el('#track'), el('#needle'))
let trails: Trail[] = [],
  current: Trail,
  updateGraph: (time: number) => void
let pending: Trail | undefined
let toastTimer = 0
const toastBox = el('.toast')
function toast(message: string) {
  // An open window covers the page, so the message goes inside it.
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? el('#app')
  if (toastBox.parentElement !== host) host.append(toastBox)
  toastBox.textContent = message
  toastBox.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toastBox.hidden = true), 2600)
}
// The words of a shared page stay until the route itself is on screen.
function dismissCard() {
  const card = document.querySelector('#card')
  if (!card || card.classList.contains('leaving')) return
  card.classList.add('leaving')
  setTimeout(() => card.remove(), 350)
}
// Pictures whose list could not be read, exactly as they were asked for. Kept only as
// long as the button that asks again is on screen, and never stored. With href, the
// address still is the link that named them.
let failed: { again: () => void; href?: string } | undefined
// The second sentence steps aside while the map has a message of its own.
function warn(notes: (Note & { more?: string })[]) {
  if (!notes.some((note) => note.act === 'again')) failed = undefined
  const box = el('.notice')
  box.hidden = !notes.length
  box.replaceChildren(
    ...notes.map(({ text, act, label, link, more }) => {
      const p = document.createElement('p')
      const button = document.createElement('button')
      p.textContent = text
      button.textContent = label
      button.dataset.act = act
      if (more) {
        const rest = document.createElement('span')
        rest.className = 'more'
        rest.textContent = more
        p.append(rest)
      }
      if (link) {
        const a = document.createElement('a')
        a.href = link.href
        a.textContent = link.label
        a.target = '_blank'
        a.rel = 'noopener'
        p.className = 'linked'
        p.append(a)
      }
      p.append(button)
      if (act === 'again') {
        const close = document.createElement('button')
        close.textContent = '关闭'
        close.dataset.act = 'giveup'
        p.append(close)
      }
      return p
    }),
  )
}
// Closing the message gives the named pictures up. Their link then becomes the address
// of the map as it is now, even while the map itself is still on its way.
function giveUp() {
  const named = failed?.href === location.href
  warn([])
  if (!named) return
  twin = history.state?.above
  history.replaceState(twin ? { twin } : null, '', pageLink())
}
const storageKey = 'ihiking:bookmarks:1'
const saved = new Set<string>()
try {
  for (const id of JSON.parse(localStorage.getItem(storageKey) ?? '[]')) saved.add(id)
} catch {
  /* 浏览器禁止本地存储时，仅在本次访问中保留。 */
}
function bookmark() {
  const btn = el<HTMLButtonElement>('[data-act="bookmark"]')
  const active = saved.has(current.id)
  btn.classList.toggle('saved', active)
  btn.setAttribute('aria-pressed', String(active))
  btn.title = active ? '取消收藏' : '收藏路线'
  btn.setAttribute('aria-label', btn.title)
}
const act = (action: string) => el<HTMLButtonElement>('[data-act="' + action + '"]')
let inRegion = false,
  province = '',
  city = ''
function group(t: Trail) {
  const scope =
    inRegion && regional(t) ? localRoutes(trails) : trails.filter((x) => local(t) === local(x))
  return scope.filter(
    (row) => (!province || row.region === province) && (!city || cityOf(row) === city),
  )
}
function readRoute(q: URLSearchParams) {
  const collection = q.get('collection')
  const jzh = collection === 'jzh' || collection === 'classics'
  const selected = trails.find((t) => t.id === q.get('trail'))
  const scope = jzh ? localRoutes(trails) : trails.filter(local)
  const matches = scope.filter(
    (t) =>
      (!q.get('province') || t.region === q.get('province')) &&
      (!q.get('city') || cityOf(t) === q.get('city')),
  )
  // An address that asks for a list stands on the first route of that list.
  const list = !selected && (jzh || collection === 'china' || q.has('city') || q.has('province'))
  const trail = selected ?? (list ? (matches[0] ?? scope[0]) : trails.find((t) => t.id === homeRoute)!)
  const filtered = matches.includes(trail)
  return {
    trail,
    region: jzh && regional(trail),
    classics: collection === 'classics',
    province: filtered && q.get('province') ? trail.region : '',
    city: filtered && q.get('city') ? cityOf(trail) : '',
    list,
  }
}
// The lists, the search and the pages of words come once a map is drawn and the page has
// nothing else to do, or with their first use. Used before that, their window opens at once,
// says so when they cannot be loaded, and then asks again only for them.
type Windows = typeof import('./library')
let windows: Windows | undefined
const loadWindows = async () => (windows ??= await import('./library'))
// With the index, which the search needs, so that both work without a network from then on.
// Nobody asked for this, so nobody is told when it fails. The first use asks again.
function stock() {
  if (windows && whole) return
  const load = () => void Promise.all([loadWindows(), whole || everything()]).catch(() => {})
  // Safari has no idle callback.
  if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 3000 })
  else setTimeout(load, 1000)
}
function fill(kind: 'library' | 'information', show: (w: Windows, typed?: string) => void, search = false) {
  const lists = kind === 'library'
  if (windows && (whole || !lists)) return show(windows)
  openWindow(
    kind + ' coming',
    lists ? '徒步路线' : '说明',
    `${search ? '<input class="early" type="search" autocomplete="off" placeholder="搜索路线或地点" aria-label="搜索路线、国家或城市">' : ''}<div class="finder waiting" role="status" tabindex="-1"></div>`,
  )
  const box = dialog.querySelector<HTMLElement>('.finder')!
  const early = dialog.querySelector<HTMLInputElement>('.early')
  // Not on the button that closes the window: Enter belongs to the words typed here.
  const settle = () => (early ?? box).focus()
  // Words still being chosen in an input method are left alone until they are.
  let chosen: Promise<unknown> | undefined
  early?.addEventListener('compositionstart', () => {
    chosen = new Promise((go) => early.addEventListener('compositionend', () => setTimeout(go), { once: true }))
  })
  const load = async () => {
    box.textContent = '正在打开…'
    settle()
    if (lists && stalled) void start()
    const w = await Promise.all([loadWindows(), !lists || whole || everything()]).then(([w]) => w, () => undefined)
    if (w) await chosen
    if (!dialog.open || !box.isConnected) return
    if (!w) {
      box.innerHTML = '<span role="alert">这个窗口没有载入' + (current ? '，地图和当前路线都还在' : '') + '。</span><button>重试</button>'
      box.querySelector('button')!.onclick = load
      return
    }
    show(w, early?.value)
    dialog.querySelector<HTMLElement>(early ? '#q' : '[data-act=close]')!.focus()
  }
  void load()
}
// The list a route was picked from. The list button returns to it as it was.
let lastList: ListState | undefined
let returning = false
function restoreList(list: ListState) {
  returning = true
  const matches = list.matches?.map((id) => trails.find((t) => t.id === id)!)
  fill('library', (w) => w.library(trails, current, saved, list.scope, matches, false, list.province, list.city, list))
}
function openIndex(classics = false) {
  returning = true
  fill('library', (w) => w.library(trails, current, saved, inRegion ? '江浙沪' : '中国', undefined, classics, province, city))
}
// The lines on the map, by name. Two routes from one start are shown without asking.
// A second route picked by the user can be dropped again.
function pairing(t: Trail) {
  const { companion: name, compared: id } = stage
  if (!id) return ''
  const mate = companionOf(t.id)
  const own = choicesOf(t.id).find((c) => c.id === t.id)!.name
  return `<p class="pair${mate ? '' : ' chosen'}"><span><i></i>当前 ${own}</span><span><i class="dashed"></i>${mate ? '同起点' : '对照'} ${name}</span><button aria-label="${mate ? '换到' : '换过去：'}${name}" data-id="${id}" data-local="${inRegion}" data-province="${province}" data-city="${city}">换过去</button>${mate ? '' : `<button data-act="uncompare" aria-label="取消对照${name}">取消</button>`}</p><p class="ground">${surroundOf(t.id, true)}</p>`
}
// What the page says about the second route. The rest of it stays as the user left it.
function legend(t = current) {
  el('.legend').innerHTML = pairing(t)
  const id = stage.compared
  const mate = id && (trails.find((x) => x.id === id)?.name ?? (t as Detail).mate)
  el('#track').setAttribute(
    'aria-label',
    '山地模型，拖动旋转，滚轮缩放，方向键调整视角，Home 复位' +
      (mate ? '。亮线为' + t.name + '，虚线为' + mate : ''),
  )
  redraw?.()
}
// On a small screen it opens the folded profile. On a large one that stands beside it.
const gapRow = (words: string) =>
  compact() ? `<button class="gap" data-act="gap">${words} ${icon('ChartArea', 14)}</button>` : `<p class="gap">${words}</p>`
function paint(t: Trail) {
  const spot = destinationOf(t.id)
  const walk = walkOf(t.id)
  const list = group(t)
  // Without the index, the route's own file says where it stands in the full list.
  const [rank, total] = whole ? [list.indexOf(t) + 1, list.length] : (t as Detail).rank
  const { length, ascent, gap } = figures(t)
  const works = outlinksFor(t.id)
  const location = [t.country, t.region, t.place]
    .filter((s, i, a) => s && a.indexOf(s) === i)
    .join(' · ')
  route.innerHTML = `
    <div class="switch">
      <button data-act="list">${icon('List', 18)}${city || province || (inRegion ? '江浙沪' : local(t) ? '中国精选' : '海外精选')} ${icon('ChevronDown', 15)}</button>
      <div class="counter"><b>${pad(rank)}</b> / ${total}</div>
      ${tool('prev', '上一条路线', 'ChevronLeft', '', 18)}${tool('next', '下一条路线', 'ChevronRight', '', 18)}
      <button class="find" data-act="find" title="按车程、里程、爬升和路面找路线">${icon('Compass', 16)}发现下一站</button>
    </div>
    <div class="lens${t.photoCount || stopsFor(t.id) || works.length ? ' has-photos' : ''}${stopsFor(t.id) || works.length ? ' has-tours' : ''}">
      <button data-act="eye" title="以徒步者视角漫游" aria-pressed="false">${icon('Footprints', 17)}<span>第一视角</span></button>
      ${t.photoCount ? `<button data-act="real" title="查看沿途实景">${icon('Camera', 17)}${t.panorama ? '360° 实景' : '实景 ' + t.photoCount}</button>` : ''}
      ${stopsFor(t.id) ? `<button data-act="panoramas" title="查看 360° 实拍全景">${icon('Globe2', 17)}${stopLabel(t.id)}</button>` : ''}
      ${works.length ? absence(t) : ''}
      <span class="mine"><button data-act="me" title="换上自己的头像和装备">${icon('UserRound', 17)}我的形象</button><button data-act="movie" title="用我的形象生成竖屏短片">${icon('Clapperboard', 17)}智能成片</button></span>
      ${works.length ? '' : absence(t)}
      <span id="mapScale" title="画面中心附近的水平距离估算"></span>
      <span class="simulation">模拟步行 · 近景为示意</span>
      ${tool('share-eye', '分享当前视角', 'Share2', 'share-eye', 16)}
    </div>
    <article>
      <div class="place">${spot && !spot.paired ? walksButton(spot) : icon('MapPin', 17) + ' ' + location}${sourcesButton(t as Detail, icon('ChevronRight', 13))}</div>
      <h1 class="${t.name.length > 7 ? 'long' : ''}">${t.name}</h1>
      ${closureLine(t.id) && `<button class="closure" data-act="closure" title="查看来源和核对日期"><span>${closureLine(t.id)} <small>${closureChecked(closuresOf(t.id)[0])}</small></span>${icon('ChevronRight', 14)}</button>`}
      <p class="range"><span>${rangeOf(walk)}</span> <span>· ${walk.back}</span></p>
      ${gap && gapRow('没有实拍最长一段 ' + gap)}
      <div class="legend"></div>
      <p class="intro ${t.description.includes('管控') ? 'restricted' : ''}">${t.description}</p>
      <div class="stats">
        <div><small>${icon('Route', 16)}本段里程</small><strong>${length}</strong> km</div>
        ${!ascent && t.peak - t.low < 50 ? '' : `<div><small>${icon('TrendingUp', 16)}估算爬升</small><strong>${ascent || '未知'}</strong>${ascent && ' m'}</div>`}
        <div><small>${icon('MountainSnow', 16)}最高海拔</small><strong>${meters(t.peak)}</strong> m</div>
      </div>
      <div class="actions">
        <button class="primary" data-act="play">${icon('Play', 18, true)}<span>开始漫游</span></button>
        <button class="action reply" data-act="reply" title="回一句话" aria-label="去不去，回一句话">去不去</button>
        ${tool('bookmark', '收藏路线', 'Bookmark', 'action')}
        ${tool('share', '分享路线', 'Share2', 'action')}
        <button class="speed" data-act="rate" title="播放速度">${stage.speed}×</button>
        <button class="exit" data-act="reset">退出漫游</button>
      </div>
    </article>`
  // A map that comes after its viewer leaves the title to the viewer.
  if (!closeReal) document.title = headline(t)
  stage.refit()
  legend(t)
  bookmark()
  updateGraph = profile(t, stage, placeSoon)
  updateGraph(0)
  updateView()
}
function updateView() {
  const eye = stage.firstPerson
  const button = act('eye')
  if (!button) return
  button.hidden = stage.isFlat
  button.setAttribute('aria-pressed', String(eye))
  button.querySelector('span')!.textContent = eye ? '切回跟随' : '第一视角'
  button.title = eye ? '切回跟随视角' : '以徒步者视角漫游'
  act('rate').textContent = stage.speed + '×'
  act('north').title = eye ? '看向前方' : '朝向正北'
  act('north').setAttribute('aria-label', act('north').title)
  el('#atlas').classList.toggle('walking', eye)
}
stage.onMode = () => {
  updateView()
  const flat = act('flat')
  const title = stage.isFlat ? '平面探索' : '3D 探索'
  if (act('home').textContent !== title) act('home').innerHTML = icon('MountainSnow', 19) + title
  flat.textContent = stage.isFlat ? '3D' : '2D'
  flat.disabled = !stage.supports3D && !stage.canReload
  flat.title = stage.supports3D
    ? '切换至 ' + flat.textContent
    : stage.canReload
      ? '重新载入 3D'
      : '设备不支持 3D'
  flat.setAttribute('aria-label', flat.title)
  act('north').disabled = stage.isFlat
  act('contours').disabled = stage.isFlat || stage.firstPerson
  act('contours').setAttribute('aria-pressed', String(stage.hasContours))
  el('#atlas').classList.toggle('flat-mode', stage.isFlat)
  el('.gestures').innerHTML =
    icon('Move', 14) +
    (stage.isFlat ? ' 拖动平移 ' : stage.firstPerson ? ' 拖动环顾 ' : ' 拖动旋转 ') +
    '<i></i>' +
    icon('Mouse', 14) +
    ' 滚轮缩放'
}
stage.onError = () => toast('3D 暂不可用，已切换至平面图')
stage.onTime = (progress, playing) => {
  if (!current) return
  updateGraph(progress)
  const btn = act('play')
  const label = playing
    ? '暂停漫游'
    : progress >= 1
      ? '重新漫游'
      : stage.tour
        ? '继续漫游'
        : '开始漫游'
  if (btn.textContent !== label)
    btn.innerHTML = icon(playing ? 'Pause' : 'Play', 18, true) + '<span>' + label + '</span>'
  el('#atlas').classList.toggle('tour', stage.tour)
}
// The catalogue comes in two parts (see routes.ts). A shared route needs only its
// own file. The index is fetched once something asks for other routes.
const get = async (url: string) => {
  const r = await download(url, AbortSignal.timeout(20000))
  if (!r.ok) throw Error('读取路线失败')
  return r.json()
}
let whole = false
let indexing: Promise<void> | undefined
function everything() {
  indexing ??= get('/routes/index.json')
    .then((list: Trail[]) => {
      // Routes already in use stay the same objects.
      trails = list.map((t) => trails.find((x) => x.id === t.id) ?? t)
      whole = true
    })
    .finally(() => (indexing = undefined))
  return indexing
}
async function describe(id: string) {
  const known = trails.find((t) => t.id === id)
  if (known?.profile) return
  const t: Detail = await get(`/routes/${id}.json`)
  if (known) Object.assign(known, t)
  else trails.push(t)
}
// What an address needs before it can be read. Resolves at once when it is there.
function prepare(q: URLSearchParams, list = false): Promise<void> | undefined {
  if (whole) return
  const id = q.get('trail') ?? ''
  const others = ['collection', 'province', 'city'].some((key) => q.has(key))
  if (list || others || q.get('view') === 'globe' || !__ROUTE_IDS__.includes(id)) return everything()
  return trails.some((t) => t.id === id) ? undefined : describe(id)
}
// Shared pages start with the light map.
const shared = () => location.pathname.startsWith('/r/')
// The latest request. An older one, even for the same route, has nothing more to say.
let selecting: object | undefined
// Then runs once the map is there. Settle runs each time just before the route is shown,
// with its map or only its words. Resolves to false when a later choice came first.
async function select(
  t: Trail,
  then?: () => void,
  settle?: () => void,
  again: () => unknown = () => select(t, then, settle),
) {
  if (selecting) forget()
  const mine = (selecting = {})
  // Loading the map of the same route again does not answer for its pictures.
  if (!failed || t !== current) warn([])
  pending = t
  stage.cancel()
  toastBox.hidden = true
  status.hidden = false
  status.textContent = '正在载入地形…'
  // The words do not depend on the terrain, so they need not wait for it.
  const told = (message: string) => {
    if (selecting !== mine) return
    if (t.profile) {
      settle?.()
      // A map still waited for keeps the place its link gave it.
      if (current === t && stage.waiting) dismissCard()
      else if (current !== t || document.querySelector('#card')) {
        stage.clear()
        current = t
        paint(t)
        dismissCard()
      }
      message += '，文字说明完整'
    }
    status.innerHTML = message + ' <button data-act="retry">重试</button>'
    act('retry').onclick = () => void again()
  }
  const slow = window.setTimeout(() => told('地形载入较慢'), 10000)
  try {
    await describe(t.id)
    if (selecting !== mine || !(await stage.load(t, shared())) || selecting !== mine) return false
    pending = undefined
    settle?.()
    current = t
    paint(t)
    // A map that came after its viewer is already at its place.
    if (stage.position) stage.seek(stage.position)
    status.hidden = true
    dismissCard()
    stock()
    then?.()
    if (!stage.supports3D && !stage.canReload) stage.onError()
  } catch (err) {
    if (selecting !== mine) return false
    console.warn(err)
    told('地形读取失败')
  } finally {
    clearTimeout(slow)
  }
  return true
}
stage.onLost = () =>
  warn([
    {
      text: '3D 画面中断，已改用平面图。路线、进度和说明都还在。',
      act: 'reload3d',
      label: '重新载入 3D',
    },
  ])
stage.onCloser = (state) => {
  const box = el('.notice')
  if (state === 'ready') {
    if (box.querySelector('[data-act=closer]')) warn([])
    return
  }
  // Another notice is about something the user still has to answer.
  if (!box.hidden && !box.querySelector('[data-act=closer]')) return
  warn([
    {
      text: `近景地形${state === 'slow' ? '载入较慢' : '没有载入'}，路线和文字说明完整。`,
      act: 'closer',
      label: '重试',
    },
  ])
}
// Put the map where an address says it is.
function arrange(q: URLSearchParams, play = false) {
  const flat = q.get('flat') === '1'
  const walk = q.get('view') === 'walk'
  if ((flat || walk) && stage.isFlat !== flat) stage.setFlat(flat)
  if (stage.firstPerson !== walk) stage.setFirstPerson(walk, play)
  const at = Number(q.get('at')) || 0
  if (Math.abs(stage.position - at) > 1e-5) stage.seek(at)
}
// A link to a photo shows the photo. The map behind it is loaded once it is closed.
function photosFirst(q: URLSearchParams, t: Trail) {
  const sphere = q.get('view') === '360'
  const hosted = !!stopsFor(t.id) && (sphere || q.get('spot') === '360')
  return !!t.photoCount && !hosted && (q.get('view') === 'real' || (sphere && !!t.panorama))
}
async function openPhotos(t: Trail, q: URLSearchParams, notes: Note[]) {
  status.hidden = false
  status.textContent = '正在载入实景…'
  await describe(t.id)
  stage.postpone(t)
  current = t
  paint(t)
  arrange(q)
  const lost = await reopen(q)
  // Closed already: the map is being loaded and says so itself.
  if (!pending) {
    status.hidden = true
    dismissCard()
  }
  if (notes.length) warn(lost ? [...notes, lost] : notes)
}
// The routes could not be read at all, so there is no map yet.
let stalled = false
async function start() {
  if (stalled) {
    forget()
    status.textContent = '正在载入地形…'
  }
  stalled = false
  // A route picked in the search meanwhile is a later wish than the address.
  const before = selecting
  try {
    const link = readLink(location)
    const finding = isFind(link)
    if (finding) void openFind()
    // An address that asks for a list, not for a route.
    if (!link.has('trail') && ['collection', 'province', 'city'].some((key) => link.has(key)))
      void loadWindows().catch(() => {})
    await prepare(link)
    if (selecting !== before) return
    const { clean: params, notes } = checkLink(link, trails)
    const initial = readRoute(params)
    inRegion = initial.region
    province = initial.province
    city = initial.city
    if (photosFirst(params, initial.trail)) return void (await openPhotos(initial.trail, params, notes))
    // A link that names a place, even the start, stays there.
    const shown = await select(initial.trail, () =>
      arrange(params, !matchMedia('(prefers-reduced-motion:reduce)').matches && !params.has('at')),
    )
    if (!current) return
    if (finding) return void (shown && warn(notes))
    if (params.get('view') === 'globe') await view(true)
    else if (hasView(params)) {
      const lost = await reopen(params)
      if (lost) notes.push(lost)
    } else if (initial.list && !notes.length && !dialog.open) openIndex(initial.classics)
    warn(notes)
  } catch {
    if (selecting !== before) return
    stalled = true
    status.innerHTML = '无法读取路线 <button data-act="refresh">重新加载</button>'
    act('refresh').onclick = () => void start()
  }
}

const dialog = el<HTMLDialogElement>('dialog')
let globe = false,
  unmount: (() => void) | undefined
const urlFor = (t: Trail, earth = false, path = pagePath(location.pathname, t.id)) => {
  const url = new URL(path, location.origin)
  url.searchParams.set('trail', t.id)
  if (inRegion && regional(t)) url.searchParams.set('collection', 'jzh')
  if (province) url.searchParams.set('province', province)
  if (city) url.searchParams.set('city', city)
  if (earth) url.searchParams.set('view', 'globe')
  return url.href
}
// The map as it is now.
function pageLink(path?: string) {
  const link = new URL(urlFor(current, false, path))
  // Without a place, a first-person link starts walking as soon as it opens.
  if (stage.position > 0 || stage.firstPerson)
    link.searchParams.set('at', stage.position.toFixed(6))
  if (stage.firstPerson) link.searchParams.set('view', 'walk')
  if (stage.isFlat) link.searchParams.set('flat', '1')
  return link
}
// The address follows what the user did to the map, so that a reload stays there.
// It replaces the current entry and keeps its state. A viewer has its own address, and
// so has a link whose pictures can still be asked for again.
let placing = 0
let placed = -Infinity
function place() {
  clearTimeout(placing)
  placing = 0
  if (!current || pending || globe || closeReal || failed?.href === location.href || isFind(readLink(location))) return
  const url = pageLink()
  const now = url.searchParams
  const was = new URLSearchParams(location.search)
  const same =
    Number(now.get('at')) === Number(was.get('at')) &&
    (!stage.firstPerson || was.has('at')) &&
    ['view', 'flat'].every((key) => now.get(key) === was.get(key))
  if (!same) history.replaceState(history.state, '', url)
}
// Dragging the profile reports every step. Browsers limit how often an address
// may change, so write the first one, then at most one every 400 ms.
function placeSoon() {
  const wait = placed + 400 - performance.now()
  const write = () => {
    placed = performance.now()
    place()
  }
  if (wait <= 0) write()
  else placing ||= window.setTimeout(write, wait)
}
async function view(earth: boolean) {
  if (globe === earth) return
  globe = earth
  el('#app').classList.toggle('global', globe)
  act('home').classList.toggle('active', !globe)
  act('earth').classList.toggle('active', globe)
  el('footer button:last-child').textContent = globe
    ? 'NASA Earth Observatory · © OpenStreetMap'
    : '© OpenStreetMap · Mapzen · Copernicus'
  el('#earth').hidden = !globe
  el('#atlas').hidden = globe
  stage.setHidden(globe)
  unmount?.()
  unmount = undefined
  if (!globe) return
  locations(trails)
  try {
    const { mountPlanet } = await import('./planet')
    if (!globe || unmount) return
    unmount = mountPlanet(el('#globe'), trails, (matched) => {
      lastList = undefined
      if (matched.length === 1) void navigate(matched[0], false, false, false, '', '')
      else if (matched.every(local) && matched.length === trails.filter(local).length)
        fill('library', (w) => w.library(trails, current, saved, '中国'))
      else fill('library', (w) => w.library(trails, current, saved, '地图选区', matched))
    })
  } catch {
    toast('地球载入失败，可通过列表选择路线')
  }
}
function clearAway() {
  closeReal?.()
  warn([])
  for (const box of document.querySelectorAll<HTMLDialogElement>('.report-copy,.share-panel,.studio,.film'))
    box.close()
}
async function navigate(
  t: Trail,
  earth = false,
  back = false,
  region = inRegion,
  nextProvince = province,
  nextCity = city,
  from?: ListState,
  then?: () => void,
) {
  if (placing && !back) place()
  if (finder) leaveFind(back ? undefined : t.id)
  clearAway()
  dialog.close()
  if (globe && !earth) await view(false)
  const changed = inRegion !== region || province !== nextProvince || city !== nextCity
  // The address and the list change together with the route, at the first try or a later one.
  let settled = false
  const settle = () => {
    if (settled) return
    settled = true
    province = nextProvince === t.region ? nextProvince : ''
    city = nextCity === cityOf(t) ? nextCity : ''
    inRegion = region && regional(t)
    if (back || location.href === urlFor(t, earth)) return
    // Going back from the picked route reopens the list on the page it covered.
    if (from) history.replaceState({ ...history.state, list: from }, '')
    history.pushState(from || history.state?.find ? { listed: true } : null, '', urlFor(t, earth))
    twin = undefined
  }
  let done = false
  const go = async () => {
    // Only the map was missing: it goes where the address says, and nothing opens again.
    const follow = done ? () => arrange(readLink(location)) : undefined
    if (!(await select(t, follow, settle, go)) || !settled || done) return
    done = true
    if (earth) await view(true)
    then?.()
  }
  if (t !== current || pending || stage.waiting) return go()
  settle()
  if (changed) {
    stage.reset()
    paint(current)
  }
  if (earth) await view(true)
  then?.()
}
// Closing a viewer by hand leaves its entry on top of the route it was opened from:
// two entries for one page. The upper one is the twin, and going back from it also
// passes the lower one, so that a single step returns to the list. Only a route picked
// from a list (its entry says so) gets a twin: elsewhere a second step could leave the site.
let twin: string | undefined = history.state?.twin
window.addEventListener('popstate', async () => {
  const left = twin
  twin = history.state?.twin
  if (left && history.state?.under === left) {
    place()
    return history.back()
  }
  const link = readLink(location)
  // The map stays as it is behind the window.
  if (isFind(link)) {
    clearAway()
    return void openFind()
  }
  const wait = prepare(link, !!history.state?.list)
  if (wait) {
    const entry = history.state
    try {
      await wait
    } catch {
      return toast('路线清单没有载入，请检查网络后重试')
    }
    if (entry !== history.state) return
  }
  const { clean: q, notes } = checkLink(link, trails)
  const target = readRoute(q)
  // Closing a viewer with the back button leaves the map as it was.
  const kept = current === target.trail && !pending
  const viewing = !!closeReal
  const list: ListState | undefined = history.state?.list
  await navigate(
    target.trail,
    q.get('view') === 'globe',
    true,
    target.region,
    target.province,
    target.city,
    undefined,
    () => {
      warn(notes)
      if (!kept) arrange(q)
      if (list && !notes.length) return restoreList(list)
      if (globe) return
      // An entry whose viewer never opened says nothing yet. It is still the link it came from.
      if (hasView(q)) return void (kept ? showReal(q.get('spot'), q.get('view') === '360', false, history.state?.linked ?? true) : reopen(q))
      if (kept && viewing) return place()
      if (target.list && !notes.length) openIndex(target.classics)
      if (kept && (q.has('at') || q.get('view') === 'walk')) arrange(q)
    },
  )
})
function hasView(q: URLSearchParams) {
  return (
    (q.get('view') === '360' && (stopsFor(current.id) || current.panorama)) ||
    (q.get('view') === 'real' && (current.photoCount || stopsFor(current.id)))
  )
}
let closeReal: (() => void) | undefined
// After a reload, return to the place the viewer was opened from. A shared link
// has no such place, so it starts at its own station.
function reopen(q: URLSearchParams) {
  const origin: Place | undefined = history.state?.origin
  const known = origin?.id === current.id
  if (known) stage.restore(origin)
  const linked = history.state?.linked ?? !known
  return showReal(q.get('spot'), q.get('view') === '360', !known && !q.has('at'), linked)
}
// Whoever opens a link into a viewer has not seen the route page, so the viewer
// then says how long and hard the route is, until it is closed.
// Resolves to a note when nothing was opened: the station a link names is not there, or
// the pictures could not be read.
async function showReal(
  spot: string | null = null,
  sphere = false,
  arriving = false,
  linked = false,
): Promise<Note | undefined> {
  const trail = current
  const hosted = !!stopsFor(trail.id) && (sphere || spot === '360' || !trail.photoCount)
  if (closeReal || (!hosted && !trail.photoCount)) return
  warn([])
  stage.play(false)
  const asked = new URLSearchParams(location.search)
  const startingView = asked.get('view')
  let entering = startingView !== 'real' && startingView !== '360'
  // The address names these very pictures, rather than others or the map.
  const named = !entering && (startingView === '360') === sphere && asked.get('spot') === spot
  // The entry underneath keeps the place on the map.
  if (entering) place()
  const controller = new AbortController()
  const { signal } = controller
  closeReal = () => {
    controller.abort()
    stage.setHidden(globe)
    closeReal = undefined
    document.title = headline(trail)
  }
  const base = urlFor(trail)
  const station = { spot: '', position: undefined as number | undefined }
  function change(name: string, position?: number) {
    Object.assign(station, { spot: name, position })
    if (arriving && position != null) stage.seek(position)
    arriving = false
    const url = new URL(base)
    url.searchParams.set('view', hosted ? '360' : 'real')
    url.searchParams.set('spot', name)
    if (position == null && stage.position) url.searchParams.set('at', stage.position.toFixed(6))
    // A twin is reused, or each visit to a viewer would add one more step back.
    let above: string | undefined = history.state?.above ?? history.state?.twin
    const push = entering && !above
    if (push && history.state?.listed) {
      above = crypto.getRandomValues(new Uint32Array(2)).join('-')
      history.replaceState({ ...history.state, under: above }, '')
    }
    const state = { origin: stage.place, linked, above }
    if (push) history.pushState(state, '', url)
    else history.replaceState(state, '', url)
    entering = false
    twin = undefined
    const kind = hosted ? '360° 全景' : '沿途实景'
    document.title = viewTitle(trail, kind, position)
  }
  function leave(locate?: number) {
    closeReal?.()
    if (locate != null) stage.locate(locate)
    twin = history.state?.above
    history.replaceState(twin ? { twin } : null, '', pageLink())
    if (stage.waiting) void select(trail, place)
  }
  // The link carries the route, station and distance only. Nothing here changes.
  function spotLink(path = routePath(trail.id)) {
    const url = new URL(path, location.origin)
    url.searchParams.set('trail', trail.id)
    url.searchParams.set('view', hosted ? '360' : 'real')
    url.searchParams.set('spot', station.spot)
    if (station.position != null) url.searchParams.set('at', station.position.toFixed(6))
    return url.href
  }
  async function shareSpot(button: HTMLButtonElement) {
    if (await send(spotLink())) answer(button, '已复制')
  }
  const replySpot = () => sharePanel(trail, spotLink(), system())
  const reportSpot = (button: HTMLButtonElement) => void copyReport(button, spotLink('/'))
  function switchView() {
    closeReal?.()
    void showReal(null, !hosted, false, linked)
  }
  const heading = linked ? facts(trail) : ''
  let opened: boolean
  try {
    if (hosted) {
      const { hostedViews } = await import('./hosted')
      if (signal.aborted) return
      stage.setHidden(true)
      opened = hostedViews(trail, spot, stage.position, signal, change, leave, switchView, shareSpot, reportSpot, replySpot, heading)
    } else {
      const { realViews } = await import('./real')
      const limit = AbortSignal.any([signal, AbortSignal.timeout(15000)])
      const views = await fetch('/views/' + trail.id + '.json', { signal: limit }).then((r) => {
        if (!r.ok) throw Error('读取实景清单失败')
        return r.json()
      })
      if (signal.aborted) return
      stage.setHidden(true)
      // Nobody asked for this panorama by name, so it is only taken when it is there.
      const first =
        trail.panorama &&
        (sphere || !stage.position) &&
        views.some((v: { kind: string }) => v.kind === 'sphere')
      opened = realViews(
        trail,
        views,
        spot ?? (first ? '360' : null),
        stage.position,
        signal,
        change,
        leave,
        shareSpot,
        reportSpot,
        replySpot,
        stopsFor(trail.id) ? switchView : undefined,
        heading,
      )
    }
  } catch {
    if (signal.aborted) return
    if (named) {
      // The link stays in the address, so a reload or a copy of it keeps the station.
      closeReal?.()
      twin = history.state?.above
      // The message must be within reach, and the words of the route are painted already.
      dismissCard()
      // Given up before the map came: the address then follows the map once it is there.
      const follow = () => {
        if (!hasView(readLink(location))) place()
      }
      if (stage.waiting && pending !== trail) void select(trail, follow)
    } else leave()
    const note = { text: '实景读取失败。', more: '地图、里程和文字说明仍完整。', act: 'again', label: '重试' }
    warn([note])
    const { position } = stage
    failed = {
      href: named ? location.href : undefined,
      // Someone who has moved the map since then returns to where they put it.
      again: () => void showReal(spot, sphere, arriving && stage.position === position, linked),
    }
    return note
  }
  if (opened) return
  // The address, the title and the place on the map stay as the link gave them.
  closeReal?.()
  if (stage.waiting) void select(trail)
  const note = unavailable(trail, hosted, spot!)
  warn([note])
  return note
}
function advance(direction: number) {
  const list = group(current)
  const index = (list.indexOf(current) + list.length + direction) % list.length
  void navigate(list[index])
}
followSize(() => {
  const row = document.querySelector('.gap')
  if (row) row.outerHTML = gapRow(row.textContent!.trim())
})
const touch = matchMedia('(pointer:coarse)')
// The share sheet of the device. WeChat and plain http pages have none.
const system = () => (touch.matches && !!navigator.share ? navigator : undefined)
// Resolves to true when the words were copied, which the caller then confirms.
async function send(url: string) {
  const sheet = system()
  const text = shareText(current)
  if (sheet) {
    const result = await systemShare({ title: headline(current), text, url }, sheet)
    if (result !== 'failed') return false
  } else if (await copyText(text + '\n' + url, navigator.clipboard)) {
    if (touch.matches) toast('已复制。微信里点右上角 ··· 发给朋友')
    return true
  }
  // A sheet that was refused is not offered again, only copying is.
  sharePanel(current, url, undefined, true)
  return false
}
const shareLink = () => pageLink(routePath(current.id)).href
async function share() {
  if ((await send(shareLink())) && !touch.matches) toast('文案和链接已复制')
}
// The page toast is hidden behind an open window, so the button itself answers.
function answer(button: HTMLButtonElement, message: string) {
  if (button.textContent === message) return
  const label = button.innerHTML
  button.textContent = message
  setTimeout(() => (button.innerHTML = label), 2600)
}
// Copied on this device only. Nothing is sent or handed to the share sheet.
async function copyReport(button: HTMLButtonElement, link: string) {
  const text = reportText({
    version: __VERSION__,
    link,
    agent: navigator.userAgent,
    screen,
    view: !stage.supports3D ? '不可用' : stage.isFlat ? '关（平面图）' : '开',
    time: new Date(),
  })
  if (await copyText(text, navigator.clipboard)) answer(button, '已复制')
  else manualReport(text)
}
function reportPage() {
  void copyReport(act('report'), globe ? urlFor(current, true, '/') : pageLink('/').href)
}
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (document.fullscreenEnabled) await el('#app').requestFullscreen()
    else el('#app').classList.toggle('immersive')
  } catch {
    el('#app').classList.toggle('immersive')
  }
  updateFull()
}
function updateFull() {
  const active = !!document.fullscreenElement || el('#app').classList.contains('immersive')
  const btn = act('full')
  btn.title = active ? '退出全屏' : '全屏'
  btn.innerHTML = icon(active ? 'Minimize' : 'Maximize', 18)
  btn.setAttribute('aria-label', btn.title)
}
document.addEventListener('fullscreenchange', updateFull)
function withList(run: () => void) {
  void everything().then(run, () => toast('路线清单没有载入，请检查网络后重试'))
}
function action(name: string) {
  // These windows open, and ask again, before there is a map.
  if (!current && !['find', 'search', 'saved'].includes(name)) return
  if (!whole && ['earth', 'prev', 'next'].includes(name)) return withList(() => action(name))
  if (name !== 'close') returning = false
  const covers = ['list', 'china', 'jzh', 'world', 'search', 'info', 'sources', 'outside', 'saved', 'reply', 'earth', 'me', 'movie', 'find']
  if (covers.includes(name) && stage.playing) {
    stage.play(false)
    place()
  }
  run(name)
  if (['home', 'reset', 'flat', 'eye'].includes(name) || (name === 'play' && !stage.playing)) place()
}
const areas = { china: '中国', jzh: '江浙沪', world: '海外', search: '全部', saved: '收藏' } as const
function run(name: string) {
  switch (name) {
    case 'panoramas':
      return void showReal(null, true)
    case 'real':
      return void showReal()
    case 'again':
      return failed?.again()
    case 'giveup':
      return giveUp()
    case 'list':
      if (lastList) return restoreList(lastList)
      if (local(current)) return openIndex()
      returning = true
      return fill('library', (w) => w.library(trails, current, saved, '海外'))
    case 'china':
    case 'jzh':
    case 'world':
    case 'search':
    case 'saved':
      return fill(
        'library',
        (w, typed) => w.library(trails, current, saved, areas[name], undefined, false, '', '', undefined, typed),
        name === 'search',
      )
    case 'find': {
      // In its own address the window opens as the address says. Without the routes the map
      // starts again as well, and that opens the window of such an address by itself.
      const here = isFind(readLink(location))
      const again = stalled
      if (again) void start()
      if (!again || !here) void openFind(!here)
      return
    }
    case 'info':
      return fill('information', (w) => w.information(current))
    case 'report':
      return reportPage()
    case 'sources':
      return fill('information', (w) => void w.sources(current))
    case 'closure':
      return fill('information', (w) => w.closure(current as Detail))
    case 'outside':
      return fill('information', (w) => w.outside(current))
    case 'dismiss':
      return warn([])
    case 'uncompare':
      uncompare()
      return focusWalks()
    case 'bookmark': {
      if (saved.has(current.id)) saved.delete(current.id)
      else saved.add(current.id)
      bookmark()
      try {
        localStorage.setItem(storageKey, JSON.stringify([...saved]))
        toast(saved.has(current.id) ? '已加入我的收藏' : '已取消收藏')
      } catch {
        toast('本次收藏更改仅在当前页面有效')
      }
      break
    }
    case 'share-eye':
    case 'share':
      return void share()
    case 'me':
      return void openStudio()
    case 'movie':
      return void openFilm()
    case 'reply':
      return sharePanel(current, shareLink(), system())
    case 'home':
      if (globe) void navigate(current)
      else if (stage.isFlat && stage.supports3D) stage.setFlat(false)
      else stage.reset()
      break
    case 'earth':
      if (!globe) void navigate(current, true)
      break
    case 'prev':
      return advance(-1)
    case 'next':
      return advance(1)
    case 'in':
      return stage.changeZoom(1.25)
    case 'out':
      return stage.changeZoom(0.8)
    case 'reset':
      return stage.reset()
    case 'reload3d':
      if (stage.recover(true)) warn([])
      break
    case 'closer':
      warn([])
      return stage.retry()
    case 'flat':
      if (!stage.supports3D && stage.canReload) return run('reload3d')
      return stage.setFlat(!stage.isFlat)
    case 'contours':
      return stage.toggleContours()
    case 'north':
      return stage.north()
    case 'full':
      return void fullscreen()
    case 'eye':
      stage.setFirstPerson(!stage.firstPerson, !stage.tour || stage.playing)
      break
    case 'play':
      return stage.play(!stage.playing)
    case 'rate': {
      const speed = stage.speed === (stage.firstPerson ? 8 : 4) ? 0.5 : stage.speed * 2
      stage.setRate(speed)
      act('rate').textContent = speed + '×'
      break
    }
    case 'gap':
      chooseFold(false)
      break
    case 'fold':
      toggleFold()
      break
  }
}
dialog.addEventListener('close', () => {
  // The browser tells of a closing a moment late. Back and at once forward: the window is open again by then,
  // and this is about the earlier one, not about somebody closing it now.
  if (dialog.open) return
  if (returning) lastList = listState() ?? lastList
  if (history.state?.list) history.replaceState({ ...history.state, list: undefined }, '')
  if (!finder) return
  // Closed by hand: back to the page it was opened from, or to the map when a link led here.
  // A link that could not be shown yet stays in the address, so a reload asks for it again.
  const { read } = finder
  leaveFind()
  if (history.state?.pushed) history.back()
  else if (read) history.replaceState(null, '', current ? pageLink() : '/')
})
// 发现下一站 has its own address, with every condition except where someone sets out from.
// That one is kept in the state of the entry, so a reload and the way back still know it.
function isFind(q: URLSearchParams) {
  return q.get('find') === '1' && !q.has('trail')
}
let finder: { read?: () => Found } | undefined
let surveyed: Record<string, Fact> | undefined
let lastFind = {
  found: { now: { from: 'xujiahui', within: '120', km: '', up: '', avoid: '' } } as Found,
  search: '?find=1&within=120',
}
function leaveFind(picked?: string) {
  const found = finder?.read?.()
  finder = undefined
  if (current) document.title = headline(current)
  if (picked && found) history.replaceState({ ...history.state, find: { ...found, id: picked } }, '')
}
async function openFind(push = false) {
  if (push) {
    history.pushState({ find: lastFind.found, pushed: true }, '', '/' + lastFind.search)
    twin = undefined
  }
  const mine = (finder = {} as NonNullable<typeof finder>)
  openWindow('discover', '发现下一站', '<div class="finder waiting" role="status">正在读取车程和路面资料…</div>')
  document.title = '发现下一站 · iHiking.me'
  const body = dialog.querySelector<HTMLElement>('.finder')!
  try {
    const [{ discover }, read] = await Promise.all([
      import('./discover'),
      surveyed ?? get('/find.json'),
      whole || everything(),
    ])
    surveyed = read
    if (finder !== mine) return
    body.classList.remove('waiting')
    body.removeAttribute('role')
    mine.read = discover(dialog, trails, read, location.search, history.state?.find ?? {}, {
      changed(now, search) {
        lastFind = { found: { now }, search }
        history.replaceState({ ...history.state, find: { now } }, '', '/' + search)
      },
      report: (button) => void copyReport(button, location.href),
      sheet: system,
    })
  } catch {
    if (finder === mine)
      body.innerHTML = '<span role="alert">资料没有载入，地图和当前路线都还在。</span><button data-act="find">重试</button>'
  }
}
// The walks of one destination. The window opens at once, the rest is loaded for it.
let redraw: (() => void) | undefined
// The list it was opened from, for the way back.
let source: ListState | undefined
// The whole map, at the same place along the route. A tour cannot show a second route.
function overview() {
  if (!stage.tour) return
  stage.restore({ ...stage.place!, eye: false, following: false })
  place()
}
function uncompare() {
  overview()
  if (stage.uncompare()) legend()
}
// The button that was used is gone. The one that opens the window takes the focus.
const focusWalks = () =>
  document.querySelector<HTMLElement>('.place .spots')?.focus({ preventScroll: true })
async function openWalks(id: string) {
  const spot = destinationOf(id)
  if (!current || !spot) return
  source = dialog.open ? (listState() ?? source) : undefined
  if (source && returning) lastList = source
  returning = false
  if (stage.playing) {
    stage.play(false)
    place()
  }
  // WebKit does not focus a button that is clicked, and the window returns the focus it found.
  if (!dialog.open) focusWalks()
  openWindow(
    'choices',
    spot.name,
    '<div class="walks empty">正在读取这几条走法…</div><div class="say" role="status"></div>',
  )
  const body = dialog.querySelector<HTMLElement>('.walks')!
  const here = () => dialog.open && body.isConnected
  if (!dialog.contains(document.activeElement))
    dialog.querySelector<HTMLElement>('[data-act=close]')!.focus()
  redraw = undefined
  try {
    const [{ walks }] = await Promise.all([import('./choices'), whole || everything()])
    if (!here()) return
    redraw = walks(body, dialog.querySelector<HTMLElement>('.say')!, {
      trails: spot.choices.map((c) => trails.find((t) => t.id === c.id)!),
      main: () => (!globe && spot === destinationOf(current.id) ? current : undefined),
      compared: () => stage.compared,
      async compare(id, restore) {
        if (source) lastList = source
        overview()
        const result = await stage.compare(id, restore)
        if (result.state === 'drawn') legend()
        return result
      },
      uncompare,
      // Asking for what is drawn already ends a request on its way and changes nothing.
      forget: () => void (stage.compared ? stage.compare(stage.compared) : stage.uncompare()),
      async view(t) {
        const from = source
        if (from) lastList = from
        const scope = from ? from.scope === '江浙沪' || from.filter === 'classic' : inRegion
        await navigate(t, false, false, scope, from?.province ?? province, from?.city ?? city, from)
        focusWalks()
      },
    })
  } catch {
    if (here())
      body.innerHTML = `<span role="alert">走法没有载入，地图和当前路线都还在。</span><button data-spot="${id}">重试</button>`
  }
}
// A held key repeats. Closing a window returns focus to the button that opened
// it, so only zooming may repeat.
document.addEventListener(
  'keydown',
  (e) => {
    const target = e.target as Element
    if (e.key === 'Enter' && e.repeat && !target.closest('[data-act=in],[data-act=out]'))
      e.preventDefault()
  },
  true,
)
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button')
  if (!b) return
  if (b.dataset.id && !whole) withList(() => b.click())
  else if (b.dataset.id) {
    const trail = trails.find((t) => t.id === b.dataset.id)
    const from = b.closest('dialog') ? listState() : undefined
    if (from) {
      lastList = from
      returning = false
    }
    if (trail)
      void navigate(
        trail,
        false,
        false,
        b.dataset.local === 'true',
        b.dataset.province ?? '',
        b.dataset.city ?? '',
        from,
      )
  } else if (b.dataset.spot) void openWalks(b.dataset.spot)
  else if (b.dataset.act) action(b.dataset.act)
})
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    document.querySelector('dialog[open]') ||
    closeReal ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return
  if (e.key === '/') {
    e.preventDefault()
    action('search')
    return
  }
  if (!current) return
  if (globe) {
    if (e.key === 'Escape') action('home')
    return
  }
  const target = e.target as HTMLElement
  if (e.key === 'Escape' && el('#app').classList.contains('immersive')) {
    action('full')
    return
  }
  if (e.key === 'Escape' || e.key === 'Home') {
    action('reset')
    return
  }
  if (target.tagName === 'INPUT') return
  if (target.id === 'track' && e.key.startsWith('Arrow')) {
    stage.rotate(
      e.key === 'ArrowLeft' ? -25 : e.key === 'ArrowRight' ? 25 : 0,
      e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0,
    )
    return
  }
  if (e.key === ' ' && target.tagName !== 'BUTTON') {
    e.preventDefault()
    action('play')
  }
  if (e.key === 'ArrowRight') action('next')
  if (e.key === 'ArrowLeft') action('prev')
  if (e.key === '+' || e.key === '=') action('in')
  if (e.key === '-') action('out')
})
// The figure and the film are loaded once they are used, or once a figure was saved.
const browserStore = () => localStorage
let style: { look: Look; portrait?: Portrait } | undefined
function dress(look?: Look, portrait?: Portrait) {
  style = look && { look, portrait }
  stage.dress(look, portrait)
}
async function wardrobe() {
  try {
    if (!localStorage.getItem('ihiking:avatar:1')) return
  } catch {
    return
  }
  const { load, decode } = await import('./avatar')
  const kept = load(browserStore)
  if (kept && !style) dress(kept.look, kept.picture ? await decode(kept.picture) : undefined)
}
const dressed = wardrobe().catch(() => {})
async function openStudio() {
  try {
    const { studio } = await import('./studio')
    await dressed
    studio(style, dress)
  } catch {
    toast('「我的形象」没有载入，请检查网络后重试')
  }
}
const autoKey = 'ihiking:auto-film:1'
let auto = false
try {
  auto = localStorage.getItem(autoKey) === '1'
} catch {
  /* 只在本次访问中有效。 */
}
function setAuto(on: boolean) {
  auto = on
  try {
    if (on) localStorage.setItem(autoKey, '1')
    else localStorage.removeItem(autoKey)
  } catch {
    return false
  }
  return true
}
let filming = false
async function openFilm(start = false) {
  if (filming) return
  filming = true
  const trail = current
  try {
    const { film } = await import('./film')
    await dressed
    if (trail !== current || pending) return
    film({ trail, stage, style: () => style, start, auto, setAuto, dress: openStudio })
  } catch {
    toast('「智能成片」没有载入，请检查网络后重试')
  } finally {
    filming = false
  }
}
stage.onFinish = () => {
  if (!auto || document.hidden || globe || closeReal || pending || document.querySelector('dialog[open]')) return
  void openFilm(true)
}
// The stage hears this first and has already reset itself.
el('#track').addEventListener('dblclick', place)
void start()

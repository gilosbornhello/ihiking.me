import { outlinksFor, stopLabel, stopsFor } from './panoramas'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import {
  information,
  library,
  listState,
  locations,
  manualReport,
  outside,
  sharePanel,
  sources,
  type ListState,
} from './library'
import { checkLink, pagePath, readLink, routePath, type Note } from './links'
import { cityOf, companionOf, coverageOf, domestic as local, hasMedia, localRoutes, regional, surroundOf, walkOf } from './directory'
import { Stage, type Place } from './stage'
import { compact, profile } from './profile'
import { copyText, reportText, systemShare } from './report'
import { coverage, facts, figures, headline, shareText } from './stations'
import { el, icon, meters, pad, tool } from './icons'
import type { Trail } from './model'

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
function warn(notes: Note[]) {
  const box = el('.notice')
  box.hidden = !notes.length
  box.replaceChildren(
    ...notes.map(({ text, act, label, link }) => {
      const p = document.createElement('p')
      const button = document.createElement('button')
      p.textContent = text
      button.textContent = label
      button.dataset.act = act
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
      return p
    }),
  )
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
  const trail = selected ?? matches[0] ?? scope[0]
  const filtered = matches.includes(trail)
  return {
    trail,
    region: jzh && regional(trail),
    classics: collection === 'classics',
    province: filtered && q.get('province') ? trail.region : '',
    city: filtered && q.get('city') ? cityOf(trail) : '',
    list: !selected && (jzh || collection === 'china' || q.has('city') || q.has('province')),
  }
}
// The list a route was picked from. The list button returns to it as it was.
let lastList: ListState | undefined
let returning = false
function restoreList(list: ListState) {
  returning = true
  const matches = list.matches?.map((id) => trails.find((t) => t.id === id)!)
  library(trails, current, saved, list.scope, matches, false, list.province, list.city, list)
}
function openIndex(classics = false) {
  returning = true
  library(trails, current, saved, inRegion ? '江浙沪' : '中国', undefined, classics, province, city)
}
function paint(t: Trail) {
  const walk = walkOf(t.id)
  const list = group(t)
  const { length, ascent, gap } = figures(t)
  const mate = stage.companion && companionOf(t.id)
  const works = outlinksFor(t.id)
  const location = [t.country, t.region, t.place]
    .filter((s, i, a) => s && a.indexOf(s) === i)
    .join(' · ')
  route.innerHTML = `
    <div class="switch">
      <button data-act="list">${icon('List', 18)}${city || province || (inRegion ? '江浙沪' : local(t) ? '中国精选' : '海外精选')} ${icon('ChevronDown', 15)}</button>
      <div class="counter"><b>${pad(list.indexOf(t) + 1)}</b> / ${list.length}</div>
      ${tool('prev', '上一条路线', 'ChevronLeft', '', 18)}${tool('next', '下一条路线', 'ChevronRight', '', 18)}
    </div>
    <div class="lens${t.photoCount || stopsFor(t.id) || works.length ? ' has-photos' : ''}${stopsFor(t.id) || works.length ? ' has-tours' : ''}">
      <button data-act="eye" title="以徒步者视角漫游" aria-pressed="false">${icon('Footprints', 17)}<span>第一视角</span></button>
      ${t.photoCount ? `<button data-act="real" title="查看沿途实景">${icon('Camera', 17)}${t.panorama ? '360° 实景' : '实景 ' + t.photoCount}</button>` : ''}
      ${stopsFor(t.id) ? `<button data-act="panoramas" title="查看 360° 实拍全景">${icon('Globe2', 17)}${stopLabel(t.id)}</button>` : ''}
      ${!hasMedia(t) && works.length ? `<button data-act="outside" title="查看原网站上的周边画面">没有站内实景 · 外链 ${works.length}</button>` : ''}
      <span id="mapScale" title="画面中心附近的水平距离估算"></span>
      <span class="simulation">模拟步行 · 近景为示意</span>
      ${tool('share-eye', '分享当前视角', 'Share2', 'share-eye', 16)}
    </div>
    <article>
      <div class="place">${icon('MapPin', 17)} ${location}<button data-act="sources" title="查看范围与来源">${coverageOf(t)} · 来源${icon('ChevronRight', 13)}</button></div>
      <h1 class="${t.name.length > 7 ? 'long' : ''}">${t.name}</h1>
      ${walk ? `<p class="range"><span>${walk.from} → ${walk.to === '未知' ? '终点未知' : walk.to}</span> <span>· ${walk.back}</span></p>` : ''}
      ${gap ? (compact() && coverage(t.id, t.length) ?`<button class="gap" data-act="gap">没有实拍最长一段 ${gap} ${icon('ChartArea', 14)}</button>` : `<p class="gap">没有实拍最长一段 ${gap}</p>`) : ''}
      ${mate ? `<p class="pair"><span><i></i>当前 ${companionOf(mate.id)!.name}</span><span><i class="dashed"></i>同起点 ${mate.name}</span><button aria-label="换到${mate.name}" data-id="${mate.id}" data-local="${inRegion}" data-province="${province}" data-city="${city}">换过去</button></p><p class="ground">${surroundOf(t.id)}</p>` : ''}
      <p class="intro ${t.description.includes('管控') ? 'restricted' : ''}">${t.description}</p>
      <div class="stats">
        <div><small>${icon('Route', 16)}本段里程</small><strong>${length}</strong> km</div>
        ${!ascent ? '' : `<div><small>${icon('TrendingUp', 16)}估算爬升</small><strong>${ascent}</strong> m</div>`}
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
  document.title = headline(t)
  el('#track').setAttribute(
    'aria-label',
    '山地模型，拖动旋转，滚轮缩放，方向键调整视角，Home 复位' +
      (mate ? '。亮线为' + t.name + '，虚线为' + trails.find((x) => x.id === mate.id)!.name : ''),
  )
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
  flat.disabled = !stage.supports3D
  flat.title = stage.supports3D ? '切换至 ' + flat.textContent : '设备不支持 3D'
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
async function select(t: Trail) {
  warn([])
  pending = t
  toastBox.hidden = true
  status.hidden = false
  status.textContent = '正在载入地形…'
  try {
    if (!(await stage.load(t))) return
    pending = undefined
    current = t
    paint(t)
    status.hidden = true
    dismissCard()
    if (!stage.supports3D) stage.onError()
  } catch (err) {
    if (pending !== t) return
    pending = undefined
    console.warn(err)
    status.innerHTML = '地形读取失败 <button data-act="retry">重试</button>'
    act('retry').onclick = () => void navigate(t)
  }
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
async function start() {
  try {
    trails = await fetch('/catalog.json').then((r) => r.json())
    const { clean: params, notes } = checkLink(readLink(location), trails)
    const initial = readRoute(params)
    inRegion = initial.region
    province = initial.province
    city = initial.city
    await select(initial.trail)
    if (!current) return
    // A link that names a place, even the start, stays there.
    arrange(params, !matchMedia('(prefers-reduced-motion:reduce)').matches && !params.has('at'))
    if (params.get('view') === 'globe') await view(true)
    else if (hasView(params)) await reopen(params)
    else if (initial.list && !notes.length) openIndex(initial.classics)
    warn(notes)
  } catch {
    status.innerHTML = '无法读取路线 <button data-act="refresh">重新加载</button>'
    act('refresh').onclick = start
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
// It replaces the current entry and keeps its state. A viewer has its own address.
let placing = 0
let placed = -Infinity
function place() {
  clearTimeout(placing)
  placing = 0
  if (!current || pending || globe || closeReal) return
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
        library(trails, current, saved, '中国')
      else library(trails, current, saved, '地图选区', matched)
    })
  } catch {
    toast('地球载入失败，可通过列表选择路线')
  }
}
async function navigate(
  t: Trail,
  earth = false,
  back = false,
  region = inRegion,
  nextProvince = province,
  nextCity = city,
  from?: ListState,
) {
  if (placing && !back) place()
  closeReal?.()
  warn([])
  for (const box of document.querySelectorAll<HTMLDialogElement>('.report-copy,.share-panel'))
    box.close()
  dialog.close()
  if (globe && !earth) await view(false)
  const changed = inRegion !== region || province !== nextProvince || city !== nextCity
  province = nextProvince === t.region ? nextProvince : ''
  city = nextCity === cityOf(t) ? nextCity : ''
  inRegion = region && regional(t)
  if (t !== current || pending) await select(t)
  else if (changed) {
    stage.reset()
    paint(current)
  }
  if (t !== current) return
  if (!back && location.href !== urlFor(t, earth)) {
    // Going back from the picked route reopens the list on the page it covered.
    if (from) history.replaceState({ ...history.state, list: from }, '')
    history.pushState(null, '', urlFor(t, earth))
  }
  if (earth) await view(true)
}
window.addEventListener('popstate', async () => {
  const { clean: q, notes } = checkLink(readLink(location), trails)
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
  )
  if (current !== target.trail) return
  warn(notes)
  if (!kept) arrange(q)
  if (list && !notes.length) return restoreList(list)
  if (globe) return
  if (hasView(q)) return kept ? showReal(q.get('spot'), q.get('view') === '360', false, !!history.state?.linked) : reopen(q)
  if (kept && viewing) return
  if (target.list && !notes.length) openIndex(target.classics)
  if (kept && (q.has('at') || q.get('view') === 'walk')) arrange(q)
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
async function showReal(spot: string | null = null, sphere = false, arriving = false, linked = false) {
  const trail = current
  const hosted = !!stopsFor(trail.id) && (sphere || spot === '360' || !trail.photoCount)
  if (closeReal || (!hosted && !trail.photoCount)) return
  warn([])
  stage.play(false)
  const startingView = new URLSearchParams(location.search).get('view')
  let entering = startingView !== 'real' && startingView !== '360'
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
    const state = { origin: stage.place, linked }
    if (entering) history.pushState(state, '', url)
    else history.replaceState(state, '', url)
    entering = false
    const kind = hosted ? '360° 全景' : '沿途实景'
    const distance = position == null ? '' : ` 约 ${((position * trail.length) / 1000).toFixed(2)} km`
    document.title = `${trail.name} · ${kind}${distance}`
  }
  function leave(locate?: number) {
    closeReal?.()
    if (locate != null) stage.locate(locate)
    history.replaceState(null, '', pageLink())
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
  try {
    if (hosted) {
      const { hostedViews } = await import('./hosted')
      if (signal.aborted) return
      stage.setHidden(true)
      hostedViews(trail, spot, stage.position, signal, change, leave, switchView, shareSpot, reportSpot, replySpot, heading)
    } else {
      const { realViews } = await import('./real')
      const views = await fetch('/views/' + trail.id + '.json', { signal }).then((r) => r.json())
      if (signal.aborted) return
      stage.setHidden(true)
      realViews(
        trail,
        views,
        spot ?? (trail.panorama && (sphere || !stage.position) ? '360' : null),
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
    leave()
    toast('实景读取失败，请重试')
  }
}
function advance(direction: number) {
  const list = group(current)
  const index = (list.indexOf(current) + list.length + direction) % list.length
  void navigate(list[index])
}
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
function action(name: string) {
  if (!current) return
  if (name !== 'close') returning = false
  const covers = ['list', 'china', 'jzh', 'world', 'search', 'info', 'sources', 'outside', 'saved', 'reply', 'earth']
  if (covers.includes(name) && stage.playing) {
    stage.play(false)
    place()
  }
  run(name)
  if (['home', 'reset', 'flat', 'eye'].includes(name) || (name === 'play' && !stage.playing)) place()
}
function run(name: string) {
  switch (name) {
    case 'panoramas':
      return void showReal(null, true)
    case 'real':
      return void showReal()
    case 'list':
      if (lastList) return restoreList(lastList)
      if (local(current)) return openIndex()
      returning = true
      return library(trails, current, saved, '海外')
    case 'china':
    case 'jzh':
    case 'world':
    case 'search':
    case 'saved':
      return library(
        trails,
        current,
        saved,
        name === 'jzh'
          ? '江浙沪'
          : name === 'search'
            ? '全部'
            : name === 'saved'
              ? '收藏'
              : name === 'china'
                ? '中国'
                : '海外',
      )
    case 'info':
      return information(current)
    case 'report':
      return reportPage()
    case 'sources':
      return void sources(current)
    case 'outside':
      return outside(current)
    case 'dismiss':
      return warn([])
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
    case 'flat':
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
      el('#profile').classList.remove('fold')
      act('fold').setAttribute('aria-expanded', 'true')
      break
    case 'fold': {
      const folded = el('#profile').classList.toggle('fold')
      act('fold').setAttribute('aria-expanded', String(!folded))
      break
    }
  }
}
dialog.addEventListener('close', () => {
  if (returning) lastList = listState() ?? lastList
  if (history.state?.list) history.replaceState({ ...history.state, list: undefined }, '')
})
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
  if (b.dataset.id) {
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
  } else if (b.dataset.act) action(b.dataset.act)
})
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    document.querySelector('dialog[open]') ||
    closeReal ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    !current
  )
    return
  if (e.key === '/') {
    e.preventDefault()
    action('search')
    return
  }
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
// The stage hears this first and has already reset itself.
el('#track').addEventListener('dblclick', place)
void start()

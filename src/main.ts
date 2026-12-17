import { stopLabel, stopsFor } from './panoramas'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import { information, library, locations, manualShare } from './library'
import { cityOf, coverageOf, domestic as local, localRoutes, regional } from './directory'
import { Stage } from './stage'
import { profile } from './profile'
import { el, icon, km, meters, pad, tool } from './icons'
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
  `<button data-act="info">${icon('Info', 13)} 仅供观赏，不能用于导航</button>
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
function toast(message: string) {
  const box = el('.toast')
  box.textContent = message
  box.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (box.hidden = true), 2600)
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
function openIndex(classics = false) {
  library(trails, current, saved, inRegion ? '江浙沪' : '中国', undefined, classics, province, city)
}
function paint(t: Trail) {
  const list = group(t)
  const location = [t.country, t.region, t.place]
    .filter((s, i, a) => s && a.indexOf(s) === i)
    .join(' · ')
  route.innerHTML = `
    <div class="switch">
      <button data-act="list">${icon('List', 18)}${city || province || (inRegion ? '江浙沪' : local(t) ? '中国精选' : '海外精选')} ${icon('ChevronDown', 15)}</button>
      <div class="counter"><b>${pad(list.indexOf(t) + 1)}</b> / ${list.length}</div>
      ${tool('prev', '上一条路线', 'ChevronLeft', '', 18)}${tool('next', '下一条路线', 'ChevronRight', '', 18)}
    </div>
    <div class="lens${t.photoCount || stopsFor(t.id) ? ' has-photos' : ''}${stopsFor(t.id) ? ' has-tours' : ''}">
      <button data-act="eye" title="以徒步者视角漫游" aria-pressed="false">${icon('Footprints', 17)}<span>第一视角</span></button>
      ${t.photoCount ? `<button data-act="real" title="查看沿途实景">${icon('Camera', 17)}${t.panorama ? '360° 实景' : '实景 ' + t.photoCount}</button>` : ''}
      ${stopsFor(t.id) ? `<button data-act="panoramas" title="查看 360° 实拍全景">${icon('Globe2', 17)}${stopLabel(t.id)}</button>` : ''}
      <span id="mapScale" title="画面中心附近的水平距离估算"></span>
      <span class="simulation">模拟步行 · 近景为示意</span>
      ${tool('share-eye', '分享当前视角', 'Share2', 'share-eye', 16)}
    </div>
    <article>
      <div class="place">${icon('MapPin', 17)} ${location}<span>${coverageOf(t)}</span></div>
      <h1 class="${t.name.length > 7 ? 'long' : ''}">${t.name}</h1>
      <p class="intro ${t.description.includes('管控') ? 'restricted' : ''}">${t.description}</p>
      <div class="stats">
        <div><small>${icon('Route', 16)}路线长度</small><strong>${km(t.length)}</strong> km</div>
        ${t.peak - t.low < 50 ? '' : `<div><small>${icon('TrendingUp', 16)}估算爬升</small><strong>${meters(t.ascent)}</strong> m</div>`}
        <div><small>${icon('MountainSnow', 16)}最高海拔</small><strong>${meters(t.peak)}</strong> m</div>
      </div>
      <div class="actions">
        <button class="primary" data-act="play">${icon('Play', 18, true)}<span>开始漫游</span></button>
        ${tool('bookmark', '收藏路线', 'Bookmark', 'action')}
        ${tool('share', '分享路线', 'Share2', 'action')}
        <button class="speed" data-act="rate" title="播放速度">${stage.speed}×</button>
        <button class="exit" data-act="reset">退出漫游</button>
      </div>
    </article>`
  document.title = t.name + ' · iHiking.me'
  bookmark()
  updateGraph = profile(t, stage)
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
  pending = t
  el('.toast').hidden = true
  status.hidden = false
  status.textContent = '正在载入地形…'
  try {
    if (!(await stage.load(t))) return
    pending = undefined
    current = t
    paint(t)
    status.hidden = true
    if (!stage.supports3D) stage.onError()
  } catch (err) {
    if (pending !== t) return
    pending = undefined
    console.warn(err)
    status.innerHTML = '地形读取失败 <button data-act="retry">重试</button>'
    act('retry').onclick = () => void navigate(t)
  }
}
async function start() {
  try {
    trails = await fetch('/catalog.json').then((r) => r.json())
    const params = new URLSearchParams(location.search)
    const initial = readRoute(params)
    inRegion = initial.region
    province = initial.province
    city = initial.city
    await select(initial.trail)
    if (!current) return
    if (params.get('flat') === '1') stage.setFlat(true)
    const at = Number(params.get('at'))
    if (at > 0 && at <= 1) stage.seek(at)
    if (params.get('view') === 'walk')
      stage.setFirstPerson(
        true,
        !matchMedia('(prefers-reduced-motion:reduce)').matches && !(at > 0),
      )
    if (params.get('view') === 'globe') await view(true)
    else if (hasView(params)) await showReal(params.get('spot'), params.get('view') === '360')
    else if (initial.list) openIndex(initial.classics)
  } catch {
    status.innerHTML = '无法读取路线 <button data-act="refresh">重新加载</button>'
    act('refresh').onclick = start
  }
}

const dialog = el<HTMLDialogElement>('dialog')
let globe = false,
  unmount: (() => void) | undefined
const urlFor = (t: Trail, earth = false) => {
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('trail', t.id)
  if (inRegion && regional(t)) url.searchParams.set('collection', 'jzh')
  if (province) url.searchParams.set('province', province)
  if (city) url.searchParams.set('city', city)
  if (earth) url.searchParams.set('view', 'globe')
  return url.href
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
) {
  closeReal?.()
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
  if (!back && location.href !== urlFor(t, earth)) history.pushState(null, '', urlFor(t, earth))
  if (earth) await view(true)
}
window.addEventListener('popstate', async () => {
  const q = new URLSearchParams(location.search)
  const target = readRoute(q)
  await navigate(
    target.trail,
    q.get('view') === 'globe',
    true,
    target.region,
    target.province,
    target.city,
  )
  if (current !== target.trail || globe) return
  if (hasView(q)) return showReal(q.get('spot'), q.get('view') === '360')
  if (target.list) openIndex(target.classics)
  if (q.get('view') === 'walk') {
    stage.seek(Number(q.get('at')) || 0)
    stage.setFirstPerson(true, false)
  }
})
function hasView(q: URLSearchParams) {
  return (
    (q.get('view') === '360' && (stopsFor(current.id) || current.panorama)) ||
    (q.get('view') === 'real' && (current.photoCount || stopsFor(current.id)))
  )
}
let closeReal: (() => void) | undefined
async function showReal(spot: string | null = null, sphere = false) {
  const trail = current
  const hosted = !!stopsFor(trail.id) && (sphere || spot === '360' || !trail.photoCount)
  if (closeReal || (!hosted && !trail.photoCount)) return
  stage.play(false)
  const controller = new AbortController()
  const { signal } = controller
  closeReal = () => {
    controller.abort()
    stage.setHidden(globe)
    closeReal = undefined
  }
  const base = urlFor(trail)
  const startingView = new URL(location.href).searchParams.get('view')
  let entering = startingView !== 'real' && startingView !== '360'
  function change(index: number, position?: number) {
    if (position != null) stage.seek(position)
    const url = new URL(base)
    url.searchParams.set('view', hosted ? '360' : 'real')
    url.searchParams.set('spot', String(index + 1))
    if (position == null && stage.position) url.searchParams.set('at', stage.position.toFixed(6))
    if (entering) history.pushState(null, '', url)
    else history.replaceState(null, '', url)
    entering = false
  }
  function leave() {
    closeReal?.()
    const url = new URL(base)
    if (stage.position) url.searchParams.set('at', stage.position.toFixed(6))
    if (stage.firstPerson) url.searchParams.set('view', 'walk')
    if (stage.isFlat) url.searchParams.set('flat', '1')
    history.replaceState(null, '', url)
  }
  function switchView() {
    closeReal?.()
    void showReal(null, !hosted)
  }
  try {
    if (hosted) {
      const { hostedViews } = await import('./hosted')
      if (signal.aborted) return
      stage.setHidden(true)
      hostedViews(trail, spot, stage.position, signal, change, leave, switchView)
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
        stopsFor(trail.id) ? switchView : undefined,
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
async function share() {
  const link = new URL(urlFor(current))
  if (stage.position > 0)
    link.searchParams.set('at', stage.position.toFixed(stage.firstPerson ? 6 : 4))
  if (stage.firstPerson) link.searchParams.set('view', 'walk')
  if (stage.isFlat) link.searchParams.set('flat', '1')
  const url = link.href
  try {
    if (navigator.share && matchMedia('(pointer:coarse)').matches) {
      await navigator.share({ title: document.title, url })
      return
    }
    await navigator.clipboard.writeText(url)
    toast('路线链接已复制')
  } catch (e) {
    if (!(e instanceof Error && e.name === 'AbortError')) manualShare(url)
  }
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
  if (['list', 'china', 'jzh', 'world', 'search', 'info', 'saved'].includes(name)) stage.play(false)
  switch (name) {
    case 'panoramas':
      return void showReal(null, true)
    case 'real':
      return void showReal()
    case 'list':
      if (local(current)) return openIndex()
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
    case 'fold': {
      const folded = el('#profile').classList.toggle('fold')
      act('fold').setAttribute('aria-expanded', String(!folded))
      break
    }
  }
}
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button')
  if (!b) return
  if (b.dataset.id) {
    const trail = trails.find((t) => t.id === b.dataset.id)
    if (trail)
      void navigate(
        trail,
        false,
        false,
        b.dataset.local === 'true',
        b.dataset.province ?? '',
        b.dataset.city ?? '',
      )
  } else if (b.dataset.act) action(b.dataset.act)
})
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    dialog.open ||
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
void start()

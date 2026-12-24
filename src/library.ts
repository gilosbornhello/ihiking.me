import { outlinksFor, stopLabel, stopsFor } from './panoramas'
import './regions.css'
import { Camera, createElement } from 'lucide'
import {
  ask,
  cityOf,
  coverageOf,
  directory,
  enterMatch,
  entryNames,
  domestic as china,
  hasMedia,
  isKind,
  listingCity,
  placeOf,
  provinceOf,
  provinces,
  rangeOf,
  regional,
  returnOf,
  walkOf,
  type Listing,
  type Scope,
} from './directory'
import { closureChecked, closureLine, closureTag } from './closures'
import { destinations, type Destination } from './destinations'
import { el, icon, km, meters, pad, tool } from './icons'
import type { Trail } from './model'
import { copyText, systemShare } from './report'
import type { Detail } from './routes'
import { origins, type Origin } from './sources'
import { headline, replies, replyText, shareText } from './stations'

const dialog = el<HTMLDialogElement>('dialog')
const close = tool('close', '关闭', 'X')
const camera = createElement(Camera, { width: 14, height: 14, 'aria-hidden': 'true' }).outerHTML
function where(t: Trail) {
  if (!china(t)) return t.country + ' · ' + t.region
  return t.region + ' · ' + placeOf(t)
}

// What the route list showed, so that returning to it changes nothing.
export type ListState = {
  scope: Scope
  q: string
  province: string
  city: string
  filter: string
  sort: string
  scenic: boolean
  scroll: number
  matches?: string[]
}
let snapshot: (() => ListState) | undefined
export const listState = () => (dialog.className === 'library' ? snapshot?.() : undefined)

// Opens the window of a destination. See openWalks in main.ts.
export const walksButton = (d: Destination) =>
  `<button class="spots" data-spot="${d.choices[0].id}" title="查看和对照这几条走法">${icon('MapPin', 13)}${d.words[0]} · ${d.choices.length} 条走法${icon('ChevronRight', 13)}</button>`
// Only where the user asked for the place: by its city, its name, or one of its walks.
function hint(items: Listing[], query: string, city: string) {
  const has = ({ id }: { id: string }) => items.some((row) => row.trail?.id === id)
  const place = destinations.find(
    ({ paired, choices, words }) =>
      !paired &&
      ((query && items.length <= choices.length && choices.some(has)) ||
        ((city || (query && words.some((w) => w.includes(query)))) && choices.every(has))),
  )
  return place ? walksButton(place) : ''
}

export function open(variant: string, title: string, body: string) {
  dialog.className = variant
  dialog.innerHTML = `<div class="heading"><h2 id="modal-title">${title}</h2>${close}</div>${body}`
  dialog.setAttribute('aria-labelledby', 'modal-title')
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  dialog.querySelector<HTMLButtonElement>('[data-act=close]')!.onclick = () => dialog.close()
}
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const b = dialog.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    dialog.close()
})

function counts(items: Listing[], key: (row: Listing) => string) {
  const map = new Map<string, number>()
  for (const row of items) {
    const name = key(row)
    map.set(name, (map.get(name) ?? 0) + 1)
  }
  return map
}

function options(label: string, totals: Map<string, number>, selected: string) {
  return (
    `<option value="">${label}</option>` +
    [...totals]
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'zh-CN'))
      .map(
        ([name, n]) =>
          `<option value="${name}" ${name === selected ? 'selected' : ''}>${name} · ${n}</option>`,
      )
      .join('')
  )
}

function entry(
  { trail: t, classic: c }: Listing,
  index: number,
  current: Trail,
  saved: Set<string>,
  local: boolean,
  classic: boolean,
  province: string,
  city: string,
) {
  const number = `<span class="idx">${pad(index + 1)}</span>`
  if (!t)
    return c
      ? `<div class="pending" data-classic>
    ${number}<div class="no-cover">${icon('MountainSnow', 22)}</div>
    <span class="entry-title">${c.name}<small>${c.place} · ${c.feature}</small></span>
    <span class="waiting">待补 3D</span></div>`
      : ''
  const coverage = coverageOf(t)
  const viewed = current.id === t.id
  const walk = walkOf(t.id)
  const [label, other] = entryNames({ trail: t, classic: c }, classic)
  const badge = hasMedia(t)
    ? `<span class="media-tag">${camera}${stopLabel(t.id) || (t.panorama ? '360° 全景' : '实景')}</span>`
    : ''
  const linked = !hasMedia(t) && outlinksFor(t.id).length > 0
  return `<button class="entry" data-id="${t.id}" ${c ? 'data-classic' : ''}
      data-local="${local}" data-province="${province}" data-city="${city}" data-coverage="${coverage}"
      data-region="${t.region}" data-place="${cityOf(t)}"
      ${badge ? 'data-media' : ''} aria-current="${viewed}">
    ${number}
    <img src="/covers/${t.id}.jpg" loading="lazy" alt="" width="78" height="56">
    <span class="entry-title">${label} ${saved.has(t.id) ? icon('Bookmark', 14, true) : ''}
      ${badge}${closureTag(t.id) && `<span class="closure-tag">${closureTag(t.id)}</span>`}
      <small class="ends">${rangeOf(walk)}</small>
      <small>本段 ${km(t.length)} km · 估算爬升${t.peak - t.low < 50 ? '未知' : ' ' + meters(t.ascent) + ' m'} · <span class="coverage">${coverage}</span></small>
      <small>${where(t)} · ${walk.back}${linked ? ' · 没有站内实景' : ''}</small>
      ${other ? `<small class="also">${other}</small>` : ''}</span>
    ${viewed ? icon('Check', 18) : icon('ChevronRight', 17)}
  </button>`
}

export function library(
  trails: Trail[],
  current: Trail,
  saved: Set<string>,
  scope: Scope,
  matches?: Trail[],
  classicsOnly = false,
  province = '',
  city = '',
  back?: ListState,
) {
  const choices: Scope[] = ['全部', '中国', '江浙沪', '海外', '收藏']
  if (matches) choices.push('地图选区')
  const scoped = directory(trails, saved, matches)
  const pending = scoped('全部').some((row) => !row.trail)
  const classicCount = scoped('江浙沪').filter((row) => row.classic).length
  const autofocus = scope === '全部' && !back ? 'autofocus' : ''
  open(
    'library',
    '徒步路线',
    `
    <div class="search-line">
      <label class="input">${icon('Search')}<input ${autofocus} type="search" autocomplete="off" placeholder="搜索路线或地点" id="q" aria-label="搜索路线、国家或城市"></label>
      <button id="scenic" aria-pressed="false">${camera}可看实景</button>
    </div>
    <div class="areas" role="group" aria-label="路线合集">${choices.map((x) => `<button data-scope="${x}">${x} <span>${scoped(x).length}</span></button>`).join('')}</div>
    <div class="regions" role="group" aria-label="按省市筛选">
      <div class="province-tabs">${['', ...provinces].map((name) => `<button data-province="${name}">${name || '全部'}<span></span></button>`).join('')}</div>
      <select id="province" aria-label="省级地区"></select>
      <select id="city" aria-label="城市"></select>
    </div>
    <div class="summary">
      <select id="availability" aria-label="路线范围">
        <option value="all">全部路线</option><option value="classic">经典 ${classicCount} 条</option>
        <option value="ready">徒步路线</option><option value="related">相关与接驳段</option>
        ${pending ? '<option value="pending">待补 3D</option>' : ''}
      </select>
      <span role="status"></span><select id="sort" aria-label="排序">
      <option value="default">精选顺序</option><option value="short">里程从短到长</option><option value="high">海拔从高到低</option></select>
    </div>
    <div class="conditions" hidden><span></span><button id="reset">清除条件</button></div>
    <div class="results"></div>
    <small class="note">里程仅计图示部分。相关段与接驳段不代表全程。</small>`,
  )
  const q = el<HTMLInputElement>('#q')
  const sort = el<HTMLSelectElement>('#sort')
  const filter = el<HTMLSelectElement>('#availability')
  const scenic = el<HTMLButtonElement>('#scenic')
  const provinceSelect = el<HTMLSelectElement>('#province')
  const citySelect = el<HTMLSelectElement>('#city')
  const results = el('.results')
  const tabs = dialog.querySelectorAll<HTMLButtonElement>('[data-scope]')
  const regions = dialog.querySelectorAll<HTMLButtonElement>('.province-tabs button')
  if (classicsOnly) filter.value = 'classic'
  if (back) {
    q.value = back.q
    filter.value = back.filter
    sort.value = back.sort
    scenic.ariaPressed = String(back.scenic)
  }
  const chosen = (select: HTMLSelectElement) => select.selectedOptions[0]?.text ?? ''
  // A closed dialog has no layout, so its scroll position has to be noted earlier.
  let scroll = 0
  results.onscroll = () => {
    if (dialog.open) scroll = results.scrollTop
  }
  snapshot = () => ({
    scope,
    q: q.value,
    province,
    city,
    filter: filter.value,
    sort: sort.value,
    scenic: scenic.ariaPressed === 'true',
    scroll: dialog.open ? results.scrollTop : scroll,
    matches: matches?.map((t) => t.id),
  })
  let items: Listing[] = []
  // Every route the words match, and those the current list leaves out.
  let all: Listing[] = []
  let outside: Listing[] = []
  let asked: ReturnType<typeof ask>

  function refresh() {
    const regional = scope === '江浙沪'
    const geographic =
      scope === '中国' || regional || (scope === '地图选区' && matches?.every(china))
    el('.regions').hidden = !geographic
    el('.province-tabs').hidden = !regional
    provinceSelect.hidden = regional
    filter.hidden = !geographic && scope !== '全部'
    sort.disabled = filter.value === 'pending'
    const source = scoped(scope)
    // Validate URL filters against the full scope, so a search yielding zero
    // results never silently resets the selected province or city.
    if (!geographic || !source.some((row) => provinceOf(row) === province)) province = ''
    const inProvince = (row: Listing) => !province || provinceOf(row) === province
    if (!geographic || !source.some((row) => inProvince(row) && listingCity(row) === city))
      city = ''
    const every = scoped('全部')
    asked = ask(every, q.value)
    const rows = source.filter((row) => {
      const t = row.trail
      if (scenic.ariaPressed === 'true' && !hasMedia(t)) return false
      if (filter.value === 'classic' && !row.classic) return false
      if (filter.value === 'pending' && t) return false
      if (filter.value === 'ready' && !isKind(t, 'ready')) return false
      if (filter.value === 'related' && !isKind(t, 'related')) return false
      return asked.matches(row)
    })
    const inRegion = rows.filter(inProvince)
    if (geographic) {
      const total = counts(rows, provinceOf)
      const cities = counts(inRegion, listingCity)
      if (province && !total.has(province)) total.set(province, 0)
      if (city && !cities.has(city)) cities.set(city, 0)
      if (regional) {
        for (const button of regions) {
          const name = button.dataset.province!
          button.setAttribute('aria-pressed', String(province === name))
          button.querySelector('span')!.textContent = String(
            name ? (total.get(name) ?? 0) : rows.length,
          )
        }
      } else provinceSelect.innerHTML = options('全部省区', total, province)
      citySelect.innerHTML = options('全部城市', cities, city)
    }
    items = inRegion.filter((row) => !city || listingCity(row) === city)
    const ids = new Set(items.map((row) => row.trail ?? row.classic))
    all = q.value.trim() ? every.filter(asked.matches) : []
    outside = all.filter((row) => !ids.has(row.trail ?? row.classic))
    // Nothing to add when the words name one route and it is already listed.
    const named = asked.sole(all)
    if (named && ids.has(named)) outside = []
    outside.sort((a, b) => asked.rank(b) - asked.rank(a))
    if (sort.value === 'default' && q.value.trim())
      items.sort((a, b) => asked.rank(b) - asked.rank(a))
    if (sort.value === 'short')
      items.sort((a, b) => (a.trail?.length ?? Infinity) - (b.trail?.length ?? Infinity))
    if (sort.value === 'high')
      items.sort((a, b) => (b.trail?.peak ?? -Infinity) - (a.trail?.peak ?? -Infinity))
    el('.summary span').textContent = (scope === '收藏' ? '本机收藏 · ' : '') + items.length + ' 条'
    const classic = filter.value === 'classic'
    const names = outside.slice(0, 3).map((row) => row.trail?.name ?? row.classic?.name)
    results.innerHTML =
      (outside.length
        ? `<p class="outside"><span>当前清单外还有 ${outside.length} 条匹配：${names.join('、')}${outside.length > 3 ? ' 等' : ''}</span><button id="widen">查看全部 ${all.length} 条</button></p>`
        : '') +
      hint(items, q.value.trim(), city) +
      (items
        .map((row, index) =>
          entry(row, index, current, saved, regional || classic, classic, province, city),
        )
        .join('') ||
        `<div class="empty">${icon(scope === '收藏' ? 'Bookmark' : 'Search', 32)}
      ${scope === '收藏' && !saved.size ? '还没有收藏的路线。点击路线旁的书签即可收藏。' : `${outside.length ? '当前清单' : ''}没有匹配的路线，试试其他地名或筛选条件。`}
      <button id="clear">浏览全部路线</button></div>`)
    const widen = results.querySelector<HTMLButtonElement>('#widen')
    if (widen)
      widen.onclick = () => {
        selectScope('全部')
        q.focus()
      }
    const clear = results.querySelector<HTMLButtonElement>('#clear')
    if (clear)
      clear.onclick = () => {
        q.value = ''
        selectScope('全部')
        q.focus()
      }
    const conditions = [
      q.value.trim() && `搜索“${q.value.trim()}”`,
      province,
      city,
      filter.value !== 'all' && chosen(filter),
      scenic.ariaPressed === 'true' && '可看实景',
      sort.value !== 'default' && chosen(sort),
    ].filter(Boolean)
    el('.conditions').hidden = !conditions.length
    el('.conditions span').textContent = conditions.join(' · ')
    results.scrollTop = scroll = 0
  }

  function selectScope(area: Scope, initial = false) {
    scope = area
    if (!initial) {
      province = city = ''
      filter.value = 'all'
      scenic.ariaPressed = 'false'
    }
    for (const tab of tabs) {
      const active = tab.dataset.scope === area
      tab.setAttribute('aria-pressed', String(active))
      if (active) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    refresh()
  }
  function selectProvince(value: string) {
    province = value
    city = ''
    refresh()
  }
  for (const tab of tabs) tab.onclick = () => selectScope(tab.dataset.scope as Scope)
  for (const button of regions) button.onclick = () => selectProvince(button.dataset.province!)
  provinceSelect.onchange = () => selectProvince(provinceSelect.value)
  citySelect.onchange = () => {
    city = citySelect.value
    if (city && !province) {
      const row = scoped(scope).find((x) => listingCity(x) === city)
      if (row) province = provinceOf(row)
    }
    refresh()
  }
  scenic.onclick = () => {
    scenic.ariaPressed = String(scenic.ariaPressed !== 'true')
    refresh()
  }
  el('#reset').onclick = () => {
    q.value = ''
    sort.value = 'default'
    selectScope(scope)
  }
  q.oninput = sort.onchange = filter.onchange = refresh
  q.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return
    // Closing returns focus to the opener, which this same key would press again.
    e.preventDefault()
    const match = enterMatch(all, items, q.value, asked.sole(all))
    if (match)
      results.querySelector<HTMLButtonElement>(`[data-id="${match.id}"]`)?.click()
    else if (all.length) el('.summary span').textContent = all.length + ' 条候选，请点选'
  }
  selectScope(scope, true)
  if (back) results.scrollTop = scroll = back.scroll
}
export function locations(trails: Trail[]) {
  const places = el('#places')
  const domestic = trails.filter(china).length
  places.innerHTML = `
    <div class="eyebrow">${icon('Globe2', 18)} iHiking.me</div>
    <h1>全球徒步地图</h1>
    <p>从中国 ${domestic} 条 3D 路线出发，探索六大洲的山海与古道。</p>
    <div class="collections" aria-label="可浏览的 3D 路线">
      <button data-act="china">${icon('MountainSnow', 21)}中国索引<b>${domestic}</b>${icon('ChevronRight', 17)}</button>
      <button data-act="jzh">${icon('Footprints', 21)}江浙沪<b>${trails.filter(regional).length}</b>${icon('ChevronRight', 17)}</button>
      <button data-act="world">${icon('Globe2', 21)}海外精选<b>${trails.length - domestic}</b>${icon('ChevronRight', 17)}</button>
    </div>`
}

const field = (name: string, key: string, value: string) =>
  `<span>${name} <b data-field="${key}">${value}</b></span>`
function originRow(o: Origin) {
  const license = o.licenseUrl
    ? `<a href="${o.licenseUrl}" target="_blank" rel="noopener">${o.license}</a>`
    : o.license
  return `<li class="origin" data-group="${o.group}">
    <a href="${o.link}" target="_blank" rel="noopener">${o.title}</a>
    <small>${field('作者', 'author', o.author)}${field('年份', 'year', o.year)}${field('许可', 'license', license)}</small></li>`
}
// What the check at build time found for this route (see scripts/audit.ts).
// The doubts have a box of their own at the top. Until they are read, or when they cannot
// be, it still says that there are some.
async function health({ id, doubtful }: Detail, box: Element, top: Element) {
  if (doubtful) top.innerHTML = '<h3>待核</h3><p>正在读取原因…</p>'
  try {
    const r = await fetch(`/audit/${id}.json`)
    if (!r.ok) throw Error(id)
    const { checks, doubts }: { checks: [string, string][]; doubts: string[] } = await r.json()
    const rows = (list: string[]) => `<ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>`
    top.innerHTML = doubts.length ? `<h3>待核 · ${doubts.length} 项</h3>${rows(doubts)}` : ''
    box.innerHTML = `<h3>数据体检</h3>${rows(checks.map(([name, text]) => `<b>${name}</b> ${text}`))}<p>只核对文件之间是否相符，未经实地核验。</p>`
  } catch {
    if (doubtful) top.innerHTML = '<h3>待核</h3><p>原因没有读到，请联网后重新打开。</p>'
    box.textContent = '体检结果没有读到，请关闭后重试。'
  }
}
export async function sources(t: Trail) {
  const walk = walkOf(t.id)
  open(
    'information',
    '范围与来源',
    `<div class="reading">
      <h3>${t.name} · ${coverageOf(t)}</h3>
      <div class="doubts" role="status"></div>
      <p>起点 ${walk.from}<br>终点 ${walk.to}<br>本段里程 ${km(t.length)} km<br>返程 ${returnOf(walk)}</p>
      <p class="warning">仅供预览，不能用于导航。</p>
      <div class="origins" role="status">正在读取来源…</div>
      <div class="health"></div>
      <p><a href="/credits.txt" target="_blank" rel="noopener">完整署名与许可</a></p>
    </div>`,
  )
  void health(t as Detail, dialog.querySelector('.health')!, dialog.querySelector('.doubts')!)
  const box = dialog.querySelector('.origins')!
  try {
    const get = async (path: string) => {
      const r = await fetch(path + t.id + '.json')
      if (!r.ok) throw Error(path)
      return r.json()
    }
    const list = origins(
      t,
      ...(await Promise.all([
        get('/terrain/'),
        get('/horizon/'),
        get('/sentinel/'),
        t.photoCount ? get('/views/') : [],
      ])),
    )
    box.innerHTML = (['轨迹', '高程', '影像', '照片', '全景'] as const)
      .map((group) => {
        const rows = list.filter((o) => o.group === group)
        return `<h3>${group}${rows.length > 1 ? ' · ' + rows.length + ' 项' : ''}</h3>${rows.length ? `<ul>${rows.map(originRow).join('')}</ul>` : '<p>本线未收录。</p>'}`
      })
      .join('')
  } catch {
    box.textContent = '来源读取失败，请关闭后重试。'
  }
}

// The notices that say a route is shut.
export function closure(t: Detail) {
  open(
    'information',
    '封闭信息',
    `<div class="reading">
      <h3>${t.name}</h3>
      <p class="warning">${closureLine(t.id)}</p>
      <ul class="outlinks">${(t.closures ?? [])
        .map(
          (c) =>
            `<li><p><b>${c.what}</b>　${c.note}</p><a href="${c.url}" target="_blank" rel="noopener">${c.source} ${icon('ArrowUpRight', 15)}</a><small>${c.since ? `起始日期 ${c.since} · ` : ''}核对日期 ${c.checked}${/没有/.test(closureChecked(c)) ? ' · ' + closureChecked(c) : ''}</small></li>`,
        )
        .join('')}</ul>
      <p>这里只写查到的公告，可能已有变化。出发前请看当地最新公告。</p>
      <p class="warning">仅供预览，不能用于导航。</p>
    </div>`,
  )
}

// Works this site may not display. Each opens on its own site in a new window.
export function outside(t: Trail) {
  open(
    'information',
    '原网站上的画面',
    `<div class="reading">
      <h3>${t.name}${hasMedia(t) ? '' : ' · 没有站内实景'}</h3>
      <p>下列周边画面的许可不明，本站不展示。点击后在新窗口打开原作品页，会离开本站。</p>
      <ul class="outlinks">${outlinksFor(t.id)
        .map(
          (o) =>
            `<li><a href="${o.source}" target="_blank" rel="noopener">${o.title} ${icon('ArrowUpRight', 15)}</a><small>© ${o.author} · ${o.site} · 许可不明${o.note}</small></li>`,
        )
        .join('')}</ul>
      <p class="warning">仅供预览，不能用于导航。</p>
    </div>`,
  )
}

export function information(t: Trail) {
  const works = outlinksFor(t.id)
  const views = t.photoCount
    ? `本线${t.photoCount ? '有 ' + t.photoCount + ' 个实拍站点' : '可看全景'}。<a href="/views/${t.id}.json" target="_blank" rel="noopener">查看站点数据</a>`
    : works.length
      ? '本线没有站内实景，周边画面只能在原网站看。'
      : '本线暂未收录沿途实拍。'
  open(
    'information',
    '关于这张地图',
    `
    <div class="reading">
      <h3>${t.name} · ${coverageOf(t)}</h3>
      <p>${t.description}</p>
      <p><button data-act="sources" class="panorama-link">查看本线范围与来源 ${icon('ChevronRight', 16)}</button></p>
      <p class="warning">仅供预览，不能用于导航或判断通行条件。请遵守当地最新公告，勿擅入管控区域。</p>
      <p class="build">版本 ${__VERSION__} · 构建于 ${__BUILD_DATE__}</p>
      <p>画面不对时，点一下复制现场，再发给我们。只含版本、当前画面的链接、浏览器、屏幕尺寸、3D 开关和时间，不会自动发送。</p>
      <p><button data-act="report" class="panorama-link">报告问题</button></p>
      <h3>沿途实景</h3>
      ${stopsFor(t.id) ? `<p><a class="panorama-link" href="/?trail=${t.id}&amp;view=360">${camera} ${stopLabel(t.id)} ${icon('ChevronRight', 16)}</a></p>` : ''}
      ${works.length ? `<p><button data-act="outside" class="panorama-link">原网站上的画面 · ${works.length} 个 ${icon('ChevronRight', 16)}</button></p>` : ''}
      <p>${views}<br>在路线清单中点「可看实景」，可筛选有照片或全景的路线。</p>
      <p><a class="panorama-link" href="/?trail=plan-aiguille&amp;view=real">${camera} 体验霞慕尼蓝湖沿途全景 ${icon('ChevronRight', 16)}</a></p>
      <p>站内照片可查看全图或自动播放。打开 360° 全景后，拖动环顾，点击站名或左右箭头切换。关闭后回到打开前的里程和视角，点「在地图上看这里」才会移到该站。沿线站点按里程排列。若 Google 地图无法加载，可看站内照片。许可不明的画面只给原网站链接，打开后会离开本站，部分作品可能有广告或收费。</p>
      <h3>探索与漫游</h3>
      <p>从「中国索引」按省市找路线，也可直接搜索地名。收藏只保存在当前浏览器。</p>
      <p>拖动旋转地形，双指或滚轮缩放，双指拖动或按住 Shift 拖动可平移。点击指南针朝北，双击画面复位。点按海拔图可跳到相应里程。</p>
      <p>按空格播放或暂停，左右方向键切换路线，Home 复位，Esc 退出漫游。</p>
      <p>「第一视角」在数字地形上模拟行走，视点约离地 1.64 米。拖动环顾，双击回正。近处的路面、树木和草丛由程序生成。</p>
      <h3>数据与选线</h3>
      <p>本线取自 <a href="${t.source}" target="_blank" rel="noopener">OpenStreetMap ${icon('ArrowUpRight', 14)}</a>，采集于 ${t.retrievedAt}（UTC）。清单按地域和地貌精选，序号与客流量无关。路线未经实地核验。</p>
      <p>「全线」覆盖所选主线，「选段」只展示其中一段。「相关段」展示同一山域的关联路线，「接驳段」只展示入口附近的道路。里程按图示范围估算，未另计返程。</p>
      <p>地形起伏经过适度放大。比例尺表示画面中心附近的水平距离。海拔和爬升为估算值，在林冠、建筑、陡崖和水边误差较大。海拔起伏不足 50 米时省略爬升。</p>
      <p>站内照片与全景来自 Wikimedia Commons 和 Panoramax。打开外部全景时才载入 Google 地图，受网络和原作者设置影响。720云和 360Cities 的作品只给链接，本站不载入。周边画面不参与步道里程定位。每张图可查看作者、来源和许可。站点里程和拍摄点距路线的距离为估算值。实拍与卫星影像均有拍摄时差。</p>
      <p>线路 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a> · <a href="/tracks/${t.id}.json" download>来源数据</a></p>
      <p>地形 <a href="/terrain/credits.txt" target="_blank" rel="noopener">Mapzen Terrain Tiles · Copernicus DEM</a><br>
      ${t.imagery ? `<a href="/sentinel/${t.id}.json" target="_blank" rel="noopener">Contains modified Copernicus Sentinel data 2024–2026</a><br>` : ''}
      地球影像 NASA Earth Observatory · <a href="/credits.txt" target="_blank" rel="noopener">完整署名与许可</a></p>
    </div>`,
  )
}
// A window of its own on top, so that closing it uncovers the one it came from.
export function manualReport(text: string) {
  const box = document.createElement('dialog')
  box.className = 'information report-copy'
  box.setAttribute('aria-label', '复制现场')
  box.innerHTML = `<div class="heading"><h2>复制现场</h2>${close}</div>
    <div class="reading"><p>浏览器没有允许自动复制。请复制下面的文字，再发给我们。</p>
      <textarea aria-label="现场信息" readonly></textarea>
      <p><button class="copy">复制文字</button></p></div>`
  const field = box.querySelector('textarea')!
  const copy = box.querySelector<HTMLButtonElement>('.copy')!
  const select = () => {
    field.focus()
    field.setSelectionRange(0, text.length)
  }
  field.value = text
  copy.onclick = () => {
    select()
    copy.textContent = document.execCommand('copy') ? '已复制' : '请长按上面的文字复制'
  }
  box.querySelector<HTMLButtonElement>('.tool')!.onclick = () => box.close()
  box.onclose = () => box.remove()
  el('#app').append(box)
  box.showModal()
  select()
}
// The words to send, with four answers to choose from. Nothing leaves this window
// until the user shares or copies it.
export async function sharePanel(
  t: Trail,
  url: string,
  sheet?: Pick<Navigator, 'share'>,
  refused = false,
) {
  // Until the panel is painted, the browser still hands taps to the embedded panorama
  // underneath. So the panorama stops taking them first, and the panel opens after that.
  const player = document.querySelector<HTMLElement>('.host-player')
  if (player) {
    player.style.pointerEvents = 'none'
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    if (!player.isConnected) return
  }
  document.querySelector<HTMLDialogElement>('.share-panel')?.close()
  const box = document.createElement('dialog')
  box.className = 'information share-panel'
  box.setAttribute('aria-label', '回话与分享')
  box.innerHTML = `<div class="heading"><h2>去不去？</h2>${close}</div>
    <div class="reading">
      <div class="replies" role="group" aria-label="选一句回话">${replies.map((r) => `<button aria-pressed="false">${r}</button>`).join('')}</div>
      <textarea id="share-text" aria-label="要发送的文字" readonly></textarea>
      <div class="send">${sheet ? '<button class="system">分享</button>' : ''}<button id="copy-text"></button></div>
      ${sheet ? '' : `<p>${refused ? '没有自动复制成功。' : ''}微信里点右上角 ··· 发给朋友，或复制文字后粘贴。</p>`}
      <input id="share-url" aria-label="分享链接" readonly>
      <button id="copy-url"></button>
    </div>`
  const get = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!
  const field = get<HTMLTextAreaElement>('#share-text')
  const link = get<HTMLInputElement>('#share-url')
  const copyWords = get<HTMLButtonElement>('#copy-text')
  const copyLink = get<HTMLButtonElement>('#copy-url')
  const choices = [...box.querySelectorAll<HTMLButtonElement>('.replies button')]
  let text = ''
  const select = (from: HTMLTextAreaElement | HTMLInputElement) => {
    from.focus()
    from.setSelectionRange(0, from.value.length)
  }
  function write(words: string) {
    text = words
    field.value = text + '\n' + url
    copyWords.textContent = '复制文字和链接'
    copyLink.textContent = '只复制链接'
  }
  async function copy(
    from: HTMLTextAreaElement | HTMLInputElement,
    button: HTMLButtonElement,
    name: string,
  ) {
    let done = await copyText(from.value, navigator.clipboard)
    if (!done) {
      select(from)
      // Works without the clipboard permission, which plain http pages never get.
      done = document.execCommand('copy')
    }
    button.textContent = done ? '已复制' : `请长按上面的${name}复制`
  }
  for (const button of choices)
    button.onclick = () => {
      const chosen = button.getAttribute('aria-pressed') !== 'true'
      for (const b of choices) b.setAttribute('aria-pressed', String(chosen && b === button))
      write(chosen ? replyText(t, button.textContent!) : shareText(t))
    }
  copyWords.onclick = () => void copy(field, copyWords, '文字')
  copyLink.onclick = () => void copy(link, copyLink, '链接')
  if (sheet)
    get('.system').onclick = async () => {
      const result = await systemShare({ title: headline(t), text, url }, sheet)
      if (result === 'failed') await copy(field, copyWords, '文字')
    }
  link.value = url
  write(shareText(t))
  get('.tool').onclick = () => box.close()
  box.onclose = () => {
    box.remove()
    if (player && !document.querySelector('.share-panel')) player.style.pointerEvents = ''
  }
  el('#app').append(box)
  box.showModal()
  if (refused) select(field)
  else choices[0].focus()
}

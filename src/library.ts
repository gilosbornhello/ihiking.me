import { stopLabel, stopsFor } from './panoramas'
import './regions.css'
import { Camera, createElement } from 'lucide'
import {
  cityOf,
  coverageOf,
  directory,
  domestic as china,
  hasMedia,
  listingCity,
  placeOf,
  provinceOf,
  provinces,
  regional,
  searchListing,
  type Listing,
  type Scope,
} from './directory'
import { el, icon, km, pad, tool } from './icons'
import type { Trail } from './model'

const dialog = el<HTMLDialogElement>('dialog')
const close = tool('close', '关闭', 'X')
const camera = createElement(Camera, { width: 14, height: 14, 'aria-hidden': 'true' }).outerHTML
function where(t: Trail) {
  if (!china(t)) return t.country + ' · ' + t.region
  return t.region + ' · ' + placeOf(t)
}

function open(variant: string, title: string, body: string) {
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
  const specific = coverage !== t.coverage
  const alternate = c && c.name !== t.name && (!t.name.includes(c.name) || specific)
  const viewed = current.id === t.id
  const label = classic && c ? c.name : t.name
  const other = alternate && c ? (classic ? '展示 ' + t.name : '清单 · ' + c.name) : ''
  const badge = hasMedia(t)
    ? `<span class="media-tag">${camera}${stopLabel(t.id) || (t.panorama ? '360° 全景' : '实景')}</span>`
    : ''
  return `<button class="entry" data-id="${t.id}" ${c ? 'data-classic' : ''}
      data-local="${local}" data-province="${province}" data-city="${city}" data-coverage="${coverage}"
      data-region="${t.region}" data-place="${cityOf(t)}"
      ${badge ? 'data-media' : ''} aria-current="${viewed}">
    ${number}
    <img src="/covers/${t.id}.jpg" loading="lazy" alt="" width="78" height="56">
    <span class="entry-title">${label} ${saved.has(t.id) ? icon('Bookmark', 14, true) : ''}
      ${badge}
      <small>${where(t)} · ${km(t.length)} km · <span class="coverage">${specific ? '' : '3D '}${coverage}</span></small>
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
) {
  const choices: Scope[] = ['全部', '中国', '江浙沪', '海外', '收藏']
  if (matches) choices.push('地图选区')
  const scoped = directory(trails, saved, matches)
  const pending = scoped('全部').some((row) => !row.trail)
  const classicCount = scoped('江浙沪').filter((row) => row.classic).length
  const autofocus = scope === '全部' ? 'autofocus' : ''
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
    const terms = q.value.toLowerCase().trim().split(/\s+/)
    const rows = source.filter((row) => {
      const t = row.trail
      if (scenic.ariaPressed === 'true' && !hasMedia(t)) return false
      if (filter.value === 'classic' && !row.classic) return false
      if (filter.value === 'pending' && t) return false
      if (filter.value === 'ready' && (!t || coverageOf(t) !== t.coverage)) return false
      if (filter.value === 'related' && (!t || coverageOf(t) === t.coverage)) return false
      return searchListing(row, terms)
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
    const items = inRegion.filter((row) => !city || listingCity(row) === city)
    if (sort.value === 'short')
      items.sort((a, b) => (a.trail?.length ?? Infinity) - (b.trail?.length ?? Infinity))
    if (sort.value === 'high')
      items.sort((a, b) => (b.trail?.peak ?? -Infinity) - (a.trail?.peak ?? -Infinity))
    el('.summary span').textContent = (scope === '收藏' ? '本机收藏 · ' : '') + items.length + ' 条'
    const classic = filter.value === 'classic'
    results.innerHTML =
      items
        .map((row, index) =>
          entry(row, index, current, saved, regional || classic, classic, province, city),
        )
        .join('') ||
      `<div class="empty">${icon(scope === '收藏' ? 'Bookmark' : 'Search', 32)}
      ${scope === '收藏' && !saved.size ? '还没有收藏的路线。点击路线旁的书签即可收藏。' : '没有匹配的路线，试试其他地名或筛选条件。'}
      <button id="clear">浏览全部路线</button></div>`
    const clear = results.querySelector<HTMLButtonElement>('#clear')
    if (clear)
      clear.onclick = () => {
        q.value = ''
        selectScope('全部')
        q.focus()
      }
    results.scrollTop = 0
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
  q.oninput = sort.onchange = filter.onchange = refresh
  q.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing)
      results.querySelector<HTMLButtonElement>('[data-id]')?.click()
  }
  selectScope(scope, true)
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

export function information(t: Trail) {
  const views = t.photoCount
    ? `本线${t.photoCount ? '有 ' + t.photoCount + ' 个实拍站点' : '可看全景'}。<a href="/views/${t.id}.json" target="_blank" rel="noopener">查看站点数据</a>`
    : t.id === 'badu-wulong'
      ? '目前可看八都岕谷地和古银杏公园，古道上山段尚无实拍。'
      : '本线暂未收录沿途实拍。'
  open(
    'information',
    '关于这张地图',
    `
    <div class="reading">
      <h3>${t.name} · ${coverageOf(t)}</h3>
      <p>${t.description}</p>
      <p class="warning">仅供观赏，不能用于导航或判断通行条件。请遵守当地最新公告，勿擅入管控区域。</p>
      <h3>沿途实景</h3>
      ${stopsFor(t.id) ? `<p><a class="panorama-link" href="?trail=${t.id}&amp;view=360">${camera} ${stopLabel(t.id)} ${icon('ChevronRight', 16)}</a></p>` : ''}
      <p>${views}<br>在路线清单中点「可看实景」，可筛选有照片或全景的路线。</p>
      <p><a class="panorama-link" href="?trail=plan-aiguille&amp;view=real">${camera} 体验霞慕尼蓝湖沿途全景 ${icon('ChevronRight', 16)}</a></p>
      <p>站内照片可查看全图或自动播放。打开 360° 全景后，拖动环顾，点击站名或左右箭头切换。沿线站点按里程排列。若 Google 地图无法加载，可切换到 720云查看周边，部分作品限时试看。</p>
      <h3>探索与漫游</h3>
      <p>从「中国索引」按省市找路线，也可直接搜索地名。收藏只保存在当前浏览器。</p>
      <p>拖动旋转地形，双指或滚轮缩放，双指拖动或按住 Shift 拖动可平移。点击指南针朝北，双击画面复位。点按海拔图可跳到相应里程。</p>
      <p>按空格播放或暂停，左右方向键切换路线，Home 复位，Esc 退出漫游。</p>
      <p>「第一视角」在数字地形上模拟行走，视点约离地 1.64 米。拖动环顾，双击回正。近处的路面、树木和草丛由程序生成。</p>
      <h3>数据与选线</h3>
      <p>本线取自 <a href="${t.source}" target="_blank" rel="noopener">OpenStreetMap ${icon('ArrowUpRight', 14)}</a>，采集于 ${t.retrievedAt}（UTC）。清单按地域和地貌精选，序号与客流量无关。路线未经实地核验。</p>
      <p>「全线」覆盖所选主线，「选段」只展示其中一段。「相关段」展示同一山域的关联路线，「接驳段」只展示入口附近的道路。里程按图示范围估算，未另计返程。</p>
      <p>地形起伏经过适度放大。比例尺表示画面中心附近的水平距离。海拔和爬升为估算值，在林冠、建筑、陡崖和水边误差较大。海拔起伏不足 50 米时省略爬升。</p>
      <p>站内照片与全景来自 Wikimedia Commons 和 Panoramax。打开外部全景时才载入 Google 地图或 720云，受网络和原作者设置影响。周边画面不参与步道里程定位。每张图可查看作者、来源和许可。站点里程和拍摄点距路线的距离为估算值。实拍与卫星影像均有拍摄时差。</p>
      <p>线路 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a> · <a href="/tracks/${t.id}.json" download>来源数据</a></p>
      <p>地形 <a href="/terrain/credits.txt" target="_blank" rel="noopener">Mapzen Terrain Tiles · Copernicus DEM</a><br>
      ${t.imagery ? `<a href="/sentinel/${t.id}.json" target="_blank" rel="noopener">Contains modified Copernicus Sentinel data 2024–2026</a><br>` : ''}
      地球影像 NASA Earth Observatory · <a href="/credits.txt" target="_blank" rel="noopener">完整署名与许可</a></p>
    </div>`,
  )
}
export function manualShare(url: string) {
  open(
    'information',
    '分享路线',
    `<div class="reading"><p>复制下方链接，分享当前路线。</p><input id="share-url" readonly></div>`,
  )
  const field = el<HTMLInputElement>('#share-url')
  field.value = url
  field.select()
}

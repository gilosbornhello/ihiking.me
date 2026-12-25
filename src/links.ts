import { cityOf, domestic, regional } from './places'
import type { Trail } from './model'
import { allStops, outlinksFor, stopsFor } from './panoramas'
import { numberOf } from './stations'

// The route of an address that names none, and of one that names a route we do not have.
// The order of the catalogue has no say in it.
export const homeRoute = 'jiuxi'

// A link that cannot be honoured must say so. It never opens another station
// or passes the default route off as the one in the link.
function pictures(trail: Trail) {
  if (trail.photoCount) return { act: 'real', label: '看本线照片' }
  if (stopsFor(trail.id)) return { act: 'panoramas', label: '看周边 360°' }
  if (outlinksFor(trail.id).length) return { act: 'outside', label: '看原网站链接' }
  return { act: 'dismiss', label: '知道了' }
}
// A shared page has the route in its path, older links have it in ?trail=.
const page = /^\/r(?:\/(.*?))?(?:\/(?:index\.html)?)?$/
export const routePath = (id: string) => `/r/${id}/`
// The address style someone arrived with is kept, never the previous route.
export const pagePath = (pathname: string, id: string) =>
  page.test(pathname) ? routePath(id) : pathname
// Both styles as one set of parameters. The path comes first, so that a second
// route in the parameters is reported like any other repeated value.
export function readLink({ pathname, search }: { pathname: string; search: string }) {
  const q = new URLSearchParams(search)
  const found = page.exec(pathname)
  if (!found) return q
  let id = found[1] ?? ''
  try {
    id = decodeURIComponent(id)
  } catch {
    /* 编码损坏时按原文提示。 */
  }
  return new URLSearchParams([
    ['trail', id],
    ...[...q].filter(([key, value]) => key !== 'trail' || value !== id),
  ])
}
export type Note = {
  text: string
  act: string
  label: string
  link?: { href: string; label: string }
}
// The link passed the check below, but the list of pictures that was loaded does not
// have its station. The two can differ for a while after a release.
export function unavailable(trail: Trail, hosted: boolean, spot: string): Note {
  // As below, only a plain number means something to the reader.
  const what = spot === '360' ? '360° 全景' : /^\d{1,3}$/.test(spot) ? `第 ${spot} 站` : '这一站'
  return {
    text: `链接里的${what}现在不可用，没有替你换成别的站。下面是原路线。`,
    ...(hosted ? { act: 'panoramas', label: '看本线 360°' } : pictures(trail)),
  }
}
// Values that cannot both be honoured when a link repeats them.
const repeatable = {
  at: '里程位置',
  flat: '平面图参数',
  collection: '路线合集',
  province: '省级地区',
  city: '城市',
}
export function checkLink(q: URLSearchParams, trails: Trail[]) {
  const clean = new URLSearchParams(q)
  const notes: Note[] = []
  const shown = (key: string) => '“' + (q.get(key) ?? '').slice(0, 40) + '”'
  const drop = (...keys: string[]) => keys.forEach((key) => clean.delete(key))
  const list = { act: 'list', label: '打开路线清单' }

  const trail = trails.find((t) => t.id === q.get('trail'))
  if (q.has('trail') && !trail) {
    drop('trail', 'at', 'spot', 'flat')
    if (q.get('view') !== 'globe') drop('view')
    notes.push({
      text: `没有找到路线${shown('trail')}，它可能已改名，或链接不完整。现在显示的是默认路线，不是链接里的那条。`,
      act: 'search',
      label: '搜索原路线',
    })
    return { clean, notes }
  }

  if (!trail && q.has('find') && q.get('find') !== '1')
    notes.push({
      text: `链接里的“发现下一站”写法${shown('find')}不认识，没有打开。`,
      act: 'find',
      label: '打开发现下一站',
    })
  // Without a route there is nothing a view, station or distance can refer to.
  const loose = ['at', 'spot'].some((key) => q.has(key)) || (q.get('view') || 'globe') !== 'globe'
  if (!trail && loose) {
    drop('at', 'spot')
    if (q.get('view') !== 'globe') drop('view')
    notes.push({
      text: '链接缺少路线名，无法确定要看哪条路线的画面或位置。现在显示的是默认路线，不是链接里的那条。',
      act: 'search',
      label: '搜索原路线',
    })
  }
  if (new Set(q.getAll('trail')).size > 1) {
    // The place belongs to one of the two, and the link does not say which.
    const placed = ['at', 'spot'].some((key) => q.has(key)) || (q.get('view') || 'globe') !== 'globe'
    drop('at', 'spot')
    if (q.get('view') !== 'globe') drop('view')
    notes.push({
      text: `链接里有两个不同的路线，现在显示的是第一个“${trail!.name}”。${placed ? '画面和位置不知道属于哪一条，没有打开。' : ''}`,
      act: 'search',
      label: '搜索另一条',
    })
  }
  const several = (key: string) => {
    const n = new Set(q.getAll(key)).size
    return n > 1 ? `链接里有${n > 2 ? ` ${n} 个` : '两个'}不同的` : ''
  }
  for (const [key, name] of Object.entries(repeatable)) {
    if (!several(key)) continue
    notes.push({
      text: `${several(key)}${name}，现在用的是第一个${shown(key)}。`,
      ...(key === 'at' || key === 'flat' ? { act: 'dismiss', label: '知道了' } : list),
    })
  }
  // Two stations or two kinds of view: showing either could be the wrong one.
  const unclear = several('spot') ? '站点' : several('view') ? '画面类型' : ''
  if (trail && unclear) {
    notes.push({
      text: `${several(unclear === '站点' ? 'spot' : 'view')}${unclear}，没有替你选。下面是原路线。`,
      ...pictures(trail),
    })
    drop('spot', 'view')
  }
  for (const key of new Set(clean.keys())) clean.set(key, clean.get(key)!)
  q = new URLSearchParams(clean)

  const at = Number(q.get('at'))
  if (trail && !(at >= 0 && at <= 1)) {
    drop('at')
    notes.push({
      text: `里程位置${shown('at')}无效，已停在路线起点。`,
      act: 'dismiss',
      label: '知道了',
    })
  }
  const flat = q.get('flat')
  if (flat && !['0', '1'].includes(flat)) {
    drop('flat')
    notes.push({
      text: `不认识的平面图参数${shown('flat')}，已显示立体地图。`,
      act: 'dismiss',
      label: '知道了',
    })
  }

  const view = q.get('view')
  const named = q.get('spot')
  if (trail && view && !['globe', 'walk', 'real', '360'].includes(view)) {
    drop('view', 'spot')
    notes.push({
      text: `不认识的画面类型${shown('view')}，已显示原路线。`,
      act: 'dismiss',
      label: '知道了',
    })
  } else if (trail && (view === 'real' || view === '360' || named != null)) {
    const pictured = view === 'real' || view === '360'
    const photos = trail.photoCount ?? 0
    const stops = stopsFor(trail.id)?.length ?? 0
    const works = outlinksFor(trail.id)
    const hosted = allStops(trail.id).length > 0 && (view === '360' || named === '360' || !photos)
    const spot = numberOf(trail.id, hosted ? '360' : 'real', named)
    const total = hosted ? stops : photos
    const wanted = Number(spot)
    // The number still belongs to this work, though it now opens elsewhere.
    const moved =
      hosted && /^\d+$/.test(spot ?? '') ? works.find((o) => o.number === wanted) : undefined
    let text = ''
    if (moved)
      text = `链接里的第 ${wanted} 站“${moved.title}”是周边画面，不在路线上，这个画面改为在原网站查看（${moved.site}，会离开本站，许可不明${moved.note}）。`
    else if (view === 'real' && !photos)
      text =
        '本线没有沿途照片' +
        (stops ? '，只有周边 360° 画面。' : works.length ? '，周边画面改为在原网站查看。' : '。')
    else if (view === '360' && !stops && works.length && (spot ?? '360') === '360')
      text = '本线没有站内实景，360° 画面改为在原网站查看。'
    else if (view === '360' && !stops && !works.length && !trail.panorama)
      text = '本线没有 360° 全景。'
    else if (spot === '360' && (hosted || trail.panorama))
      text = pictured ? '' : '链接没有写明画面类型，360° 全景没有打开。'
    // Only a plain station number means something to the reader. Ids, whole or
    // damaged, do not.
    else if (spot != null && !/^\d{1,3}$/.test(spot))
      text = `链接里的画面在这条路线上找不到${total ? `，本线现有 ${total} 站` : ''}。没有替你换成别的画面。`
    else if (spot != null && !(wanted >= 1 && wanted <= total))
      text = `链接里的第 ${spot} 站不存在，本线${total ? `现有 ${total} 站` : '没有站点画面'}。没有替你换成别的站。`
    else if (!pictured) text = `链接没有写明看照片还是 360°，第 ${wanted} 站没有打开。`
    if (text) {
      drop('spot')
      if (pictured) drop('view')
      notes.push({
        text: text + '下面是原路线。',
        ...(moved
          ? {
              act: 'dismiss',
              label: '留在原路线',
              link: { href: moved.source, label: '去原网站看 ↗' },
            }
          : hosted && photos
            ? { act: 'panoramas', label: '看本线 360°' }
            : pictures(trail)),
      })
    }
  }
  if (trail && view === 'walk' && flat === '1') {
    drop('view')
    notes.push({
      text: '第一视角和平面图不能同时打开，已显示原路线的平面图。',
      act: 'dismiss',
      label: '知道了',
    })
  }

  const collection = q.get('collection')
  if (collection && !['jzh', 'classics', 'china'].includes(collection)) {
    drop('collection')
    notes.push({ text: `没有路线合集${shown('collection')}。`, ...list })
  }
  const province = q.get('province')
  if (province && !trails.some((t) => t.region === province)) {
    drop('province')
    notes.push({ text: `没有省级地区${shown('province')}的路线。`, ...list })
  }
  const city = q.get('city')
  if (city && !trails.some((t) => cityOf(t) === city)) {
    drop('city')
    notes.push({ text: `没有城市${shown('city')}的路线。`, ...list })
  }

  // Each value may exist and still contradict the others.
  const scope = { jzh: '江浙沪', classics: '江浙沪', china: '中国' }[clean.get('collection') ?? '']
  const within = scope === '江浙沪' ? regional : domestic
  const place = clean.get('province')
  const town = clean.get('city')
  const quoted = (...names: (string | null | undefined)[]) =>
    names.map((name) => (name ? `“${name}”` : '')).join('')
  if (trail) {
    const wrong = {
      collection: scope && !within(trail) ? scope : '',
      province: place && place !== trail.region ? place : '',
      city: town && town !== cityOf(trail) ? town : '',
    }
    const names = quoted(...Object.values(wrong))
    if (names) {
      for (const [key, name] of Object.entries(wrong)) if (name) drop(key)
      notes.push({ text: `“${trail.name}”不在链接里写的${names}，已按路线名显示原路线。`, ...list })
    }
    return { clean, notes }
  }
  const pool = trails.filter(within)
  const outside = [
    place && !pool.some((t) => t.region === place) && place,
    town && !pool.some((t) => cityOf(t) === town) && town,
  ].filter(Boolean) as string[]
  let text = ''
  if (outside.length) text = `${scope ?? '中国'}清单里没有${quoted(...outside)}的路线。`
  else if (place && town && !pool.some((t) => t.region === place && cityOf(t) === town))
    text = `${quoted(town)}不在${quoted(place)}，链接里的省和市对不上。`
  if (text) {
    drop('province', 'city')
    notes.push({ text: text + '没有替你改成别的地区。', ...list })
  }
  return { clean, notes }
}

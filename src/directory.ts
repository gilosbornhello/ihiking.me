import { stopsFor } from './panoramas'
import classics from '../data/classics.json'
import walks from '../data/walks.json'
import { choicesOf, destinationOf } from './destinations'
import type { Trail } from './model'

export type Scope = '全部' | '中国' | '江浙沪' | '海外' | '收藏' | '地图选区'
export type Listing = { trail?: Trail; classic?: (typeof classics)[number] }
const priorities = [
  'wufengshan',
  'xiongying',
  'jiuxi',
  'baizhangling',
  'xingmeijian',
  'taizijian',
  'taizijian-maxiaoling',
  'sheshan',
  'zijinshan',
]
export const domestic = (t: Trail) => t.country === '中国'
export const provinces = ['浙江', '江苏', '上海']
export const regional = (t: Trail) => domestic(t) && provinces.includes(t.region)

// Group districts and county-level places under the city or prefecture used
// by the directory. Keep the original place in labels and search results.
const cityByPlace: Record<string, Record<string, string>> = {
  浙江: {
    临安: '杭州',
    余杭: '杭州',
    富阳: '杭州',
    萧山: '杭州',
    长兴: '湖州',
    安吉: '湖州',
    吴兴: '湖州',
    湖州长兴: '湖州',
    诸暨: '绍兴',
    新昌: '绍兴',
    嵊州: '绍兴',
    慈溪: '宁波',
    天台: '台州',
  },
  江苏: {
    苏州吴中: '苏州',
    苏州常熟: '苏州',
    苏州虎丘: '苏州',
    句容: '镇江',
    宜兴: '无锡',
    江阴: '无锡',
  },
  云南: { 德钦: '迪庆', 宾川: '大理', 永平: '大理' },
  四川: { 稻城: '甘孜', 小金: '阿坝', 都江堰: '成都' },
  安徽: { 绩溪: '宣城' },
  河南: { 登封: '郑州' },
  陕西: { 华阴: '渭南' },
}
export function cityOf(t: Trail): string {
  if (!domestic(t)) return t.place
  if (['上海', '北京', '重庆', '香港'].includes(t.region)) return t.region
  return cityByPlace[t.region]?.[t.place] ?? t.place
}
export function placeOf(t: Trail) {
  const city = cityOf(t)
  return city === t.region || t.place.startsWith(city) ? t.place : city + t.place
}
export const provinceOf = ({ trail, classic }: Listing) => trail?.region ?? classic?.region ?? ''
export const listingCity = ({ trail, classic }: Listing) =>
  trail ? cityOf(trail) : (classic?.place.slice(0, 2) ?? '')

export const hasMedia = (t?: Trail) =>
  !!t && (!!stopsFor(t.id) || !!t.panorama || (t.photoCount ?? 0) > 0)
const related = new Set([
  'wufengshan',
  'dingshan',
  'chuishan',
  'xishan',
  'qionglong',
  'ninghai',
  'dayangrabbit',
])
export const coverageOf = (t: Trail) =>
  t.approach ? '接驳段' : related.has(t.id) ? '相关段' : t.coverage
// The two halves of the list filter, by name. Comparing with t.coverage would not do:
// the raw catalogue says 选段 for all of the second half, the files in /routes/ do not.
const kinds = { ready: ['全线', '选段'], related: ['相关段', '接驳段'] }
export const isKind = (t: Trail | undefined, kind: keyof typeof kinds) =>
  !!t && kinds[kind].includes(coverageOf(t))

// Other names for the same route. A name of a neighbouring route or a shared
// place never belongs here, or a search would open the wrong one.
export const aliases: Record<string, string[]> = {
  jiuxi: ['九溪', '十八涧', '九溪烟树'],
  xiongying: ['雄鹰线', '虞山雄鹰', '常熟雄鹰线'],
  'badu-wulong': ['乌龙古道', '长兴乌龙古道', '八都岕古道'],
  'badu-ginkgo': [
    '银杏长廊',
    '古银杏长廊',
    '八都岕古银杏长廊',
    '长兴银杏长廊',
    '十里银杏长廊',
    '八都岕十里古银杏长廊',
  ],
  dayangrabbit: ['太阳山兔子线'],
  // Titles used before V6. They only lead here, the map does not prove those walks.
  'west-lake': ['西湖十里琅珰'],
  fengzhe: ['风浙线老和山段'],
  'west-lake-heart': ['西湖爱心线宝石山段'],
}
// Words that find a route without naming it, some from descriptions before V6.
const nearbyPlaces: Record<string, string> = {
  wufengshan: '木渎 白象湾',
  'west-lake': '龙井茶园',
  fengzhe: '桃源岭 灵峰山',
  'west-lake-heart': '北山街 俯瞰西湖',
  biaoyi: '九华山 老玉皇宫',
}

// Title and second name of a row. Under the title of the classic list, the segment
// really drawn is always named as well.
export function entryNames({ trail: t, classic: c }: Listing, classic: boolean): [string, string] {
  if (!t || !c || c.name === t.name) return [t?.name ?? c?.name ?? '', '']
  if (classic) return [c.name, '展示 ' + t.name]
  return [t.name, t.name.includes(c.name) && !isKind(t, 'related') ? '' : '清单 · ' + c.name]
}

// Ends of the drawn track, in the words of its description or of the notes in data/.
// What neither of them names stays unknown. qa/v5.test.mjs checks each against its source.
export type Walk = { from: string; to: string; back: string }
export function walkOf(id: string): Walk {
  const known = (walks as Record<string, string[] | undefined>)[id] ?? []
  const [from = '未知', to = '未知', back = '返程未知'] = known
  return { from, to, back }
}
export function rangeOf({ from, to }: Walk) {
  if (from === '未知' && to === '未知') return '起终点未知'
  return (from === '未知' ? '起点未知' : from) + ' → ' + (to === '未知' ? '终点未知' : to)
}
export const returnOf = ({ back }: Walk) =>
  back === '返程未知' ? '未知' : back === '首尾相接' ? '首尾相接，本段回到起点' : back
export function localRoutes(trails: Trail[]) {
  const order = (t: Trail) =>
    priorities.includes(t.id) ? priorities.indexOf(t.id) : priorities.length
  return trails.filter(regional).sort((a, b) => order(a) - order(b))
}

export function directory(trails: Trail[], saved: Set<string>, matches?: Trail[]) {
  const lookup = new Map(trails.map((t) => [t.id, t]))
  const byId = new Map(classics.map((c) => [c.track, c]))
  const pending = classics
    .filter((c) => !c.track || !lookup.has(c.track))
    .map((classic) => ({ classic }))
  return (area: Scope): Listing[] => {
    const list =
      area === '地图选区'
        ? (matches ?? [])
        : area === '收藏'
          ? trails.filter((t) => saved.has(t.id))
          : area === '江浙沪'
            ? localRoutes(trails)
            : area === '中国'
              ? trails.filter(domestic)
              : area === '海外'
                ? trails.filter((t) => !domestic(t))
                : trails
    const modeled = list.map((trail) => ({ trail, classic: byId.get(trail.id) }))
    return ['全部', '中国', '江浙沪'].includes(area) ? [...modeled, ...pending] : modeled
  }
}

export function searchListing({ trail: t, classic: c }: Listing, terms: string[]) {
  const words = [
    t?.country,
    t?.region,
    t?.place,
    t?.name,
    t?.id,
    t?.description,
    c?.name,
    c?.feature,
    c?.place,
    c?.region,
    c || (t && regional(t)) ? '中国 江浙沪' : '',
    t ? '3D' : '待补 3D',
    ...(t ? (aliases[t.id] ?? []) : []),
    t && nearbyPlaces[t.id],
    ...(t ? (destinationOf(t.id)?.words ?? []) : []),
    t && coverageOf(t),
    t && t.region + placeOf(t),
    hasMedia(t) ? '实景' : '',
    t && (t.panorama || stopsFor(t.id)) ? '全景 360°' : '',
    t?.photoCount ? '照片' : '',
  ]
    .join('|')
    .toLowerCase()
  const bare = words.split('|').map(plain).join('|')
  return terms.every((term) => words.includes(term) || bare.includes(plain(term)))
}

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s·・,，.。()_—–-]/g, '')
// 4 full title, 3 full alias, 2 part of the title, 1 part of an alias, 0 other text.
export function rankListing({ trail: t, classic: c }: Listing, query: string) {
  const whole = plain(query)
  if (!whole) return 0
  const title = plain(t?.name ?? c?.name ?? '')
  const others = [...(t ? (aliases[t.id] ?? []) : []), c?.name ?? ''].map(plain)
  if (title === whole) return 4
  if (others.includes(whole)) return 3
  const terms = query.trim().split(/\s+/).map(plain)
  if (terms.every((term) => title.includes(term))) return 2
  return terms.every((term) => [title, ...others].some((name) => name.includes(term))) ? 1 : 0
}
// The one route a query names beyond doubt. Otherwise the user picks from the list.
export function explicitMatch(rows: Listing[], query: string): Trail | undefined {
  const ranks = rows.map((row) => rankListing(row, query))
  const best = Math.max(0, ...ranks)
  const top = rows.filter((_, i) => ranks[i] === best)
  if (best >= 3 && top.length === 1) return top[0].trail
  return best > 0 && rows.length === 1 ? rows[0].trail : undefined
}

// A place and a name written as one word, such as 杭州九溪. What is left of the word once
// the places this very row lies in are taken off its front, or '' if that finds nothing.
function without(row: Listing, term: string): string {
  const { trail: t, classic: c } = row
  const city = listingCity(row)
  const places = [t?.country, provinceOf(row), city, t?.place, c?.place]
    .flatMap((p) => (p ? [p, p.startsWith(city) ? p.slice(city.length) : ''] : []))
    .filter((p) => p.length > 1)
  for (const place of new Set(places)) {
    if (!term.startsWith(place)) continue
    const tail = term.slice(place.length)
    for (const rest of new Set([tail, tail.replace(/^[省市县区]/, '')])) {
      if (rest.length < 2) continue
      if (searchListing(row, [rest])) return rest
      const further = without(row, rest)
      if (further) return further
    }
  }
  return ''
}

// How a query is read. Whatever finds something as it stands is taken as it stands.
// Only otherwise may a word begin with a place, and then Enter needs a single match.
export function ask(all: Listing[], query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  const plainly = (row: Listing) => searchListing(row, terms)
  if (!query.trim() || all.some(plainly))
    return {
      matches: plainly,
      rank: (row: Listing) => rankListing(row, query),
      sole: (rows: Listing[]) => explicitMatch(rows, query),
    }
  const names = (row: Listing) => terms.map((s) => (searchListing(row, [s]) ? s : without(row, s)))
  const rank = (row: Listing) => rankListing(row, names(row).join(' '))
  return {
    matches: (row: Listing) => names(row).every(Boolean),
    rank,
    sole: (rows: Listing[]) => (rows.length === 1 && rank(rows[0]) > 0 ? rows[0].trail : undefined),
  }
}

// What Enter opens. The name is judged against every route, so a filter never makes a
// shared name look unique, and a route the current list leaves out is not opened.
export function enterMatch(
  all: Listing[],
  shown: Listing[],
  query: string,
  match = explicitMatch(all, query),
) {
  return match && shown.some((row) => row.trail === match) ? match : undefined
}

// Two routes from one start, shown together: the current one bright, the other dashed.
// Elsewhere the second route is only drawn once somebody picks it (see Stage.compare).
export const companionOf = (id: string) =>
  destinationOf(id)?.paired ? choicesOf(id).find((r) => r.id !== id) : undefined
// Around the satellite picture, the flat map with a second route draws shaded heights.
// Pass whether there is one now, or leave it out for what a route shows by itself.
export const surroundOf = (id: string, drawn = !!companionOf(id)) =>
  drawn ? '外围为按高程绘制的地形示意，不是卫星影像' : ''

// The lists and the search. Only the windows of library.ts need them, so they are loaded with
// those. What the map page uses as well is in places.ts.
import classics from '../data/classics.json'
import { destinationOf } from './destinations'
import type { Trail } from './model'
import { stopsFor } from './panoramas'
import { cityOf, coverageOf, domestic, hasMedia, localRoutes, placeOf, regional } from './places'

export * from './places'
export type Scope = '全部' | '中国' | '江浙沪' | '海外' | '收藏' | '地图选区'
export type Listing = { trail?: Trail; classic?: (typeof classics)[number] }
export const provinceOf = ({ trail, classic }: Listing) => trail?.region ?? classic?.region ?? ''
export const listingCity = ({ trail, classic }: Listing) =>
  trail ? cityOf(trail) : (classic?.place.slice(0, 2) ?? '')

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

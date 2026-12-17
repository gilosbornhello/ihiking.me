import { stopsFor } from './panoramas'
import classics from '../data/classics.json'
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

const aliases: Record<string, string> = {
  wufengshan: '木渎 白象湾',
  'badu-wulong': '银杏 银杏长廊 八都岕乌龙古道',
  'badu-ginkgo': '乌龙古道 八都岕乌龙古道',
  dayangrabbit: '太阳山兔子线',
}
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
    t && aliases[t.id],
    t && coverageOf(t),
    t && t.region + placeOf(t),
    hasMedia(t) ? '实景' : '',
    t && (t.panorama || stopsFor(t.id)) ? '全景 360°' : '',
    t?.photoCount ? '照片' : '',
  ]
    .join(' ')
    .toLowerCase()
  return terms.every((term) => words.includes(term))
}

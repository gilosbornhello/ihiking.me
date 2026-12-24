// What the map page itself needs to know of routes and their places. Loaded at once.
import { stopsFor } from './panoramas'
import walks from '../data/walks.json'
import { choicesOf, destinationOf } from './destinations'
import type { Trail } from './model'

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

// Two routes from one start, shown together: the current one bright, the other dashed.
// Elsewhere the second route is only drawn once somebody picks it (see Stage.compare).
export const companionOf = (id: string) =>
  destinationOf(id)?.paired ? choicesOf(id).find((r) => r.id !== id) : undefined
// Around the satellite picture, the flat map with a second route draws shaded heights.
// Pass whether there is one now, or leave it out for what a route shows by itself.
export const surroundOf = (id: string, drawn = !!companionOf(id)) =>
  drawn ? '外围为按高程绘制的地形示意，不是卫星影像' : ''

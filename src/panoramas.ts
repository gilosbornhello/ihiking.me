import ground from '../data/street-views.json'

// Only surveyed locations have a distance. A named village or park does not
// establish the camera position. Nearby views must never seek the map.
export type Stop = {
  title: string
  author: string
  embed: string
  source: string
  date?: string
  metres?: number
  offset?: number
  preview?: boolean
}
const nearby = (title: string, author: string, path: string, preview = false): Stop => {
  const source = 'https://www.720yun.com/' + path
  return { title, author, source, embed: source, preview }
}
const valley = (title: string, scene: number) =>
  nearby(title, 'CZ-JinguW5', 't/2fb20uf8w4g?scene_id=' + scene, true)
const yushan = (title: string, scene: number) =>
  nearby(title, '苏州飞鲸数字科技VR', 't/f34juOhnvy2?scene_id=' + scene)
const ginkgo = [
  valley('古银杏公园', 1747742),
  valley('方一村路', 1747745),
  valley('古银杏公园 · 园内', 1747744),
  valley('方一村 · 村巷', 1747750),
]
const tours = new Map<string, Stop[]>([
  [
    'jiuxi',
    [
      ...ground.jiuxi,
      nearby('龙井村 · 茶山航拍', '飞徕影像', 't/42529jb5u1s?scene_id=400516'),
      nearby('九溪十八涧 · 茶园航拍', '仓颉', 't/70124u8djyr?scene_id=1933291', true),
    ],
  ],
  [
    'xiongying',
    [
      ...ground.xiongying,
      yushan('虞山 · 剑门', 24433724),
      yushan('虞山 · 剑门阁外', 24650692),
      yushan('藏海寺 · 山门前', 24433725),
      yushan('虞山 · 航拍藏海寺', 25585845),
    ],
  ],
  ['badu-wulong', ginkgo],
  ['badu-ginkgo', ginkgo],
])
export const stopsFor = (id: string) => tours.get(id)
export const stopLabel = (id: string) => {
  const stops = stopsFor(id)
  if (!stops) return ''
  return stops.some((s) => s.metres != null) ? '360° 全景' : '周边 360°'
}

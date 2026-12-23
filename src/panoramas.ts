import ground from '../data/street-views.json'

// Only surveyed locations have a distance. A named village or park does not
// establish the camera position. Nearby views must never seek the map.
export type Stop = {
  id: string
  title: string
  author: string
  embed: string
  source: string
  date?: string
  metres?: number
  offset?: number
  posted?: number
  preview?: boolean
}
// 720云 pages state when a work was posted, not when it was shot or its license.
const nearby = (
  title: string,
  author: string,
  path: string,
  posted: number,
  preview = false,
): Stop => {
  const source = 'https://www.720yun.com/' + path
  const id = 'y' + path.split('scene_id=')[1]
  return { id, title, author, source, embed: source, posted, preview }
}
const valley = (title: string, scene: number) =>
  nearby(title, 'CZ-JinguW5', 't/2fb20uf8w4g?scene_id=' + scene, 2016, true)
const yushan = (title: string, scene: number) =>
  nearby(title, '苏州飞鲸数字科技VR', 't/f34juOhnvy2?scene_id=' + scene, 2019)
const ginkgo = [
  valley('古银杏公园', 1747742),
  valley('方一村路', 1747745),
  valley('古银杏公园 · 园内', 1747744),
  valley('方一村 · 银杏草地', 1747750),
]
const tours = new Map<string, Stop[]>([
  [
    'jiuxi',
    [
      ...ground.jiuxi,
      nearby('龙井村 · 茶山航拍', '飞徕影像', 't/42529jb5u1s?scene_id=400516', 2016),
      nearby('九溪十八涧 · 茶园航拍', '仓颉', 't/70124u8djyr?scene_id=1933291', 2016, true),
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
// Works that may only be opened on their original site.
const outlinks: Record<string, { title: string; note: string; author: string; source: string }> = {
  'badu-wulong': {
    title: '许家村山脚公路',
    note: ' · 距起点约 300 m',
    author: 'Dxinwei',
    source:
      'https://www.360cities.net/image/changxing-ancient-ginkgo-corridor-283-zhejiang-province',
  },
  'badu-ginkgo': {
    title: '方一村 · 杏林小径',
    note: '',
    author: 'Dxinwei',
    source:
      'https://www.360cities.net/image/changxing-ancient-ginkgo-corridor-109-zhejiang-province',
  },
}
// Sites that have not licensed their works for display here. Their stations stay
// in the lists above, keep their numbers and are offered as links. Once a site
// grants permission, remove it from this set to show its works in place again.
const linkOnly = new Set(['www.720yun.com'])
const elsewhere = (s: Stop) => linkOnly.has(new URL(s.source).hostname)

export type Outlink = {
  title: string
  note: string
  author: string
  source: string
  site: string
  number?: number
  posted?: number
}
// Every registered station. Shared links name its id (see stations.ts).
export const allStops = (id: string): Stop[] => tours.get(id) ?? []
// Stations shown in this site's viewer. Linked works follow them in each list,
// so leaving those out does not renumber the rest.
export const stopsFor = (id: string) => {
  const stops = allStops(id).filter((s) => !elsewhere(s))
  return stops.length ? stops : undefined
}
export function outlinksFor(id: string): Outlink[] {
  const list: Outlink[] = allStops(id).flatMap((s, i) =>
    elsewhere(s)
      ? [
          {
            title: s.title,
            note: s.preview ? ' · 可能有广告或收费' : '',
            author: s.author,
            source: s.source,
            site: '720云',
            number: i + 1,
            posted: s.posted,
          },
        ]
      : [],
  )
  if (outlinks[id]) list.push({ ...outlinks[id], site: '360Cities' })
  return list
}
export const stopLabel = (id: string) => {
  const stops = stopsFor(id)
  if (!stops) return ''
  return stops.some((s) => s.metres != null) ? '360° 全景' : '周边 360°'
}

import type { Trail } from './model'
import { outlinksFor, stopsFor } from './panoramas'

export type Origin = {
  group: '轨迹' | '高程' | '影像' | '照片' | '全景'
  title: string
  link: string
  author: string
  year: string
  license: string
  licenseUrl?: string
}
type Grid = { sources: string[] }
type View = Record<'title' | 'source' | 'author' | 'year' | 'license' | 'licenseUrl' | 'kind', string>

// Only what the tile names and the upstream attribution page state. Anything
// not recorded there stays unknown.
const terms = 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md'
const usgs = '美国地质调查局（USGS）'
// The build stops when a grid names a source that is not here (see scripts/audit.ts).
export type Elevation = Record<string, Omit<Origin, 'group' | 'link'>>
// Grids list the files they were made from, such as srtm/N30E120.tif.
export const sourceKey = (file: string) => file.split('/')[0]
export const elevation: Elevation = {
  srtm: { title: 'SRTM', author: usgs, year: '采集年份未注明', license: '须署名 USGS，条款见 Mapzen 说明' },
  gmted: { title: 'GMTED2010', author: usgs, year: '2010', license: '公有领域，建议署名 USGS' },
  etopo1: {
    title: 'ETOPO1',
    author: '美国国家海洋和大气管理局（NOAA）',
    year: '约 2009',
    license: '在美国属公有领域',
  },
  'Copernicus DEM GLO-30': {
    title: 'Copernicus DEM GLO-30',
    author: 'DLR、Airbus Defence and Space，由欧盟与 ESA 提供',
    year: '2010–2018（署名年份）',
    license: '须署名，条款见地形署名文件',
  },
  eudem: { title: 'EU-DEM', author: '欧盟 Copernicus', year: '采集年份未注明', license: '须署名，条款见地形署名文件' },
  ned13: { title: '3DEP（原 NED）', author: usgs, year: '采集年份未注明', license: '须署名 USGS，条款见 Mapzen 说明' },
  '3dep': {
    title: 'USGS 3DEP 1 m',
    author: usgs,
    year: '2019（沿线采集日期 2019-09-03，周边未注明）',
    license: '公有领域，署名 USGS',
  },
  nzlinz: { title: '新西兰地形', author: '新西兰土地信息局（LINZ）', year: '2011（署名年份）', license: 'CC BY 3.0 NZ' },
  kartverket: { title: '挪威地形', author: 'Kartverket', year: '采集年份未注明', license: 'CC BY 4.0' },
}

export function origins(t: Trail, near: Grid, far: Grid, image: { urls: string[] }, views: View[]) {
  const list: Origin[] = [
    {
      group: '轨迹',
      title: 'OpenStreetMap',
      link: t.source,
      author: 'OpenStreetMap 贡献者',
      year: t.retrievedAt.slice(0, 4) + '（' + t.retrievedAt + ' 采集）',
      license: 'ODbL 1.0',
      licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    },
  ]
  const layers = new Map<string, string[]>()
  for (const [name, grid] of [
    ['近景', near],
    ['远景', far],
  ] as const)
    for (const key of new Set(grid.sources.map(sourceKey)))
      layers.set(key, [...(layers.get(key) ?? []), name])
  for (const [key, used] of layers) {
    const known = elevation[key]
    list.push({
      group: '高程',
      link: known && key !== '3dep' && !key.startsWith('Copernicus') ? terms : '/terrain/credits.txt',
      author: known?.author ?? '见地形署名文件',
      year: known?.year ?? '采集年份未注明',
      license: known?.license ?? '见地形署名文件',
      title: (known?.title ?? key) + ' · ' + used.join('与'),
    })
  }
  for (const url of image.urls) {
    const [, y, m, d] = url.match(/_(\d{4})(\d\d)(\d\d)_/) ?? []
    list.push({
      group: '影像',
      title: 'Sentinel-2 L2A 卫星影像',
      link: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
      author: '欧盟 Copernicus / ESA',
      year: y ? `${y}（${y}-${m}-${d} 拍摄）` : '不明',
      license: 'Copernicus Sentinel 数据条款，须署名',
      licenseUrl: 'https://dataspace.copernicus.eu/terms-and-conditions',
    })
  }
  for (const v of views)
    list.push({
      group: v.kind === 'sphere' ? '全景' : '照片',
      title: v.title,
      link: v.source,
      author: v.author || '不明',
      year: v.year || '不明',
      license: v.license || '不明',
      licenseUrl: v.licenseUrl,
    })
  for (const s of stopsFor(t.id) ?? []) {
    const nearby = s.metres == null
    list.push({
      group: '全景',
      title: (nearby ? '周边 · ' : '') + s.title,
      link: s.source,
      author: s.author + (nearby ? '（720云）' : '（Google 地图）'),
      year: s.date ?? `拍摄年份不明（作品 ${s.posted} 年发布）`,
      license: nearby ? '不明，作品页未写许可。只用原播放器嵌入，未转存' : '按 Google 地图嵌入条款展示，未转存',
      licenseUrl: nearby
        ? undefined
        : 'https://about.google/brand-resource-center/products-and-services/geo-guidelines/',
    })
  }
  for (const link of outlinksFor(t.id))
    list.push({
      group: '全景',
      title: '周边 · ' + link.title + '（仅外链）',
      link: link.source,
      author: link.author + '（' + link.site + '）',
      year: link.posted ? `拍摄年份不明（作品 ${link.posted} 年发布）` : '不明',
      license: (link.posted ? '不明，作品页未写许可。' : '不明，') + '只提供原站链接，本站不展示画面',
    })
  return list
}

// Reads the files behind every route and compares them with each other. It runs in
// every build and by itself: npm run audit [-- --json]. Errors stop the build.
// Doubts are facts a reader should know, shown as 待核 in the route's sources window.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { coverageOf } from '../src/directory.ts'
import { stats, trace, type LonLat, type Trail } from '../src/model.ts'
import { outlinksFor, stopsFor } from '../src/panoramas.ts'

export const limits = {
  // Neighbouring points further apart than this are a break in the track.
  breakMetres: 450,
  // Beyond this the shape between two points is uncertain.
  sparseMetres: 300,
  // Haversine length against the recorded one: 0.5 % plus 5 m.
  lengthShare: 0.005,
  lengthMetres: 5,
  // Relief under this is within the error of the elevation data.
  reliefMetres: 50,
  // Rise over run between neighbours of the 201 points of the profile.
  steepest: 1,
  climbPerKm: 300,
  // Recorded place of a photo against its coordinates, and its distance to the track.
  stationMetres: 10,
  offsetMetres: 70,
  imageryCoverage: 0.98,
}
export type Row = {
  id: string
  name: string
  coverage: string
  status: '已核' | '待核'
  checks: [area: string, text: string][]
  doubts: string[]
  // Works whose licence is unknown. Not shown here, only linked.
  links: { title: string; link: string; reason: string }[]
}
type Shot = Record<'src' | 'source' | 'title' | 'author' | 'year' | 'license' | 'licenseUrl', string> & {
  metres: number
  offset: number
  point: LonLat
}
export type Reader = (path: string) => Uint8Array
export const disk =
  (base: URL): Reader =>
  (path) =>
    readFileSync(new URL(path, base))

const radius = 6371008.8
const rad = Math.PI / 180
function haversine([a, b]: LonLat, [c, d]: LonLat) {
  const h =
    Math.sin(((d - b) * rad) / 2) ** 2 +
    Math.cos(b * rad) * Math.cos(d * rad) * Math.sin(((c - a) * rad) / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(h))
}
// Where along the track a photo was taken, and how far from it.
function locate(point: LonLat, points: LonLat[], lat: number) {
  const flat = ([lon, la]: LonLat) => [
    (lon - point[0]) * 111195 * Math.cos(lat * rad),
    (la - point[1]) * 111195,
  ]
  let best = { offset: Infinity, metres: 0 }
  let walked = 0
  for (let i = 1; i < points.length; i++) {
    const [x, y] = flat(points[i - 1])
    const [u, v] = flat(points[i])
    const [dx, dy] = [u - x, v - y]
    const span = Math.hypot(dx, dy)
    const f = span ? Math.min(1, Math.max(0, -(x * dx + y * dy) / span ** 2)) : 0
    const offset = Math.hypot(x + f * dx, y + f * dy)
    if (offset < best.offset) best = { offset, metres: walked + f * span }
    walked += span
  }
  return best
}
const licences: [name: RegExp, url: RegExp][] = [
  [/^CC BY (\d\.\d)$/, /^https:\/\/creativecommons\.org\/licenses\/by\/(\d\.\d)(\/|$)/],
  [/^CC BY-SA (\d\.\d)( no)?$/, /^https:\/\/creativecommons\.org\/licenses\/by-sa\/(\d\.\d)(\/|$)/],
  [/^CC(0)$/, /^https:\/\/creativecommons\.org\/publicdomain\/zero\/1\.(0)\//],
]
const licensed = (s: Shot) =>
  licences.some(([name, url]) => {
    const version = name.exec(s.license ?? '')?.[1]
    return version != null && url.exec(s.licenseUrl ?? '')?.[1] === version
  })
const works = /^https:\/\/(commons\.wikimedia\.org\/\?curid=\d+|commons\.wikimedia\.org\/wiki\/File:.+|api\.panoramax\.xyz\/\?pic=[a-f0-9-]+)$/
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

export function audit(read: Reader) {
  const errors: string[] = []
  const json = (path: string) => JSON.parse(new TextDecoder().decode(read(path)))
  const trails: Trail[] = json('public/catalog.json')
  const stations: Record<string, { real: [string, number][] }> = json('data/stations.json')
  const taken = new Map<string, string>()

  const rows = trails.map((t): Row => {
    const checks: Row['checks'] = []
    const doubts: string[] = []
    const fail = (text: string) => errors.push(`${t.id} ${text}`)
    // A file that is missing or damaged is an error of its own, and the rest still runs.
    const part = (area: string, run: () => string) => {
      try {
        checks.push([area, run()])
      } catch (e) {
        checks.push([area, '读取失败'])
        fail(`${area}读取失败 ${(e as Error).message}`)
      }
    }
    const image = (path: string) => new TextDecoder('latin1').decode(read(path).subarray(0, 12))
    for (const key of ['id', 'source', 'sha256'] as const) {
      const value = key + ' ' + t[key]
      if (taken.has(value)) fail(`编号重复：${key} 与 ${taken.get(value)} 相同`)
      taken.set(value, t.id)
    }

    let points: LonLat[] = []
    part('轨迹', () => {
      const track = json(`public/tracks/${t.id}.json`)
      points = track.points
      const sound = points.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90)
      if (points.length < 2 || !sound) fail('轨迹坐标无效')
      if (sha256(JSON.stringify(points)) !== t.sha256) fail('轨迹坐标摘要与目录不符')
      for (const key of ['name', 'source', 'retrievedAt', 'coverage', 'description'] as const)
        if (track[key] !== t[key]) fail(`轨迹与目录的 ${key} 不符`)
      if (track.license !== 'ODbL-1.0' || t.license !== 'ODbL-1.0') fail('轨迹许可缺失或不是 ODbL')
      if (!/^https:\/\/www\.openstreetmap\.org\/(relation|way)\/\d+$/.test(t.source))
        fail('轨迹来源不是 OpenStreetMap 原始页')
      const spans = points.slice(1).map((p, i) => haversine(points[i], p))
      const length = spans.reduce((a, b) => a + b, 0)
      const widest = Math.max(...spans)
      if (widest > limits.breakMetres) fail(`轨迹断点：相邻点相距 ${whole(widest)} m`)
      else if (widest > limits.sparseMetres)
        doubts.push(`轨迹有一处相邻点相距 ${whole(widest)} m，中间走向按直线画，待核。`)
      if (Math.abs(length - t.length) > t.length * limits.lengthShare + limits.lengthMetres)
        fail(`里程不符：坐标算得 ${whole(length)} m，目录写 ${whole(t.length)} m`)
      if (/待核|推定/.test(t.description)) doubts.push('路线名称或范围的对应关系待核，见路线说明。')
      return `${whole(points.length)} 个坐标点，算得本段 ${(length / 1000).toFixed(2)} km，与目录相符。相邻点最远 ${whole(widest)} m`
    })
    part('高程', () => {
      const grid = json(`public/terrain/${t.id}.json`)
      const bytes = read(`public/terrain/${t.id}.bin`)
      if (sha256(bytes) !== grid.sha256) fail('高程文件与登记的摘要不符')
      if (!grid.sources?.length) fail('高程来源缺失')
      const found = stats(trace(points, t, new Int16Array(new Uint8Array(bytes).buffer)))
      for (const [key, name] of [
        ['ascent', '爬升'],
        ['peak', '最高海拔'],
        ['low', '最低海拔'],
      ] as const)
        if (Math.abs(found[key] - t[key]) > 1)
          fail(`${name}不符：高程算得 ${found[key]} m，目录写 ${t[key]} m`)
      const { profile } = found
      const net = profile.at(-1)! - profile[0]
      if (found.ascent < net - 10) fail(`爬升异常：起终点已高差 ${net} m，爬升只有 ${found.ascent} m`)
      const slopes = profile.slice(1).map((h, i) => (Math.abs(h - profile[i]) * 200) / found.length)
      const steepest = Math.max(...slopes)
      const where = ((slopes.indexOf(steepest) + 0.5) * found.length) / 200000
      if (found.peak - found.low < limits.reliefMetres)
        doubts.push(`沿线高差只有 ${found.peak - found.low} m，在高程误差范围内，爬升写未知。`)
      if (steepest > limits.steepest)
        doubts.push(
          `本段约 ${where.toFixed(1)} km 处估算坡度 ${Math.round(steepest * 100)}%，可能是崖壁、栈道或桥面附近的高程误差，爬升待核。`,
        )
      const rate = (found.ascent / found.length) * 1000
      if (rate > limits.climbPerKm) doubts.push(`每公里估算爬升 ${whole(rate)} m，偏陡，待核。`)
      if (found.low < 0)
        doubts.push(`最低海拔估算为 ${found.low} m，水边高程误差较大，待核。`)
      return `按高程重算，爬升、最高和最低海拔都与目录相符。最陡处估算坡度 ${Math.round(steepest * 100)}%`
    })
    part('影像', () => {
      const scene: { urls: string[]; coverage: number } = json(`public/sentinel/${t.id}.json`)
      if (image(`public/sentinel/${t.id}.webp`).slice(8) !== 'WEBP') fail('影像文件损坏')
      const origin = /^https:\/\/sentinel-cogs\.s3\.us-west-2\.amazonaws\.com\//
      if (!scene.urls.length || !scene.urls.every((u) => origin.test(u))) fail('影像来源缺失')
      if (!(scene.coverage >= limits.imageryCoverage)) fail('影像没有盖满地形范围')
      const dates = scene.urls.map((u) => /_(\d{4})(\d\d)(\d\d)_/.exec(u)?.slice(1).join('-'))
      if (dates.includes(undefined)) doubts.push('有一景卫星影像的拍摄日期不明，待核。')
      return `${scene.urls.length} 景卫星影像，拍摄于 ${[...new Set(dates.map((d) => d ?? '日期不明'))].join('、')}`
    })
    part('封面', () => {
      const head = read(`public/covers/${t.id}.jpg`)
      if (head[0] !== 0xff || head[1] !== 0xd8 || head.length < 2000) fail('封面损坏')
      return '齐全'
    })
    const links = outlinksFor(t.id).map((o) => ({
      title: o.title,
      link: o.source,
      reason: `许可不明，已撤下画面，只留 ${o.site} 原站链接`,
    }))
    part('照片', () => {
      const shots: Shot[] = t.photoCount ? json(`public/views/${t.id}.json`) : []
      if (shots.length !== (t.photoCount ?? 0)) fail('照片数量与目录不符')
      const listed = stations[t.id]?.real ?? []
      const names = shots.map((s) => 'p' + s.src.slice(7, -5))
      if (new Set(names).size !== names.length) fail('照片编号重复')
      if (listed.map((s) => s.join()).join(';') !== shots.map((s, i) => `${names[i]},${s.metres}`).join(';'))
        fail('照片与站点登记表的编号、顺序或里程不符')
      shots.forEach((s, i) => {
        const bad = (text: string) => fail(`第 ${i + 1} 张照片${text}`)
        if (!s.author?.trim()) bad('缺作者')
        if (!/^(19|20)\d\d$/.test(s.year ?? '')) bad('年份缺失或不是四位年份')
        if (!licensed(s)) bad('许可缺失，或与许可链接不符，不能展示')
        if (!works.test(s.source ?? '')) bad('来源不是原作页')
        const found = locate(s.point, points, t.lat)
        if (Math.abs(found.metres - s.metres) > limits.stationMetres)
          bad(`里程与坐标不符：算得 ${whole(found.metres)} m，写 ${whole(s.metres)} m`)
        if (found.offset > limits.offsetMetres) bad(`离轨迹 ${whole(found.offset)} m，过远`)
        for (const folder of ['/views/', '/views/small/'])
          try {
            if (image('public' + s.src.replace('/views/', folder)).slice(8) !== 'WEBP') throw Error()
          } catch {
            bad('文件缺失或损坏')
          }
      })
      const spheres = stopsFor(t.id)?.length ?? 0
      return (
        (shots.length
          ? `站内 ${shots.length} 张，作者、年份、许可和原作链接齐全，里程与坐标相符`
          : '没有站内照片') +
        (spheres ? `。另有 ${spheres} 处 Google 全景，点开才载入` : '') +
        (links.length ? `。${links.length} 个周边画面许可不明，已撤下，只留原站链接` : '')
      )
    })
    const status = doubts.length ? '待核' : '已核'
    return { id: t.id, name: t.name, coverage: coverageOf(t), status, checks, doubts, links }
  })
  return { limits, errors, rows }
}

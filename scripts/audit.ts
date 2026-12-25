// Reads the files behind every route and compares them with each other. It runs in
// every build and by itself: npm run audit [-- --json]. Errors stop the build.
// Doubts are facts a reader should know, shown as 待核 in the route's sources window.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Closure } from '../src/closures.ts'
import { coverageOf } from '../src/directory.ts'
import { stats, trace, type LonLat, type Trail } from '../src/model.ts'
import { allStops, outlinksFor, stopsFor } from '../src/panoramas.ts'
import { elevation, sourceKey, type Elevation } from '../src/sources.ts'
import { coarse } from '../src/stations.ts'
import { checkFind } from './find.ts'
import { published } from './published.ts'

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
type Shot = Record<
  'src' | 'source' | 'kind' | 'title' | 'author' | 'year' | 'license' | 'licenseUrl',
  string
> & {
  metres: number
  offset: number
  point: LonLat
}
// What was compared with other sources by hand (data/verified.json). It never moves a
// limit: it turns one kind of doubt about one route into a stated fact, and only as long
// as the track and the near elevation grid are the very files that were looked at.
const kinds = { relief: '高差', slope: '坡度', climb: '每公里爬升' }
type Kind = keyof typeof kinds
type Signed = { id: string; sources: string[]; date: string; track: string; terrain: string }
type Verified = { checked: (Signed & { kind: Kind; basis: string })[]; known: (Signed & { text: string })[] }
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
// A picture file is named after its work, so the only right source is that very work.
const work = (s: Shot) => {
  const id = /^\/views\/([a-f0-9-]+)\.webp$/.exec(s.src)?.[1] ?? ''
  if (s.kind === 'photo' && /^\d+$/.test(id)) return 'https://commons.wikimedia.org/?curid=' + id
  if (s.kind === 'sphere' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
    return 'https://api.panoramax.xyz/?pic=' + id
}
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

// What is said about shut routes: every entry names its route, its notice and its dates.
export function closureErrors(closures: Closure[], ids: string[]) {
  const errors: string[] = []
  const real = (date: unknown) => {
    const time = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) ? Date.parse(date) : NaN
    return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === date
  }
  closures.forEach((c, i) => {
    const bad = (text: string) => errors.push(`封闭登记第 ${i + 1} 项 ${c.id} ${text}`)
    if (!ids.includes(c.id)) bad('没有这条路线')
    if (!['closed', 'temporary', 'seasonal'].includes(c.kind)) bad('类型不认识')
    if (!real(c.checked)) bad('核对日期缺失或无效')
    if (c.since !== null && !real(c.since)) bad('起始日期无效，查不到要写 null')
    if (c.kind === 'temporary' && c.since === null && !/报道日期|通报日期/.test(c.note ?? '')) bad('临时封闭缺起始日期，说明里也没写报道日期')
    if (c.kind === 'seasonal' && c.since !== null) bad('季节性封闭的起始日期要写 null')
    if (c.since && c.since > c.checked) bad('起始日期晚于核对日期')
    if (!c.what?.trim() || c.what.length > 12) bad('没写封的是什么，或超过 12 个字')
    if (c.act !== undefined && (!c.act.trim() || c.act.length > 16)) bad('限制内容空白，或超过 16 个字')
    if (c.until !== undefined && (c.kind !== 'temporary' || !real(c.until) || c.until < (c.since ?? c.checked))) bad('结束日期无效，只有临时封闭能写')
    if ((c.kind === 'seasonal') !== Boolean(c.when?.trim())) bad('季节性封闭要写每年哪几个月，别的类型不写')
    if (!c.note?.trim()) bad('缺说明')
    if (!c.source?.trim()) bad('缺来源名')
    if (!/^https?:\/\/[^\s"<>]+$/.test(c.url ?? '')) bad('来源链接缺失或无效')
    if ([c.what, c.act, c.when, c.note, c.source].some((x) => /[<>]/.test(x ?? ''))) bad('文字里不能有尖括号')
  })
  return errors
}

export function audit(read: Reader, known: Elevation = elevation) {
  const errors: string[] = []
  const words = (path: string) => new TextDecoder().decode(read(path))
  const json = (path: string) => JSON.parse(words(path))
  // Several licences only point to this file.
  const terms = 'public/terrain/credits.txt'
  try {
    if (!words(terms).trim()) throw Error('内容空白')
  } catch (e) {
    errors.push(`全部路线 高程署名文件 ${terms} 读取失败 ${(e as Error).message}`)
  }
  const trails: Trail[] = json('public/catalog.json')
  const stations: Record<string, { real: [string, number][]; '360': string[] } | undefined> =
    json('data/stations.json')
  try {
    errors.push(...checkFind(json('data/find.json'), trails))
  } catch (e) {
    errors.push(`筛选数据 data/find.json 读取失败 ${(e as Error).message}`)
  }
  const taken = new Map<string, string>()
  const short = (text: string) => sha256(text).slice(0, 16)
  for (const [id, kind, count, numbers] of published) {
    const listed = kind === 'real' ? stations[id]?.real?.map((s) => s[0]) : stations[id]?.['360']
    if (short((listed ?? []).slice(0, count).join()) !== numbers)
      errors.push(
        `${id} 站点登记表里${kind === 'real' ? '照片' : ' 360° '}已发布的前 ${count} 个编号被改动、换序或删除，旧链接会打开别的站。只能在末尾追加`,
      )
  }

  try {
    errors.push(...closureErrors(json('data/closures.json'), trails.map((t) => t.id)))
  } catch (e) {
    errors.push(`封闭登记 data/closures.json 读取失败 ${(e as Error).message}`)
  }
  const register = 'data/verified.json'
  let verified: Verified = { checked: [], known: [] }
  try {
    verified = json(register)
    const seen = new Set<string>()
    for (const c of [...verified.checked, ...verified.known]) {
      const bad = (text: string) => errors.push(`${c.id} 已核对登记 ${register} ${text}`)
      const kind = 'kind' in c ? c.kind : 'known'
      if (!trails.some((t) => t.id === c.id)) bad('没有这条路线')
      if (kind !== 'known' && !Object.hasOwn(kinds, kind)) bad(`类型不认识：${kind}`)
      if (!('kind' in c ? c.basis : c.text)?.trim()) bad('没有写依据')
      if (!c.sources?.length || !c.sources.every((s) => /^https:\/\/\S+$/.test(s))) bad('没有写来源')
      if (!/^20\d\d-\d\d-\d\d$/.test(c.date)) bad('日期不对')
      if (![c.track, c.terrain].every((s) => /^[0-9a-f]{64}$/.test(s))) bad('缺文件摘要')
      if (seen.has(c.id + kind)) bad('重复登记')
      seen.add(c.id + kind)
    }
  } catch (e) {
    errors.push(`全部路线 已核对登记 ${register} 读取失败 ${(e as Error).message}`)
    verified = { checked: [], known: [] }
  }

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
    // One grid: the file, what is recorded about it, and whom it must name.
    function ground(name: string, folder: string, samples: number, size: number) {
      let file = `public/${folder}/${t.id}.json`
      const bad = (text: string) => fail(`${name}高程 ${file} ${text}`)
      try {
        const grid = json(file)
        const sources: unknown[] = Array.isArray(grid.sources) ? grid.sources : []
        if (!sources.length) bad('来源缺失')
        const named = new Set<string>()
        for (const source of sources) {
          const key = sourceKey(String(source))
          if (!Object.hasOwn(known, key)) bad(`有不认识的来源“${source}”`)
          else if (!named.has(key)) {
            const { title, author, year, license } = known[key]
            if (![title, author, year, license].every((s) => s?.trim()))
              bad(`的来源“${key}”缺署名或许可说明`)
          }
          named.add(key)
        }
        const placed = grid.lon === t.lon && grid.lat === t.lat && Math.abs(grid.size - size) < 0.01
        if (!placed) bad('范围不符，不是这条路线的网格')
        file = `public/${folder}/${t.id}.bin`
        const bytes = read(file)
        if (sha256(bytes) !== grid.sha256) bad('与登记的摘要不符')
        if (grid.samples !== samples || bytes.length !== samples ** 2 * 2) bad('大小不符')
        else {
          const heights = new Int16Array(new Uint8Array(bytes).buffer)
          // Forty million samples in all, so one plain loop.
          let min = heights[0]
          let max = min
          for (let i = 1; i < heights.length; i++) {
            const h = heights[i]
            if (h < min) min = h
            else if (h > max) max = h
          }
          if (min !== grid.min || max !== grid.max) bad('的最高或最低海拔与登记不符')
        }
        return bytes
      } catch (e) {
        bad('读取失败 ' + (e as Error).message)
      }
    }
    part('高程', () => {
      ground('远景', 'horizon', 256, t.size * 3)
      const bytes = ground('近景', 'terrain', t.samples, t.size)
      if (!bytes) return '读取失败'
      const track = sha256(JSON.stringify(points))
      const terrain = sha256(bytes)
      const current = (c: Signed) => c.id === t.id && c.track === track && c.terrain === terrain
      const facts: string[] = []
      // Either way the figure is told: as a doubt, or as a fact with what it rests on.
      const weigh = (kind: Kind, fact: string, doubt: string) => {
        const c = verified.checked.find((c) => c.kind === kind && current(c))
        if (c) facts.push(`。${fact}。已核对（${c.date}）：${c.basis}`)
        else doubts.push(doubt)
      }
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
        weigh(
          'relief',
          `沿线高差 ${found.peak - found.low} m，在高程误差范围内，爬升写未知`,
          `沿线高差只有 ${found.peak - found.low} m，在高程误差范围内，爬升写未知。`,
        )
      if (steepest > limits.steepest)
        weigh(
          'slope',
          `本段约 ${where.toFixed(1)} km 处估算坡度 ${Math.round(steepest * 100)}%`,
          `本段约 ${where.toFixed(1)} km 处估算坡度 ${Math.round(steepest * 100)}%，可能是崖壁、栈道或桥面附近的高程误差，爬升待核。`,
        )
      const rate = (found.ascent / found.length) * 1000
      if (rate > limits.climbPerKm)
        weigh('climb', `每公里估算爬升 ${whole(rate)} m`, `每公里估算爬升 ${whole(rate)} m，偏陡，待核。`)
      if (found.low < 0)
        doubts.push(`最低海拔估算为 ${found.low} m，水边高程误差较大，待核。`)
      for (const k of verified.known) if (current(k)) doubts.push(k.text)
      // Where the page writes the ascent as unknown, the number that agrees would only confuse.
      const agreed = coarse.has(t.id) ? '最高和最低海拔都与目录相符。爬升写未知，原因见待核' : '爬升、最高和最低海拔都与目录相符'
      return `按高程重算，${agreed}。最陡处估算坡度 ${Math.round(steepest * 100)}%。近景和远景文件与登记相符，来源都有署名和许可说明${facts.join('')}`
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
      // The two lists are matched by id. The registry keeps the order in which numbers
      // were given out (see published.ts), the photos follow the track.
      const metres = new Map(listed)
      if (metres.size !== listed.length) fail('站点登记表里照片编号重复')
      const matched = shots.every((s, i) => metres.get(names[i]) === s.metres)
      if (!matched || listed.length !== shots.length) fail('照片与站点登记表的编号或里程不符')
      if (shots.some((s, i) => i && s.metres < shots[i - 1].metres)) fail('照片没有按里程先后排列')
      // A name moved to another picture looks right by itself. Only what was published tells.
      for (const [id, , count, , credits] of published) {
        if (id !== t.id || !credits) continue
        const told = listed.slice(0, count).map(([name]) => {
          const s = shots[names.indexOf(name)]
          return [name, s?.title, s?.author, s?.year, s?.license, s?.licenseUrl, s?.source]
        })
        if (short(JSON.stringify(told)) !== credits)
          fail('照片署名与发布时不同：标题、作者、年份、许可或来源可能对错了图')
      }
      const works360 = allStops(t.id).map((s) => s.id)
      if ((stations[t.id]?.['360'] ?? []).join() !== works360.join())
        fail('站点登记表的 360° 编号与现有 360° 画面不符')
      shots.forEach((s, i) => {
        const bad = (text: string) => fail(`第 ${i + 1} 张照片${text}`)
        if (!s.author?.trim()) bad('缺作者')
        if (!/^(19|20)\d\d$/.test(s.year ?? '')) bad('年份缺失或不是四位年份')
        if (!licensed(s)) bad('许可缺失，或与许可链接不符，不能展示')
        if (!s.source || s.source !== work(s)) bad('来源不是原作页，或不是这张图的原作页')
        const other = taken.get('photo ' + names[i])
        if (other && other !== t.id) fail(`照片重复：第 ${i + 1} 张也用在 ${other}`)
        taken.set('photo ' + names[i], t.id)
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

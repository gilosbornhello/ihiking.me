// The facts behind 发现下一站, one entry per classic route. data/find.json is written by
// scripts/find-data.mjs from the merged survey and never edited by hand. Every value has a
// source, a licence and a date. What could not be worked out is null, never 0.
import classics from '../data/classics.json' with { type: 'json' }
import { closuresOf } from '../src/closures.ts'
import type { Trail } from '../src/model.ts'
import { placeOf } from '../src/places.ts'
import { coverage, gapLine } from '../src/stations.ts'
import { origins, shareOf, type Fact, type Facts, type Proof } from '../src/find.ts'

const day = /^20\d\d-\d\d-\d\d$/
const count = (n: unknown) => Number.isInteger(n) && (n as number) >= 0
const kinds = ['季节关闭', '雨后关闭', '门和内部道路', '险段', '通行限制']

export function checkFind(data: Facts, trails: Trail[]) {
  const errors: string[] = []
  const wanted = classics.map((c) => c.track).sort()
  const given = Object.keys(data.routes ?? {}).sort()
  if (given.join() !== wanted.join()) errors.push(`筛选数据应当正好是 ${wanted.length} 条经典路线，现有 ${given.length} 条`)
  if (data.origins?.join() !== origins.map(([id]) => id).join()) errors.push('筛选数据的出发点与页面不符')
  for (const [id, r] of Object.entries(data.routes ?? {})) {
    const fail = (text: string) => errors.push(`${id} 筛选数据${text}`)
    const t = trails.find((t) => t.id === id)
    if (!t) {
      fail('没有对应的路线')
      continue
    }
    const proven = (name: string, v: Proof | null) => {
      if (!v) return
      if (!/^https?:\/\//.test(v.source ?? '')) fail(`${name}缺来源`)
      if (!v.license?.trim()) fail(`${name}缺许可`)
      if (!day.test(v.date ?? '')) fail(`${name}缺日期`)
    }
    for (const [name, key] of Object.entries({
      车程: 'driveInfo', 车程提醒: 'driveNote', 到达点: 'arrive', 步行: 'walkIn', 停车: 'parking', 路面: 'ground', 照片路面: 'seen', 限制: 'limits',
    } as const))
      proven(name, r[key])
    if (r.drive?.length !== origins.length || !r.drive.every((m) => m === null || (count(m) && m > 0 && m < 1000)))
      fail('的车程要么是 1 到 999 的整数分钟，要么是空值')
    else {
      const some = r.drive.some((m) => m !== null)
      if (some && !day.test(r.driveInfo?.roads ?? '')) fail('有车程，缺计算日期或路网日期')
      if (some && r.arrive?.drivable !== true) fail('有车程，但到达点没有核实能开车')
      if (r.drive.includes(null) && !r.driveWhy) fail('车程未知，没有写原因')
      if (r.driveNote && !r.driveNote.text) fail('的车程提醒是空的')
    }
    if (!day.test(r.openChecked ?? '')) fail('没有开放情况的核对日期')
    if (r.walkIn && ![r.walkIn.m, r.walkIn.up].every((m) => m === null || count(m))) fail('的步行距离或爬升不是米数')
    const g = r.ground
    const parts = g && [g.paved, g.steps, g.dirt, g.unknown]
    if (!parts?.every(count)) fail('的路面米数无效')
    else {
      const sum = parts.reduce((a, b) => a + b)
      if (Math.abs(sum - t.length) > 12) fail(`的路面合计 ${sum} m，与本段 ${Math.round(t.length)} m 不符`)
      if (g.detail.reduce((n, [, m]) => n + m, 0) !== sum) fail('的路面明细与合计不符')
      if (g.dirtSteps !== null && !(count(g.dirtSteps) && g.dirtSteps <= g.steps + 2)) fail('的土石台阶比台阶还长')
    }
    if (r.seen) {
      const { photos, at, kinds: seen, taken } = r.seen
      if (!count(photos) || !photos || !seen.length || !/^20(1[5-9]|[2-9]\d)/.test(taken ?? '')) fail('的照片路面缺张数、路面或 2015 年以后的年份')
      if (at?.some((km) => !(km >= 0 && km * 1000 <= t.length + 10))) fail('的照片位置不在本段内')
    }
    for (const { kind, text } of r.limits?.items ?? []) if (!kinds.includes(kind) || !text) fail(`有不认识的限制“${kind}”`)
  }
  // The page says it once, above the results.
  const days = new Set(Object.values(data.routes ?? {}).flatMap((r) => r.driveInfo?.date ?? []))
  if (days.size > 1) errors.push(`车程不是同一天算的，页面只写一个日期：${[...days].sort().join('、')}`)
  // The words of a card may not sound as if somebody had made sure that a route is open.
  if (!errors.length)
    for (const [id, { why, note, limits, more }] of Object.entries(findFile(data, trails)))
      for (const text of [why, note, ...limits, ...more])
        if (text.replace(unsure, '').includes('开放')) errors.push(`筛选数据 ${id} 的卡片写了“开放”：${text}`)
  return errors
}
// Only these ways of saying it are fine: it is shut, limited, or nobody knows.
const unsure = /暂停开放|未查到恢复开放的消息|不开放|只能走开放区域|开放或禁入情况未核实|开放情况未核实|没查到今年的官方开放或封闭公告|不能当作确认开放|不等于确认开放|是否在开放范围未知/g

// Ids of map objects and the notes of whoever collected the facts mean nothing to a reader.
const plain = (text: string) =>
  text
    .replace(/[：:]?\s*[（(]?\b[NWR]\d{6,}(\s+[NWR]\d{6,})*[）)]?/g, '')
    .replace(' access=no、foot=yes', '为只许步行')
    // The hours of a place are its own. They do not say that this route can be walked.
    .replace(/(?:景区)? ?(\d{1,2}:\d\d–\d{1,2}:\d\d) ?开放/g, '景区时间 $1')
    .replace(/开放(?:时间)? ?(?=\d{1,2}:\d\d)/g, '景区时间 ')
    .replace('有开放时间', '进出受景区时间限制')
    .trim()
// One remark may hold several. Each goes to one side of the card: said at once, or behind
// its button. Whatever is not listed here is said at once, so a new remark is never hidden
// by mistake. Behind the button go fees, hours and the fire season, what an earlier year's
// notice said, and what the line about the drive says already.
const minor = /火种|禁火期|门票|收费|补票|合票|景区时间|40 元|^旺山 9:00|没查到这条步道也要预约|不在西湖单双号范围内/
const major = /封山|封闭|禁止|严禁|不许|实名|换乘|险|结冰|限流|限行$/
const said = ['单双号', '限流', '进林场要登记', '杨梅季']
export function sift(texts: string[], note: string, checked: string) {
  const parts = texts.flatMap((text) => text.split(/；(?!不是|本线|本段|自媒体)/))
  const old = (text: string) => {
    const year = /^(20\d\d) 年|（(20\d\d) 年资料）/.exec(text)
    return !!year && (year[1] ?? year[2]) < checked.slice(0, 4)
  }
  const aside = (text: string) =>
    old(text) ||
    said.some((word) => text.includes(word) && note.includes(word)) ||
    (minor.test(text) && !major.test(text.replace('不是封山', '')))
  return { limits: parts.filter((x) => !aside(x)), more: parts.filter(aside) }
}
// Where to park and the way from there have their own lines on the card.
const parked = /泊位|停车场入口|^从.*走到起点/
const metres = (m: number) => (m < 1000 ? m + ' m' : (m / 1000).toFixed(1) + ' km')
// What the survey says about one route, for one side of the card or the other.
export function remarksOf(r: Facts['routes'][string]) {
  // The way to the start has a line of its own on the card.
  const notes = r.driveNote ? plain(r.driveNote.text.replace(/停车后还要走 \d+ m、爬升 \d+ m 才?到起点[，。]?/, '')).split('。').filter(Boolean) : []
  const note = notes.filter((x) => !parked.test(x)).join('。')
  const { limits, more } = sift(r.limits?.items.map((x) => plain(x.text)) ?? [], note, r.openChecked)
  return { note, limits, more: [...notes.filter((x) => parked.test(x)), ...more] }
}
function wayIn([far, climb]: [number, number | null], above: number) {
  const high = above >= 100 && climb == null ? `起点比本段最低处高 ${above} m` : ''
  if (!far) return high
  return `停车后先走 ${metres(far)}${climb == null ? `，爬升未知${high && '。' + high}` : `、爬 ${climb} m`}`
}
// What the page loads once the window is opened. The start above the lowest point is not in
// the index of routes, so it comes along.
export function findFile(data: Facts, trails: Trail[]): Record<string, Fact> {
  return Object.fromEntries(
    Object.entries(data.routes).map(([id, r]) => {
      const t = trails.find((t) => t.id === id)!
      const { note, limits, more } = remarksOf(r)
      const ground = [r.ground.paved, r.ground.steps, r.ground.dirt, r.ground.unknown]
      const share = shareOf(ground)
      const detail = r.ground.detail.filter(([name]) => name !== '未知' || share).map(([name, m]) => `${name} ${metres(m)}`)
      const walkIn: Fact['walkIn'] = r.arrive?.drivable && r.walkIn && r.walkIn.m !== null ? [r.walkIn.m, r.walkIn.up] : null
      const park = r.parking?.open === true ? plain(r.parking.name ?? '') : ''
      return [
        id,
        {
          drive: r.drive,
          day: r.driveInfo?.date ?? '',
          why: r.driveWhy ? plain(r.driveWhy.split('；')[0]) : '',
          note,
          walkIn,
          way: walkIn ? wayIn(walkIn, Math.round(t.profile[0] - t.low)) : '到起点怎么走未核实',
          ground,
          soil: ['铺装', '台阶', '土石'].flatMap((name, i) => (ground[i] ? `${name} ${metres(ground[i])}` : [])).join(' · '),
          softSteps: r.ground.dirtSteps ?? 0,
          share,
          limits,
          more: [
            park ? '停车：' + park : '停车未核实',
            ...more,
            share && `路面明细：${detail.join(' · ')}${r.ground.dirtSteps ? `（台阶里 ${metres(r.ground.dirtSteps)} 是土石）` : ''}`,
            r.seen && `${r.seen.taken.slice(0, 4)} 年照片可见${r.seen.kinds.join('、')}，只代表拍到的地方，不算标注`,
            // Finding nothing is not the same as knowing that it is open.
            !limits.length && !more.length && !closuresOf(id).length && '没查到限制，不等于确认开放',
            gapLine(t) || (coverage(id, t.length)?.empty ? '路线上没有实拍，只有周边画面' : '有实拍，缺口位置未知'),
            `${t.region} · ${placeOf(t)}`,
          ].filter((x): x is string => !!x),
          checked: r.openChecked,
        },
      ]
    }),
  )
}

// The rules of 发现下一站: which routes fit, which cannot be told, and what its links say.
// Nothing of the page in here, so that qa/find.test.mjs can try every case.
import type { Trail } from './model'
import { figures } from './stations'

export const origins = [
  ['xujiahui', '徐家汇'],
  ['renmin', '人民广场'],
  ['hongqiao', '虹桥'],
  ['hangzhou-east', '杭州东站'],
  ['suzhou', '苏州站'],
] as const
export const choices = {
  within: ['60', '90', '120', '150', '180'],
  km: ['3', '5', '8', '12'],
  up: ['150', '300', '600', '1000'],
  avoid: ['steps', 'dirt', 'both'],
}
export type Key = 'from' | keyof typeof choices
export type Conditions = Record<Key, string>
export const blank: Conditions = { from: '', within: '', km: '', up: '', avoid: '' }
export const keys = Object.keys(blank) as Key[]
const labels = { from: '出发点', within: '车程', km: '里程', up: '爬升', avoid: '路面' }

// As collected, see data/find.json.
export type Proof = { source: string; license: string; date: string }
type Known<T> = (T & Proof) | null
export type Facts = {
  origins: string[]
  routes: Record<
    string,
    {
      drive: (number | null)[]
      driveInfo: Known<{ roads: string }>
      driveWhy: string | null
      driveNote: Known<{ text: string }>
      arrive: Known<{ name: string; lat: number; lon: number; drivable: boolean | null }>
      walkIn: Known<{ m: number | null; up: number | null }>
      parking: Known<{ name: string | null; open: boolean | null }>
      ground: Record<'paved' | 'steps' | 'dirt' | 'unknown', number> & {
        detail: [name: string, metres: number][]
        dirtSteps: number | null
      } & Proof
      seen: Known<{ kinds: string[]; photos: number; at: number[] | null; taken: string }>
      // The day somebody last looked for closures and limits, also where none was found.
      openChecked: string
      limits: Known<{ items: { kind: string; text: string }[] }>
    }
  >
}
// As the page loads it, see findFile in scripts/find.ts.
export type Fact = {
  // Minutes from each of the origins.
  drive: (number | null)[]
  day: string
  why: string
  note: string
  // Metres to walk and to climb from where a car can stop to the start, null when unknown,
  // and the start above the lowest point.
  walkIn: [metres: number, climb: number | null] | null
  above: number
  parking: string
  // Metres of paving, steps, earth or gravel, and without any label on the map.
  ground: number[]
  words: [name: string, metres: number][]
  softSteps: number
  share: number
  seen: string
  // What the card always says, and what it keeps behind its button, see sift in scripts/find.ts.
  limits: string[]
  more: string[]
  checked: string
}
// Said when nobody may go there, or not at the moment. Neither is ever a yes.
export type Shut = { closed: string; paused: string }
// With the two figures of the route page: kilometres as shown there, and no ascent where
// the page has none.
export type Stop = Fact & Shut & { id: string; km: number; up: number | null }

export function wording(key: Key, value: string) {
  if (key === 'from') return origins.find(([id]) => id === value)?.[1] ?? ''
  if (key === 'within') return `${Number(value) / 60} 小时内`
  if (key === 'km') return value + ' km 内'
  if (key === 'up') return value + ' m 内'
  return { steps: '避开台阶', dirt: '避开土石路', both: '只走铺装路' }[value] ?? ''
}

// Only the values above count. Anything else is left out and said, never replaced.
export function readConditions(q: URLSearchParams) {
  const now = { ...blank }
  const notes: string[] = []
  for (const key of keys) {
    const all = [...new Set(q.getAll(key))]
    if (!all.length || (all.length === 1 && !all[0])) continue
    const allowed: readonly string[] = key === 'from' ? origins.map(([id]) => id) : choices[key]
    if (all.length > 1) notes.push(`链接里有 ${all.length} 个不同的${labels[key]}，没有替你选，请重新选。`)
    else if (allowed.includes(all[0])) now[key] = all[0]
    else notes.push(`链接里的${labels[key]}“${all[0].slice(0, 20)}”不认识，没有替你换成别的，请重新选。`)
  }
  return { now, notes }
}
// Where someone sets out from says something about them. It goes into a link only when
// they ask for it.
export function writeConditions(now: Conditions, withOrigin = false) {
  const q = new URLSearchParams({ find: '1' })
  for (const key of keys) if (now[key] && (key !== 'from' || withOrigin)) q.set(key, now[key])
  return '?' + q
}

// How much of the route has a label. A single metre without one is never 100.
export function shareOf(ground: number[]) {
  if (!ground[3]) return 100
  const whole = ground.reduce((a, b) => a + b)
  return Math.min(99.9, Math.round((1000 * (whole - ground[3])) / whole) / 10)
}
export const groundGap = ({ ground, share }: Pick<Fact, 'ground' | 'share'>) =>
  !ground[3] ? '' : share ? `路面只查到 ${share}%` : '路面未知'

export const minutesOf = (t: Fact, now: Conditions) =>
  t.drive[origins.findIndex(([id]) => id === now.from)] ?? null

// How long and how high, exactly as the page says it. An ascent it does not vouch for is not
// known here either, whatever the catalogue has.
export function sizeOf(t: Trail) {
  const { length, ascent } = figures(t)
  return { km: Number(length), up: ascent ? Number(ascent.replace(/,/g, '')) : null }
}
// What data/closures.json means here: shut for good is a no, shut or limited for now is not
// known to be open, and what comes back every year is only a reminder. Worked out when the
// window opens, because the last day of a notice may have passed since the build.
export function withClosures<C extends { kind: string; checked: string }>(fact: Fact, list: C[], say: (c: C) => string): Fact & Shut {
  const of = (kind: string) => list.filter((c) => c.kind === kind).map(say)
  return {
    ...fact,
    closed: of('closed').join('；'),
    paused: of('temporary').join('；'),
    limits: [...of('seasonal'), ...fact.limits],
    checked: [fact.checked, ...list.map((c) => c.checked)].sort().at(-1)!,
  }
}
// How old the word on closures is, by the clock of the reader. Nothing is fetched for it.
export function openingLine(checked: string, today: Date) {
  const [y, m, d] = checked.split('-').map(Number)
  const days = (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(y, m - 1, d)) / 864e5
  return days > 30 ? '开放情况已超过一个月没有核对' : `开放情况核对于 ${checked}，出发前看景区公告`
}

export type Verdict = { t: Stop; why: string[]; lacks: string[] }
// One known excess is enough for no. Without one, a condition that cannot be checked
// makes it unknown, which is never a yes.
export function judge(t: Stop, now: Conditions): Verdict {
  const why: string[] = []
  const lacks: string[] = []
  if (t.closed) why.push(t.closed)
  if (t.paused) lacks.push('开放情况')
  // The limits are about what the legs have to do, so the known way from the car to the
  // start counts as well. What is not known about it is said on the card.
  const [far, climb] = [t.walkIn?.[0] ?? 0, t.walkIn?.[1] ?? 0]
  if (now.km) {
    if (t.km > Number(now.km)) why.push('本段超长')
    else if (Math.round(t.km * 1000) + far > 1000 * Number(now.km)) why.push('加上到起点的路超长')
  }
  if (now.up) {
    if ((t.up ?? 0) > Number(now.up)) why.push('爬升超出')
    else if ((t.up ?? 0) + climb > Number(now.up)) why.push('加上到起点的路爬升超出')
    else if (t.up == null) lacks.push('爬升')
  }
  const [, steps, dirt] = t.ground
  if (now.avoid && now.avoid !== 'dirt' && steps) why.push('有台阶')
  if (now.avoid && now.avoid !== 'steps' && (dirt || t.softSteps)) why.push('有土石路')
  // Nobody can say "no steps" while a part has no label.
  if (now.avoid && t.ground[3]) lacks.push(groundGap(t))
  const minutes = minutesOf(t, now)
  if (!now.from) lacks.push('车程（还没选出发点）')
  else if (minutes == null) lacks.push('车程')
  else if (!now.within) lacks.push('车程（还没选时长）')
  else if (minutes > Number(now.within)) why.push('车程超出')
  return { t, why, lacks }
}
export function sortOut(stops: Stop[], now: Conditions) {
  const yes: Verdict[] = []
  const unknown: Verdict[] = []
  const no: Verdict[] = []
  for (const t of stops) {
    const verdict = judge(t, now)
    ;(verdict.why.length ? no : verdict.lacks.length ? unknown : yes).push(verdict)
  }
  const near = ({ t }: Verdict) => minutesOf(t, now) ?? Infinity
  yes.sort((a, b) => near(a) - near(b) || a.t.km - b.t.km)
  unknown.sort((a, b) => a.lacks.length - b.lacks.length || b.t.share - a.t.share || a.t.km - b.t.km)
  return { yes, unknown, no }
}

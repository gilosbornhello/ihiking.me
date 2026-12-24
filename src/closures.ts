import list from '../data/closures.json'

// Routes known to be shut, each with the notice that says so. A route that is not listed
// is not known to be open, so nothing is said about it. scripts/audit.ts checks the list,
// scripts/closures.mjs adds to it.
export type Closure = {
  id: string
  kind: 'closed' | 'temporary' | 'seasonal'
  // What is shut, in a few characters: 进山公路, 景区.
  what: string
  // Only when it is not simply shut: 暂停接待, 禁止车辆通行.
  act?: string
  // Null when it is not known. A date that is only that of the report is not the start.
  since: string | null
  // The last date the notice gives, if it gives one.
  until?: string
  // The part of the year, for seasonal only: 每年 6 月到 10 月. Whether it is shut today is not worked out.
  when?: string
  checked: string
  note: string
  source: string
  url: string
}
// The site loads only this much with its first page. The words and the notice come with
// the file of the route (see vite.config.ts and detail in routes.ts).
export type Brief = Pick<Closure, 'id' | 'kind' | 'what' | 'act' | 'since' | 'until' | 'when' | 'checked'>
export const short = ({ id, kind, what, act, since, until, when, checked }: Brief): Brief => ({ id, kind, what, act, since, until, when, checked })

const kinds = ['closed', 'temporary', 'seasonal']
// The strictest first.
export const closuresOf = (id: string) =>
  (list as Brief[])
    .filter((c) => c.id === id)
    .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind))
const today = (now: number) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10)
// Past the last date of the notice it is not known to be shut, nor to be open again.
const over = (c: Brief, now: number) => Boolean(c.until) && today(now) > c.until!
const day = (date: string) => date.split('-').slice(1).map(Number).join(' 月 ') + ' 日'
const mountain = '整片山'

// A few characters for lists and shared words, empty for every other route.
export function closureTag(id: string, now = Date.now()) {
  const [c] = closuresOf(id)
  if (!c) return ''
  if (c.kind === 'closed') return c.what === mountain ? '已封山' : '有封闭'
  if (over(c, now)) return '封闭未核对'
  // The walk itself may still be open at other hours or to other visitors.
  if (c.act) return '有限制'
  return c.kind === 'temporary' ? '临时封闭' : '季节性封闭'
}
// One sentence for one entry. Asked for when the page is open, not kept from the build.
export function closureSentence(c: Brief, now = Date.now()) {
  if (c.kind === 'closed') return c.what === mountain ? '已封山，禁止进入' : `${c.what}已${c.act ?? '封闭'}`
  if (c.kind === 'seasonal') return `${c.what}${/^\d/.test(c.when!) ? ' ' : ''}${c.when}${c.act ?? '关闭'}`
  // The year only when it is not that of the check.
  const date = (d: string) => (d.slice(0, 4) === c.checked.slice(0, 4) ? '' : `${d.slice(0, 4)} 年 `) + day(d)
  const end = c.until && `公告写到 ${date(c.until)}`
  if (over(c, now)) return `${c.what}：${end}，是否恢复没有核对`
  if (!c.since) return `${c.what}${c.act ?? '临时封闭'}，${end ? '起始日期未知，' + end : '起始和恢复日期未知'}`
  return `${c.what} ${date(c.since)}起${c.act ?? '临时封闭'}，${end || '恢复时间未知'}`
}
// The strictest one, for the page of the route. Empty for a route that is not listed.
export function closureLine(id: string, now = Date.now()) {
  const [c] = closuresOf(id)
  return c ? closureSentence(c, now) : ''
}
// When somebody last looked, or that nobody has for more than thirty days. In Beijing time.
export function closureChecked({ checked }: Brief, now = Date.now()) {
  const days = (Date.parse(today(now)) - Date.parse(checked)) / 86400e3
  return days > 30 ? '这条提醒已超过一个月没有核对' : day(checked) + '核对'
}

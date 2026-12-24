import list from '../data/closures.json'

// Routes known to be shut, each with the notice that says so. A route that is not listed
// is not known to be open, so nothing is said about it. scripts/audit.ts checks the list,
// scripts/closures.mjs adds to it.
export type Closure = {
  id: string
  kind: 'closed' | 'temporary' | 'seasonal'
  // What is shut, in a few characters: 进山公路, 景区.
  what: string
  since: string | null
  checked: string
  note: string
  source: string
  url: string
}
// The site loads only this much with its first page. The words and the notice come with
// the file of the route (see vite.config.ts and detail in routes.ts).
export type Brief = Pick<Closure, 'id' | 'kind' | 'what' | 'since' | 'checked'>
export const short = ({ id, kind, what, since, checked }: Brief): Brief => ({ id, kind, what, since, checked })

const kinds = ['closed', 'temporary', 'seasonal']
// The strictest first.
export const closuresOf = (id: string) =>
  (list as Brief[])
    .filter((c) => c.id === id)
    .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind))
const day = (date: string) => date.split('-').slice(1).map(Number).join(' 月 ') + ' 日'
const mountain = '整片山'

// A few characters for lists and shared words, empty for every other route.
export function closureTag(id: string) {
  const [c] = closuresOf(id)
  if (!c) return ''
  if (c.kind === 'closed') return c.what === mountain ? '已封山' : '有封闭'
  return c.kind === 'temporary' ? '临时封闭' : '季节性封闭'
}
// One sentence for the page of the route.
export function closureLine(id: string) {
  const [c] = closuresOf(id)
  if (!c) return ''
  if (c.kind === 'closed') return c.what === mountain ? '已封山，禁止进入' : c.what + '已封闭'
  if (c.kind === 'seasonal') return c.what + '有季节性封闭，出发前看当地公告'
  const year = c.since!.slice(0, 4)
  return `${c.what} ${year === c.checked.slice(0, 4) ? '' : year + ' 年 '}${day(c.since!)}起临时封闭，恢复时间未知`
}
// When somebody last looked, or that nobody has for more than thirty days. In Beijing time.
export function closureChecked({ checked }: Brief, now = Date.now()) {
  const days = Math.floor((now + 8 * 3600e3) / 86400e3) - Date.parse(checked) / 86400e3
  return days > 30 ? '这条提醒已超过一个月没有核对' : day(checked) + '核对'
}

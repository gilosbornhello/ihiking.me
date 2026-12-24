import list from '../data/closures.json'

// Routes known to be shut, each with the notice that says so. A route that is not listed
// is not known to be open, so nothing is said about it. scripts/audit.ts checks the list.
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
const kinds = ['closed', 'temporary', 'seasonal']
// The strictest first.
export const closuresOf = (id: string) =>
  (list as Closure[])
    .filter((c) => c.id === id)
    .sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind))
const day = (date: string) => date.split('-').slice(1).map(Number).join(' 月 ') + ' 日'

// A few characters for lists and shared words, empty for every other route.
export function closureTag(id: string) {
  const [c] = closuresOf(id)
  return c ? { closed: '已封山', temporary: '临时封闭', seasonal: '季节性封闭' }[c.kind] : ''
}
// One sentence for the page of the route.
export function closureLine(id: string) {
  const [c] = closuresOf(id)
  if (!c) return ''
  if (c.kind === 'closed') return '已封山，禁止进入'
  if (c.kind === 'seasonal') return `${c.what}有季节性封闭，出发前看当地公告`
  return `${c.what} ${day(c.since!)}起临时封闭，恢复时间未知`
}

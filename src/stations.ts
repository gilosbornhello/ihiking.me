import registry from '../data/stations.json'
import { closureTag } from './closures'
import { coverageOf, hasMedia } from './places'
import { km, meters } from './icons'
import type { Trail } from './model'
import { outlinksFor, stopsFor } from './panoramas'
import type { Detail } from './routes'

// Links name a station by an id that never changes. Links shared earlier used
// its number in the list, so data/stations.json keeps every number as it was
// when the ids were introduced. Only ever append there.
export type Kind = 'real' | '360'
const registered = registry as unknown as Record<
  string,
  { real: [id: string, metres: number][]; '360': string[] } | undefined
>
const ids = (trail: string, kind: Kind) =>
  registered[trail]?.[kind].map((s) => (typeof s === 'string' ? s : s[0]))
// The whole file name. Panoramas have a UUID, whose last digits alone are not unique.
export const photoId = (src: string) => 'p' + /([a-f0-9-]+)\.webp$/.exec(src)?.[1]
const spherical = (id: string) => id.includes('-')

// The number an id had, or the value itself when it is not an id of this list.
export function numberOf(trail: string, kind: Kind, spot: string | null) {
  const index = ids(trail, kind)?.indexOf(spot ?? '') ?? -1
  return index < 0 ? spot : String(index + 1)
}
// What a new link calls the station. A route not registered yet keeps numbers.
export const spotOf = (trail: string, id: string, index: number) =>
  registered[trail] ? id : String(index + 1)
// Where a station from a link, new or old, is in the list shown now.
export function indexOf(trail: string, kind: Kind, spot: string | null, shown: string[]) {
  const number = Number(numberOf(trail, kind, spot)) - 1
  const known = ids(trail, kind)
  return known ? shown.indexOf(known[number]) : shown[number] ? number : -1
}

// The longest stretch between neighbouring pictures, counting both ends.
function longestGap(metres: number[], length: number) {
  const edges = [0, ...metres, length].sort((a, b) => a - b)
  let gap = [0, 0]
  edges.forEach((to, i) => {
    if (i && to - edges[i - 1] > gap[1] - gap[0]) gap = [edges[i - 1], to]
  })
  return gap.map((m) => (m / 1000).toFixed(2)).join('–') + ' km'
}
// Where the pictures along a registered route were taken, and its longest gap.
export function coverage(trail: string, length: number) {
  const real = registered[trail]?.real
  if (!real) return
  const photos = real.filter(([id]) => !spherical(id)).map((s) => s[1])
  const spheres = real.filter(([id]) => spherical(id)).map((s) => s[1])
  spheres.push(...(stopsFor(trail) ?? []).flatMap((s) => s.metres ?? []))
  const gap = longestGap([...photos, ...spheres], length)
  return { photos, spheres, gap, empty: !photos.length && !spheres.length }
}

// 65 km on a grid of 146 m: the track catches the slopes beside it, and the ascent comes
// out about 30 % too high. data/verified.json says so to the reader.
export const coarse = new Set(['bonan'])
// The ascent as shown, or nothing when it is not known: on nearly flat routes it is
// within the error of the elevation. Never read t.ascent for display or comparison.
export const climb = (t: Trail) =>
  t.peak - t.low < 50 || coarse.has(t.id) ? '' : meters(t.ascent)

// How long and how hard the route is, and its longest stretch without pictures.
// The route page, the viewers, the shared pages and the words sent with a link
// all read these, so they cannot disagree.
export function figures(t: Trail) {
  const views = coverage(t.id, t.length)
  return {
    length: km(t.length),
    ascent: climb(t),
    gap: views && !views.empty ? views.gap : '',
  }
}
// The words that travel with a link.
const effort = (ascent: string) => (ascent ? `爬升约 ${ascent} m` : '爬升未知')
export function headline(t: Trail) {
  const { length, ascent } = figures(t)
  return [t.name, closureTag(t.id), `本段 ${length} km`, effort(ascent)].filter(Boolean).join(' · ')
}
const none = '整段没有站内实景'
export function gapLine(t: Trail) {
  const { gap } = figures(t)
  return gap ? '没有实拍最长一段 ' + gap : hasMedia(t) ? '' : none
}
// What the route page says next to the view buttons when none of them shows a picture.
// Only works on other sites make it a button.
export function absence(t: Trail) {
  if (hasMedia(t)) return ''
  const links = outlinksFor(t.id).length
  return links
    ? `<button data-act="outside" title="查看原网站上的周边画面">${none} · 外链 ${links}</button>`
    : `<span class="no-views">${none}</span>`
}
// Opens the sources window. 待核 takes the place of 来源, so the button keeps its size.
export function sourcesButton(t: Detail, arrow = '') {
  const label = `${coverageOf(t)} · ${t.doubtful ? '待核' : '来源'}`
  const about = t.doubtful ? `title="查看待核原因与来源" aria-label="${label}，查看待核原因与来源"` : 'title="查看范围与来源"'
  return `<button data-act="sources" ${about}>${label}${arrow}</button>`
}
// The line under the profile. A route with pictures but no known distances gets none.
export function profileNote(t: Trail) {
  const { gap } = figures(t)
  if (gap) return `最长无实拍 ${gap} · 位置按拍摄坐标推算`
  return hasMedia(t) ? '' : none + '，剖面无标记'
}
// The browser title while a viewer is open. Nearby views have no distance.
export const viewTitle = (t: Trail, kind: string, position?: number) =>
  `${t.name} · ${kind}` + (position == null ? '' : ` 本段约 ${((position * t.length) / 1000).toFixed(2)} km`)
export const shareText = (t: Trail) => [headline(t), gapLine(t)].filter(Boolean).join('。') + '。'
export const replies = ['去', '不去', '换一条', '还不确定']
export function replyText(t: Trail, reply: string) {
  const { length, ascent } = figures(t)
  const shut = closureTag(t.id)
  return `我看完${t.name}（${shut && shut + '，'}本段 ${length} km，${effort(ascent)}）：${reply}`
}
// The heading line of a viewer opened from a shared link.
export function facts(t: Trail) {
  const { length, ascent, gap } = figures(t)
  return `<p class="facts"><span>本段 ${length} km${ascent && ` · 爬升约 ${ascent} m`}</span>${gap && `<span>没有实拍最长一段 ${gap}</span>`}</p>`
}

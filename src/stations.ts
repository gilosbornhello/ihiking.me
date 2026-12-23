import registry from '../data/stations.json'
import { km, meters } from './icons'
import type { Trail } from './model'
import { stopsFor } from './panoramas'

// Links name a station by an id that never changes. Links shared earlier used
// its number in the list, so data/stations.json keeps every number as it was
// when the ids were introduced. Never reorder or remove an entry there.
export type Kind = 'real' | '360'
const registered = registry as unknown as Record<
  string,
  { real: [id: string, metres: number][]; '360': string[] } | undefined
>
const ids = (trail: string, kind: Kind) =>
  registered[trail]?.[kind].map((s) => (typeof s === 'string' ? s : s[0]))
export const photoId = (src: string) => 'p' + /(\d+)\.webp$/.exec(src)?.[1]

// The number an id had, or the value itself when it is not an id of this list.
export function numberOf(trail: string, kind: Kind, spot: string | null) {
  const index = ids(trail, kind)?.indexOf(spot ?? '') ?? -1
  return index < 0 ? spot : String(index + 1)
}
// What a new link calls the station. Routes without registered ids keep numbers.
export const spotOf = (trail: string, id: string, index: number) =>
  registered[trail] ? id : String(index + 1)
// Where a station from a link, new or old, is in the list shown now.
export function indexOf(trail: string, kind: Kind, spot: string | null, shown: string[]) {
  const number = Number(numberOf(trail, kind, spot)) - 1
  const known = ids(trail, kind)
  return known ? shown.indexOf(known[number]) : shown[number] ? number : -1
}

// Where the pictures along a registered route were taken, and its longest gap.
export function coverage(trail: string, length: number) {
  const photos = registered[trail]?.real.map(([, metres]) => metres)
  if (!photos) return
  const spheres = (stopsFor(trail) ?? []).flatMap((s) => s.metres ?? [])
  const edges = [0, ...photos, ...spheres, length].sort((a, b) => a - b)
  let gap = [0, 0]
  edges.forEach((to, i) => {
    if (i && to - edges[i - 1] > gap[1] - gap[0]) gap = [edges[i - 1], to]
  })
  const text = gap.map((m) => (m / 1000).toFixed(2)).join('–') + ' km'
  return { photos, spheres, gap: text, empty: !photos.length && !spheres.length }
}

// How long and how hard the route is, and its longest stretch without pictures.
// The route page and the viewers both read these, so they cannot disagree.
export function figures(t: Trail) {
  const views = coverage(t.id, t.length)
  return {
    length: km(t.length),
    ascent: t.peak - t.low < 50 ? '' : meters(t.ascent),
    gap: views && !views.empty ? views.gap : '',
  }
}
// The heading line of a viewer opened from a shared link.
export function facts(t: Trail) {
  const { length, ascent, gap } = figures(t)
  return `<p class="facts"><span>本段 ${length} km${ascent && ` · 爬升约 ${ascent} m`}</span>${gap && `<span>没有实拍最长一段 ${gap}</span>`}</p>`
}

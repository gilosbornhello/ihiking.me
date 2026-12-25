import closures from '../data/closures.json'
import type { Closure } from './closures'
import { companionOf, coverageOf, domestic } from './places'
import { sample, type Trail } from './model'

// The catalogue as the site loads it: one small index for lists, search and the
// globe, and one file per route with everything else. vite.config.ts writes both
// from public/catalog.json, which stays in the build for older pages. There, coverage
// has only 全线 and 选段. Both files here carry the four kinds of coverageOf.
export type Detail = Trail & {
  // Place in the list of its half of the world, so that a shared route can say
  // so without the index.
  rank: [place: number, total: number]
  // Bytes of its satellite picture.
  picture: number
  // Full name of the second route drawn from the same start.
  mate?: string
  // The check at build time (scripts/audit.ts) found something a reader should know.
  doubtful?: boolean
  // Every notice that says it is shut, in full.
  closures?: Closure[]
}
const listed = [
  'id', 'name', 'region', 'place', 'country', 'description', 'coverage', 'approach',
  'lon', 'lat', 'length', 'ascent', 'peak', 'low', 'photoCount', 'panorama',
] as const
export const brief = (t: Trail) =>
  Object.fromEntries(
    listed
      .filter((key) => key in t)
      .map((key) => [key, key === 'coverage' ? coverageOf(t) : t[key]]),
  )
export function detail(t: Trail, trails: Trail[], picture: number, doubtful: boolean): Detail {
  const group = trails.filter((x) => domestic(x) === domestic(t))
  const mate = companionOf(t.id)
  const shut = (closures as Closure[]).filter((c) => c.id === t.id)
  return {
    ...t,
    coverage: coverageOf(t),
    rank: [group.indexOf(t) + 1, group.length],
    picture,
    mate: mate && trails.find((x) => x.id === mate.id)?.name,
    // Left out of the file when there is nothing to say.
    doubtful: doubtful || undefined,
    closures: shut.length ? shut : undefined,
  }
}

// A larger satellite picture waits until someone looks closer at a light map.
export const largestPicture = 150000

// A coarser terrain for the first sight of a shared route: the detailed grid, then
// the horizon, in one file. Distances along a track do not depend on the grid.
export const light = { samples: 160, horizon: 96 }
export function thin(data: Int16Array, size: number) {
  const n = Math.sqrt(data.length)
  return Int16Array.from({ length: size * size }, (_, i) =>
    Math.round(
      sample(data, n, (i % size) / (size - 1) - 0.5, Math.floor(i / size) / (size - 1) - 0.5),
    ),
  )
}
export function pack(terrain: Int16Array, horizon: Int16Array) {
  const all = new Int16Array(light.samples ** 2 + light.horizon ** 2)
  all.set(thin(terrain, light.samples))
  all.set(thin(horizon, light.horizon), light.samples ** 2)
  return new Uint8Array(all.buffer)
}
export function unpack(all: Int16Array) {
  const split = light.samples ** 2
  if (all.length !== split + light.horizon ** 2) throw Error('轻地形不完整')
  return { data: all.slice(0, split), broad: all.slice(split) }
}

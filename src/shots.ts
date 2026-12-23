// Picks the stretches worth filming, on this device and without a trained model:
// features of the route are clustered with k-medoids, and each cluster is shown by
// its most typical stretch. The same route always gives the same choice.
import { at, clamp, sample, type Point, type Trail } from './model'
import { figures } from './stations'

// What the last picture says. The route shown may be a part of a longer one.
export function ending(t: Trail) {
  const { length, ascent } = figures(t)
  return [`本段 约 ${length} km`, ascent ? `估算爬升 ${ascent} m` : '爬升未知']
}

export type Stretch = {
  progress: number
  metres: number
  altitude: number
  slope: number
  // Radians turned per 100 m, and metres above the ground on both sides.
  turn: number
  ridge: number
}
export type Pick = Stretch & { reason: string; share: number }

export function stretches(t: Trail, path: Point[], data: Int16Array): Stretch[] {
  const length = path.at(-1)!.distance
  const n = Math.round(clamp(length / 250, 12, 48))
  const near = 1 / n / 2
  const side = Math.max(t.step * 6, 60) / t.size
  return Array.from({ length: n }, (_, i) => {
    const progress = 0.04 + (0.92 * (i + 0.5)) / n
    const p = Array.from({ length: 9 }, (_, k) => at(path, progress + near * (k / 4 - 1)))
    const [a, mid, b] = [p[0], p[4], p[8]]
    const run = b.distance - a.distance
    let turned = 0
    for (let k = 1; k < 8; k++) {
      const from = Math.atan2(p[k].z - p[k - 1].z, p[k].x - p[k - 1].x)
      const to = Math.atan2(p[k + 1].z - p[k].z, p[k + 1].x - p[k].x)
      turned += Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)))
    }
    const along = Math.hypot(b.x - a.x, b.z - a.z) || 1
    const [nx, nz] = [(-(b.z - a.z) / along) * side, ((b.x - a.x) / along) * side]
    const beside = [1, -1].map((s) => sample(data, t.samples, mid.x + s * nx, mid.z + s * nz))
    return {
      progress,
      metres: mid.distance,
      altitude: p.reduce((s, q) => s + q.altitude, 0) / 9,
      slope: (b.altitude - a.altitude) / run,
      turn: (turned / run) * 100,
      ridge: mid.altitude - Math.max(...beside),
    }
  })
}

// Small differences of a level route must not count as much as those of a mountain.
const floors = { altitude: 25, slope: 0.04, turn: 0.35, ridge: 8 }
type Feature = keyof typeof floors
const features = Object.keys(floors) as Feature[]
export function vectors(list: Stretch[]) {
  const scales = features.map((key) => {
    const mean = list.reduce((s, r) => s + r[key], 0) / list.length
    const spread = Math.sqrt(list.reduce((s, r) => s + (r[key] - mean) ** 2, 0) / list.length)
    return { key, mean, spread: Math.max(spread, floors[key]) }
  })
  return list.map((r) => [
    ...scales.map(({ key, mean, spread }) => (r[key] - mean) / spread),
    (r.progress - 0.5) * 2.4,
  ])
}

// Partitioning around medoids. Ties go to the earlier stretch.
export function medoids(points: number[][], k: number) {
  const d = points.map((a) => points.map((b) => Math.hypot(...a.map((v, i) => v - b[i]))))
  const cost = (set: number[]) => d.reduce((s, row) => s + Math.min(...set.map((m) => row[m])), 0)
  const all = points.map((_, i) => i)
  let chosen: number[] = []
  const best = (sets: number[][], from = Infinity) => {
    let least = from
    for (const set of sets) {
      const c = cost(set)
      if (c < least - 1e-9) [chosen, least] = [set, c]
    }
    return least
  }
  while (chosen.length < Math.min(k, points.length)) {
    const base = chosen
    best(all.filter((i) => !base.includes(i)).map((i) => [...base, i]))
  }
  for (let least = cost(chosen); ; ) {
    const base = chosen
    const swaps = base.flatMap((_, j) => all.filter((i) => !base.includes(i)).map((i) => base.map((m, x) => (x === j ? i : m))))
    const next = best(swaps, least)
    if (next >= least) break
    least = next
  }
  chosen = [...chosen].sort((a, b) => a - b)
  const sizes = chosen.map(() => 0)
  for (const row of d) {
    const near = chosen.map((m) => row[m])
    sizes[near.indexOf(Math.min(...near))]++
  }
  return { chosen, sizes }
}

const words: Record<Feature, [string, string]> = {
  altitude: ['地势较高', '地势较低'],
  slope: ['上坡', '下坡'],
  turn: ['弯道较多', '走向较直'],
  ridge: ['高出两侧的山脊', '两侧较高的谷地'],
}
export function choose(t: Trail, path: Point[], data: Int16Array) {
  const list = stretches(t, path, data)
  const rows = vectors(list)
  const { chosen, sizes } = medoids(rows, 3)
  const heights = list.map((r) => r.altitude)
  const level = Math.max(...heights) - Math.min(...heights) < 50
  const picks: Pick[] = chosen.map((i, n) => {
    const own = rows[i].slice(0, features.length).map((v, j) => [Math.abs(v), v, j])
    const [size, value, j] = own.reduce((a, b) => (b[0] > a[0] ? b : a))
    let reason = size < 0.35 ? '本段的典型路段' : words[features[j]][value > 0 ? 0 : 1]
    // A slope is called by what it is, not by how it compares with the rest.
    if (size >= 0.35 && features[j] === 'slope')
      reason = Math.abs(list[i].slope) < 0.03 ? '坡度平缓' : list[i].slope > 0 ? '上坡' : '下坡'
    if (size >= 0.35 && features[j] === 'ridge' && value > 0 && list[i].ridge < 3) reason = '侧面开阔'
    return { ...list[i], reason, share: sizes[n] / list.length }
  })
  return { picks, level, count: list.length }
}

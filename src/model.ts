export type LonLat = [number, number]
export type RecordData = {
  id: string
  name: string
  region: string
  place: string
  country: string
  description: string
  coverage: string
  source: string
  sha256: string
  crs: string
  license: string
  retrievedAt: string
  approach?: boolean
  photoCount?: number
  panorama?: boolean
}
export type Terrain = {
  lon: number
  lat: number
  size: number
  min: number
  max: number
  samples: number
  step: number
}
export type Trail = RecordData &
  Terrain & {
    length: number
    ascent: number
    peak: number
    low: number
    imagery: boolean
    profile: number[]
  }
export type Point = { x: number; z: number; altitude: number; distance: number }
export const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(n, hi))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// Local x is east, z is south. The grid includes both exterior sample points.
export function project([lon, lat]: LonLat, t: Terrain) {
  const scale = 111195 / t.size
  return { x: (lon - t.lon) * scale * Math.cos((t.lat * Math.PI) / 180), z: (t.lat - lat) * scale }
}

export function sample(data: Int16Array, n: number, x: number, z: number) {
  const u = clamp(x + 0.5) * (n - 1),
    v = clamp(z + 0.5) * (n - 1)
  const i = Math.min(n - 2, Math.floor(u)),
    j = Math.min(n - 2, Math.floor(v))
  const idx = i + j * n
  return lerp(
    lerp(data[idx], data[idx + 1], u - i),
    lerp(data[idx + n], data[idx + n + 1], u - i),
    v - j,
  )
}

// Height of the drawn relief: the detailed grid, then the coarser horizon data.
export function surface(
  data: Int16Array,
  n: number,
  horizon: Int16Array | undefined,
  x: number,
  z: number,
) {
  const height = sample(data, n, x, z)
  const k = horizon ? clamp((Math.max(Math.abs(x), Math.abs(z)) - 0.475) * 40) : 0
  return k > 0 ? lerp(height, sample(horizon!, Math.sqrt(horizon!.length), x / 3, z / 3), k) : height
}

// With horizon data, a second route may continue beyond the detailed grid.
export function trace(points: LonLat[], t: Terrain, data: Int16Array, horizon?: Int16Array) {
  if (data.length !== t.samples ** 2 || points.length < 2) throw Error('地形或线路数据不完整')
  const path: Point[] = []
  for (const ll of points) {
    const { x, z } = project(ll, t)
    if (!Number.isFinite(x + z) || Math.max(Math.abs(x), Math.abs(z)) > (horizon ? 1.5 : 0.5))
      throw Error('线路在地形范围之外')
    const prev = path.at(-1)
    const dist = prev ? Math.hypot(x - prev.x, z - prev.z) * t.size : 0
    if (prev && dist === 0) continue
    // Densify each existing segment to follow the terrain, preserving OSM vertices.
    const steps = Math.max(1, Math.ceil(dist / (t.step * 0.65)))
    for (let k = 1; k <= steps; k++) {
      const a = prev ? lerp(prev.x, x, k / steps) : x
      const b = prev ? lerp(prev.z, z, k / steps) : z
      path.push({
        x: a,
        z: b,
        distance: (prev?.distance ?? 0) + (dist * k) / steps,
        altitude: surface(data, t.samples, horizon, a, b),
      })
    }
  }
  if (path.length < 2) throw Error('线路长度为零')
  return path
}

export function at(path: Point[], progress: number): Point {
  const distance = clamp(progress) * path.at(-1)!.distance
  let lo = 0,
    hi = path.length - 1
  while (hi - lo > 1) {
    const i = (lo + hi) >> 1
    if (path[i].distance < distance) lo = i
    else hi = i
  }
  const a = path[lo],
    b = path[hi],
    f = (distance - a.distance) / (b.distance - a.distance)
  return {
    x: lerp(a.x, b.x, f),
    z: lerp(a.z, b.z, f),
    altitude: lerp(a.altitude, b.altitude, f),
    distance,
  }
}

export function stats(path: Point[]) {
  const length = path.at(-1)!.distance
  const elevations = path.map((p) => p.altitude)
  const profile = Array.from({ length: 201 }, (_, i) => Math.round(at(path, i / 200).altitude))
  // Average in a 60 m window and count positive differences at ~30 m intervals.
  // This limits spurious ascent from noisy or unevenly spaced samples.
  const count = Math.max(1, Math.ceil(length / 30))
  let ascent = 0,
    prev = path[0].altitude
  for (let i = 1; i <= count; i++) {
    const alt =
      i === count
        ? path.at(-1)!.altitude
        : (at(path, (i - 1) / count).altitude +
            2 * at(path, i / count).altitude +
            at(path, (i + 1) / count).altitude) *
          0.25
    ascent += Math.max(0, alt - prev)
    prev = alt
  }
  return {
    length,
    ascent: Math.round(ascent),
    peak: Math.round(Math.max(...elevations)),
    low: Math.round(Math.min(...elevations)),
    profile,
  }
}

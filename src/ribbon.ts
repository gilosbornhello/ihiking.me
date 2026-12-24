import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { Relief } from './director'
import type { Point } from './model'

/**
 * The track laid on the ground as a flat band. It turns where the walker turns, and is cut
 * finely enough to follow the ground. In a sharp bend it lies over itself, so its material
 * must paint every pixel only once.
 */
export function band(path: Point[], place: (d: number) => { x: number; z: number }, relief: Relief, width: number, lift: number) {
  const position: number[] = [],
    index: number[] = []
  const parts = 6
  const length = path.at(-1)!.distance
  let run = 0
  path.forEach((p, i) => i && (run += Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z)))
  const count = Math.ceil((run / width) * parts)
  const spots = Array.from({ length: count + 1 }, (_, i) => place((i / count) * length))
  spots.forEach((p, i) => {
    const a = spots[Math.max(0, i - 1)],
      b = spots[Math.min(count, i + 1)]
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1
    for (let j = 0; j <= parts; j++) {
      const s = (j / parts - 0.5) * width
      const x = p.x - ((b.z - a.z) / l) * s,
        z = p.z + ((b.x - a.x) / l) * s
      position.push(x, relief(x, z) + lift, z)
      if (!i || !j) continue
      const k = i * (parts + 1) + j
      index.push(k - parts - 2, k - 1, k - parts - 1, k - parts - 1, k - 1, k)
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setIndex(index)
  return g
}

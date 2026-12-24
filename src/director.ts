// Camera and walker of the film, as a function of time. No drawing happens here.
// Lengths are shares of the map width. The figure is enlarged, as in the map itself.
import { Vector3 } from 'three'
import { ground } from './footpath'
import { at, clamp, lerp, surface, type Point, type Trail } from './model'

export const tall = 0.01
// One gait cycle covers four times the reach of a leg, so planted feet do not slide.
const cycle = 0.52 * tall
const cadence = 0.95
export const fov = 34
export const aspect = 9 / 16

export type Relief = (x: number, z: number) => number
// Heights of the triangles that are drawn, including the blend into the horizon.
export function reliefOf(t: Trail, data: Int16Array, broad?: Int16Array): Relief {
  const middle = (t.low + t.peak) / 2
  const scale = t.size / clamp((t.size * 0.15) / (t.max - t.min || 1), 1, 4.5)
  return (x, z) => {
    const inside = Math.max(Math.abs(x), Math.abs(z)) < 0.47
    const height = inside ? ground(data, t.samples, x, z) : surface(data, t.samples, broad, x, z)
    return (height - middle) / scale
  }
}

export type Kind = 'open' | 'back' | 'side' | 'end'
export type Shot = { kind: Kind; metres: number; seconds: number }
const seconds: Record<Kind, number> = { open: 3.4, back: 2.6, side: 2.6, end: 3.6 }
// Start, the chosen stretches in walking order, and the whole route at the end.
export function script(t: Trail, picks: { metres: number; ridge: number }[]): Shot[] {
  const top = picks.reduce((a, b) => (b.ridge > a.ridge ? b : a))
  return [
    { kind: 'open' as const, metres: 0 },
    ...picks.map((p) => ({ kind: p === top ? ('side' as const) : ('back' as const), metres: p.metres })),
    { kind: 'end' as const, metres: t.length },
  ].map((s) => ({ ...s, seconds: seconds[s.kind] }))
}

export type Frame = {
  shot: number
  // Time within the shot, from 0 to 1, and how far the last view has pulled back.
  part: number
  pull: number
  metres: number
  phase: number
  position: Vector3
  angle: number
  eye: Vector3
  target: Vector3
}
type Aim = { side: number; raise: number; turn: number }
const ease = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)

export function direct(t: Trail, path: Point[], relief: Relief, shots: Shot[]) {
  const length = path.at(-1)!.distance
  const metre = 1 / t.size
  const speed = (cycle * cadence) / metre
  // Corners of the track are rounded over about a third of the figure's height.
  const place = (d: number) => {
    let x = 0,
      z = 0
    for (let k = -3; k <= 3; k++) {
      const p = at(path, (d + (k / 3) * 0.35 * tall * t.size) / length)
      x += p.x / 7
      z += p.z / 7
    }
    return { x, z }
  }
  const heading = (d: number, reach = 0.5 * tall * t.size) => {
    for (let r = reach; r < length; r *= 2) {
      const a = place(clamp(d - r, 0, length)),
        b = place(clamp(d + r, 0, length))
      if (Math.hypot(a.x - b.x, a.z - b.z) > r * metre * 0.3) return Math.atan2(a.x - b.x, a.z - b.z)
    }
    return 0
  }
  const level = (d: number) => {
    let y = 0
    for (let k = -3; k <= 3; k++) {
      const p = place(clamp(d + (k / 3) * 0.7 * tall * t.size, 0, length))
      y += relief(p.x, p.z) / 7
    }
    return y
  }
  const whole = overview(path, relief)
  const plans = shots.map((s) => {
    const span = Math.min(length * 0.9, speed * s.seconds)
    const from = clamp(s.metres - span / 2, 0, length - span)
    const course = heading(from + span / 2, Math.max(span / 2, 0.5 * tall * t.size))
    return { ...s, from, span, course, aim: { side: 1, raise: 0, turn: 0 } as Aim }
  })
  type Plan = (typeof plans)[number]

  function view(s: Plan, u: number, aim: Aim) {
    const d = s.from + s.span * u
    const f = ease(u)
    const p = place(d)
    const [turn, up, away, look] = {
      open: [Math.PI - lerp(0.3, 0.62, f), lerp(0.03, 0.12, f), lerp(1.35, 2.6, f), lerp(0.84, 0.56, f)],
      back: [lerp(0.4, 0.12, f), lerp(0.24, 0.19, f), lerp(3.3, 2.7, f), 0.56],
      side: [lerp(1.85, 1.35, f), lerp(0.1, 0.13, f), lerp(3.7, 3.1, f), 0.55],
      end: [0.3, 0.34, 4, 0.55],
    }[s.kind]
    const azimuth = s.course + aim.turn + aim.side * turn
    const target = new Vector3(p.x, level(d) + look * tall, p.z)
    const spot = (yaw: number, pitch: number, r: number, to: Vector3) =>
      new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
        .multiplyScalar(r)
        .add(to)
    if (s.kind !== 'end') return { d, target, pull: 0, eye: spot(azimuth, up + aim.raise, away * tall, target) }
    // Pull back evenly to the eye: the distance grows by the same factor all along.
    const g = ease(clamp((u - 0.12) / 0.78))
    const near = away * tall
    const r = near * (whole.distance / near) ** g
    const pull = (r - near) / (whole.distance - near)
    const yaw = Math.atan2(Math.sin(whole.yaw - azimuth), Math.cos(whole.yaw - azimuth))
    const back = Math.abs(yaw) > Math.PI / 2 ? yaw - Math.sign(yaw) * Math.PI : yaw
    target.lerp(whole.center, pull)
    return { d, target, pull, eye: spot(azimuth + back * g, lerp(up + aim.raise, whole.pitch, g), r, target) }
  }
  // Ground between the camera and the figure, or too close below the camera.
  function blocked(s: Plan, aim: Aim) {
    let bad = 0
    for (let k = 0; k <= 10; k++) {
      const { d, eye, pull } = view(s, k / 10, aim)
      if (eye.y < relief(eye.x, eye.z) + 0.3 * tall) bad += 3
      if (pull > 0.25) continue
      const p = place(d)
      const y = relief(p.x, p.z)
      for (const h of [0.3, 0.9])
        for (let i = 1; i < 40; i++) {
          const q = i / 40
          const x = lerp(p.x, eye.x, q),
            z = lerp(p.z, eye.z, q)
          if (lerp(y + h * tall, eye.y, q) < relief(x, z) + 0.02 * tall) {
            bad++
            break
          }
        }
    }
    return bad
  }
  for (const s of plans) {
    let least = Infinity
    search: for (const raise of [0, 0.1, 0.2, 0.32, 0.46, 0.62, 0.8])
      for (const turn of [0, 0.3, -0.3])
        for (const side of [1, -1]) {
          const aim = { side, raise, turn }
          const bad = blocked(s, aim)
          if (bad < least) [s.aim, least] = [aim, bad]
          if (!bad) break search
        }
  }

  const duration = plans.reduce((n, s) => n + s.seconds, 0)
  function frame(time: number): Frame {
    let shot = 0,
      start = 0
    while (shot < plans.length - 1 && time >= start + plans[shot].seconds) start += plans[shot++].seconds
    const s = plans[shot]
    const part = clamp((time - start) / s.seconds)
    const { d, eye, target, pull } = view(s, part, s.aim)
    const angle = heading(d)
    const phase = (d * metre) / cycle
    const p = place(d)
    // Stand on the lower foot. The other leg bends to its own height, up to 0.3.
    const beside = placer(p, angle, relief)
    const reach = 0.13 * Math.cos(phase * Math.PI * 2)
    const sway = 0.017 * Math.sin(phase * Math.PI * 2)
    const feet = [beside(sway - 0.054, reach), beside(sway + 0.054, -reach)]
    const y = Math.max(Math.min(...feet), Math.max(...feet) - 0.3 * tall)
    return { shot, part, pull, metres: d, phase, position: new Vector3(p.x, y, p.z), angle, eye, target }
  }
  return { duration, shots: plans, frame, place }
}
function placer(p: { x: number; z: number }, angle: number, relief: Relief) {
  const sin = Math.sin(angle) * tall,
    cos = Math.cos(angle) * tall
  return (x: number, z: number) => relief(p.x + x * cos + z * sin, p.z - x * sin + z * cos)
}
// Height of the ground beside the figure, in standing heights above its base.
export function footing({ position, angle }: Pick<Frame, 'position' | 'angle'>, relief: Relief) {
  const height = placer(position, angle, relief)
  return (x: number, z: number) => clamp((height(x, z) - position.y) / tall, -0.3, 0.3)
}

// A view from above that shows the route as large as an upright picture allows.
function overview(path: Point[], relief: Relief) {
  const pitch = 0.92
  const high = Math.tan((fov * Math.PI) / 360),
    wide = high * aspect
  let best = { yaw: 0, pitch, distance: Infinity, center: new Vector3() }
  for (let k = 0; k < 36; k++) {
    const yaw = (k * Math.PI) / 36
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    let [x0, x1, z0, z1, y] = [Infinity, -Infinity, Infinity, -Infinity, 0]
    for (const p of path) {
      const x = cos * p.x - sin * p.z,
        z = sin * p.x + cos * p.z
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      z0 = Math.min(z0, z)
      z1 = Math.max(z1, z)
      y += relief(p.x, p.z) / path.length
    }
    const depth = (z1 - z0) / 2
    const fit = Math.max((x1 - x0) / 2 / wide, (depth * Math.sin(pitch)) / high / 0.72)
    const distance = Math.max(0.25, fit * 1.16 + depth * Math.cos(pitch) * 0.7)
    if (distance >= best.distance) continue
    const x = (x0 + x1) / 2,
      z = (z0 + z1) / 2
    best = { yaw, pitch, distance, center: new Vector3(cos * x + sin * z, y, cos * z - sin * x) }
  }
  return best
}

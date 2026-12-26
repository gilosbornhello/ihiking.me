import { clamp, type Point } from './model'

// Fit the projected trail into the space between the title, tools and altitude plot.
// Solve at the overview angle once per resize or route switch. User gestures remain free.
export function framing(
  w: number,
  h: number,
  path: Point[],
  height: (p: Point) => number,
  flat: boolean,
  other: Point[] = [],
  // Keep right of the words of the route on narrow landscape screens, marks included.
  beside = false,
  // The room a route with a notice has, in px, measured on the page. See Stage.room.
  room = { left: 0, top: 0, bottom: h },
  // Where that hides the circle of an end, the frame gives way at most this far.
  most = room,
  // Whether one of the two ends is hidden, circles of radius r, with the map this wide.
  hidden?: (ends: { x: number; y: number }[], r: number, width: number) => boolean,
  // Ends closer than this, in px, are drawn as one circle, that of the start.
  near = 0,
) {
  const ar = w / h,
    phone = w <= 760,
    vertical = ar < 0.9,
    landscape = h < 530 && ar > 1
  const first = path[0],
    last = path.at(-1)!
  const yaw = flat ? 0 : Math.atan2(first.z - last.z, last.x - first.x) - (vertical ? 1.15 : 0.66)
  const pitch = flat ? Math.PI / 2 : 0.72
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw)
  const tan = flat ? 0 : 2 * ar * Math.tan(Math.PI / 12)
  const projected = [...path, ...other].map((p) => {
    const d = sin * p.x + cos * p.z,
      y = height(p)
    return {
      x: cos * p.x - sin * p.z,
      y: ar * (Math.sin(pitch) * d - Math.cos(pitch) * y),
      front: tan * (Math.cos(pitch) * d + Math.sin(pitch) * y),
    }
  })
  const bounds = (width: number) => {
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity
    for (const p of projected) {
      if (width <= p.front) return null
      const x = p.x / (width - p.front),
        y = p.y / (width - p.front)
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(y, top)
      bottom = Math.max(y, bottom)
    }
    return { left, right, top, bottom }
  }
  // The words end 287 px from the left there. Below 567 px the map keeps some width instead.
  const free = landscape ? (beside && phone ? clamp(306 / w, 0.44, 0.54) : 0.44) : phone ? 0.12 : w < 1150 ? 0.425 : 0.365
  const x2 = phone ? 1 - 84 / w : Math.min(0.865, 1 - 119 / w)
  // On narrow landscape screens the avatar and film buttons end 133 px from the top.
  const high = landscape
    ? phone
      ? clamp(146 / h, 0.27, 0.5)
      : 0.27
    : phone
      ? Math.max(0.211, 200 / h)
      : Math.max(0.22, 137 / h)
  const low = landscape
    ? phone
      ? 0.79
      : 0.75
    : phone
      ? clamp(1 - (h <= 690 ? 273 : 333) / h, 0.5, 0.61)
      : Math.min(0.68, 1 - 208 / h)
  const solve = (x1: number, y1: number, y2: number) => {
    let lo = 0.35,
      hi = 4
    for (let i = 0; i < 14; i++) {
      const width = (lo + hi) / 2,
        b = bounds(width)
      if (!b || b.right - b.left > x2 - x1 || b.bottom - b.top > y2 - y1) lo = width
      else hi = width
    }
    // A second route may reach far beyond the terrain of the first.
    for (let i = 0; other.length && i < 40; i++) {
      const b = bounds(hi)
      if (b && b.right - b.left <= x2 - x1 && b.bottom - b.top <= y2 - y1) break
      hi *= 1.06
    }
    const b = bounds(hi)!
    return {
      width: hi,
      yaw,
      pitch,
      cx: (x1 + x2 - b.left - b.right) * 0.5,
      cy: (y1 + y2 - b.top - b.bottom) * 0.5,
    }
  }
  const usual = [Math.max(free, room.left / w), Math.max(high, room.top / h), Math.min(low, room.bottom / h)] as const
  const limit = [Math.max(usual[0], most.left / w), Math.max(usual[1], most.top / h), Math.min(usual[2], most.bottom / h)] as const
  const spot = (f: ReturnType<typeof solve>, p: (typeof projected)[number]) => ({
    x: (p.x / (f.width - p.front) + f.cx) * w,
    y: (p.y / (f.width - p.front) + f.cy) * h,
  })
  const ends = (f: ReturnType<typeof solve>) => [spot(f, projected[0]), spot(f, projected[path.length - 1])]
  const gap = ([a, b]: { x: number; y: number }[]) => Math.hypot(a.x - b.x, a.y - b.y)
  const plain = solve(...usual)
  const now = ends(plain),
    two = gap(now) >= near
  // The circles are 7.6 px with their edge.
  if (!hidden?.(two ? now : [now[0]], 7.6, plain.width)) return plain
  const clear = (f: ReturnType<typeof solve>, r: number) => {
    const next = ends(f)
    // Two circles stay two: a smaller route must not turn them into one.
    return !(two && gap(next) < near + 1) && !hidden(two ? next : [next[0]], r, f.width)
  }
  // How many px of the line are hidden, looked at about every 2 px.
  const line: ((typeof projected)[number] & { px: number })[] = []
  for (let i = 1, px = 0; i < path.length; i++) {
    const [a, c] = [projected[i - 1], projected[i]]
    px += gap([spot(plain, a), spot(plain, c)])
    if (px < 2 && i < path.length - 1) continue
    const n = Math.max(1, Math.round(px / 2))
    for (let k = 0.5; k < n; k++) {
      const mix = (key: 'x' | 'y' | 'front') => a[key] + ((c[key] - a[key]) * k) / n
      line.push({ x: mix('x'), y: mix('y'), front: mix('front'), px: px / n })
    }
    px = 0
  }
  const under = (f: typeof plain) => line.reduce((sum, p) => sum + (hidden([spot(f, p)], 1, f.width) ? p.px : 0), 0)
  const b = bounds(plain.width)!
  // With a little air around the circles if there is room for it.
  for (const r of [9, 7.6]) {
    // Give way on the left, above or below, by as little as shows both ends, and of these
    // the frame that keeps the route largest.
    let best: typeof plain | undefined
    for (const sides of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]])
      for (let k = 1; k <= 16; k++) {
        const [x1, y1, y2] = usual.map((u, i) => u + ((limit[i] - u) * sides[i] * k) / 16)
        const next = solve(x1, y1, y2)
        if (best && next.width >= best.width) break
        if (!clear(next, r)) continue
        best = next
        break
      }
    if (best && best.width < plain.width * 1.3) return best
    // On a small screen a smaller route may have no room for two circles, or become tiny. Then
    // it keeps its size and moves, by as little as shows both ends, down to the words at most.
    // No more of the line may be hidden than before, unless there is no such place.
    const moved = (fine: (f: typeof plain) => boolean) => {
      let shift = Infinity,
        found: typeof plain | undefined
      for (let y = 0; y <= (most.bottom / h - b.bottom - plain.cy) * h; y += 2)
        for (let x = Math.ceil((usual[0] - b.left - plain.cx) * w); x <= (x2 - b.right - plain.cx) * w; x += 2) {
          const next = { ...plain, cx: plain.cx + x / w, cy: plain.cy + y / h }
          if (Math.hypot(x, y) >= shift || !clear(next, r) || !fine(next)) continue
          found = next
          shift = Math.hypot(x, y)
        }
      return found
    }
    // Less by two looks at least: that is how far off the count may be.
    const enough = Math.max(0, under(plain) - 4)
    best = moved((f) => under(f) <= enough) ?? moved(() => true)
    if (best) return best
  }
  // Where nothing helps, the route stays as it is.
  return plain
}

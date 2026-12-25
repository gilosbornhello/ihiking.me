import { companionOf } from './places'
import { at, clamp, lerp, type Point, type Trail } from './model'

export type Pixel = { x: number; y: number; visible: boolean }
type Project = (p: Point) => Pixel
// Ends of a route closer than this on the screen are drawn as one, at the start.
export const NEAR = 90
const lime = '#d0fb62'
// A box marked as line is a piece of the dashed route, not a control or some text.
type Box = { left: number; right: number; top: number; bottom: number; line?: boolean }
// Below 360 px the usual places around an end may all be taken.
const narrow = (w: number) => w < 360
const hits = (a: Box, list: Box[]) =>
  list.some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)

// The other route from the same start: thinner, pale and dashed, under the current one.
export function drawCompanion(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  other: { path: Point[]; name: string },
  path: Point[],
  project: Project,
  following: boolean,
  avoid: Box[],
  // The legend names it as well, so the map may leave its name out.
  named: boolean,
) {
  const line = new Path2D()
  const dashes: Box[] = []
  let prev: Pixel | undefined
  for (const pt of other.path) {
    const p = project(pt)
    if (p.visible) {
      if (!following) {
        const from = prev ?? p
        const steps = Math.min(200, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / 4)) || 1
        for (let k = 1; k <= steps; k++) {
          const x = lerp(from.x, p.x, k / steps),
            y = lerp(from.y, p.y, k / steps)
          dashes.push({ left: x - 3, right: x + 3, top: y - 3, bottom: y + 3, line: true })
        }
      }
      if (prev) line.lineTo(p.x, p.y)
      else line.moveTo(p.x, p.y)
    }
    prev = p.visible ? p : undefined
  }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.setLineDash([8, 6])
  ctx.lineWidth = 5
  ctx.strokeStyle = '#10201cb0'
  ctx.stroke(line)
  ctx.lineWidth = 2.4
  ctx.strokeStyle = '#f2f6f4'
  ctx.stroke(line)
  ctx.setLineDash([])
  if (named && !following) {
    ctx.font = '600 12px Manrope, "PingFang SC", sans-serif'
    const text = '另一条 · ' + other.name
    const width = ctx.measureText(text).width + 16
    const ends = [project(path[0]), project(path.at(-1)!)]
    for (const f of [0.7, 0.55, 0.85, 0.4, 1, 0.25]) {
      const p = project(at(other.path, f))
      const box = { left: p.x + 10, right: p.x + 10 + width, top: p.y - 12, bottom: p.y + 12 }
      if (!p.visible || box.left < 5 || box.right > w - 70 || box.top < 100 || box.bottom > h - 60)
        continue
      if (hits(box, avoid)) continue
      if (ends.some((e) => Math.abs(e.x - (p.x + width / 2)) < width && Math.abs(e.y - p.y) < 70))
        continue
      ctx.beginPath()
      ctx.roundRect(box.left, box.top, width, 24, 7)
      ctx.fillStyle = 'rgba(13,25,23,.8)'
      ctx.fill()
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#f2f6f4'
      ctx.fillText(text, box.left + 8, p.y + 1)
      avoid.push(box)
      break
    }
  }
  avoid.push(...dashes)
  ctx.restore()
}

export function drawPath(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: Trail,
  path: Point[],
  project: Project,
  following: boolean,
  progress: number,
  hikerSize: number,
  avoid: Box[],
  // A second route is on the map, which is then framed from further away.
  paired = false,
) {
  const phone = w <= 760,
    thickness = phone ? 3.5 : 4.5
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const line = new Path2D(),
    done = new Path2D()
  // Points of the drawn line no more than a few pixels apart, to keep labels off it.
  const drawn: Pixel[] = []
  let prev = false
  for (const pt of path) {
    const p = project(pt)
    if (p.visible) {
      if (!following) {
        const from = prev ? drawn.at(-1)! : p
        const steps = Math.min(200, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / 4)) || 1
        for (let k = 1; k <= steps; k++)
          drawn.push({ ...p, x: lerp(from.x, p.x, k / steps), y: lerp(from.y, p.y, k / steps) })
      }
      if (prev) line.lineTo(p.x, p.y)
      else line.moveTo(p.x, p.y)
      if (pt.distance <= progress * t.length) {
        if (prev) done.lineTo(p.x, p.y)
        else done.moveTo(p.x, p.y)
      }
    }
    prev = p.visible
  }
  ctx.shadowColor = '#0009'
  ctx.shadowBlur = 5
  ctx.lineWidth = thickness + 3.5
  ctx.strokeStyle = '#132004a8'
  ctx.stroke(line)
  ctx.shadowBlur = 10
  ctx.shadowColor = '#b1ff2480'
  ctx.strokeStyle = lime
  ctx.lineWidth = thickness
  ctx.stroke(line)
  ctx.shadowBlur = 0
  ctx.strokeStyle = 'white'
  if (following) ctx.stroke(done)

  const node = (f: number) => {
    const p = project(at(path, f))
    return p.visible && p.x > 0 && p.x < w && p.y > 0 && p.y < h ? p : null
  }
  const dot = (p: Pixel, r: number, fill: string, line = 'transparent', stroke = 0) => {
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    if (stroke) {
      ctx.lineWidth = stroke
      ctx.strokeStyle = line
      ctx.stroke()
    }
  }
  const start = node(0),
    end = node(1)
  if (!following) {
    // Distance ticks are sampled on the source line, independent of screen zoom.
    const step = t.length < 8000 ? 1000 : t.length < 20000 ? 2500 : 5000
    let last = start
    for (let d = step; d < t.length - step * 0.38; d += step) {
      const p = node(d / t.length)
      if (!p || (last && Math.hypot(last.x - p.x, last.y - p.y) < 36)) continue
      dot(p, 3.2, '#263621', lime, 1.8)
      last = p
    }
  }
  const dashes = avoid.filter((b) => b.line)
  const taken = avoid.filter((b) => !b.line)
  const crossed = (b: Box) =>
    drawn.some((p) => p.x > b.left - 3 && p.x < b.right + 3 && p.y > b.top - 3 && p.y < b.bottom + 3)
  // Where every place hides some of the dashed route, the one that hides the least.
  const hidden = (b: Box) => {
    const n = dashes.filter((d) => hits(b, [d])).length
    return n && 1 + n / dashes.length
  }
  // From a mark to the nearest edge of its label.
  const tie = (p: Pixel, b: Box) => ({ x: clamp(p.x, b.left, b.right), y: clamp(p.y, b.top, b.bottom) })
  let first: { p: Pixel; box: Box } | undefined
  // One end's leader runs through the words of the other.
  const struck = (p: Pixel, b: Box, over: Box) => {
    const q = tie(p, b)
    const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 2)
    for (let k = 0; k <= steps; k++) {
      const x = lerp(p.x, q.x, k / (steps || 1)),
        y = lerp(p.y, q.y, k / (steps || 1))
      if (x > over.left && x < over.right && y > over.top && y < over.bottom) return true
    }
    return false
  }
  // A leader is as white as the dashes, and lying on them it reads as part of that route.
  const over = (p: Pixel, b: Box) => {
    const q = tie(p, b),
      long = Math.hypot(q.x - p.x, q.y - p.y)
    for (let d = 12; d < long; d += 2) {
      const x = lerp(p.x, q.x, d / long),
        y = lerp(p.y, q.y, d / long)
      if (dashes.some((o) => x > o.left && x < o.right && y > o.top && y < o.bottom)) return true
    }
    return false
  }
  function label(p: Pixel, title: string, finish: boolean, mate: Pixel | null) {
    // The mark of the other end, unless both stand on one spot.
    const mark = mate && Math.hypot(mate.x - p.x, mate.y - p.y) > 24 && { left: mate.x - 8, right: mate.x + 8, top: mate.y - 8, bottom: mate.y + 8 }
    const height = phone ? 28 : 34
    ctx.font = 'bold ' + (phone ? 12 : 13) + 'px Manrope, "PingFang SC", sans-serif'
    const width = ctx.measureText(title).width + height + 12
    // Keep clear of the tools along the right edge of a phone.
    const side = phone && p.x < w - 62 ? 62 : 5
    let left = Math.max(5, Math.min(w - width - side, p.x - width / 2))
    const home = left
    const place = (side: number): Box => {
      const top = p.y + (side < 0 ? -height - 26 : 26)
      return { left: home, right: home + width, top, bottom: top + height }
    }
    let pos = p.y < (phone ? 145 : 125) || (!finish && p.y < h - 130) ? 1 : -1
    if (hits(place(pos), taken) && !hits(place(-pos), taken)) pos = -pos
    let box = place(pos)
    // Off the line as well, a little to the side or further away if need be. While
    // walking the map moves all the time, and a label must not jump about.
    if (!following) {
      const cost = (b: Box) =>
        (b.left < 5 || b.right > w - 5 || b.top < 5 || b.bottom > h - 5 ? 8 : 0) +
        (hits(b, taken) ? 4 : 0) +
        (first && (struck(p, b, first.box) || struck(first.p, first.box, b)) ? 3 : 0) +
        (mark && struck(p, b, mark) ? 3 : 0) +
        (crossed(b) ? 2 : 0) +
        hidden(b) +
        (dashes.length && over(p, b) ? 0.5 : 0)
      let least = cost(box)
      // Further away also further to the side, and only then straight above or below that.
      for (const lean of [1, 0])
        for (const far of [26, 44, 66, 90])
          for (const dx of [0, 0.6, -0.6, 1.1, -1.1])
            for (const way of [pos, -pos, 0]) {
              if (!least) break
              const x = p.x + dx * width + lean * Math.sign(dx) * (far - 26) - width / 2
              const top = way ? p.y + (way < 0 ? -height - far : far) : p.y - height / 2
              const next = { left: x, right: x + width, top, bottom: top + height }
              const c = cost(next)
              if (c < least) [box, least] = [next, c]
            }
      // Still no free place on a very narrow screen or beside a second route: the nearest one
      // in any direction.
      if (least && (narrow(w) || paired)) {
        const panel = document.querySelector('#profile')?.getBoundingClientRect()
        let nearest = 140
        for (let y = 5; y <= h - 5 - height; y += 3)
          for (let x = 5; x <= w - 5 - width; x += 3) {
            const next = { left: x, right: x + width, top: y, bottom: y + height }
            const far = Math.hypot(p.x - clamp(p.x, x, next.right), p.y - clamp(p.y, y, next.bottom))
            if (far < 14 || far >= nearest || (panel && hits(next, [panel])) || cost(next)) continue
            ;[box, nearest] = [next, far]
          }
      }
    }
    const { top } = box
    left = box.left
    taken.push(box)
    first ??= { p, box }
    const { x, y } = tie(p, box)
    ctx.shadowColor = '#06140780'
    ctx.shadowBlur = 8
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(x, y)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.5
    ctx.stroke()
    dot(p, 6.5, '#202c1a', 'white', 2.2)
    dot(p, 3, finish ? 'white' : lime)
    ctx.beginPath()
    ctx.roundRect(left, top, width, height, 8)
    ctx.fillStyle = 'rgba(13,25,23,.87)'
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#ffffff55'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#fff'
    ctx.fillText(title, left + height + 1, top + height / 2 + 1)
    ctx.save()
    ctx.translate(left + height / 2 + 1, top + height / 2)
    ctx.strokeStyle = lime
    ctx.lineWidth = 1.5
    if (finish) {
      ctx.stroke(new Path2D('M-5 7V-6C-1 -9 2 -3 6 -6V2C2 5 -1 -1 -5 2'))
    } else {
      ctx.beginPath()
      ctx.arc(0, 0, 5.8, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = lime
      ctx.fill(new Path2D('M-1.6 -3.1L3.1 0L-1.6 3.1Z'))
    }
    ctx.restore()
  }
  // Drawn with a second route, the ends may look close without being one place.
  const near = start && end && Math.hypot(start.x - end.x, start.y - end.y) < NEAR
  const same = near && !paired && !companionOf(t.id)
  const yubeng = t.id === 'yubeng'
  if (start && (!following || progress > 0.08))
    label(start, same ? '起终点' : yubeng ? '上雨崩村' : '起点', false, end)
  if (end && !same && (!following || progress < 0.93)) label(end, yubeng ? '冰湖' : '终点', true, start)
  if (progress > 0 || following) {
    const current = node(progress)
    if (current && following && hikerSize > 8) {
      ctx.globalCompositeOperation = 'destination-out'
      const mask = ctx.createRadialGradient(
        current.x,
        current.y - hikerSize * 0.5,
        0,
        current.x,
        current.y - hikerSize * 0.5,
        hikerSize * 0.65,
      )
      mask.addColorStop(0.73, 'black')
      mask.addColorStop(1, 'transparent')
      ctx.fillStyle = mask
      ctx.fillRect(current.x - hikerSize, current.y - hikerSize * 1.2, hikerSize * 2, hikerSize * 1.5)
      ctx.globalCompositeOperation = 'source-over'
    } else if (current) {
      ctx.shadowColor = '#0a1819aa'
      ctx.shadowBlur = 12
      dot(current, 17, '#ccff6336')
      dot(current, 9, '#1a241c', '#fff', 2.4)
      dot(current, 5, lime)
    }
  }
  ctx.restore()
}

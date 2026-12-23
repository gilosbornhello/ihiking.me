import { Vector3, WebGLRenderer } from 'three'
import { at, clamp, lerp, trace, type Trail, type Point } from './model'
import { Landscape, type Pose } from './landscape'
import { ground } from './footpath'
import { framing } from './framing'
import { drawCompanion, drawPath, type Pixel } from './trace'
import { companionOf } from './directory'

async function get(url: string) {
  const r = await fetch(url)
  if (!r.ok) throw Error('读取地形失败')
  return r
}
async function heights(url: string) {
  return new Int16Array(await (await get(url)).arrayBuffer())
}
async function raster(id: string) {
  const image = new Image()
  image.src = '/sentinel/' + id + '.webp'
  await image.decode()
  return image
}

// The satellite picture ends at the detailed grid. Shade the horizon heights already
// loaded, so that a second route leaving the picture still crosses drawn ground.
function shade(heights: Int16Array, size: number) {
  const canvas = document.createElement('canvas')
  const n = (canvas.width = canvas.height = Math.sqrt(heights.length))
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(n, n)
  const cell = (3 * size) / n
  for (let i = 0; i < heights.length; i++) {
    const x = i % n
    const y = (i - x) / n
    const at = (a: number, b: number) =>
      heights[clamp(a, 0, n - 1) + clamp(b, 0, n - 1) * n]
    const east = (at(x + 1, y) - at(x - 1, y)) / (2 * cell)
    const south = (at(x, y + 1) - at(x, y - 1)) / (2 * cell)
    const light = (0.7 + 0.55 * east + 0.55 * south) / Math.hypot(east, south, 1)
    image.data.set([light * 66, light * 98, light * 78, 255], i * 4)
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

// Where the user was on the map, kept while a viewer is open or reloaded.
export type Place = {
  id: string
  progress: number
  yaw: number
  pitch: number
  zoom: number
  offset: number[]
  eye: boolean
  following: boolean
  flat: boolean
}

export class Stage {
  private renderer?: WebGLRenderer
  private scene?: Landscape
  private path: Point[] = []
  private other?: { path: Point[]; name: string }
  private frame = 0
  private request = 0
  private touches = new Map<number, [number, number]>()
  private photo?: HTMLImageElement
  private around?: HTMLCanvasElement
  private trail?: Trail
  private zoom = 1
  private yaw = 0
  private pitch = 0.72
  private offset = new Vector3()
  private pose?: Pose
  private initialYaw = 0
  private fit?: ReturnType<typeof framing>
  private previous = 0
  private animating = false
  private tween = 1
  private startPose?: Pose
  private flat = false
  private progress = 0
  private mark?: number
  private following = false
  private playRate = 1
  private data?: Int16Array
  private eye = false
  private heading?: number
  private grade = 0
  private elapsed = 0
  private walkRate = 1
  private motion = matchMedia('(prefers-reduced-motion:reduce)')
  get firstPerson() {
    return this.eye
  }
  private hidden = false
  private contours = false
  onTime = (progress: number, playing: boolean) => {
    void progress
    void playing
  }
  onMode = () => {}
  onError = () => {}
  get isFlat() {
    return this.flat || !this.scene
  }
  get supports3D() {
    return !!this.scene
  }
  get hasContours() {
    return this.contours
  }
  get playing() {
    return this.animating
  }
  get tour() {
    return this.following
  }
  get position() {
    return this.progress
  }
  get speed() {
    return this.eye ? this.walkRate : this.playRate
  }
  // Name of the second route drawn from the same start, if there is one.
  get companion() {
    return this.other?.name
  }
  get ready() {
    return !!this.trail
  }

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
    private compass: HTMLElement,
  ) {
    try {
      const context = canvas.getContext('webgl2', { antialias: true, alpha: false })
      if (context) {
        this.renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: false })
        this.scene = new Landscape(this.renderer)
      }
    } catch {
      this.scene = undefined
    }
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.scene = undefined
      this.reset()
      this.onError()
    })
    this.bind()
    window.addEventListener('resize', this.resize)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.play(false)
      else this.invalidate()
    })
    this.resize()
  }

  async load(t: Trail) {
    const seq = ++this.request
    this.reset()
    const mate = companionOf(t.id)
    const [track, data, broad, image, second] = await Promise.all([
      get('/tracks/' + t.id + '.json').then((r) => r.json()),
      heights('/terrain/' + t.id + '.bin'),
      heights('/horizon/' + t.id + '.bin').catch(() => undefined),
      t.imagery ? raster(t.id).catch(() => undefined) : undefined,
      mate &&
        get('/tracks/' + mate.id + '.json')
          .then((r) => r.json())
          .catch(() => undefined),
    ])
    if (seq !== this.request) return false
    const path = trace(track.points, t, data)
    this.scene?.install(t, data, broad, image)
    this.data = data
    this.trail = t
    this.photo = image
    this.path = path
    // Its own recorded points on this terrain, never moved to meet the current route.
    this.other =
      mate && second && broad
        ? { path: trace(second.points, t, data, broad), name: mate.name }
        : undefined
    this.around = this.other && broad ? shade(broad, t.size) : undefined
    this.reset()
    this.render()
    return true
  }
  setHidden(hidden: boolean) {
    this.hidden = hidden
    if (hidden) this.play(false)
    else this.resize()
  }
  setFlat(flat: boolean) {
    this.flat = flat
    this.reset()
  }
  toggleContours() {
    this.contours = !this.contours
    this.onMode()
    this.invalidate()
  }
  reset() {
    const wasEye = this.eye
    this.fit = undefined
    this.eye = this.following = this.animating = false
    this.mark = undefined
    this.progress = 0
    this.offset.set(0, 0, 0)
    this.zoom = 1
    this.pitch = 0.72
    this.yaw = 0
    this.tween = 1
    if (wasEye) this.resize()
    this.onTime(0, false)
    this.onMode()
    this.invalidate()
  }
  get place(): Place | undefined {
    if (!this.trail) return
    const { progress, yaw, pitch, zoom, eye, following, flat } = this
    const offset = this.offset.toArray()
    return { id: this.trail.id, progress, yaw, pitch, zoom, offset, eye, following, flat }
  }
  restore(p: Place) {
    if (p.id !== this.trail?.id) return
    this.setFlat(p.flat)
    if (p.eye) this.setFirstPerson(true, false)
    this.following = p.following
    this.yaw = p.yaw
    this.pitch = p.pitch
    this.zoom = p.zoom
    this.offset.fromArray(p.offset)
    this.seek(p.progress)
  }
  // Move to a station on request and bring it into view.
  locate(f: number) {
    if (!this.eye) {
      this.following = true
      this.zoom = 1
      this.offset.set(0, 0, 0)
      this.yaw = 0
      this.pitch = 0.84
      this.tween = 1
    }
    this.seek(f)
  }
  changeZoom(factor: number) {
    this.zoom = clamp(this.zoom * factor, 0.65, this.eye ? 2.8 : 36)
    this.invalidate()
  }
  north() {
    this.yaw = this.eye ? 0 : -this.initialYaw
    if (this.eye) this.pitch = 0
    this.invalidate()
  }
  rotate(x: number, y: number) {
    if (!this.isFlat) {
      this.yaw -= x * 0.006
      this.pitch = this.eye
        ? clamp(this.pitch - y * 0.004, -1.1, 1.1)
        : clamp(this.pitch + y * 0.005, 0.4, 1.569)
      this.invalidate()
    }
  }
  private bind() {
    const c = this.overlay
    const dist = () => {
      const [[x1, y1], [x2, y2]] = [...this.touches.values()]
      return Math.hypot(x1 - x2, y1 - y2)
    }
    c.addEventListener('pointerdown', (e) => {
      this.touches.set(e.pointerId, [e.clientX, e.clientY])
      c.setPointerCapture(e.pointerId)
    })
    c.addEventListener('lostpointercapture', (e) => this.touches.delete(e.pointerId))
    c.addEventListener('pointermove', (e) => {
      const p = this.touches.get(e.pointerId)
      if (!p || !this.pose) return
      const pinch = this.touches.size >= 2
      const before = pinch ? dist() : 0
      this.touches.set(e.pointerId, [e.clientX, e.clientY])
      const dx = e.clientX - p[0],
        dy = e.clientY - p[1]
      if (pinch && before > 0) this.changeZoom(dist() / before)
      if (this.eye && pinch) return
      if (this.eye) return this.rotate(dx, dy)
      if (this.isFlat || pinch || e.shiftKey || e.buttons === 2) {
        const scale = (this.pose.width / c.clientWidth) * (pinch ? 0.5 : 1)
        const delta = new Vector3(-dx * scale, 0, (-dy * scale) / Math.sin(this.pose.pitch))
        delta.applyAxisAngle(new Vector3(0, 1, 0), this.pose.yaw)
        this.offset.add(delta).clampLength(0, 0.36)
        this.invalidate()
      } else this.rotate(dx, dy)
    })
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.changeZoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.002))
      },
      { passive: false },
    )
    c.addEventListener('dblclick', () => (this.eye ? this.north() : this.reset()))
  }
  private resize = () => {
    if (this.hidden) return
    this.fit = undefined
    const { clientWidth: w, clientHeight: h } = this.overlay
    const pixelBudget = this.eye ? 1900000 : 3900000
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(pixelBudget / Math.max(w * h, 1)),
    )
    this.renderer?.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
    this.overlay.width = Math.round(w * ratio)
    this.overlay.height = Math.round(h * ratio)
    this.overlay.getContext('2d')!.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.invalidate()
  }

  play(active: boolean) {
    if (!this.trail) return
    if (active && !this.following) {
      this.following = true
      this.zoom = 1
      this.offset.set(0, 0, 0)
      this.yaw = 0
      this.pitch = 0.84
      this.startPose = this.pose
      this.tween = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 0
    }
    if (active && this.progress >= 1) {
      this.progress = 0
      this.heading = undefined
    }
    this.animating = active
    this.previous = performance.now()
    this.mark = undefined
    this.onTime(this.progress, active)
    this.invalidate()
  }
  setFirstPerson(active: boolean, play = this.animating) {
    if (this.isFlat || !this.trail || !this.data || this.eye === active) return
    this.heading = undefined
    this.eye = active
    this.resize()
    this.following = true
    this.yaw = 0
    this.pitch = active ? 0 : 0.84
    this.zoom = 1
    this.tween = 1
    this.offset.set(0, 0, 0)
    if (active) this.scene!.prepareWalk(this.trail, this.data, this.path, this.photo)
    this.play(play)
    this.onMode()
  }
  setRate(rate: number) {
    if (this.eye) this.walkRate = rate
    else this.playRate = rate
  }
  seek(f: number) {
    this.animating = false
    this.heading = undefined
    this.progress = clamp(f)
    this.mark = undefined
    this.onTime(this.progress, this.playing)
    this.invalidate()
  }
  preview(f?: number) {
    if (this.following) return
    this.mark = f
    this.invalidate()
  }
  private invalidate = () => {
    if (!this.frame && !this.hidden) this.frame = requestAnimationFrame(this.tick)
  }
  private tick = (now: number) => {
    this.frame = 0
    if (this.hidden || !this.trail) return
    const sec = clamp((now - this.previous) / 1000, 0, 0.15)
    this.previous = now
    this.elapsed = sec
    if (this.tween < 1) this.tween = Math.min(1, this.tween + sec * 1.15)
    else if (this.animating) {
      this.progress = Math.min(
        1,
        this.progress +
          sec * (this.eye ? (this.walkRate * 1.52) / this.trail.length : this.playRate / 52),
      )
      if (this.progress >= 1) this.animating = false
      this.onTime(this.progress, this.animating)
    }
    this.render()
    if (this.animating || this.tween < 1) this.invalidate()
  }

  private walkingCamera(w: number, h: number): Pose {
    const t = this.trail!,
      data = this.data!
    const pt = at(this.path, this.progress)
    const before = at(this.path, this.progress - 2.5 / t.length)
    const next = at(this.path, this.progress + 5 / t.length)
    const height = (p: Point) => ground(data, t.samples, p.x, p.z)
    const horizontal = Math.hypot(next.z - before.z, next.x - before.x) * t.size
    const slope = Math.atan2(height(next) - height(before), horizontal)
    // Smooth only the route heading. Manual look-around stays immediate.
    const direction = Math.atan2(before.x - next.x, before.z - next.z)
    if (this.heading === undefined) {
      this.heading = direction
      this.grade = slope
    } else if (this.animating && horizontal > 0.15) {
      const diff = direction - this.heading
      const delta = Math.atan2(Math.sin(diff), Math.cos(diff))
      const limit = Math.min(0.135, this.elapsed * (1.6 + 0.2 * this.walkRate))
      this.heading += clamp(delta * (1 - Math.exp(-this.elapsed * 9)), -limit, limit)
      this.grade += (slope - this.grade) * (1 - Math.exp(-this.elapsed * 6))
    }
    const yaw = this.yaw + this.heading
    const pitch = clamp(this.pitch + 0.185 - this.grade * 0.88, -1.31, 1.39)
    const bob =
      this.motion.matches || this.walkRate > 2
        ? 0
        : 0.024 * Math.sin((pt.distance * Math.PI) / 0.38)
    const y = (height(pt) - (t.low + t.peak) / 2 + 1.64 + bob) / t.size
    const fov = clamp((w < h ? 83 : 62) / this.zoom, 25, 97)
    return { focus: new Vector3(pt.x, y, pt.z), width: 0.003, cx: 0.5, cy: 0.5, pitch, yaw, fov }
  }
  private camera(w: number, h: number): Pose {
    if (this.eye) return this.walkingCamera(w, h)
    this.fit ??= framing(w, h, this.path, (p) => this.world(p).y, this.isFlat, this.other?.path)
    this.initialYaw = this.fit.yaw
    const yaw = this.initialYaw + (this.isFlat ? 0 : this.yaw)
    const pitch = this.isFlat ? Math.PI / 2 : this.pitch
    const cx = this.following ? (w <= 760 ? 0.5 : 0.56) : this.fit.cx
    const cy = this.following ? (w <= 760 ? 0.405 : 0.49) : this.fit.cy
    const focus = this.following ? this.world(at(this.path, this.progress)) : new Vector3()
    focus.add(this.offset)
    // At close range the camera must zoom into the local slope, not the midpoint altitude.
    if (!this.isFlat && this.zoom > 1 && this.data) {
      const altitude = ground(this.data, this.trail!.samples, focus.x, focus.z)
      const target = this.scene!.point(focus.x, altitude, focus.z)
      focus.y = lerp(focus.y, target.y, clamp((this.zoom - 1) / 2))
    }
    const width = this.following ? Math.max(0.11, (0.159 * w) / h) : this.fit.width
    const end: Pose = { yaw, pitch, width: width / this.zoom, cx, cy, focus }
    if (this.tween >= 1 || !this.startPose) return end
    const f = this.tween ** 2 * (3 - 2 * this.tween)
    const start = this.startPose
    return {
      ...end,
      focus: start.focus.clone().lerp(focus, f),
      width: lerp(start.width, end.width, f),
      yaw: lerp(start.yaw, yaw, f),
      pitch: lerp(start.pitch, pitch, f),
    }
  }
  private world(p: Point) {
    return this.isFlat ? new Vector3(p.x, 0, p.z) : this.scene!.point(p.x, p.altitude, p.z)
  }
  private render() {
    const { clientWidth: w, clientHeight: h } = this.overlay
    if (!(w && h && this.trail)) return
    const ctx = this.overlay.getContext('2d')!
    ctx.clearRect(0, 0, w, h)
    this.pose = this.camera(w, h)
    const { yaw, focus, width, cx, cy } = this.pose
    this.compass.style.transform = 'rotate(' + -yaw + 'rad)'
    this.canvas.hidden = this.isFlat
    if (this.eye) {
      this.scene!.walk(0)
      this.scene!.draw(w, h, this.pose, this.contours)
      return
    }
    const height = (0.021 * this.tween) / Math.max(1, this.zoom)
    if (this.isFlat) {
      const size = w / width
      ctx.fillStyle = '#172628'
      ctx.fillRect(0, 0, w, h)
      if (this.around)
        ctx.drawImage(
          this.around,
          cx * w - (1.5 + focus.x) * size,
          cy * h - (1.5 + focus.z) * size,
          3 * size,
          3 * size,
        )
      if (this.photo)
        ctx.drawImage(
          this.photo,
          cx * w - (0.5 + focus.x) * size,
          cy * h - (0.5 + focus.z) * size,
          size,
          size,
        )
    } else {
      if (this.following) {
        const prev = at(this.path, this.progress - 0.006),
          next = at(this.path, this.progress + 0.006)
        const angle = Math.atan2(prev.x - next.x, prev.z - next.z)
        this.scene!.walk(
          (this.progress * 50) % 1,
          this.world(at(this.path, this.progress)),
          angle,
          height,
        )
      } else this.scene!.walk(0)
      this.scene!.draw(w, h, this.pose, this.contours)
    }
    const project = (p: Point): Pixel => {
      if (this.isFlat)
        return {
          x: cx * w + ((p.x - focus.x) * w) / width,
          y: cy * h + ((p.z - focus.z) * w) / width,
          visible: true,
        }
      return this.scene!.project(this.world(p), w, h)
    }
    // Approximate screen scale in the horizontal plane through the camera target.
    const mpp = (width * this.trail.size) / w
    const unit = Math.pow(10, Math.floor(Math.log10(mpp * (w < 760 ? 66 : 108))))
    const metres = unit * [5, 2, 1].find((n) => unit * n <= mpp * (w < 760 ? 66 : 108))!
    const bar = this.compass.ownerDocument.getElementById('mapScale')
    if (bar) {
      const text = metres >= 1000 ? metres / 1000 + ' km' : metres + ' m'
      if (bar.textContent !== text) bar.textContent = text
      bar.style.width = Math.round(metres / mpp) + 'px'
    }
    // On a phone the buttons and text above and below the map leave little room.
    const avoid =
      w <= 760 && !this.following
        ? [...document.querySelectorAll('.lens button, article')].map((e) => e.getBoundingClientRect())
        : []
    if (this.other) drawCompanion(ctx, w, h, this.other, this.path, project, this.following, avoid)
    drawPath(
      ctx,
      w,
      h,
      this.trail,
      this.path,
      project,
      this.following,
      this.mark ?? this.progress,
      this.isFlat ? 0 : ((height * w) / width) * Math.cos(this.pose.pitch),
      avoid,
    )
  }
}

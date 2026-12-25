import { Vector3, WebGLRenderer } from 'three'
import { at, clamp, lerp, trace, type LonLat, type Trail, type Point } from './model'
import { Landscape, type Pose } from './landscape'
import { ground } from './footpath'
import { framing } from './framing'
import { NEAR, drawCompanion, drawPath, type Pixel } from './trace'
import { choicesOf } from './destinations'
import { companionOf } from './places'
import { light, unpack, type Detail } from './routes'
import { Finish } from './finish'
import type { Look, Portrait } from './look'

async function get(url: string, signal?: AbortSignal) {
  const r = await fetch(url, { signal })
  if (!r.ok) throw Error('读取地形失败')
  return r
}
async function heights(url: string, signal?: AbortSignal) {
  return new Int16Array(await (await get(url, signal)).arrayBuffer())
}
// The horizon is a square grid. A broken file is no horizon.
async function surroundings(url: string, signal?: AbortSignal) {
  const broad = await heights(url, signal)
  const n = Math.sqrt(broad.length)
  if (n < 2 || !Number.isInteger(n)) throw Error('外围地形不完整')
  return broad
}
// The recorded points of a second route. Nothing if the file is not what was asked for.
async function pointsOf(id: string, signal: AbortSignal): Promise<Second | undefined> {
  const track = await (await get('/tracks/' + id + '.json', signal)).json()
  const points: unknown = track?.id === id && track.points
  const whole =
    Array.isArray(points) &&
    points.length > 1 &&
    points.every((p) => Array.isArray(p) && p.length > 1 && p.every((n) => Number.isFinite(n)))
  return whole ? { id, points } : undefined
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

// A larger satellite picture waits until someone looks closer at a light map.
const largestPicture = 150000
const wait = (ms: number) => new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))
type Ground = {
  trail: Trail
  data: Int16Array
  broad?: Int16Array
  photo?: HTMLImageElement
  points: LonLat[]
}
type Second = { id: string; points: LonLat[] }
// What became of asking for a second route. After stale and failed no line was changed
// by the request. Stage.compared says what is drawn now.
export type Compared =
  | { state: 'drawn'; id: string }
  // A later choice, another route, a tour or a viewer came first. Nothing to tell.
  | { state: 'stale' }
  | {
      state: 'failed'
      // not-ready: no map yet, or in a tour. not-grouped: not another route of this
      // destination. no-surroundings: no horizon to draw it on. unread: not loaded, so
      // trying again makes sense. invalid: loaded, but unusable.
      reason: 'not-ready' | 'not-grouped' | 'no-surroundings' | 'unread' | 'invalid'
    }
// Share of the full resolution for the relief, step by step on slow devices. The
// route and its labels are on a canvas of their own and stay sharp.
const qualities = [1, 0.75, 0.55, 0.42]
const rings = (quality: number) => (quality > 1 ? 32 : 84)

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
  private other?: Second & { path: Point[]; name: string }
  // The user drew or removed a second route, so the usual one stays away.
  private chosen = false
  private comparing?: AbortController
  // Another map is being loaded.
  private arriving = false
  private frame = 0
  private request = 0
  private touches = new Map<number, [number, number]>()
  private photo?: HTMLImageElement
  // Shaded heights for the flat map while there is no satellite picture.
  private relief?: HTMLCanvasElement
  private route?: Trail
  private ground?: Ground
  private loading?: AbortController
  // The map shown is the light one, and its close view has not been loaded.
  private coarse = false
  private refused = false
  private refining?: AbortController
  private quality = 0
  private paced = 0
  private pace = { frames: 0, time: 0 }
  private rebuilt = false
  private lost = false
  private wanted?: Place
  // A route whose map is loaded later. Its place is kept until then.
  private later?: { id: string; eye: boolean }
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
  private finish = new Finish()
  private style?: { look: Look; portrait?: Portrait }
  // A 3D route was played from its start to its end.
  onFinish = () => {}
  private contours = false
  onTime = (progress: number, playing: boolean) => {
    void progress
    void playing
  }
  onMode = () => {}
  onError = () => {}
  // The 3D view could not be brought back by itself.
  onLost = () => {}
  onCloser = (state: 'slow' | 'failed' | 'ready') => void state
  // There was a 3D view, so asking for a new one makes sense.
  get canReload() {
    return this.lost
  }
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
  // Short name and id of the second route on the map, if there is one.
  get companion() {
    return this.other?.name
  }
  get compared() {
    return this.other?.id
  }
  get ready() {
    return !!this.trail
  }

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
    private compass: HTMLElement,
  ) {
    this.create(canvas)
    this.bind()
    window.addEventListener('resize', this.resize)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.play(false)
      else if (this.scene && this.lost) this.recover()
      else this.invalidate()
    })
    this.resize()
  }
  private create(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    try {
      const context = canvas.getContext('webgl2', { antialias: true, alpha: false })
      if (!context) return false
      this.renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: false })
      this.scene = new Landscape(this.renderer)
      if (this.style) this.scene.dress(this.style.look, this.style.portrait)
    } catch {
      this.renderer = this.scene = undefined
      return false
    }
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      if (canvas !== this.canvas || !this.scene) return
      this.lost = true
      // Phones take the context away in the background. Nobody is looking then.
      if (!document.hidden) this.recover()
    })
    return true
  }
  // One new canvas by itself, and after that only when asked. The route, place,
  // mode and camera stay. Without 3D the flat map goes on from there.
  recover(asked = false) {
    const { animating: playing, progress } = this
    const place = this.wanted && this.wanted.id === this.trail?.id ? this.wanted : this.place
    const attempt = asked || !this.rebuilt
    this.rebuilt = !asked
    this.scene?.destroy()
    this.scene = this.renderer = undefined
    if (attempt) {
      const canvas = this.canvas.cloneNode() as HTMLCanvasElement
      this.canvas.replaceWith(canvas)
      if (this.create(canvas)) {
        this.lost = false
        this.wanted = undefined
        this.scene!.simplify(rings(this.quality))
        this.install()
        this.resize()
        if (place) this.restore({ ...place, progress })
        else this.onMode()
        if (playing) this.play(true)
        return true
      }
    }
    this.lost = true
    this.wanted = place
    this.animating = this.eye = false
    this.tween = 1
    this.fit = undefined
    this.resize()
    this.onTime(this.progress, false)
    this.onMode()
    this.onLost()
    return false
  }
  dress(look?: Look, portrait?: Portrait) {
    this.style = look && { look, portrait }
    this.scene?.dress(look, portrait)
    this.invalidate()
  }
  // Detailed terrain, picture and track of the route on screen, for the film.
  async scenery() {
    const { route } = this
    if (this.coarse && !this.refining) await this.refine()
    for (let i = 0; this.refining && i < 150; i++) await wait(200)
    const { ground, path } = this
    if (!ground || this.coarse || !route || route !== this.route) return
    return { ...ground, path }
  }
  private install() {
    const g = this.ground
    if (g) this.scene?.install(g.trail, g.data, g.broad, g.photo)
    this.pace = { frames: 0, time: 0 }
  }

  // The light map is one small file. Its close view is loaded once it is needed.
  async load(t: Trail, small = false) {
    const seq = ++this.request
    this.arriving = true
    try {
      return await this.arrive(t, small, seq)
    } finally {
      if (seq === this.request) this.arriving = false
    }
  }
  // Give up the map on its way. The one on screen stays.
  cancel() {
    this.loading?.abort()
    this.arriving = false
  }
  private async arrive(t: Trail, small: boolean, seq: number) {
    this.dismiss()
    this.loading?.abort()
    this.refining?.abort()
    this.refining = undefined
    const { signal } = (this.loading = new AbortController())
    const waited = () => this.later?.id === t.id
    if (!waited()) this.reset()
    const picture = !small || (t as Detail).picture <= largestPicture ? this.picture(t) : undefined
    const [ground, second] = await Promise.all([
      small ? this.lightGround(t, signal) : this.fullGround(t, signal),
      this.usual(t, signal),
    ])
    // A picture that takes long comes in later. The ground does not wait for it.
    ground.photo = picture && (await Promise.race([picture, wait(small ? 1500 : 8000)]))
    if (seq !== this.request || signal.aborted) return false
    this.route = t
    this.coarse = small
    this.refused = false
    const place = waited() ? this.place : undefined
    this.later = undefined
    this.chosen = false
    this.use(ground, second)
    this.reset()
    if (place) {
      this.restore(place)
      if (place.following) this.closer()
    }
    this.render()
    if (!ground.photo)
      void picture?.then((photo) => {
        if (!photo || seq !== this.request || this.photo) return
        this.photo = this.ground!.photo = photo
        this.scene?.paint(photo)
        this.invalidate()
      })
    return true
  }
  private async picture(t: Trail) {
    return t.imagery ? raster(t.id).catch(() => undefined) : undefined
  }
  private async points(t: Trail, signal: AbortSignal): Promise<LonLat[]> {
    return (await (await get('/tracks/' + t.id + '.json', signal)).json()).points
  }
  // The second route shown without asking. The map does without it if need be.
  private async usual(t: Trail, signal: AbortSignal) {
    const mate = companionOf(t.id)
    return mate && pointsOf(mate.id, signal).catch(() => undefined)
  }
  private async fullGround(t: Trail, signal: AbortSignal): Promise<Ground> {
    const [points, data, broad] = await Promise.all([
      this.points(t, signal),
      heights('/terrain/' + t.id + '.bin', signal),
      surroundings('/horizon/' + t.id + '.bin', signal).catch(() => undefined),
    ])
    return { trail: t, data, broad, points }
  }
  private async lightGround(t: Trail, signal: AbortSignal): Promise<Ground> {
    const [points, both] = await Promise.all([
      this.points(t, signal),
      heights('/routes/' + t.id + '.bin', signal).then(unpack),
    ])
    const { samples } = light
    return { trail: { ...t, samples, step: t.size / (samples - 1) }, ...both, points }
  }
  private use(ground: Ground, second?: Second) {
    const { trail, data, photo, points } = ground
    this.path = trace(points, trail, data)
    this.ground = ground
    this.data = data
    this.trail = trail
    this.photo = photo
    this.relief = undefined
    this.around = undefined
    this.other = second && this.lay(second)
    this.install()
  }
  // Its own recorded points on this terrain, never moved to meet the current route.
  private lay({ id, points }: Second, broad = this.ground!.broad): Stage['other'] {
    const { trail, data } = this.ground!
    const name = choicesOf(id).find((c) => c.id === id)?.name
    if (!broad || !name) return
    try {
      return { id, points, name, path: trace(points, trail, data, broad) }
    } catch {
      return
    }
  }
  // Both routes in view, or the one again. The place along the route stays.
  private pair(other: Stage['other']) {
    this.other = other
    this.chosen = true
    this.fit = undefined
    this.offset.set(0, 0, 0)
    this.zoom = this.tween = 1
    this.yaw = 0
    this.pitch = 0.72
    this.invalidate()
  }
  private dismiss() {
    this.comparing?.abort()
    this.comparing = undefined
  }
  private get comparable() {
    return !!this.ground && !this.arriving && !this.following && !this.hidden
  }
  // Draw another route of the same destination, in place of the one drawn before.
  // Loads that one track and nothing else. With restore, a horizon that did not come with
  // the map is loaded too, and joins the map only together with the line.
  async compare(id: string, restore = false): Promise<Compared> {
    if (!this.comparable) return { state: 'failed', reason: 'not-ready' }
    const { broad, trail } = this.ground!
    if (id === trail.id || !choicesOf(trail.id).some((c) => c.id === id))
      return { state: 'failed', reason: 'not-grouped' }
    this.dismiss()
    if (this.other?.id === id) return { state: 'drawn', id }
    if (!broad && !restore) return { state: 'failed', reason: 'no-surroundings' }
    const control = (this.comparing = new AbortController())
    const { signal } = control
    const current = () => control === this.comparing && this.comparable
    const late = setTimeout(() => control.abort(), 20000)
    try {
      const track = pointsOf(id, signal)
      // Without its horizon the map cannot take the line, whatever became of the track.
      track.catch(() => {})
      const found =
        broad ?? (await surroundings('/horizon/' + trail.id + '.bin', signal).catch(() => undefined))
      if (!current()) return { state: 'stale' }
      if (!found) return { state: 'failed', reason: 'no-surroundings' }
      const second = await track
      if (!current()) return { state: 'stale' }
      // The close view may have come in meanwhile, so this is the ground of now.
      const ground = this.ground!
      const next = second && this.lay(second, ground.broad ?? found)
      if (!next) return { state: 'failed', reason: 'invalid' }
      if (!ground.broad) {
        ground.broad = found
        this.install()
      }
      this.pair(next)
      return { state: 'drawn', id }
    } catch {
      return current() ? { state: 'failed', reason: 'unread' } : { state: 'stale' }
    } finally {
      clearTimeout(late)
      if (control === this.comparing) this.comparing = undefined
    }
  }
  // Only the current route again. False if the map cannot be changed now.
  uncompare() {
    if (!this.comparable) return false
    this.dismiss()
    this.chosen = true
    if (this.other) this.pair(undefined)
    return true
  }
  private closer() {
    if (!this.refused) void this.refine()
  }
  // Detailed terrain and picture for a light map. The camera does not move.
  async refine() {
    if (!this.coarse || this.refining || !this.route) return
    const { route } = this
    const seq = this.request
    const control = (this.refining = new AbortController())
    const current = () => seq === this.request && control === this.refining
    const slow = setTimeout(() => current() && this.onCloser('slow'), 10000)
    try {
      const [ground, photo, second] = await Promise.all([
        this.fullGround(route, control.signal),
        this.photo ?? (route.imagery ? raster(route.id) : undefined),
        this.other || this.chosen ? undefined : this.usual(route, control.signal),
      ])
      if (!current()) return
      this.coarse = false
      // The horizon of the light map still serves if the finer one did not come.
      const broad = ground.broad ?? this.ground?.broad
      this.use({ ...ground, broad, photo }, this.chosen ? this.other : (this.other ?? second))
      if (this.eye) this.scene?.prepareWalk(ground.trail, ground.data, this.path, photo)
      this.invalidate()
      this.onCloser('ready')
    } catch {
      if (!current()) return
      this.refused = true
      this.onCloser('failed')
    } finally {
      clearTimeout(slow)
      if (control === this.refining) this.refining = undefined
    }
  }
  // Start over, dropping a request that hangs.
  retry() {
    this.refining?.abort()
    this.refining = undefined
    void this.refine()
  }
  // Show no map yet, but keep a place on it for when it is loaded.
  postpone(t: Trail) {
    this.clear()
    this.later = { id: t.id, eye: false }
  }
  get waiting() {
    return !!this.later
  }
  // Nothing of the previous route may stand behind the words of another.
  clear() {
    this.dismiss()
    this.refining?.abort()
    this.refining = undefined
    this.chosen = false
    this.trail = this.route = this.data = this.ground = this.later = undefined
    this.other = this.photo = this.around = this.relief = undefined
    this.path = []
    this.scene?.dispose()
    this.canvas.hidden = true
    // Setting the size of the canvas also wipes it.
    this.resize()
    this.reset()
  }
  setHidden(hidden: boolean) {
    this.hidden = hidden
    // The view is the same when a viewer closes, so nothing may arrive behind it.
    if (hidden) this.dismiss()
    if (hidden) this.play(false)
    else this.resize()
  }
  setFlat(flat: boolean) {
    this.flat = flat
    this.reset()
    if (flat) this.closer()
  }
  toggleContours() {
    this.contours = !this.contours
    this.onMode()
    this.invalidate()
  }
  // The words beside the map are new, and it keeps clear of them.
  refit() {
    this.fit = undefined
    this.invalidate()
  }
  reset() {
    const wasEye = this.eye
    this.fit = undefined
    this.eye = this.following = this.animating = false
    this.mark = undefined
    this.finish.jump()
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
    const id = this.trail?.id ?? this.later?.id
    if (!id) return
    const { progress, yaw, pitch, zoom, following, flat } = this
    const eye = this.eye || !!this.later?.eye
    const offset = this.offset.toArray()
    return { id, progress, yaw, pitch, zoom, offset, eye, following, flat }
  }
  restore(p: Place) {
    if (p.id !== (this.trail ?? this.later)?.id) return
    this.setFlat(p.flat)
    if (this.later) this.later.eye = p.eye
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
    if (!this.place?.eye) {
      this.following = true
      this.zoom = 1
      this.offset.set(0, 0, 0)
      this.yaw = 0
      this.pitch = 0.84
      this.tween = 1
    }
    this.closer()
    this.seek(f)
  }
  changeZoom(factor: number) {
    this.zoom = clamp(this.zoom * factor, 0.65, this.eye ? 2.8 : 36)
    if (factor > 1) this.closer()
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
    const fine = ratio * qualities[this.quality]
    this.renderer?.setSize(Math.round(w * fine), Math.round(h * fine), false)
    this.overlay.width = Math.round(w * ratio)
    this.overlay.height = Math.round(h * ratio)
    this.overlay.getContext('2d')!.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.invalidate()
  }

  play(active: boolean) {
    if (!this.trail) return
    if (active) this.closer()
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
    if (active) this.finish.play(this.progress)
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
    if (active) this.closer()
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
    this.finish.jump()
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
    const moving = this.animating || this.tween < 1
    if (moving && this.paced && !this.isFlat) this.measure(now - this.paced)
    this.paced = moving ? now : 0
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
    else if (this.finish.reached(this.progress) && !this.isFlat) this.onFinish()
  }

  // Under 25 frames a second on average over 30 frames: draw the relief more simply.
  private measure(gap: number) {
    // A pause of the whole page says nothing about drawing.
    if (gap > 500) return
    this.pace.frames++
    this.pace.time += gap
    if (this.pace.frames < 30) return
    const slow = this.pace.time / this.pace.frames > 40
    this.pace = { frames: 0, time: 0 }
    if (!slow || this.quality === qualities.length - 1) return
    this.quality++
    this.scene!.simplify(rings(this.quality))
    this.resize()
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
  // A map may come before its words, so any of these may be missing.
  private boxes(all: string) {
    return [...document.querySelectorAll(all)].map((e) => e.getBoundingClientRect())
  }
  // What the words, tools and profile leave free. A notice makes the words larger, so its
  // route always keeps to the first of these: right of the figures on a narrow landscape
  // screen, elsewhere below the tools and above the words of a phone or the profile of a
  // large screen. The most any route gives way is all of it at once, clear of the plate of
  // the scale as well, which is 6 px larger than its box.
  private room(w: number, h: number, most: boolean) {
    const landscape = h < 530 && w > h
    const room = { left: 0, top: 0, bottom: h }
    if (most ? landscape || w > 760 : landscape && w <= 760)
      room.left = Math.max(...this.boxes('.stats > div,button.closure' + (most ? ',.place button' : '')).map((b) => b.right)) + 9
    if (most || !landscape) room.top = Math.max(...this.boxes('.lens > *').map((b) => b.bottom)) + (most ? 15 : 9)
    if (!landscape) room.bottom = Math.min(...this.boxes(w <= 760 ? 'article' : '#profile').map((b) => b.top)) - (w <= 760 ? 11 : 9)
    return room
  }
  // Whether something in front of the map covers the circle of an end.
  private cover(w: number) {
    const boxes: { box: DOMRect; round: number }[] = []
    for (const e of document.querySelectorAll('header button,header a,.switch,.lens button,.no-views,#controls > *,#profile,.place button,button.closure,.actions button')) {
      const { x, y, width, height } = e.getBoundingClientRect()
      // The profile has no border, and half a pixel of it does not show.
      const edge = e.id === 'profile' ? 0.5 : 0
      const box = new DOMRect(x + edge, y + edge, width - 2 * edge, height - 2 * edge)
      // Round corners leave room for a circle.
      const round = Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, box.width / 2, box.height / 2)
      boxes.push({ box, round })
    }
    // The strokes of the words: the box of a line is wider and higher.
    const pen = this.overlay.getContext('2d')!
    pen.save()
    for (const e of document.querySelectorAll('article > :not(.actions)')) {
      const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (texts.nextNode()) {
        const text = texts.currentNode
        range.selectNodeContents(text)
        pen.font = getComputedStyle(text.parentElement!).font
        const ink = pen.measureText(text.textContent!.trim())
        const above = ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent + 1.5
        const below = ink.fontBoundingBoxDescent - ink.actualBoundingBoxDescent + 1.5
        for (const box of range.getClientRects() as Iterable<DOMRect>)
          boxes.push({ box: new DOMRect(box.x + 1.5, box.y + above, box.width - 3, box.height - above - below), round: 0 })
      }
    }
    pen.restore()
    const bar = document.getElementById('mapScale')?.getBoundingClientRect()
    return (ends: { x: number; y: number }[], r: number, width: number) => {
      // The scale is as long as the map will make it. Its plate has a soft shadow, and the
      // size here is what shows on the screen.
      const all = bar?.width ? [...boxes, { box: new DOMRect(bar.x - 6, bar.y - 10.8, this.scale(w, width).length + 12, bar.height + 16.3), round: 5 }] : boxes
      return ends.some(({ x, y }) =>
        all.some(
          ({ box: b, round }) =>
            b.width > 0 &&
            Math.hypot(x - clamp(x, b.left + round, b.right - round), y - clamp(y, b.top + round, b.bottom - round)) < r + round,
        ),
      )
    }
  }
  // Approximate screen scale in the horizontal plane through the camera target.
  private scale(w: number, width: number) {
    const mpp = (width * this.trail!.size) / w
    const most = mpp * (w < 760 ? 66 : 108)
    const unit = Math.pow(10, Math.floor(Math.log10(most)))
    const metres = unit * [5, 2, 1].find((n) => unit * n <= most)!
    return { metres, length: Math.round(metres / mpp) }
  }
  private camera(w: number, h: number): Pose {
    if (this.eye) return this.walkingCamera(w, h)
    // Routes with a notice, and the walks of a destination that are picked by hand.
    const { id } = this.trail!
    if (!this.fit) {
      const shut = !!document.querySelector('article .closure')
      const beside = shut || (choicesOf(id).length > 0 && !companionOf(id))
      this.fit = framing(w, h, this.path, (p) => this.world(p).y, this.isFlat, this.other?.path, beside, shut ? this.room(w, h, false) : undefined, this.room(w, h, true), this.cover(w), this.other || companionOf(id) ? 0 : NEAR)
    }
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
    // A second route chosen by the user, seen from above in 3D. The usual mist comes
    // back while the camera moves in for a tour.
    const chosen = this.other && !this.isFlat && !companionOf(this.trail.id)
    const wide = !chosen ? 0 : this.following ? 1 - this.tween : 1
    // With a picture the figure is a little larger, so that it can be recognised.
    const portrait = this.style?.portrait
    const height = ((portrait ? 0.029 : 0.021) * this.tween) / Math.max(1, this.zoom)
    if (this.isFlat) {
      const size = w / width
      ctx.fillStyle = '#172628'
      ctx.fillRect(0, 0, w, h)
      if (this.other)
        ctx.drawImage(
          (this.around ??= shade(this.ground!.broad!, this.trail.size)),
          cx * w - (1.5 + focus.x) * size,
          cy * h - (1.5 + focus.z) * size,
          3 * size,
          3 * size,
        )
      ctx.drawImage(
        this.photo ?? (this.relief ??= shade(this.data!, this.trail.size / 3)),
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
      this.scene!.draw(w, h, this.pose, this.contours, wide)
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
    const { metres, length } = this.scale(w, width)
    const bar = this.compass.ownerDocument.getElementById('mapScale')
    if (bar) {
      const text = metres >= 1000 ? metres / 1000 + ' km' : metres + ' m'
      if (bar.textContent !== text) bar.textContent = text
      bar.style.width = length + 'px'
    }
    // On phones and tablets the buttons and text around the map leave little room. With a
    // second route the ends may lie anywhere, on a large screen too. The profile is always
    // in front of the map and would hide a label.
    const pair = !!this.other && !this.following
    const around = w <= 1050 || pair ? '.lens button, .no-views, article, .chosen + .ground, #controls, .switch, header, ' : ''
    const avoid = this.following ? [] : [...document.querySelectorAll(around + '#profile')].map((e) => e.getBoundingClientRect())
    // The words of the scale stand above its bar and may be wider than it.
    const rule = avoid.length ? bar?.getBoundingClientRect() : undefined
    if (rule?.width) avoid.push(new DOMRect(rule.x - 6, rule.y - 10, rule.width + 12, rule.height + 16))
    if (this.other) drawCompanion(ctx, w, h, this.other, this.path, project, this.following, avoid, !chosen)
    // On the flat map of a phone held sideways the walks of a destination picked by hand reach
    // down to the dark at the bottom, where the folded profile stands. The ends are named above it.
    const { id } = this.trail
    const low = !this.following && w <= 760 && h <= 530 && w > h && choicesOf(id).length > 0 && !companionOf(id)
    const floor = low && this.isFlat ? [{ left: 0, right: w, top: h * 0.8, bottom: h }] : []
    // In 3D with a second route they only keep off the corner of its button, 44 px wide, 62 px
    // from the right and 15 px from the bottom. Folding draws no new frame, so the corner is
    // always kept.
    if (low && chosen) floor.push({ left: w - 110, right: w, top: h - 63, bottom: h })
    // And off the circles of both ends.
    if (pair) {
      for (const f of [0, 1]) {
        const { x, y } = project(at(this.path, f))
        floor.push({ left: x - 8, right: x + 8, top: y - 8, bottom: y + 8 })
      }
    }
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
      [...avoid, ...floor],
      !!this.other,
    )
    // From above the hat hides the face, so the same picture also stands over the head.
    if (portrait && this.following && this.tween >= 1) {
      const p = project(at(this.path, this.mark ?? this.progress))
      const y = p.y - (this.isFlat ? 38 : ((height * w) / width) * Math.cos(this.pose.pitch) * 1.15 + 22)
      ctx.save()
      ctx.beginPath()
      ctx.arc(p.x, y, 17, 0, Math.PI * 2)
      ctx.lineWidth = 5
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.clip()
      ctx.drawImage(portrait, p.x - 17, y - 17, 34, 34)
      ctx.restore()
    }
  }
}

import './film.css'
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import { direct, footing, fov, reliefOf, script, tall, type Relief } from './director'
import { el, tool } from './icons'
import { Landscape } from './landscape'
import type { Look, Portrait } from './look'
import { at, clamp, type Point, type Trail } from './model'
import { choose, ending } from './shots'
import type { Stage } from './stage'
import { figures } from './stations'
import { describe, fileFor, handOver, recordable, shareable, verify } from './video'

type Style = { look: Look; portrait?: Portrait } | undefined
type Scenery = NonNullable<Awaited<ReturnType<Stage['scenery']>>>
type Options = {
  trail: Trail
  stage: Stage
  style: () => Style
  start: boolean
  auto: boolean
  setAuto: (on: boolean) => boolean
  dress: () => void
}
const lime = '#d0fb62'
const fonts = '"PingFang SC","Microsoft YaHei",sans-serif'
class Halt extends Error {}

function sky() {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 256
  const ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, '#6fa6c8')
  g.addColorStop(0.3, '#a9cbd9')
  g.addColorStop(0.5, '#c9dde0')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 4, 256)
  const texture = new CanvasTexture(c)
  texture.colorSpace = SRGBColorSpace
  return texture
}
// The track laid on the ground as a flat band.
function band(path: Point[], relief: Relief, width: number, lift: number) {
  const position: number[] = [],
    index: number[] = []
  path.forEach((p, i) => {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(path.length - 1, i + 1)]
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1
    for (const s of [-0.5, 0, 0.5]) {
      const x = p.x - ((b.z - a.z) / l) * s * width,
        z = p.z + ((b.x - a.x) / l) * s * width
      position.push(x, relief(x, z) + lift, z)
    }
    if (!i) return
    const k = i * 3
    for (const j of [0, 1]) index.push(k + j - 3, k + j, k + j - 2, k + j - 2, k + j, k + j + 1)
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setIndex(index)
  return g
}
// A soft shadow that follows the ground under the figure.
function shade(relief: Relief) {
  const n = 12
  const g = new BufferGeometry()
  const position = new Float32BufferAttribute(new Float32Array((n + 1) ** 2 * 3), 3)
  const color = new Float32Array((n + 1) ** 2 * 4)
  const index: number[] = []
  for (let i = 0; i < (n + 1) ** 2; i++) {
    const x = i % (n + 1),
      y = Math.floor(i / (n + 1))
    color[i * 4 + 3] = 0.6 * (1 - clamp(Math.hypot(x - n / 2, y - n / 2) / (n / 2))) ** 1.3
    if (x && y) index.push(i, i - 1, i - n - 2, i, i - n - 2, i - n - 1)
  }
  g.setAttribute('position', position)
  g.setAttribute('color', new Float32BufferAttribute(color, 4))
  g.setIndex(index)
  const mesh = new Mesh(
    g,
    new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
  )
  mesh.frustumCulled = false
  const move = (x: number, z: number) => {
    for (let i = 0; i < position.count; i++) {
      const a = x + ((i % (n + 1)) / n - 0.5) * tall * 0.75,
        b = z + (Math.floor(i / (n + 1)) / n - 0.5) * tall * 0.75
      position.setXYZ(i, a, relief(a, b) + tall * 0.012, b)
    }
    position.needsUpdate = true
  }
  return { mesh, move }
}

/** Everything needed to draw one moment of the film onto an upright canvas. */
export function theatre(canvas: HTMLCanvasElement, s: Scenery, trail: Trail, style: Style) {
  const { width: w, height: h } = canvas
  const gl = document.createElement('canvas')
  gl.width = w
  gl.height = h
  const context = gl.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true })
  if (!context) throw new Halt('现在开不出第二个 3D 画面。关掉其他页面后重试。')
  const renderer = new WebGLRenderer({ canvas: gl, context, antialias: true })
  renderer.setSize(w, h, false)
  const land = new Landscape(renderer)
  land.simplify(32)
  land.install(s.trail, s.data, s.broad, s.photo)
  land.dress(style?.look, style?.portrait)
  const relief = reliefOf(s.trail, s.data, s.broad)
  const choice = choose(s.trail, s.path, s.data)
  const plan = direct(s.trail, s.path, relief, script(s.trail, choice.picks))
  const paint = (opacity: number, depthTest: boolean) =>
    new MeshBasicMaterial({ color: new Color(lime), transparent: true, opacity, depthTest, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  const near = new Mesh(band(s.path, relief, tall * 0.3, tall * 0.01), paint(0.5, true))
  const far = new Mesh(band(s.path, relief, 0.011, 0.002), paint(0, false))
  const shadow = shade(relief)
  const air = sky()
  shadow.mesh.renderOrder = 1
  land.add(near, far, shadow.mesh)

  const ctx = canvas.getContext('2d', { alpha: false })!
  const held = document.createElement('canvas')
  held.width = w
  held.height = h
  let shown = -1
  const unit = w / 720
  const kilometres = (m: number) => (m / 1000).toFixed(2)
  const [whole, climb] = ending(trail)
  const text =(words: string, x: number, y: number, size: number, weight = 600, color = '#fff') => {
    ctx.font = `${weight} ${size * unit}px ${fonts}`
    // Long names shrink rather than run out of the picture.
    const room = w - x * unit - 40 * unit
    const width = ctx.measureText(words).width
    if (width > room) ctx.font = `${weight} ${(size * unit * room) / width}px ${fonts}`
    ctx.fillStyle = color
    ctx.fillText(words, x * unit, y * unit)
  }
  function draw(time: number) {
    const f = plan.frame(time)
    // Keep the last picture of the previous shot for a short dissolve.
    if (f.shot !== shown && shown >= 0) held.getContext('2d')!.drawImage(gl, 0, 0)
    const fresh = f.shot
    land.walk(f.phase, f.position, f.angle, tall, footing(f, relief))
    shadow.move(f.position.x, f.position.z)
    far.material.opacity = 0.95 * clamp((f.pull - 0.03) / 0.2)
    far.visible = far.material.opacity > 0
    near.visible = f.pull < 0.3
    land.shoot(w, h, f.eye, f.target, fov, air)
    ctx.drawImage(gl, 0, 0)
    const part = f.part * plan.shots[f.shot].seconds
    if (fresh > 0 && part < 0.4) {
      ctx.globalAlpha = 1 - part / 0.4
      ctx.drawImage(held, 0, 0)
      ctx.globalAlpha = 1
    }
    shown = fresh
    if (f.pull > 0.5) {
      ctx.globalAlpha = clamp((f.pull - 0.5) * 3)
      const mark = (m: number, words: string) => {
        const p = at(s.path, m / s.trail.length)
        const q = land.project(land.point(p.x, p.altitude, p.z), w, h)
        ctx.beginPath()
        ctx.arc(q.x, q.y, 9 * unit, 0, 7)
        ctx.fillStyle = '#16241b'
        ctx.fill()
        ctx.lineWidth = 4 * unit
        ctx.strokeStyle = '#fff'
        ctx.stroke()
        if (words) text(words, q.x / unit + 18, q.y / unit + 8, 24, 700)
        return q
      }
      ctx.shadowColor = '#000b'
      ctx.shadowBlur = 8 * unit
      const [a, b] = [at(s.path, 0), at(s.path, 1)]
      const joined = Math.hypot(a.x - b.x, a.z - b.z) < 0.06
      mark(0, joined ? '起终点' : '起点')
      const q = mark(s.trail.length, joined ? '' : '终点')
      if (style?.portrait) {
        const r = 34 * unit
        ctx.save()
        ctx.beginPath()
        ctx.arc(q.x, q.y - r * 1.5, r, 0, 7)
        ctx.stroke()
        ctx.clip()
        ctx.drawImage(style.portrait, q.x - r, q.y - r * 2.5, r * 2, r * 2)
        ctx.restore()
      }
      ctx.shadowBlur = 0
      ctx.globalAlpha = 1
    }
    words(f.shot, f.metres)
  }
  function words(shot: number, metres: number) {
    const top = ctx.createLinearGradient(0, 0, 0, 210 * unit)
    top.addColorStop(0, '#07161acc')
    top.addColorStop(1, '#07161a00')
    ctx.fillStyle = top
    ctx.fillRect(0, 0, w, 210 * unit)
    const foot = ctx.createLinearGradient(0, h - 300 * unit, 0, h)
    foot.addColorStop(0, '#07161a00')
    foot.addColorStop(1, '#07161ae6')
    ctx.fillStyle = foot
    ctx.fillRect(0, h - 300 * unit, w, 300 * unit)
    const bottom = h / unit
    ctx.textBaseline = 'alphabetic'
    text('3D 模拟预览 · 不是完成证明', 40, 62, 24, 600, lime)
    text(trail.name, 40, 118, 46, 800)
    const last = shot === plan.shots.length - 1
    const pick = choice.picks[shot - 1]
    const height = Math.round(at(s.path, metres / s.trail.length).altitude)
    text(last ? whole : `本段约 ${kilometres(metres)} km`, 40, bottom - 158, 42, 800)
    text(
      last
        ? climb
        : shot === 0
          ? `从起点出发 · 估算海拔 ${height} m`
          : `${pick.reason} · 估算海拔 ${height} m`,
      40, bottom - 116, 27, 600, '#e6efeb',
    )
    text('仅供预览，不能用于导航 · 人物与地形起伏经过放大', 40, bottom - 68, 21, 600, '#ffdd9e')
    text(
      `© OpenStreetMap contributors · Mapzen · Copernicus DEM${s.photo ? ' · 含经处理的 Copernicus Sentinel 数据 2024–2026' : ''}`,
      40, bottom - 34, 18, 500, '#d3dedb',
    )
  }
  return {
    plan,
    choice,
    gl,
    draw,
    destroy() {
      for (const m of [near, far, shadow.mesh]) {
        m.geometry.dispose()
        m.material.dispose()
      }
      air.dispose()
      land.destroy()
      renderer.forceContextLoss()
      gl.width = held.width = 1
    },
  }
}

// Stands in the empty frame until a film is made. Drawn from what is already here: the
// heights of the route and the user's picture. The film paints over it before recording.
function cover(canvas: HTMLCanvasElement, trail: Trail, portrait?: Portrait) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.save()
  ctx.scale(canvas.width / 720, canvas.width / 720)
  const air = ctx.createLinearGradient(0, 0, 0, 1280)
  air.addColorStop(0, '#17404b')
  air.addColorStop(0.42, '#6d9c9a')
  air.addColorStop(0.62, '#e3c48f')
  ctx.fillStyle = air
  ctx.fillRect(0, 0, 720, 1280)
  const ridge = (height: (f: number) => number) => {
    ctx.beginPath()
    for (let i = 0; i <= 90; i++) ctx.lineTo(i * 8, height(i / 90))
  }
  const fill = (color: string) => {
    ctx.lineTo(720, 1280)
    ctx.lineTo(0, 1280)
    ctx.fillStyle = color
    ctx.fill()
  }
  ridge((f) => 690 - 70 * Math.sin(f * 5 + 0.6) - 26 * Math.sin(f * 13))
  fill('#54807f')
  ridge((f) => 780 - 60 * Math.sin(f * 6.5 + 3) - 22 * Math.sin(f * 17 + 1))
  fill('#2f5a58')
  // The nearest ridge is the profile of this route.
  const { profile, low, peak } = trail
  const own = (f: number) => {
    const i = f * (profile.length - 1)
    const a = profile[Math.floor(i)]
    return 930 - (170 * (a + (profile[Math.ceil(i)] - a) * (i % 1) - low)) / Math.max(60, peak - low)
  }
  ridge(own)
  fill('#10292a')
  ridge(own)
  ctx.lineWidth = 6
  ctx.lineJoin = 'round'
  ctx.strokeStyle = lime
  ctx.stroke()
  if (portrait) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(360, 400, 112, 0, 7)
    ctx.lineWidth = 16
    ctx.stroke()
    ctx.clip()
    ctx.drawImage(portrait, 248, 288, 224, 224)
    ctx.restore()
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const text = (words: string, y: number, size: number, weight: number, color: string) => {
    ctx.font = `${weight} ${size}px ${fonts}`
    const width = ctx.measureText(words).width
    if (width > 640) ctx.font = `${weight} ${(size * 640) / width}px ${fonts}`
    ctx.fillStyle = color
    ctx.fillText(words, 360, y)
  }
  text('智能成片', 150, 34, 700, lime)
  text(trail.name, 224, 66, 800, '#fff')
  text('9:16 竖屏 · 约 15 秒', 1050, 40, 700, '#fff')
  text('还没有生成短片', 1108, 30, 600, '#d3dedb')
  text('仅供预览，不能用于导航', 1206, 28, 600, '#ffdd9e')
  ctx.restore()
}

export function film({ trail, stage, style, start, auto, setAuto, dress }: Options) {
  document.querySelector<HTMLDialogElement>('.film')?.close()
  const box = document.createElement('dialog')
  box.className = 'information film'
  box.setAttribute('aria-label', '智能成片')
  box.innerHTML = `<div class="heading"><h2>智能成片</h2>${tool('close', '关闭', 'X')}</div>
    <div class="reading">
      <div class="screen"><canvas width="720" height="1280" aria-label="短片画面"></canvas><video controls playsinline loop muted hidden aria-label="成片"></video></div>
      <div class="desk">
        <p class="film-name"></p>
        <p class="film-state" role="status"></p>
        <progress max="100" value="0" aria-label="合成进度" hidden></progress>
        <div class="send"><button class="make system">生成短片</button><button class="halt" hidden>取消</button></div>
        <div class="send keep" hidden><button class="save system">保存视频</button><button class="load">下载文件</button></div>
        <p class="how" hidden></p>
        <label class="auto"><input type="checkbox"><span><b>AI 自动成片</b>从起点连续播放到终点后，自动在本机合成</span></label>
        <button class="own">换我的形象</button>
        <p class="why">选镜用本机聚类：按里程、高低、坡度、弯曲和两侧地势，把本段分成几类，各取最典型的一段。没有使用云端生成式 AI。</p>
        <ol class="picks" hidden></ol>
        <p class="warning">这是 3D 模拟预览，不是真实完成证明。仅供预览，不能用于导航。头像和视频只留在本机，不会自动外发。</p>
      </div>
    </div>`
  const get = <T extends HTMLElement>(q: string) => box.querySelector<T>(q)!
  const canvas = get<HTMLCanvasElement>('canvas'),
    video = get<HTMLVideoElement>('video'),
    state = get('.film-state'),
    bar = get<HTMLProgressElement>('progress'),
    make = get<HTMLButtonElement>('.make'),
    halt = get<HTMLButtonElement>('.halt'),
    save = get<HTMLButtonElement>('.save'),
    how = get('.how'),
    toggle = get<HTMLInputElement>('.auto input')
  get('.film-name').textContent = `${trail.name} · 本段约 ${figures(trail).length} km · 竖屏约 15 秒`
  toggle.checked = auto
  if (((navigator as { deviceMemory?: number }).deviceMemory ?? 4) < 4) {
    canvas.width = 540
    canvas.height = 960
  }
  const probe = document.createElement('video')
  // Types that failed here once are not tried again.
  const refused = new Set<string>()
  const types = () =>
    typeof MediaRecorder === 'undefined' || !canvas.captureStream
      ? []
      : recordable((k) => MediaRecorder.isTypeSupported(k), (k) => !!probe.canPlayType(k)).filter((k) => !refused.has(k))
  let url = '',
    file: File | undefined,
    control: AbortController | undefined
  function forget() {
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.hidden = true
    canvas.hidden = false
    if (url) URL.revokeObjectURL(url)
    url = ''
    file = undefined
    get('.keep').hidden = how.hidden = true
    cover(canvas, trail, style()?.portrait)
  }
  const stop = (reason: string) => control?.abort(new Halt(reason))

  async function generate() {
    if (control) return
    if (!stage.supports3D) return void (state.textContent = '现在没有 3D 画面，无法合成短片。路线、里程和平面图仍可用。')
    if (!types().length) return void (state.textContent = '这个浏览器不能在本机录制视频。请更新系统，或换用新版 Chrome、Safari 打开。')
    forget()
    const { signal } = (control = new AbortController())
    make.hidden = true
    halt.hidden = bar.hidden = false
    bar.value = 0
    state.textContent = '正在准备近景地形…'
    let stream: MediaStream | undefined, show: ReturnType<typeof theatre> | undefined
    let recorder: MediaRecorder | undefined
    const aborted = new Promise<never>((_, no) => signal.addEventListener('abort', () => no(signal.reason)))
    aborted.catch(() => {})
    const during = <T>(work: Promise<T>) => Promise.race([work, aborted])
    try {
      if (document.hidden) throw new Halt('页面在后台，没有开始。回到前台后点「生成短片」。')
      const scenery = await during(stage.scenery())
      if (!scenery || scenery.trail.id !== trail.id) throw new Halt('近景地形没有载入，请检查网络后重试。')
      state.textContent = '正在本机挑选路段…'
      await during(new Promise((r) => setTimeout(r, 30)))
      show = theatre(canvas, scenery, trail, style())
      show.gl.addEventListener('webglcontextlost', () => stop('3D 画面中断，已安全停止。可以重新生成。'))
      const { picks, level, count } = show.choice
      const list = get('.picks')
      list.hidden = false
      list.replaceChildren(
        ...picks.map((p) => {
          const li = document.createElement('li')
          li.textContent = `本段约 ${(p.metres / 1000).toFixed(2)} km：${p.reason}，代表本段约 ${Math.round(p.share * 100)}%`
          return li
        }),
      )
      get('.why').textContent = `选镜用本机聚类：比较 ${count} 个路段的里程、高低、坡度、弯曲和两侧地势，分成 ${picks.length} 类，各取最典型的一段${level ? '。这条线起伏小，主要按里程和走向区分' : ''}。没有使用云端生成式 AI。`
      show.draw(0)
      stream = canvas.captureStream(30)
      const parts: Blob[] = []
      for (const type of types()) {
        try {
          recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 })
          recorder.ondataavailable = (e) => void (e.data.size && parts.push(e.data))
          recorder.onerror = () => {
            refused.add(type)
            stop('录制中断。请重新生成，会换一种视频格式。')
          }
          recorder.start(1000)
          break
        } catch {
          refused.add(type)
          recorder = undefined
        }
      }
      if (!recorder) throw new Halt('这台设备没有可用的视频编码。请更新系统，或换用新版 Chrome、Safari 打开。')
      const wanted = recorder.mimeType
      const { duration } = show.plan
      const play = show.draw
      await during(
        new Promise<void>((done, fail) => {
          const from = performance.now()
          let last = 0
          const step = (now: number) => {
            if (signal.aborted) return
            const time = Math.max(0, now - from) / 1000
            // Thirty pictures a second are enough for the file.
            if (now - last > 28) {
              last = now
              try {
                play(Math.min(time, duration - 0.001))
              } catch (e) {
                return fail(e)
              }
              const done = Math.min(99, Math.floor((time / duration) * 100))
              bar.value = done
              state.textContent = `正在本机合成 ${done}%，请留在这个页面`
            }
            if (time < duration + 0.1) requestAnimationFrame(step)
            else done()
          }
          requestAnimationFrame(step)
        }),
      )
      const ended = new Promise((r) => recorder!.addEventListener('stop', r, { once: true }))
      recorder.stop()
      await during(ended)
      state.textContent = '正在检查文件能否播放…'
      const blob = new Blob(parts, { type: (recorder.mimeType || wanted).split(';')[0] })
      url = URL.createObjectURL(blob)
      const good = await during(verify(url, duration * 0.7, signal))
      if (!good) {
        for (const k of types()) if (k.split(';')[0] === blob.type) refused.add(k)
        throw new Halt(types().length ? '生成的文件在这里播放不了，没有保留。重新生成会换一种视频格式。' : '生成的文件在这里播放不了，没有保留。请换用新版 Chrome 或 Safari。')
      }
      file = fileFor(blob, trail.name)
      video.src = url
      video.hidden = false
      canvas.hidden = true
      void video.play().catch(() => {})
      state.textContent = `已生成，可以播放：${good.seconds.toFixed(1)} 秒，${good.width}×${good.height}，${describe(wanted)}，${(blob.size / 1e6).toFixed(1)} MB`
      get('.keep').hidden = how.hidden = false
      how.textContent = shareable(file, navigator)
        ? '点「保存视频」会打开系统面板，请在里面选「存储视频」或保存到相册。'
        : '这个浏览器不能直接打开系统保存面板。点「保存视频」会下载文件，再从「下载」或「文件」中存入相册。'
    } catch (e) {
      forget()
      state.textContent = e instanceof Halt ? e.message : '合成没有完成，请重新生成。'
      if (!(e instanceof Halt)) console.warn(e)
    } finally {
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      for (const track of stream?.getTracks() ?? []) track.stop()
      show?.destroy()
      control = undefined
      make.hidden = false
      make.textContent = '重新生成'
      halt.hidden = bar.hidden = true
    }
  }
  function download() {
    if (!file) return
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    a.click()
    how.textContent = '已交给浏览器下载。完成后可从「下载」或「文件」中打开，再存入相册。'
  }
  const hide = () => {
    if (!document.hidden) return
    video.pause()
    stop('页面切到后台，已安全停止。回来后可以重新生成。')
  }
  document.addEventListener('visibilitychange', hide)
  make.onclick = () => void generate()
  halt.onclick = () => stop('已取消，没有留下文件。')
  get('.load').onclick = download
  save.onclick = async () => {
    if (!file) return
    if (!shareable(file, navigator)) return download()
    save.disabled = true
    const result = await handOver(file, navigator)
    save.disabled = false
    how.textContent = {
      shared: '已交给系统面板。是否存入相册，以系统提示和相册为准。',
      cancelled: '已关闭系统面板，视频还在这里，可以再试或下载文件。',
      failed: '系统面板没有打开。请点「下载文件」，再从「下载」或「文件」中存入相册。',
    }[result]
  }
  toggle.onchange = () => {
    const kept = setAuto(toggle.checked)
    if (!control) state.textContent = (toggle.checked ? '已开启自动成片' : '已关闭自动成片') + (kept ? '。' : '，仅本次访问有效。')
  }
  get('.own').onclick = () => {
    box.close()
    dress()
  }
  get('.tool').onclick = () => box.close()
  box.onclose = () => {
    stop('')
    document.removeEventListener('visibilitychange', hide)
    forget()
    box.remove()
  }
  el('#app').append(box)
  box.showModal()
  cover(canvas, trail, style()?.portrait)
  state.textContent = '不必走完全程，也可以先生成预览。'
  if (start) void generate()
}

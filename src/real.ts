import './real.css'
import {
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  WebGLRenderer,
} from 'three'
import { icon, km, pad } from './icons'
import type { Trail } from './model'
import { indexOf, photoId, spotOf } from './stations'

type Shot = {
  src: string
  kind: 'photo' | 'sphere'
  title: string
  source: string
  year: string
  author: string
  license: string
  licenseUrl: string
  metres: number
  offset: number
  u?: number
  v?: number
}

// Phones get a copy made for them. The original is loaded only when asked for.
const phone = matchMedia('(max-width:760px),(max-height:530px)')
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

// Keep one WebGL context and one texture for the current stop. Ordinary
// photographs never enter the spherical projection.
function panorama(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: false })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const camera = new PerspectiveCamera(75, 1, 0.1, 100)
  const scene = new Scene()
  const sphere = new SphereGeometry(30, 80, 52).scale(-1, 1, 1)
  const mat = new MeshBasicMaterial()
  scene.add(new Mesh(sphere, mat))
  let yaw = 0,
    pitch = 0
  function draw() {
    if (!mat.map || canvas.hidden) return
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const scale = renderer.getPixelRatio()
    if (canvas.width !== Math.floor(w * scale) || canvas.height !== Math.floor(h * scale))
      renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    camera.lookAt(Math.cos(yaw), Math.tan(pitch), Math.sin(yaw))
    renderer.render(scene, camera)
  }
  const observer = new ResizeObserver(draw)
  observer.observe(canvas)
  return {
    set(image: HTMLImageElement, shot: Shot, keep = false) {
      mat.map?.dispose()
      mat.map = new Texture(image)
      mat.map.colorSpace = SRGBColorSpace
      mat.map.needsUpdate = true
      if (!keep) {
        yaw = (shot.u ?? 0.5) * 2 * Math.PI
        pitch = (0.5 - (shot.v ?? 0.5)) * Math.PI
        camera.fov = 76
      }
      draw()
    },
    move(dx: number, dy: number, zoom = 1) {
      const scale = (camera.fov * Math.PI) / (180 * canvas.clientHeight)
      yaw -= dx * scale
      pitch = clamp(pitch + dy * scale, -1.49, 1.49)
      camera.fov = clamp(camera.fov / zoom, 35, 98)
      draw()
    },
    dispose() {
      observer.disconnect()
      mat.map?.dispose()
      sphere.dispose()
      mat.dispose()
      renderer.dispose()
    },
  }
}

export function realViews(
  trail: Trail,
  shots: Shot[],
  start: string | null,
  position: number,
  signal: AbortSignal,
  change: (spot: string, progress: number) => void,
  close: (locate?: number) => void,
  share: (button: HTMLButtonElement) => void,
  report: (button: HTMLButtonElement) => void,
  reply: () => void,
  panoramas?: () => void,
  facts = '',
) {
  if (!shots.length) throw Error('No views')
  const ids = shots.map((s) => photoId(s.src))
  const named =
    start === '360'
      ? shots.findIndex((s) => s.kind === 'sphere')
      : indexOf(trail.id, 'real', start, ids)
  // The link names a station that is not in the list. The caller says so, and
  // nothing is opened or loaded in its place.
  if (start != null && named < 0) return false
  const box = document.createElement('dialog')
  box.className = 'real'
  box.setAttribute('aria-label', trail.name + '沿途实景')
  box.innerHTML = `
    <div class="vista">
      <img draggable="false" alt="">
      <canvas hidden aria-label="360° 全景，可拖动或用方向键环顾，双指或滚轮缩放" tabindex="0"></canvas>
    </div>
    <div class="shade"></div>
    <div class="real-top">
      <button class="leave" aria-label="返回地图" autofocus>${icon('X', 21)}</button>
      <div><strong>${trail.name}</strong><span class="view-kind"></span><small class="caution">仅供预览，不能用于导航</small></div>
      ${facts}
      ${panoramas ? '<button class="to-tours">360°</button>' : ''}
      <button class="fit"></button>
    </div>
    <button class="original" title="载入原清晰度的照片，文件较大" hidden>看原图</button>
    <span class="load-state" role="status"></span>
    <div class="real-bottom">
      <div class="station-line"><div class="station" aria-live="polite"></div>
        <button class="report-spot">报告问题</button>
        <button class="locate">${icon('MapPin', 15)}在地图上看这里</button>
        <button class="share-spot">${icon('Share2', 15)}分享这一站</button>
        <button class="reply-spot" title="回一句话" aria-label="去不去，回一句话">去不去</button></div>
      <div class="view-controls">
        <button class="prior" aria-label="上一站">${icon('ChevronLeft', 22)}</button>
        <div class="strip" aria-label="实景站点"></div>
        <button class="following" aria-label="下一站">${icon('ChevronRight', 22)}</button>
        <button class="auto"></button>
      </div>
      <div class="credit"><a target="_blank" rel="noopener"></a><a target="_blank" rel="noopener"></a></div>
    </div>`
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    box.querySelector<T>(selector)!
  const canvas = get<HTMLCanvasElement>('canvas')
  const image = get<HTMLImageElement>('.vista img')
  const prior = get<HTMLButtonElement>('.prior')
  const next = get<HTMLButtonElement>('.following')
  const auto = get<HTMLButtonElement>('.auto')
  const fit = get<HTMLButtonElement>('.fit')
  const original = get<HTMLButtonElement>('.original')
  const originals = new Set<number>()
  const message = get('.load-state')
  const strip = get('.strip')
  const source = get<HTMLAnchorElement>('.credit a')
  const rights = get<HTMLAnchorElement>('.credit a:last-child')
  const vista = get('.vista')
  let index = 0,
    playing = false,
    timer = 0,
    slow = 0,
    full = false,
    loaded = false
  let globe: ReturnType<typeof panorama> | undefined
  // While the browser has taken the 3D context away, the plain picture stands in.
  let dark = false
  canvas.addEventListener('webglcontextlost', () => {
    dark = true
    if (loaded && shots[index].kind === 'sphere') show(index)
  })
  canvas.addEventListener('webglcontextrestored', () => {
    dark = false
    if (loaded && shots[index].kind === 'sphere') show(index)
  })
  const spherical = () => !canvas.hidden && !!globe
  // Only the thumbnails in sight are loaded.
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        const thumb = target.querySelector('img')!
        thumb.src = thumb.dataset.src!
        seen.unobserve(target)
      }
    },
    { root: strip },
  )
  const buttons = shots.map((shot, i) => {
    const button = document.createElement('button')
    button.innerHTML = `<img data-src="${shot.src.replace('/views/', '/views/small/')}" alt="">${shot.kind === 'sphere' ? '<b>360°</b>' : ''}`
    button.setAttribute('aria-label', `第 ${i + 1} 站，本段 ${km(shot.metres)} 公里`)
    button.onclick = () => pick(i)
    strip.append(button)
    seen.observe(button)
    return button
  })
  function play(active: boolean) {
    window.clearTimeout(timer)
    playing = active
    auto.setAttribute('aria-label', active ? '暂停播放' : '自动播放')
    auto.innerHTML = icon(active ? 'Pause' : 'Play', 17, true)
    if (active && loaded)
      timer = window.setTimeout(
        () => {
          if (index === shots.length - 1) play(false)
          else show(index + 1)
        },
        spherical() ? 6400 : 4200,
      )
  }
  function pick(i: number) {
    play(false)
    if (i >= 0 && i < shots.length) show(i)
  }
  function fitImage() {
    box.classList.toggle('uncropped', full)
    fit.textContent = spherical() ? '回正' : full ? '铺满' : '全图'
  }
  // With keep, a sphere stays turned the way it is.
  function show(i: number, again = '', keep = false) {
    index = i
    clearTimeout(timer)
    clearTimeout(slow)
    loaded = false
    const shot = shots[i]
    prior.disabled = i === 0
    next.disabled = i === shots.length - 1
    auto.hidden = shots.length < 2
    buttons.forEach((b, n) => b.setAttribute('aria-current', String(n === i)))
    const button = buttons[i]
    strip.scrollLeft = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2
    change(spotOf(trail.id, photoId(shot.src), i), clamp(shot.metres / trail.length, 0, 1))
    source.href = shot.source
    source.textContent = `© ${shot.author} · ${shot.kind === 'sphere' ? 'Panoramax' : 'Wikimedia Commons'} ↗`
    source.title = shot.title
    rights.href = shot.licenseUrl
    rights.textContent = shot.license + ' · 转码'
    const offset = shot.offset < 1 ? '距线不足 1 m' : '距线约 ' + Math.round(shot.offset) + ' m'
    get('.station').textContent =
      `${pad(i + 1)} / ${pad(shots.length)}　本段约 ${(shot.metres / 1000).toFixed(2)} km · ${offset}`
    const kind = get('.view-kind')
    const label = shot.year ? shot.year + ' 年 · ' : ''
    kind.textContent = label + (shot.kind === 'sphere' ? shot.title : '沿途实拍')
    canvas.hidden = image.hidden = fit.hidden = original.hidden = true
    message.hidden = false
    message.textContent = '正在载入实景…'
    image.alt = shot.title
    const offer = (text: string) => {
      message.textContent = text
      message.classList.add('again')
      message.onclick = () => {
        // Back to the phone copy when it was the original that failed.
        originals.delete(i)
        // The same address would join the request that hangs.
        show(i, '?again=' + Date.now(), keep)
      }
    }
    image.onerror = () => {
      clearTimeout(slow)
      play(false)
      offer('此站读取失败，点此重试')
    }
    message.onclick = null
    message.classList.remove('again')
    slow = window.setTimeout(() => offer('这一站载入较慢，点此重试'), 10000)
    image.onload = () => {
      if (signal.aborted || index !== i) return
      clearTimeout(slow)
      message.hidden = true
      if (shot.kind === 'sphere') {
        try {
          if (dark) throw Error('3D 画面中断')
          globe ??= panorama(canvas)
          canvas.hidden = false
          globe.set(image, shot, keep)
        } catch {
          canvas.hidden = true
          // A lost context may still come back to the same renderer.
          if (!dark) {
            globe?.dispose()
            globe = undefined
          }
        }
        kind.textContent = label + shot.title + (spherical() ? ' · 拖动环顾' : ' · 全景原图')
      }
      image.hidden = spherical()
      fit.hidden = false
      original.hidden = !small
      fitImage()
      loaded = true
      play(playing)
    }
    // The candidate in srcset wins over src, which keeps naming the original.
    const small = phone.matches && !originals.has(i)
    image.srcset = small ? shot.src.replace('/views/', '/views/mobile/') + again : ''
    image.src = shot.src + again
  }
  fit.onclick = () => {
    if (spherical()) globe!.set(image, shots[index])
    else {
      full = !full
      fitImage()
    }
  }
  original.onclick = () => {
    play(false)
    originals.add(index)
    show(index, '', true)
  }
  auto.onclick = () => {
    if (!playing && index === shots.length - 1) show(0)
    play(!playing)
  }
  prior.onclick = () => pick(index - 1)
  next.onclick = () => pick(index + 1)
  box.onkeydown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
      const y = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
      if (spherical() && e.target === canvas) globe!.move(-x * 48, -y * 48)
      else if (x) pick(index + x)
    }
  }
  const fingers = new Map<number, [number, number]>()
  const distance = () => {
    const [a, b] = [...fingers.values()]
    return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0
  }
  let swipe = 0
  vista.onpointerdown = (e) => {
    if (e.button !== 0) return
    play(false)
    vista.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    swipe = 0
  }
  vista.onpointermove = (e) => {
    const last = fingers.get(e.pointerId)
    if (!last) return
    const before = distance()
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    const dx = e.clientX - last[0]
    if (spherical()) {
      if (before) globe!.move(0, 0, distance() / before)
      else globe!.move(dx, e.clientY - last[1])
    } else swipe += dx
  }
  vista.onpointerup = (e) => {
    fingers.delete(e.pointerId)
    if (!spherical() && !fingers.size && Math.abs(swipe) > 45) pick(index - Math.sign(swipe))
    swipe = 0
  }
  vista.onpointercancel = (e) => {
    fingers.delete(e.pointerId)
    swipe = 0
  }
  vista.onwheel = (e) => {
    if (!spherical()) return
    e.preventDefault()
    play(false)
    globe!.move(0, 0, Math.exp(-e.deltaY * 0.001))
  }
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
      clearTimeout(slow)
      seen.disconnect()
      image.onload = image.onerror = null
      globe?.dispose()
      box.close()
      box.remove()
    },
    { once: true },
  )
  if (panoramas) get('.to-tours').onclick = panoramas
  get('.leave').onclick = () => close()
  const shareSpot = get<HTMLButtonElement>('.share-spot')
  shareSpot.onclick = () => {
    play(false)
    share(shareSpot)
  }
  const reportSpot = get<HTMLButtonElement>('.report-spot')
  reportSpot.onclick = () => {
    play(false)
    report(reportSpot)
  }
  get('.reply-spot').onclick = () => {
    play(false)
    reply()
  }
  get('.locate').onclick = () => close(clamp(shots[index].metres / trail.length, 0, 1))
  box.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  document.querySelector('#app')!.append(box)
  box.showModal()
  const gap = (s: Shot) => Math.abs(s.metres - trail.length * position)
  const nearest = shots.reduce((best, s, i) => (gap(s) < gap(shots[best]) ? i : best), 0)
  pick(start == null ? nearest : named)
  return true
}

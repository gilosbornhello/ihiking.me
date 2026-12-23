import './film.css'
import { CircleGeometry, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { clear, encode, limits, refusal, save, square, type Crop } from './avatar'
import { createHiker } from './hiker'
import { el, tool } from './icons'
import { hatStyles, packStyles, plain, presets, type Look, type Portrait } from './look'
import { clamp } from './model'

type Style = { look: Look; portrait?: Portrait } | undefined
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const parts = [
  ['coat', '衣服'],
  ['pack', '背包'],
  ['hat', '帽子'],
  ['skin', '肤色'],
] as const

// The figure alone, on a round of ground. Drag to turn it.
function mirror(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true })
  if (!context) return
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true })
  const scene = new Scene()
  const sun = new DirectionalLight(0xffefd8, 2.4)
  sun.position.set(-0.6, 1, -0.9)
  const floor = new Mesh(new CircleGeometry(0.42, 48), new MeshStandardMaterial({ color: 0x4b6a4e, roughness: 1 }))
  floor.rotation.x = -Math.PI / 2
  scene.add(sun, new HemisphereLight(0xfffaf1, 0x9aabb4, 1.9), floor)
  const camera = new PerspectiveCamera(28, 1, 0.1, 10)
  let hiker = createHiker(),
    turn = 0.35,
    frame = 0
  scene.add(hiker.root)
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches
  const draw = (now: number) => {
    frame = 0
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const ratio = Math.min(devicePixelRatio, 2)
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) renderer.setSize(w * ratio, h * ratio, false)
    camera.aspect = w / h
    const far = Math.max(2.45, 1.5 / camera.aspect)
    // The figure faces -Z, so the camera stands there.
    camera.position.set(Math.sin(turn) * far, 0.72, -Math.cos(turn) * far)
    camera.lookAt(0, 0.5, 0)
    camera.updateProjectionMatrix()
    hiker.walk(still ? 0.1 : (now / 1300) % 1)
    renderer.render(scene, camera)
    if (!still) ask()
  }
  const ask = () => (frame ||= requestAnimationFrame(draw))
  let from: number | undefined
  canvas.onpointerdown = (e) => {
    from = e.clientX
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (from === undefined) return
    turn += (e.clientX - from) * 0.011
    from = e.clientX
    ask()
  }
  canvas.onlostpointercapture = () => (from = undefined)
  canvas.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    turn += e.key === 'ArrowLeft' ? -0.25 : 0.25
    ask()
  }
  ask()
  return {
    dress(look: Look, portrait?: Portrait) {
      hiker.dispose()
      hiker = createHiker(look, portrait)
      scene.add(hiker.root)
      ask()
    },
    face(angle: number) {
      turn = angle
      ask()
    },
    destroy() {
      cancelAnimationFrame(frame)
      frame = -1
      hiker.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

export function studio(now: Style, apply: (look?: Look, portrait?: Portrait) => void) {
  document.querySelector<HTMLDialogElement>('.studio')?.close()
  const look = { ...plain, ...now?.look }
  let source: HTMLCanvasElement | undefined = now?.portrait
  let portrait = now?.portrait
  let crop: Crop = { zoom: 1, x: 0, y: 0 }
  const box = document.createElement('dialog')
  box.className = 'information studio'
  box.setAttribute('aria-label', '我的形象')
  const choice = (key: keyof Look, names: string[]) =>
    `<div class="tabs" role="group" data-key="${key}">${names.map((n, i) => `<button data-n="${i}" aria-pressed="false">${n}</button>`).join('')}</div>`
  box.innerHTML = `<div class="heading"><h2>我的形象</h2>${tool('close', '关闭', 'X')}</div>
    <div class="reading">
      <div class="mirror"><canvas tabindex="0" aria-label="3D 形象预览，左右拖动或按方向键旋转"></canvas>
        <div class="tabs"><button data-turn="0">正面</button><button data-turn="1.57">侧面</button><button data-turn="3.14">背面</button></div></div>
      <div class="desk">
        <div class="portrait">
          <canvas class="crop" width="256" height="256" aria-label="圆形取景，拖动调整位置"></canvas>
          <div class="send"><button class="choose system">选择头像</button><button class="remove">不用头像</button></div>
          <input class="file" type="file" accept="image/*" hidden>
        </div>
        <div class="framing" hidden>
          <label>缩放<input type="range" name="zoom" min="1" max="4" step="0.01" value="1"></label>
          <label>左右<input type="range" name="x" min="-1" max="1" step="0.01" value="0"></label>
          <label>上下<input type="range" name="y" min="-1" max="1" step="0.01" value="0"></label>
        </div>
        <p class="studio-state" role="status">头像会贴在脸上和背包徽章上。只存在这个浏览器，不上传。</p>
        ${parts.map(([key, name]) => `<div class="row"><b>${name}</b><div class="swatches" role="group" aria-label="${name}颜色" data-key="${key}">${presets[key].map((p, i) => `<button data-n="${i}" title="${p.name}" aria-label="${name}${p.name}" aria-pressed="false"><i style="background:${hex(p.tones[0])}"></i></button>`).join('')}</div></div>`).join('')}
        <div class="row"><b>帽型</b>${choice('hatStyle', hatStyles)}</div>
        <div class="row"><b>包型</b>${choice('packStyle', packStyles)}</div>
        <div class="send"><button class="use system">用这个形象</button><button class="clear">清除并恢复默认</button></div>
        <p>保存的是重新绘制的小图和上面的选择，不含原图、文件名和拍摄信息。不会出现在分享链接和问题报告里。仅供预览，不能用于导航。</p>
      </div>
    </div>`
  const get = <T extends HTMLElement>(q: string) => box.querySelector<T>(q)!
  const say = (words: string) => (get('.studio-state').textContent = words)
  const circle = get<HTMLCanvasElement>('.crop'),
    input = get<HTMLInputElement>('.file')
  const sliders = [...box.querySelectorAll<HTMLInputElement>('.framing input')]
  let view: ReturnType<typeof mirror>
  let frame = 0
  function refresh() {
    for (const group of box.querySelectorAll<HTMLElement>('[data-key]'))
      for (const b of group.querySelectorAll<HTMLElement>('button'))
        b.setAttribute('aria-pressed', String(Number(b.dataset.n) === look[group.dataset.key as keyof Look]))
    get('.framing').hidden = get('.remove').hidden = !source
    get('.choose').textContent = source ? '换一张' : '选择头像'
    const ctx = circle.getContext('2d')!
    ctx.clearRect(0, 0, 256, 256)
    if (portrait) ctx.drawImage(portrait, 0, 0)
    // Turning or dragging may ask many times between two pictures.
    frame ||= requestAnimationFrame(() => {
      frame = 0
      view?.dress(look, portrait)
    })
  }
  function reframe() {
    if (source) portrait = square(source, source.width, source.height, crop)
    for (const s of sliders) s.value = String(crop[s.name as keyof Crop])
    refresh()
  }
  let picking = 0
  input.addEventListener('cancel', () => say('没有选择图片，形象没有改变。'))
  input.onchange = async () => {
    const file = input.files?.[0]
    const turn = ++picking
    // Emptied at once, so that the same file can be chosen again whatever happens.
    input.value = ''
    if (!file) return void say('没有选择图片，形象没有改变。')
    const no = refusal(file)
    if (no) say(no)
    else {
      say('正在读取图片…')
      try {
        const image = await createImageBitmap(file)
        if (turn !== picking || !box.open) return image.close()
        const { width, height } = image
        if (width * height > limits.pixels || Math.min(width, height) < 32) {
          image.close()
          say(Math.min(width, height) < 32 ? '图片太小，看不清，请换一张。形象没有改变。' : '图片尺寸过大，请先缩小再选。形象没有改变。')
        } else {
          // Work on a smaller copy and let go of the original at once.
          const k = Math.min(1, 1200 / Math.max(width, height))
          source = document.createElement('canvas')
          source.width = Math.round(width * k)
          source.height = Math.round(height * k)
          source.getContext('2d')!.drawImage(image, 0, 0, source.width, source.height)
          image.close()
          // Faces are mostly above the middle of an upright picture.
          crop = { zoom: 1, x: 0, y: height > width ? -0.4 : 0 }
          reframe()
          say('拖动圆形或滑杆调整取景，满意后点「用这个形象」。')
        }
      } catch {
        if (turn !== picking || !box.open) return
        say('读不出这张图，可能已损坏或格式不支持。请换 JPG、PNG 或 WebP。形象没有改变。')
      }
    }
  }
  get('.choose').onclick = () => input.click()
  get('.remove').onclick = () => {
    picking++
    source = portrait = undefined
    refresh()
    say('已从预览中去掉头像，点「用这个形象」后生效。')
  }
  for (const s of sliders)
    s.oninput = () => {
      crop = { ...crop, [s.name]: s.valueAsNumber }
      reframe()
    }
  let grip: [number, number] | undefined
  circle.onpointerdown = (e) => {
    if (!source) return input.click()
    grip = [e.clientX, e.clientY]
    circle.setPointerCapture(e.pointerId)
  }
  circle.onpointermove = (e) => {
    if (!grip || !source) return
    const size = Math.min(source.width, source.height) / crop.zoom
    const move = (d: number, room: number) => (room > 0.5 ? (d * size * 2) / circle.clientWidth / room : 0)
    crop.x = clamp(crop.x - move(e.clientX - grip[0], source.width - size), -1, 1)
    crop.y = clamp(crop.y - move(e.clientY - grip[1], source.height - size), -1, 1)
    grip = [e.clientX, e.clientY]
    reframe()
  }
  circle.onlostpointercapture = () => (grip = undefined)
  box.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button')
    const key = b?.closest<HTMLElement>('[data-key]')?.dataset.key
    if (b?.dataset.turn) view?.face(Number(b.dataset.turn))
    if (!b || !key) return
    look[key as keyof Look] = Number(b.dataset.n)
    refresh()
  })
  const store = () => localStorage
  get('.use').onclick = () => {
    apply({ ...look }, portrait)
    say(
      save(store, { look, picture: portrait && encode(portrait) })
        ? '已换上，行走和短片都会用这个形象。只存在这个浏览器。'
        : '已换上，但浏览器不允许保存（可能是私密模式）。仅本次生效，下次打开可能仍是以前的形象。',
    )
  }
  get('.clear').onclick = () => {
    picking++
    source = portrait = undefined
    Object.assign(look, plain)
    crop = { zoom: 1, x: 0, y: 0 }
    const gone = clear(store)
    apply()
    refresh()
    say(gone ? '已清除头像和选择，恢复默认形象。' : '已换回默认，但浏览器不允许改动存储。仅本次生效，下次打开可能仍是以前的形象，可在浏览器设置里清除本站数据。')
  }
  get('.tool').onclick = () => box.close()
  box.onclose = () => {
    picking++
    cancelAnimationFrame(frame)
    view?.destroy()
    box.remove()
  }
  el('#app').append(box)
  box.showModal()
  try {
    view = mirror(get<HTMLCanvasElement>('.mirror canvas'))
  } catch {
    view = undefined
  }
  if (!view) {
    get('.mirror').classList.add('none')
    get('.mirror').textContent = '这台设备现在没有 3D 预览。头像和颜色仍可设置，在支持 3D 的画面里生效。'
  }
  refresh()
}

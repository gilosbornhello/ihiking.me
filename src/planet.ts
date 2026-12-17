import { createElement, LocateFixed, Minus, Plus } from 'lucide'
import { clamp, type Trail } from './model'
import './planet.css'

type View = {
  width: number
  height: number
  cx: number
  cy: number
  radius: number
  lon: number
  lat: number
  zoom: number
  mobile: boolean
}
type Spot = { x: number; y: number; list: Trail[] }
type Rect = { x: number; y: number; w: number; h: number }

const rad = Math.PI / 180
const home = { lon: 105, lat: 31, zoom: 1 }
const minZoom = 0.78,
  maxZoom = 10

// Orthographic projection. The shader and canvas fallback use its inverse.
function project(t: Trail, f: View): Spot | undefined {
  const delta = (t.lon - f.lon) * rad
  const y = Math.sin(t.lat * rad),
    parallel = Math.cos(t.lat * rad)
  const z = parallel * Math.cos(delta)
  const s = Math.sin(f.lat * rad),
    c = Math.cos(f.lat * rad)
  if (z * c + y * s < 0.09) return
  return {
    x: f.cx + parallel * Math.sin(delta) * f.radius,
    y: f.cy - (y * c - z * s) * f.radius,
    list: [t],
  }
}

const sphereShader = `#version 300 es
precision highp float;
uniform vec3 disc;
uniform vec2 angles;
uniform sampler2D surface, clouds;
out vec4 color;
const float PI = 3.14159265359;
void main(){
  vec2 p = (gl_FragCoord.xy - disc.xy) / disc.z;
  float r = length(p);
  if (r > 1.55) { color = vec4(0.); return; }
  vec3 sun = normalize(vec3(-.53,.74,.48));
  float day = clamp(dot(p,sun.xy)+.47,.0,1.);
  float halo = max(r-1.,0.);
  vec3 air = mix(vec3(.07,.47,.75),vec3(.61,.94,1.),exp(-halo*75.));
  float alpha = (.26 * exp(-halo*8.) + .42 * exp(-halo*28.) + .62 * exp(-halo*139.)) * (.34+.66*day);
  color = vec4(air, min(1.,alpha));
  if (r >= 1.) return;
  vec3 n = vec3(p, sqrt(max(0.,1.-r*r)));
  float s = sin(angles.y), c = cos(angles.y);
  vec2 uv = vec2(.5 + (atan(n.x,n.z*c-n.y*s)+angles.x)/(2.*PI),
                 .5 - asin(clamp(n.z*s+n.y*c,-1.,1.))/PI);
  vec3 ground = texture(surface,uv).rgb;
  float ocean = smoothstep(.04,.12,ground.b-ground.r)*(1.-smoothstep(.22,.41,ground.g));
  float cloud = texture(clouds,uv).r;
  float shade = texture(clouds,uv+vec2(-.0012,-.0016)).r;
  vec3 sea = vec3(.018,.105,.146) + ground*vec3(.56,.95,1.);
  vec3 albedo = mix(ground*vec3(.93,1.02,.98)+vec3(.017,.044,.056),sea,ocean);
  float light = dot(sun,n);
  float dusk = smoothstep(-.53,.36,light);
  vec3 water = ocean*pow(max(0.,dot(reflect(-sun,n),vec3(0.,0.,1.))),22.)*vec3(.39,.56,.63);
  albedo = mix((albedo+water)*(1.-.29*shade),vec3(1.,.99,.97),.78*pow(cloud,1.22));
  vec3 face = albedo*(.42+.67*sqrt(max(0.,light))) + vec3(.0,.019,.034);
  face = mix(face*vec3(.12,.22,.38)+vec3(.006,.024,.052),face,dusk);
  float limb = 1.-n.z;
  face += (vec3(.09,.33,.47)*pow(limb,2.3) + vec3(.41,.61,.77)*pow(limb,11.))*(.37+.72*day);
  face += vec3(.66,.45,.21)*exp(-length(p-vec2(-.58,.815))*5.)*(.21+.56*limb);
  color = mix(vec4(face,1.),color,smoothstep(1.-1.35/disc.z,1.,r));
}`

function globe(canvas: HTMLCanvasElement, maps: HTMLImageElement[]) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    depth: false,
    antialias: false,
    premultipliedAlpha: false,
    powerPreference: 'low-power',
  })
  if (!gl) return cpuGlobe(canvas, maps)
  const program = gl.createProgram()!
  function shader(type: number, code: string) {
    const stage = gl!.createShader(type)!
    gl!.shaderSource(stage, code)
    gl!.compileShader(stage)
    gl!.attachShader(program, stage)
    gl!.deleteShader(stage)
  }
  shader(
    gl.VERTEX_SHADER,
    `#version 300 es
    void main(){
      vec2 uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(uv*2.-1.,0.,1.);
    }`,
  )
  shader(gl.FRAGMENT_SHADER, sphereShader)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('无法绘制地球')
  gl.useProgram(program)
  const disc = gl.getUniformLocation(program, 'disc'),
    angles = gl.getUniformLocation(program, 'angles')
  const textures = maps.map((image, i) => {
    const tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.uniform1i(gl.getUniformLocation(program, i ? 'clouds' : 'surface'), i)
    return tex
  })
  return {
    draw(f: View) {
      const dpr = Math.min(devicePixelRatio, 2, Math.sqrt(3200000 / (f.width * f.height)))
      const w = Math.round(f.width * dpr),
        h = Math.round(f.height * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }
      gl.uniform3f(disc, f.cx * dpr, h - f.cy * dpr, f.radius * dpr)
      gl.uniform2f(angles, f.lon * rad, f.lat * rad)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      textures.forEach((tex) => gl.deleteTexture(tex))
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

// The same camera still works on phones where WebGL is unavailable.
function cpuGlobe(canvas: HTMLCanvasElement, maps: HTMLImageElement[]) {
  const ctx = canvas.getContext('2d')!,
    raster = document.createElement('canvas')
  const g = raster.getContext('2d', { willReadFrequently: true })!
  raster.width = 1536
  raster.height = 768
  const [earth, cloud] = maps.map((image) => {
    g.drawImage(image, 0, 0, 1536, 768)
    return g.getImageData(0, 0, 1536, 768).data
  })
  const size = 464
  raster.width = raster.height = size
  const img = g.createImageData(size, size)
  return {
    draw(f: View) {
      const c = Math.cos(f.lat * rad),
        s = Math.sin(f.lat * rad)
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const x = (2 * i + 1) / size - 1,
            y = 1 - (2 * j + 1) / size,
            d = 1 - x * x - y * y
          if (d < 0) continue
          const z = Math.sqrt(d),
            dst = 4 * (j * size + i)
          const u = (2.5 + (Math.atan2(x, z * c - y * s) + f.lon * rad) / (2 * Math.PI)) % 1
          const v = 0.5 - Math.asin(clamp(z * s + y * c, -1, 1)) / Math.PI
          const src = (Math.min(767, Math.floor(v * 768)) * 1536 + Math.floor(u * 1536)) * 4
          const light = 0.59 + 0.55 * clamp(-0.53 * x + 0.74 * y + 0.48 * z)
          for (let k = 0; k < 3; k++) {
            img.data[dst + k] =
              (earth[src + k] + cloud[src] * 0.49) * light + 14 * k + 150 * (1 - z) ** 5
          }
          img.data[dst + 3] = 255
        }
      g.putImageData(img, 0, 0)
      canvas.width = f.width
      canvas.height = f.height
      ctx.shadowColor = '#55cafa'
      ctx.shadowBlur = 26
      ctx.drawImage(raster, f.cx - f.radius, f.cy - f.radius, 2 * f.radius, 2 * f.radius)
    },
    dispose() {
      raster.width = 0
    },
  }
}

function stars(canvas: HTMLCanvasElement, w: number, h: number) {
  const ctx = canvas.getContext('2d')!
  canvas.width = w
  canvas.height = h
  let seed = 91
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < (w * h) / 820; i++) {
    ctx.fillStyle = i % 9 === 0 ? '#fff6dc' : '#c5e7f6'
    ctx.globalAlpha = 0.15 + 0.7 * random() ** 3
    ctx.beginPath()
    ctx.arc(random() * w, random() * h, 0.28 + random() ** 5, 0, 2 * Math.PI)
    ctx.fill()
  }
}

function clusters(trails: Trail[], f: View) {
  const groups: Spot[] = []
  // The small globe reserves a single China entry instead of covering it with pins.
  const overview = f.radius < 270
  const ordered = overview
    ? [...trails.filter((t) => t.country === '中国'), ...trails.filter((t) => t.country !== '中国')]
    : trails
  for (const trail of ordered) {
    const p = project(trail, f)
    if (!p) continue
    groups.push(p)
    // Merge nearest neighbours again if their new centres would overlap.
    for (let i = 0; i < groups.length - 1; i++) {
      const q = groups[i]
      const same = q.list[0].country === p.list[0].country
      const limit = overview && same && trail.country === '中国' ? Infinity : same ? 38 : 29
      if (Math.hypot(p.x - q.x, p.y - q.y) >= limit) continue
      const a = q.list.length / (q.list.length + p.list.length)
      p.x += (q.x - p.x) * a
      p.y += (q.y - p.y) * a
      p.list.unshift(...q.list)
      groups.splice(i, 1)
      i = -1
    }
  }
  return groups.sort((a, b) => b.list.length - a.list.length)
}

function labelFor(list: Trail[], overview: boolean) {
  const countries = [...new Set(list.map((t) => t.country))]
  if (countries.length > 1) {
    if (countries.every((c) => ['法国', '英国', '挪威'].includes(c))) return '欧洲'
    if (countries.every((c) => ['新西兰', '澳大利亚'].includes(c))) return '大洋洲'
    if (countries.every((c) => ['中国', '尼泊尔'].includes(c))) return '喜马拉雅'
    return countries.join(' · ')
  }
  if (countries[0] !== '中国') return countries[0]
  if (overview) return '中国'
  if (list.every((t) => t.region === list[0].region)) return list[0].region
  // Omit ambiguous area names on mixed clusters; the button still lists regions.
  const areas = [
    ['西南', '云南四川重庆贵州西藏'],
    ['西北', '新疆宁夏陕西青海甘肃'],
    ['华南', '广东香港广西海南'],
    ['华东', '浙江江苏上海安徽江西山东福建'],
    ['华北', '北京河北山西内蒙古天津'],
    ['华中', '湖南湖北河南'],
    ['东北', '吉林辽宁黑龙江'],
  ]
  return (
    areas.find(
      ([, area]) => list.filter((t) => area.includes(t.region)).length > list.length / 2,
    )?.[0] ?? ''
  )
}

function paintPins(layer: HTMLElement, trails: Trail[], f: View, pick: (items: Trail[]) => void) {
  const left = f.mobile ? 0 : Math.min(f.width * 0.31, 380),
    top = f.mobile ? 70 : 82
  const bottom = f.mobile ? f.height * 0.76 : f.height - 40
  const controlY = f.height * (f.mobile ? 0.51 : 0.5)
  const groups = clusters(trails, f).filter(
    ({ x, y }) =>
      x > left + 16 &&
      y > top + 15 &&
      x < f.width - 16 &&
      y < bottom - 15 &&
      (x < f.width - (f.mobile ? 68 : 85) || Math.abs(y - controlY) > 85),
  )
  const busy: Rect[] = groups.map(({ x, y }) => ({ x: x - 17, y: y - 17, w: 34, h: 34 }))
  busy.push({ x: f.width - 76, y: controlY - 88, w: 76, h: 176 })
  let shown = 0
  const labels = new Set<string>()
  groups.forEach(({ x, y, list }, i) => {
    let button = layer.children[i] as HTMLButtonElement
    if (!button) {
      button = document.createElement('button')
      button.type = 'button'
      button.innerHTML = '<b></b><span></span>'
      layer.append(button)
    }
    const label = labelFor(list, f.radius < 270),
      multi = list.length > 1
    const region = label || [...new Set(list.map((t) => t.region))].join('、')
    const desc = multi ? region + ' · ' + list.length + ' 条路线' : list[0].name
    button.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    button.setAttribute('aria-label', desc)
    button.title = desc
    button.onclick = () => pick(list)
    button.firstElementChild!.textContent = multi ? String(list.length) : ''
    const text = button.lastElementChild as HTMLElement
    text.hidden = true
    if (!label || shown >= (f.mobile ? 7 : 12) || labels.has(label)) return
    const w = label.length * 14 + 10,
      h = 22
    for (const [dx, dy] of [
      [-w / 2, -h - 17],
      [-w / 2, 17],
      [18, -h / 2],
      [-18 - w, -h / 2],
    ]) {
      const a = x + dx,
        b = y + dy
      if (a < left || b < top || a + w > f.width || b + h > bottom) continue
      if (busy.some((t) => a < t.x + t.w && a + w > t.x && b < t.y + t.h && b + h > t.y)) continue
      text.hidden = false
      text.textContent = label
      text.style.cssText = 'width:' + w + 'px;left:' + dx + 'px;top:' + dy + 'px'
      busy.push({ x: a, y: b, w, h })
      labels.add(label)
      shown++
      break
    }
  })
  while (layer.childElementCount > groups.length) layer.lastElementChild!.remove()
}

export function mountPlanet(
  container: HTMLElement,
  trails: Trail[],
  pick: (matches: Trail[]) => void,
): () => void {
  const root = document.createElement('div')
  root.className = 'hiking-planet'
  root.innerHTML = `<canvas aria-hidden="true"></canvas>
    <canvas tabindex="0" aria-label="三维地球。拖动或按方向键旋转，双指或加减键缩放，Home 键回到中国。"></canvas>
    <div class="planet-pins"></div><div class="planet-tools"></div>`
  container.append(root)
  const [sky, canvas] = root.querySelectorAll('canvas')
  const layer = root.querySelector<HTMLElement>('.planet-pins')!
  const controls = root.querySelector<HTMLElement>('.planet-tools')!
  const f: View = { ...home, cx: 0, cy: 0, radius: 1, width: 0, height: 0, mobile: false }
  let painter: ReturnType<typeof globe> | undefined,
    raf = 0,
    disposed = false
  const touches = new Map<number, PointerEvent>()

  const buttons = [
    [
      Plus,
      '放大地球',
      () => {
        f.zoom *= 1.48
      },
    ],
    [
      Minus,
      '缩小地球',
      () => {
        f.zoom /= 1.48
      },
    ],
    [LocateFixed, '回到中国', () => Object.assign(f, home)],
  ] as const
  const keys = buttons.map(([icon, label, change]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.title = label
    button.setAttribute('aria-label', label)
    button.append(createElement(icon, { width: 19, height: 19, 'stroke-width': 1.7 }))
    button.onclick = () => {
      change()
      update()
    }
    controls.append(button)
    return button
  })

  function update() {
    f.lon = ((((f.lon + 180) % 360) + 360) % 360) - 180
    f.lat = clamp(f.lat, -86, 86)
    f.zoom = clamp(f.zoom, minZoom, maxZoom)
    f.radius =
      f.zoom *
      (f.mobile
        ? Math.min(f.width * 0.475, f.height * 0.305)
        : Math.min(f.width * 0.316, f.height * 0.433))
    if (raf || !f.width || !f.height || disposed) return
    raf = requestAnimationFrame(() => {
      raf = 0
      keys[0].disabled = f.zoom === maxZoom
      keys[1].disabled = f.zoom === minZoom
      painter?.draw(f)
      paintPins(layer, trails, f, pick)
    })
  }
  const resize = new ResizeObserver(() => {
    f.width = root.clientWidth
    f.height = root.clientHeight
    f.mobile = f.width <= 760
    f.cx = f.width * (f.mobile ? 0.5 : 0.64)
    f.cy = f.height * (f.mobile ? 0.425 : 0.53)
    stars(sky, f.width, f.height)
    update()
  })
  resize.observe(root)
  // Keep the chosen part of the sphere close to the pointer while zooming.
  function zoomBy(ratio: number, x: number, y: number) {
    const next = clamp(f.zoom * ratio, minZoom, maxZoom)
    const nudge = (1 - f.zoom / next) / (f.radius * rad)
    const dx = x - f.cx,
      dy = y - f.cy
    if (Math.hypot(dx, dy) < f.radius) {
      f.lon += (dx * nudge) / Math.max(0.4, Math.cos(f.lat * rad))
      f.lat -= dy * nudge
    }
    f.zoom = next
  }
  const distance = () => {
    const [a, b] = touches.values()
    return b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return
    touches.set(e.pointerId, e)
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onlostpointercapture = (e) => {
    touches.delete(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    const old = touches.get(e.pointerId)
    if (!old) return
    const span = distance()
    touches.set(e.pointerId, e)
    if (span > 0) {
      const [a, b] = touches.values()
      zoomBy(distance() / span, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
    } else {
      f.lon -= (e.clientX - old.clientX) / (f.radius * rad * Math.max(0.4, Math.cos(f.lat * rad)))
      f.lat += (e.clientY - old.clientY) / (f.radius * rad)
    }
    update()
  }
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoomBy(
        Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -160, 160) * 0.0025),
        e.offsetX,
        e.offsetY,
      )
      update()
    },
    { passive: false },
  )
  canvas.onkeydown = (e) => {
    const step = 14 / f.zoom
    switch (e.key) {
      case 'ArrowRight':
        f.lon += step
        break
      case 'ArrowLeft':
        f.lon -= step
        break
      case 'ArrowUp':
        f.lat += step
        break
      case 'ArrowDown':
        f.lat -= step
        break
      case '+':
      case '=':
        f.zoom *= 1.48
        break
      case '-':
        f.zoom /= 1.48
        break
      case 'Home':
        Object.assign(f, home)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
    update()
  }
  Promise.all(
    ['day-hd', 'cloud-hd-mobile'].map(async (name) => {
      const img = new Image()
      img.src = import.meta.env.BASE_URL + 'globe/' + name + '.webp'
      await img.decode()
      return img
    }),
  )
    .then((images) => {
      if (disposed) return
      const init = () => {
        if (!disposed) {
          painter = globe(canvas, images)
          update()
        }
      }
      canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
      canvas.addEventListener('webglcontextrestored', init)
      init()
    })
    .catch(() => {
      if (disposed) return
      const error = document.createElement('p')
      error.textContent = '地球影像未加载，请从列表选线。'
      root.append(error)
    })
  return () => {
    disposed = true
    resize.disconnect()
    cancelAnimationFrame(raf)
    painter?.dispose()
    root.remove()
  }
}

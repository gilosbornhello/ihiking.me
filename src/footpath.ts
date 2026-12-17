// Local scenery for the walking camera. Distances and eye heights here are in metres.
// The path is rasterized from the same OSM vertices used by the overhead view.
import {
  BackSide,
  CanvasTexture,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three'
import { clamp, type Point, type Trail } from './model'

export function ground(data: Int16Array, n: number, x: number, z: number) {
  // Match the two triangles of each cell in relief(), even across a sharp ridge.
  const u = clamp(x + 0.5) * (n - 1),
    v = clamp(z + 0.5) * (n - 1)
  const i = Math.min(n - 2, Math.floor(u)),
    j = Math.min(n - 2, Math.floor(v))
  const a = u - i,
    b = v - j,
    k = i + j * n
  return a + b <= 1
    ? (1 - a - b) * data[k] + a * data[k + 1] + b * data[k + n]
    : (a + b - 1) * data[k + n + 1] + (1 - b) * data[k + 1] + (1 - a) * data[k + n]
}

function rand(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function canvas(n: number) {
  const c = document.createElement('canvas')
  c.width = c.height = n
  return c.getContext('2d', { willReadFrequently: n === 1024 })!
}

// Generate cutout foliage locally. These are illustrative, not identified trees.
function foliage(grass: boolean, pine: boolean) {
  const ctx = canvas(512),
    rng = rand(grass ? 123 : 567)
  const stroke = (x: number, y: number, u: number, v: number, size: number, color: string) => {
    ctx.beginPath()
    ctx.lineWidth = size
    ctx.strokeStyle = color
    ctx.moveTo(x, y)
    ctx.lineTo(u, v)
    ctx.stroke()
  }
  if (grass) {
    for (let i = 0; i < 100; i++) {
      const x = 256 + (rng() - 0.5) * 260,
        dx = (rng() - 0.5) * 303,
        dy = 80 + rng() * 425
      ctx.fillStyle = ['#547638', '#628038', '#456832', '#9caa55', '#9b8954'][i % 5]
      ctx.beginPath()
      ctx.moveTo(x, 512)
      ctx.quadraticCurveTo(x + dx * 0.35, 510 - dy * 0.8, x + dx, 512 - dy)
      ctx.lineTo(x + 6, 512)
      ctx.fill()
    }
  } else {
    for (let i = 0; i < 18; i++) {
      const dx = (i - 9) * 0.82
      stroke(255 + dx, 512, 259 + dx * 0.1, 64, 1.8, i % 3 ? '#4d392a' : '#725739')
    }
    const branch = (x: number, y: number, dx: number, dy: number, level: number) => {
      const endX = x + dx,
        endY = y + dy
      stroke(x, y, endX, endY, 0.5 + level * 0.8, '#3d3524')
      if (level) {
        for (let k = 1; k <= 4; k++) {
          const u = k / 4,
            angle = Math.atan2(dy, dx) + (rng() - 0.55) * 1.96
          const size = Math.hypot(dx, dy) * (0.23 + rng() * 0.39)
          branch(x + dx * u, y + dy * u, Math.cos(angle) * size, Math.sin(angle) * size, level - 1)
        }
      } else {
        const hue = pine ? 106 : 85
        const light = Math.round(16 + rng() * 16 + 11 * (1 - endY / 512))
        ctx.fillStyle = 'hsl(' + (hue + rng() * 22) + ' 38% ' + light + '%)'
        for (let k = 0; k < 17; k++) {
          const a = rng() * Math.PI * 2,
            r = rng() * (pine ? 12 : 24)
          ctx.beginPath()
          ctx.ellipse(
            endX + Math.cos(a) * r,
            endY + Math.sin(a) * r,
            1.4 + rng() * 3,
            3 + rng() * 4,
            a,
            0,
            Math.PI * 2,
          )
          ctx.fill()
        }
      }
    }
    for (let i = 0; i < 62; i++) {
      const u = 1 - i / 62,
        sign = i % 2 === 0 ? 1 : -1
      const spread = pine ? 14 + u * 115 : 55 + 68 * Math.sin(Math.PI * u)
      branch(
        257,
        pine ? 40 + u * 371 : 134 + u * 240,
        sign * spread * (0.4 + 0.6 * rng()),
        pine ? u * 30 - 14 : -44 - rng() * 44,
        2,
      )
    }
  }
  return new CanvasTexture(ctx.canvas)
}

function plants(grass: boolean, pine: boolean) {
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { tex: { value: foliage(grass, pine) }, metres: { value: 1 } },
    vertexShader: `
      varying vec2 st; varying float d, light;
      uniform float metres;
      void main(){
        st=uv;
        vec4 p=instanceMatrix * vec4(position,1.);
        d=length(cameraPosition-p.xyz)*metres;
        light=.72+.47*fract(dot(instanceMatrix[3].xz,vec2(785.43,1237.39)));
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      varying vec2 st; varying float d,light;
      uniform sampler2D tex;
      void main() {
        vec4 c=texture2D(tex,st);
        float fade=smoothstep(${grass ? '8.,13.' : '43.,64.'},d);
        if(c.a<.4+fade*.61)discard;
        vec3 rgb=c.rgb*light*mix(vec3(.45,.57,.54),vec3(1.18,1.1,.93),sqrt(st.y));
        gl_FragColor=vec4(mix(rgb,vec3(.61,.74,.75),.72*smoothstep(14.,93.,d)),1.);
      }`,
  })
  const mesh = new InstancedMesh(
    new PlaneGeometry(1, 1).translate(0, 0.5, 0),
    material,
    grass ? 5400 : 3600,
  )
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  mesh.visible = false
  return mesh
}

const skyVertex = `
  varying vec3 dir;
  void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
`
const skyFragment = `
  varying vec3 dir;
  float hash(vec2 p){vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float noise(vec2 p){
    vec2 u=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(u),hash(u+vec2(1,0)),f.x),mix(hash(u+vec2(0,1)),hash(u+1.),f.x),f.y);
  }
  void main(){
    vec3 ray=normalize(dir);
    float h=max(.0,ray.y);
    vec2 p=ray.xz/(h+.04)*1.55;
    float n=noise(p)*.52+noise(p*2.3)*.27+noise(p*5.1)*.13+noise(p*13.)*.08;
    float s=max(.0,dot(ray,normalize(vec3(.73,.64,.25))));
    vec3 rgb=mix(vec3(.82,.89,.9),vec3(.15,.48,.76),smoothstep(.0,1.,pow(h,.55)));
    rgb=mix(rgb,vec3(1.,.99,.96),smoothstep(.48,.76,n)*smoothstep(.0,.2,h)*.87);
    rgb+=vec3(1.,.83,.54)*(.43*pow(s,24.)+.57*pow(s,580.)+smoothstep(.9998,.99995,s));
    gl_FragColor=vec4(rgb,1.);
  }`

export class Footpath {
  private ctx = canvas(1024)
  readonly texture = new CanvasTexture(this.ctx.canvas)
  readonly origin = new Vector3(0, 0, 192)
  private sky = new Mesh(
    new SphereGeometry(3, 32, 18),
    new ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: BackSide,
      depthWrite: false,
    }),
  )
  private trees
  private grass
  private valid = false
  private photo?: Uint8ClampedArray

  constructor(
    private scene: Scene,
    private t: Trail,
    private data: Int16Array,
    private path: Point[],
    image?: HTMLImageElement,
  ) {
    this.sky.renderOrder = 3
    this.trees = plants(false, t.low > 1700 || Math.abs(t.lat) > 45)
    this.grass = plants(true, false)
    for (const mesh of [this.trees, this.grass]) mesh.material.uniforms.metres.value = t.size
    scene.add(this.trees, this.grass, this.sky)
    this.texture.flipY = false
    this.texture.anisotropy = 4
    if (image) {
      const c = canvas(256)
      c.drawImage(image, 0, 0, 256, 256)
      this.photo = c.getImageData(0, 0, 256, 256).data
    }
  }
  display(eye?: Vector3) {
    this.sky.visible = this.trees.visible = this.grass.visible = !!eye
    if (!eye) return
    this.sky.position.copy(eye)
    const x = eye.x * this.t.size,
      z = eye.z * this.t.size
    if (this.valid && Math.hypot(x - this.origin.x, z - this.origin.y) < 9) return
    this.valid = true
    this.origin.set(Math.round(x / 3) * 3, Math.round(z / 3) * 3, 192)
    this.populate()
  }
  private populate() {
    const { size, low, peak, samples } = this.t
    const c = this.ctx,
      s = this.origin.z,
      k = 1024 / s,
      x0 = this.origin.x - s / 2,
      z0 = this.origin.y - s / 2
    c.setTransform(k, 0, 0, k, -x0 * k, -z0 * k)
    c.globalCompositeOperation = 'source-over'
    c.fillStyle = 'black'
    c.fillRect(x0, z0, s, s)
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.beginPath()
    for (const p of this.path) c.lineTo(p.x * size, p.z * size)
    c.strokeStyle = '#ff0000'
    c.lineWidth = 1.75
    c.stroke()
    c.globalCompositeOperation = 'lighter'
    c.setLineDash([0.86, 2.7])
    c.strokeStyle = '#0000ff'
    c.lineWidth = 0.24
    c.stroke()
    c.setLineDash([])
    const mask = c.getImageData(0, 0, 1024, 1024).data
    const matrix = new Matrix4()
    for (const mesh of [this.trees, this.grass]) {
      const small = mesh === this.grass
      const spacing = small ? 0.84 : 4.4,
        limit = small ? 22 : 76,
        margin = small ? 0 : 4
      let count = 0
      for (
        let i = Math.floor((this.origin.x - limit) / spacing);
        i * spacing < this.origin.x + limit;
        i++
      ) {
        for (
          let j = Math.floor((this.origin.y - limit) / spacing);
          j * spacing < this.origin.y + limit;
          j++
        ) {
          const r = rand(Math.imul(i, 35891) ^ Math.imul(j, 197017))
          const x = (i + r()) * spacing,
            z = (j + r()) * spacing
          const radius = Math.hypot(x - this.origin.x, z - this.origin.y)
          if (radius > limit) continue
          const a = Math.floor((x - x0) * k),
            b = Math.floor((z - z0) * k)
          let skip = false
          for (let v = -margin; v <= margin; v += 2)
            for (let u = -margin; u <= margin; u += 2)
              if (mask[4 * ((b + v) * 1024 + a + u)] > 0) skip = true
          if (skip) continue
          const alt = ground(this.data, samples, x / size, z / size)
          const idx =
            4 * (Math.floor((z / size + 0.5) * 256) * 256 + Math.floor((x / size + 0.5) * 256))
          const red = this.photo?.[idx] ?? 50,
            green = this.photo?.[idx + 1] ?? 90,
            blue = this.photo?.[idx + 2] ?? 30
          if ((blue > green * 0.95 && blue > red * 1.11) || (alt <= 1 && blue > red && green < 110))
            continue
          const forest = clamp((green - red * 0.88) / 26) * clamp((160 - green) / 50)
          if (
            alt > 4200 ||
            (small ? r() > 0.15 + 0.77 * forest : alt > 3500 || r() > forest * 0.78)
          )
            continue
          const h = small ? 0.09 + r() ** 2 * 0.37 : 3.4 + r() * 10
          const wide = small ? h * (1.1 + r() * 0.74) : h * (0.54 + r() * 0.59)
          const angle = r() * Math.PI
          for (let d = 0; d < 2; d++) {
            matrix.makeRotationY(angle + (d * Math.PI) / 2)
            matrix.scale(new Vector3(wide / size, h / size, wide / size))
            matrix.setPosition(
              x / size,
              (alt - (low + peak) / 2 - (small ? 0.048 : 0.32)) / size,
              z / size,
            )
            mesh.setMatrixAt(count++, matrix)
          }
          if (!small) {
            c.save()
            c.translate(x - h * 0.5, z - h * 0.18)
            c.rotate(0.33)
            c.scale(h * 0.69, h * 0.29)
            const shadow = c.createRadialGradient(0, 0, 0.1, 0, 0, 1)
            shadow.addColorStop(0, '#00bc00')
            shadow.addColorStop(1, '#000000')
            c.fillStyle = shadow
            c.fillRect(-1, -1, 2, 2)
            c.restore()
          }
        }
      }
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
    }
    this.texture.needsUpdate = true
  }
  dispose() {
    for (const mesh of [this.trees, this.grass]) {
      mesh.material.uniforms.tex.value.dispose()
      mesh.dispose()
    }
    for (const m of [this.trees, this.grass, this.sky]) {
      this.scene.remove(m)
      m.geometry.dispose()
      m.material.dispose()
    }
    this.texture.dispose()
  }
}

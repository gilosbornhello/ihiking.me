// V6 卡05：西湖群山手动对照时，两条线下的地形看得清，其他画面的雾一点不变。
// 雾的算式直接取自真正的着色器，相机、取景、高程和轨迹也都是真的。离线运行。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { Landscape } from '../src/landscape.ts'
import { surface } from '../src/model.ts'
import { detail } from '../src/routes.ts'
import { Stage } from '../src/stage.ts'

registerHooks({
  load: (url, context, next) =>
    url.split('?')[0].endsWith('.css') ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, context),
})
const file = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const trails = JSON.parse(file('catalog.json'))
const route = (id) => detail(trails.find((t) => t.id === id), trails, 1, false)
const xihu = ['west-lake', 'fengzhe', 'west-lake-heart', 'biaoyi']
const pairs = xihu.flatMap((a) => xihu.filter((b) => b !== a).map((b) => [a, b]))
const sizes = [[320, 568], [390, 844], [740, 360], [1440, 900]]

// ---- 浏览器的空壳 ----
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
let words = []
const pen = new Proxy({}, {
  get: (_, key) =>
    key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : key === 'getImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : key === 'measureText' ? (s) => ({ width: s.length * 12 })
    : key === 'createRadialGradient' ? () => ({ addColorStop() {} })
    : key === 'fillText' ? (s) => void words.push(s)
    : () => {},
  set: () => true,
})
const element = (w = 0, h = 0) => ({ style: {}, clientWidth: w, clientHeight: h, addEventListener() {}, getContext: (kind) => (kind === '2d' ? pen : null) })
define('window', globalThis)
define('addEventListener', () => {})
define('document', { hidden: false, addEventListener() {}, createElement: () => element(), querySelector: () => null, querySelectorAll: () => [], getElementById: () => null })
define('matchMedia', () => ({ matches: false }))
define('requestAnimationFrame', () => 1)
define('Path2D', class { moveTo() {} lineTo() {} })
define('Image', class { decode() { return Promise.reject(Error('没有图片')) } })
define('fetch', async (url) => new Response(file(url.slice(1))))

let camera
const renderer = { capabilities: { getMaxAnisotropy: () => 1 }, render: (_, cam) => (camera = cam).updateMatrixWorld(), setSize() {}, dispose() {} }
async function show(id, w = 390, h = 844) {
  const stage = new Stage(element(w, h), element(w, h), { style: {}, ownerDocument: document })
  Object.assign(stage, { renderer, scene: new Landscape(renderer) })
  assert.equal(await stage.load(route(id)), true)
  return stage
}
function paint(stage, w, h) {
  if (w) {
    Object.assign(stage.overlay, { clientWidth: w, clientHeight: h })
    stage.resize()
  }
  words = []
  stage.render()
  return words
}

// ---- 雾 ----
const clamp = (x) => Math.min(1, Math.max(0, x))
const smoothstep = (a, b, x) => ((x = clamp((x - a) / (b - a))), x * x * (3 - 2 * x))
const mix = (a, b, f) => a * (1 - f) + b * f
const { abs, max, min, pow, hypot } = Math
// 着色器里从 edge 到 mist 之间、只算雾的几句，写法在两种语言里相同。
function shader(material) {
  const [, part] = /(float edge=[\s\S]*?)vec3 mist=/.exec(material.fragmentShader)
  const code = part.replace(/\/\/.*/g, '').split(';').map((s) => s.trim()).filter((s) => /^(float (?!h=|isoline=)|fog=)/.test(s))
  assert.ok(code.length >= 3, code.join())
  const run = new Function('p', 'range', 'nearFog', 'farFog', 'wide', 'smoothstep', 'mix', 'abs', 'max', 'min', 'pow', code.join(';').replaceAll('float ', 'let ') + ';return fog')
  const { nearFog, farFog, wide } = material.uniforms
  return (v) => run({ x: v.x, y: v.z }, -v.clone().applyMatrix4(camera.matrixWorldInverse).z, nearFog.value, farFog.value, wide?.value ?? 0, smoothstep, mix, abs, max, min, pow)
}
const fogOf = (stage) => shader(stage.scene.mesh.material)
const spot = (stage, x, z) => {
  const { trail, data, broad } = stage.ground
  return stage.scene.point(x, surface(data, trail.samples, broad, x, z), z)
}
// 原来的雾。期望值写在这里，不从被测代码推出。
function usual(stage, v) {
  const { width, focus, fov } = stage.pose
  const range = -v.clone().applyMatrix4(camera.matrixWorldInverse).z
  const edge = max(abs(v.x), abs(v.z))
  const dist = camera.position.distanceTo(focus)
  const [near, far] = fov ? [0.018, 0.83] : [dist - min(0.28, width * 0.43), dist + 0.51]
  return max(smoothstep(near, far, range), smoothstep(0.38, 0.92, edge) * 0.77, smoothstep(1, 1.46, edge))
}
function unchanged(stage, what) {
  const fog = fogOf(stage)
  for (let x = -1.5; x <= 1.5; x += 0.25)
    for (let z = -1.5; z <= 1.5; z += 0.25) {
      const v = spot(stage, x, z)
      assert.ok(abs(fog(v) - usual(stage, v)) < 1e-9, `${what} ${x},${z}`)
    }
}

test('数据最远边：12 组两条线连同两侧地形，四种屏幕下雾都不过三成多', async () => {
  let reach = 0
  for (const [a, b] of pairs) {
    const stage = await show(a)
    assert.equal((await stage.compare(b)).state, 'drawn')
    for (const p of stage.other.path) reach = max(reach, abs(p.x), abs(p.z))
    for (const [w, h] of sizes) {
      paint(stage, w, h)
      const fog = fogOf(stage)
      for (const p of [...stage.path, ...stage.other.path]) {
        const on = fog(stage.world(p))
        assert.ok(on < 0.3, `${a} ${b} ${w} 线上 ${on.toFixed(2)}`)
        for (const [dx, dz] of [[0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]]) {
          const by = fog(spot(stage, p.x + dx, p.z + dz))
          assert.ok(by < 0.4, `${a} ${b} ${w} 线旁 ${by.toFixed(2)}`)
        }
      }
    }
  }
  // 宝石山葛岭段对照五云山经十里琅珰。外围高程到 1.5 为止。
  assert.ok(reach > 1.16 && reach < 1.17, String(reach))
})
test('地形尽头全在雾里，边界不是方的，雾渐变没有硬边，远处仍有大气', async () => {
  for (const [a, b] of pairs) {
    const stage = await show(a)
    await stage.compare(b)
    for (const [w, h] of sizes) {
      paint(stage, w, h)
      const fog = fogOf(stage)
      const what = `${a} ${b} ${w}`
      for (let k = -1.5; k <= 1.5; k += 0.05)
        for (const e of [1.46, 1.5])
          for (const [x, z] of [[k, e], [k, -e], [e, k], [-e, k]]) assert.ok(fog(spot(stage, x, z)) > 0.999, `${what} 露边 ${x},${z}`)
      // 四角比四边先进雾：同样离方框 0.2 的地方，角上已经全白。
      for (const x of [-1.3, 1.3]) for (const z of [-1.3, 1.3]) assert.ok(fog(spot(stage, x, z)) > 0.999, `${what} 方角`)
      // 不看地形起伏，只看雾自己是否平滑。
      for (let turn = 0; turn < 16; turn++) {
        const [dx, dz] = [Math.cos((turn * Math.PI) / 8), Math.sin((turn * Math.PI) / 8)]
        let last
        for (let r = 0; r <= 1.5; r += 0.01) {
          const now = fog(stage.scene.point(dx * r, stage.scene.center, dz * r))
          if (last !== undefined) assert.ok(abs(now - last) < 0.07, `${what} 硬边 ${r.toFixed(2)}`)
          last = now
        }
      }
      // 离开镜头 1 远的平地已有明显的雾，近处没有。
      const away = camera.position.clone().setY(0).normalize()
      const level = (r) => fog(stage.scene.point(-away.x * r, stage.scene.center, -away.z * r))
      assert.ok(level(1.1) > 0.15 && level(1.1) > level(0.6), `${what} 远处没有大气`)
      assert.equal(level(0), 0)
    }
  }
})
test('单线、取消、换线、漫游、第一视角和平面图都是原来的雾', async () => {
  const stage = await show('west-lake-heart')
  paint(stage)
  unchanged(stage, '单线')
  await stage.compare('west-lake')
  paint(stage)
  assert.ok(fogOf(stage)(stage.world(stage.other.path[0])) < 0.3)
  assert.equal(stage.uncompare(), true)
  paint(stage)
  unchanged(stage, '取消')

  await stage.compare('west-lake')
  stage.setFlat(true)
  paint(stage)
  stage.setFlat(false)
  paint(stage)
  assert.ok(fogOf(stage)(stage.world(stage.other.path[0])) < 0.3, '回到 3D 总览仍看得清')
  stage.locate(0.5)
  paint(stage)
  unchanged(stage, '定位')
  stage.setFirstPerson(true, false)
  paint(stage)
  unchanged(stage, '第一视角')
  stage.reset()
  paint(stage)
  assert.ok(fogOf(stage)(stage.world(stage.other.path[0])) < 0.3, '恢复全景')

  // 开始漫游时随镜头过渡，到位后就是原来的雾。
  stage.play(true)
  paint(stage)
  const first = fogOf(stage)(stage.world(stage.other.path[0]))
  assert.ok(first < 0.5, '起步不闪白')
  stage.tween = 1
  paint(stage)
  unchanged(stage, '漫游')

  stage.reset()
  await stage.load(route('fengzhe'))
  paint(stage)
  unchanged(stage, '换线')
  await stage.load(route('fuji'))
  paint(stage)
  unchanged(stage, '普通路线')
})
test('八都岕默认互绘和手动重选都是原来的雾和标签', async () => {
  for (const [a, b] of [['badu-wulong', 'badu-ginkgo'], ['badu-ginkgo', 'badu-wulong']]) {
    const stage = await show(a, 1440, 900)
    assert.equal(stage.compared, b)
    const before = [...paint(stage)]
    unchanged(stage, a)
    stage.uncompare()
    assert.equal((await stage.compare(b)).state, 'drawn')
    assert.deepEqual(paint(stage), before)
    unchanged(stage, a + ' 重选')
  }
  const stage = await show('badu-ginkgo', 1440, 900)
  assert.ok(paint(stage).some((s) => s.startsWith('另一条')))
})
test('成片用的镜头不受影响', () => {
  const land = new Landscape(renderer)
  const t = route('west-lake-heart')
  const grid = (name) => new Int16Array(new Uint8Array(file(name)).buffer)
  land.install(t, grid(`terrain/${t.id}.bin`), grid(`horizon/${t.id}.bin`))
  land.shoot(1080, 1920, land.point(0, 900, 1), land.point(0, 100, 0), 40, undefined)
  const { nearFog, farFog, wide } = land.mesh.material.uniforms
  assert.equal(wide.value, 0)
  assert.ok(nearFog.value >= 0.2 && farFog.value >= 1.5)
})
test('西湖 3D 总览不写压线的「另一条」，起终点还在，平面图照旧', async () => {
  for (const [a, b] of pairs) {
    const stage = await show(a)
    await stage.compare(b)
    for (const [w, h] of sizes) {
      const seen = paint(stage, w, h)
      assert.ok(!seen.some((s) => s.startsWith('另一条')), `${a} ${b} ${w}`)
      assert.ok(seen.includes('起点') && seen.includes('终点'), `${a} ${b} ${w}`)
    }
  }
  const stage = await show('west-lake-heart')
  await stage.compare('west-lake')
  stage.setFlat(true)
  assert.ok(sizes.some(([w, h]) => paint(stage, w, h).some((s) => s.startsWith('另一条'))))
})
test('走法弹窗写明外围是高程示意，接驳一句通顺，其余原话还在', async () => {
  const { walks } = await import('../src/choices.ts')
  const dialog = { open: true, addEventListener() {} }
  document.querySelector = () => dialog
  const body = { isConnected: true, innerHTML: '' }
  walks(body, {}, { trails: xihu.map(route), main: () => undefined, compared: () => undefined })
  document.querySelector = () => null
  const text = body.innerHTML.replace(/<[^>]+>/g, '')
  assert.ok(text.includes('五云山经十里琅珰的终点，就是老和山游步道的起点，在北高峰附近。其他路线之间的接驳尚未核实。'))
  assert.ok(!text.includes('其余之间怎么走'))
  assert.ok(text.includes('剖面、里程、实景、成片和分享都只跟当前路线，分享链接不带对照线。外围为高程示意。'))
  assert.ok(text.includes('仅供预览，不能用于导航。'))
})

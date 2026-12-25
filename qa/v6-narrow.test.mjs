// V6 卡10：窄横屏上，西湖四条走法的线、起终点圆和标签不碰路线文字，也不被外围说明盖住。
// 高程、轨迹、取景、标签避让和样式都是真的，只替换浏览器的空壳。离线运行。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { framing } from '../src/framing.ts'
import { Landscape } from '../src/landscape.ts'
import { detail } from '../src/routes.ts'
import { Stage } from '../src/stage.ts'

const file = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const trails = JSON.parse(file('catalog.json'))
const route = (id) => detail(trails.find((t) => t.id === id), trails, 1, false)
const xihu = ['west-lake', 'fengzhe', 'west-lake-heart', 'biaoyi']
const pairs = xihu.flatMap((a) => xihu.filter((b) => b !== a).map((b) => [a, b]))
const sizes = [[568, 320], [667, 320], [667, 375], [740, 360]]
// 浏览器实测：最矮的横屏上，数字一行的末端到 287，按钮一行的热区到 283。
const words = 287
// 起终点圆连描边的半径，见 trace.ts 的 dot(p, 6.5, …, 2.2)。
const ring = 7.6

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
let labels = []
// 每个起终点圆到自己标签的引线。路线本身画在 Path2D 上，不经过这里。
let leaders = [], from
const pen = new Proxy({}, {
  get: (_, key) =>
    key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : key === 'measureText' ? (s) => ({ width: s.length * 12 })
    : key === 'createRadialGradient' ? () => ({ addColorStop() {} })
    : key === 'roundRect' ? (left, top, width, height) => void labels.push({ left, top, right: left + width, bottom: top + height })
    : key === 'moveTo' ? (x, y) => void (from = { x, y })
    : key === 'lineTo' ? (x, y) => void leaders.push([from, { x, y }])
    : () => {},
  set: () => true,
})
const element = (w = 0, h = 0) => ({ style: {}, clientWidth: w, clientHeight: h, addEventListener() {}, getContext: (kind) => (kind === '2d' ? pen : null) })
// 页面上量得到的外框。选择器没有提到的，地图就不知道。
let boxes = {}
define('window', globalThis)
define('addEventListener', () => {})
define('document', {
  hidden: false, addEventListener() {}, createElement: () => element(), querySelector: () => null, getElementById: () => null,
  querySelectorAll: (list) => Object.entries(boxes).filter(([name]) => list.split(',').some((s) => s.trim().endsWith(name))).map(([, box]) => ({ getBoundingClientRect: () => box })),
})
// 圆角不算，按整块外框量，更严。
define('DOMRect', class { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) } })
define('getComputedStyle', () => ({ borderTopLeftRadius: '0px' }))
define('matchMedia', () => ({ matches: false }))
define('requestAnimationFrame', () => 1)
define('Path2D', class { moveTo() {} lineTo() {} })
define('Image', class { decode() { return Promise.reject(Error('没有图片')) } })
define('fetch', async (url) => new Response(file(url.slice(1))))
const renderer = { capabilities: { getMaxAnisotropy: () => 1 }, render: (_, camera) => camera.updateMatrixWorld(), setSize() {}, dispose() {} }

async function show(id, solid) {
  const stage = new Stage(element(568, 320), element(568, 320), { style: {}, ownerDocument: document })
  if (solid) Object.assign(stage, { renderer, scene: new Landscape(renderer) })
  assert.equal(await stage.load(route(id)), true)
  return stage
}
function paint(stage, w, h) {
  Object.assign(stage.overlay, { clientWidth: w, clientHeight: h })
  stage.resize()
  labels = []
  leaders = []
  stage.render()
}
// 画面上的像素位置，走的是真正的相机。
function pixels(stage, path, w, h) {
  const { cx, cy, width, focus } = stage.pose
  return path.map((p) => (stage.isFlat ? { x: cx * w + ((p.x - focus.x) * w) / width, y: cy * h + ((p.z - focus.z) * w) / width } : stage.scene.project(stage.world(p), w, h)))
}
const span = (list, key) => [Math.min(...list.map((p) => p[key])), Math.max(...list.map((p) => p[key]))]
const meet = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

// 这个尺寸下生效的样式。选择器从高到低给出，取第一个写了这一项的。
function sheet(width, height) {
  const holds = (query) => query.split(',').some((part) => [...part.matchAll(/\(([\w-]+):\s*(\w+)\)/g)].every(([, key, value]) => {
    if (key === 'orientation') return value === (width > height ? 'landscape' : 'portrait')
    const [, bound, side] = /^(max|min)-(width|height)$/.exec(key) ?? []
    if (!bound) return false
    const size = side === 'width' ? width : height
    return bound === 'max' ? size <= parseFloat(value) : size >= parseFloat(value)
  }))
  const list = []
  const collect = (text) => {
    for (const [, query, inner, selectors, body] of text.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}]+)\{([^{}]*)\}/g))
      if (inner !== undefined) holds(query) && collect(inner)
      else list.push([selectors.split(/,(?![^()]*\))/).map((s) => s.trim()), body])
  }
  collect(css)
  const one = (selector, property) => list.filter(([names]) => names.includes(selector)).flatMap(([, body]) => body.split(';')).map((d) => /^\s*([\w-]+)\s*:\s*(.+?)\s*$/s.exec(d)).filter((d) => d?.[1] === property).at(-1)?.[2]
  const get = (selectors, property) => [selectors].flat().map((s) => one(s, property)).find(Boolean)
  const px = (selectors, property, whole = 0) => {
    let text = get(selectors, property)
    while (text.includes('var(')) text = text.replace(/var\((--[\w-]+)\)/g, (_, key) => `(${one(':root', key)})`)
    text = text.replace(/env\([^)]*\)/g, '0px').replaceAll('100%', whole + 'px').replace(/([\d.]+)(px|vw|vh)/g, (_, n, unit) => String(n * { px: 1, vw: width / 100, vh: height / 100 }[unit])).replace(/calc/g, '')
    return Function('min', 'max', 'clamp', 'return ' + text)(Math.min, Math.max, (a, b, c) => Math.max(a, Math.min(b, c)))
  }
  return { get, px }
}
const own = '#atlas:has(#profile) article:has(.chosen) .ground'
const note = '外围为按高程绘制的地形示意，不是卫星影像'
// 剖面收起时，外围说明和整块路线文字在屏幕上的外框。
function layout(w, h) {
  const { get, px } = sheet(w, h)
  const left = px(':root', '--margin')
  const width = Math.min(w - 2 * left, px('article', 'max-width'))
  const base = h - px(':root', '--bottom')
  const ground = [own, '#atlas:has(#profile.fold) .ground', '.ground']
  const size = px(ground, 'font-size')
  const full = [...note].length * size
  const wide = get(ground, 'width') === 'max-content' ? Math.min(full, px(ground, 'max-width')) : px(ground, 'width')
  const lines = Math.ceil([...note].length / Math.floor(wide / size))
  const x = left + px(ground, 'left', width)
  const bottom = base - px(ground, 'bottom')
  return {
    size,
    article: { left, right: left + width, top: base - 160, bottom: base },
    ground: { left: x, right: x + wide, top: bottom - lines * size * 1.5, bottom },
    fold: { left: w - px('#profile.fold', 'right') - px('#profile.fold', 'width'), right: w, top: h - px('#profile.fold', 'bottom') - 44, bottom: h },
    tools: { left: w - px(':root', '--gutter') - 44, right: w, top: 0, bottom: h },
  }
}

test('单线 3D 和平面：整条线和起终点圆都在路线文字右边，仍占满可用的宽或高', async () => {
  for (const solid of [true, false])
    for (const id of xihu) {
      const stage = await show(id, solid)
      for (const [w, h] of sizes) {
        paint(stage, w, h)
        const what = `${w}×${h} ${solid ? '3D' : '平面'} ${id}`
        const line = pixels(stage, stage.path, w, h)
        const [left, right] = span(line, 'x')
        const [top, bottom] = span(line, 'y')
        assert.ok(left - ring > words + 4, `${what} 最左的圆到 ${(left - ring).toFixed(1)}，数字到 ${words}`)
        assert.ok(right <= w - 83 && top >= 145 && bottom <= h * 0.79 + 1, `${what} 出了可用范围 ${right} ${top} ${bottom}`)
        const room = w - 84 - Math.max(306, 0.44 * w)
        assert.ok(right - left > room - 2 || bottom - top > h * 0.79 - 146 - 2, `${what} 无端缩小 ${right - left} ${bottom - top}`)
      }
    }
})
test('平面对照 12 个方向：外围说明在线、圆和标签之外，也不碰按钮和剖面', async () => {
  for (const [a, b] of pairs) {
    const stage = await show(a, false)
    assert.equal((await stage.compare(b)).state, 'drawn')
    for (const [w, h] of sizes) {
      const { article, ground, fold, tools, size } = layout(w, h)
      const what = `${w}×${h} ${a} 对照 ${b}`
      boxes = { article, '.chosen + .ground': ground }
      paint(stage, w, h)
      boxes = {}
      const around = { left: ground.left - ring, right: ground.right + ring, top: ground.top - ring, bottom: ground.bottom + ring }
      for (const p of [...pixels(stage, stage.path, w, h), ...pixels(stage, stage.other.path, w, h)])
        assert.ok(!meet(around, { left: p.x, right: p.x, top: p.y, bottom: p.y }), `${what} 说明盖住线 ${p.x.toFixed()},${p.y.toFixed()}`)
      assert.ok(labels.length >= 2, what)
      for (const box of labels) assert.ok(!meet(ground, box), `${what} 说明盖住标签 ${JSON.stringify([ground, box])}`)
      assert.ok(size >= 11, '字号不缩小')
      assert.ok(ground.left > words && ground.bottom <= h - 14, `${what} 说明碰到按钮或页脚`)
      assert.ok(!meet(ground, fold) && !meet(ground, tools), `${what} 说明碰到剖面按钮或地图工具`)
    }
  }
})
test('平面对照：地图所在的一段不被底部渐变压暗，文字下面仍是深色', () => {
  // 一层渐变在某处的不透明度。
  const alpha = (layer, at, whole) => {
    const stops = [...layer.matchAll(/(#[\da-f]+|transparent)(?:\s+([\d.]+)(px|%))?/g)].map(([, color, n, unit]) => [color === 'transparent' ? 0 : color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1, n === undefined ? undefined : unit === '%' ? (n / 100) * whole : Number(n)])
    stops[0][1] ??= 0
    stops.at(-1)[1] ??= whole
    const i = stops.findIndex(([, x]) => x >= at)
    if (i === 0) return stops[0][0]
    if (i < 0) return stops.at(-1)[0]
    const [[from, x], [to, y]] = [stops[i - 1], stops[i]]
    return from + ((to - from) * (at - x)) / (y - x)
  }
  for (const [w, h] of sizes) {
    const layers = sheet(w, h).get(['#atlas.flat-mode:has(.chosen) .veil', '.veil'], 'background').match(/linear-gradient\((?:[^()]|\([^()]*\))*\)/g)
    const dark = (x, y) => 1 - layers.reduce((light, layer) => light * (1 - (layer.includes('90deg') ? alpha(layer, x, w) : alpha(layer, y, h))), 1)
    for (const x of [360, w - 90]) for (const y of [150, 200, 0.79 * h - 4]) assert.ok(dark(x, y) < 0.2, `${w}×${h} ${x},${y} 压暗 ${dark(x, y).toFixed(2)}`)
    for (const x of [16, 150, 250]) for (const y of [180, 0.79 * h, h - 20]) assert.ok(dark(x, y) > 0.7, `${w}×${h} ${x},${y} 文字下太亮 ${dark(x, y).toFixed(2)}`)
    assert.ok(dark(w - 200, h - 22) > 0.7, `${w}×${h} 外围说明下太亮`)
  }
})
test('平面单线和对照 12 个方向：起终点标签在底部暗区之上，不碰收起的剖面按钮', async () => {
  for (const [a, b] of [...xihu.map((id) => [id]), ...pairs]) {
    const stage = await show(a, false)
    if (b) assert.equal((await stage.compare(b)).state, 'drawn')
    for (const [w, h] of sizes) {
      const { article, ground, fold, tools } = layout(w, h)
      const what = `${w}×${h} ${a} ${b ? '对照 ' + b : '单线'}`
      boxes = { article, '.lens button': tools, ...(b ? { '.chosen + .ground': ground } : {}) }
      paint(stage, w, h)
      boxes = {}
      // 起点和终点最后画，两块都要在。
      const ends = labels.slice(-2)
      assert.equal(ends.length, 2, what)
      for (const box of labels) assert.ok(!meet(box, fold), `${what} 标签压住剖面按钮 ${JSON.stringify([box, fold])}`)
      for (const box of ends) {
        assert.ok(!meet(box, tools), `${what} 标签压住地图工具 ${JSON.stringify([box, tools])}`)
        assert.ok(box.bottom <= h * 0.8, `${what} 标签落进底部暗区 ${box.bottom.toFixed(1)}`)
        assert.ok(!meet(box, article) && box.left >= 5 && box.right <= w - 5 && box.top >= 5, `${what} 标签碰到文字或出屏 ${JSON.stringify(box)}`)
      }
    }
  }
})
test('3D 对照 12 个方向：起终点标签不碰收起的剖面按钮，也不盖住起终点圆', async () => {
  for (const [a, b] of pairs) {
    const stage = await show(a, true)
    assert.equal((await stage.compare(b)).state, 'drawn')
    for (const [w, h] of sizes) {
      const { article, fold, tools } = layout(w, h)
      const what = `${w}×${h} 3D ${a} 对照 ${b}`
      boxes = { article, '.lens button': tools }
      paint(stage, w, h)
      boxes = {}
      assert.equal(stage.isFlat, false)
      // 3D 对照不在图上写另一条的名字，只有起点和终点两块。
      assert.equal(labels.length, 2, what)
      const line = pixels(stage, stage.path, w, h)
      for (const box of labels) {
        assert.ok(!meet(box, fold), `${what} 标签压住剖面按钮 ${JSON.stringify([box, fold])}`)
        assert.ok(!meet(box, tools) && !meet(box, article), `${what} 标签压住地图工具或文字 ${JSON.stringify(box)}`)
        assert.ok(box.left >= 5 && box.right <= w - 5 && box.top >= 5 && box.bottom <= h - 5, `${what} 标签出屏 ${JSON.stringify(box)}`)
        for (const p of [line[0], line.at(-1)])
          assert.ok(!meet(box, { left: p.x - ring, right: p.x + ring, top: p.y - ring, bottom: p.y + ring }), `${what} 标签盖住起终点圆 ${JSON.stringify([box, p])}`)
      }
      assert.ok(!meet(labels[0], labels[1]), `${what} 两块标签相叠`)
    }
  }
})
test('单线和对照 12 个方向：一端的引线不穿过另一端的标签和圆', async () => {
  const bad = []
  for (const solid of [false, true])
    for (const [a, b] of [...xihu.map((id) => [id]), ...pairs]) {
      const stage = await show(a, solid)
      if (b) assert.equal((await stage.compare(b)).state, 'drawn')
      for (const [w, h] of sizes) {
        const { article, ground, tools } = layout(w, h)
        boxes = { article, '.lens button': tools, ...(b && !solid ? { '.chosen + .ground': ground } : {}) }
        paint(stage, w, h)
        boxes = {}
        const ends = labels.slice(-2), lines = leaders.slice(-2)
        assert.equal(lines.length, 2)
        for (const i of [0, 1]) {
          const [p, q] = lines[i], box = ends[1 - i], mate = lines[1 - i][0]
          const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 2)
          const spots = Array.from({ length: steps + 1 }, (_, k) => ({ x: p.x + ((q.x - p.x) * k) / steps, y: p.y + ((q.y - p.y) * k) / steps }))
          const what = `${w}×${h} ${solid ? '3D' : '平面'} ${a} ${b ? '对照 ' + b : '单线'}：${i ? '终点引线穿过起点' : '起点引线穿过终点'}`
          if (spots.some(({ x, y }) => x > box.left && x < box.right && y > box.top && y < box.bottom)) bad.push(what + '标签')
          // 两端几乎重合时，圆本来就叠着。
          if (Math.hypot(p.x - mate.x, p.y - mate.y) > 24 && spots.some(({ x, y }) => Math.hypot(x - mate.x, y - mate.y) < ring)) bad.push(what + '圆')
        }
      }
    }
  assert.deepEqual(bad, [])
})
test('平面单线：遮罩和对照时相同，不压暗地图；漫游和其他屏幕不变', () => {
  const single = '#atlas.flat-mode:not(.tour):has(.place .spots) .veil'
  for (const [w, h] of sizes) {
    const { get } = sheet(w, h)
    // 对照时的遮罩有多暗，由上面的渐变测试把关。
    assert.ok(get(single, 'background'), `${w}×${h} 单线没有自己的遮罩`)
    assert.equal(get(single, 'background'), get('#atlas.flat-mode:has(.chosen) .veil', 'background'), `${w}×${h}`)
  }
  for (const [w, h] of [[390, 844], [844, 390], [1440, 900]]) assert.equal(sheet(w, h).get(single, 'background'), undefined, `${w}×${h} 不该变`)
})
test('其他路线和其他屏幕的取景一点不变', async () => {
  const usual = (stage, w, h) => framing(w, h, stage.path, (p) => stage.world(p).y, stage.isFlat, stage.other?.path)
  for (const solid of [true, false]) {
    for (const id of ['jiuxi', 'badu-wulong', 'badu-ginkgo', 'fuji']) {
      const stage = await show(id, solid)
      for (const [w, h] of [...sizes, [390, 844]]) {
        paint(stage, w, h)
        assert.deepEqual(stage.fit, usual(stage, w, h), `${id} ${w}×${h}`)
        // 左边仍从 44% 起，写死在这里，不从被测代码推出。
        const all = pixels(stage, [...stage.path, ...(stage.other?.path ?? [])], w, h)
        const [left, right] = span(all, 'x')
        if (w > h) assert.ok(Math.abs((left + right) / 2 - (0.44 * w + w - 84) / 2) < 1, `${id} ${w}×${h} 不在原来的正中`)
      }
    }
    for (const id of xihu) {
      const stage = await show(id, solid)
      for (const [w, h] of [[320, 568], [390, 844], [740, 360], [844, 390], [1024, 768], [1440, 900]]) {
        paint(stage, w, h)
        assert.deepEqual(stage.fit, usual(stage, w, h), `${id} ${w}×${h}`)
      }
    }
  }
})

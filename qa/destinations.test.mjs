// V6 卡03：同一目的地的登记、检索词和按需对照线。
// 只替换浏览器的空壳，运行的是真正的 Stage、取景和画线代码。离线运行。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as listing from '../src/directory.ts'
import { Landscape } from '../src/landscape.ts'
import { project, trace } from '../src/model.ts'
import { detail, pack } from '../src/routes.ts'
import { Stage } from '../src/stage.ts'

const book = await import('../src/destinations.ts').catch(() => ({}))
const file = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const read = (name) => JSON.parse(file(name))
const grid = (name) => new Int16Array(new Uint8Array(file(name)).buffer)
const trails = read('catalog.json')
const route = (id) => trails.find((t) => t.id === id)
const track = (id) => read(`tracks/${id}.json`)

const xihu = ['west-lake', 'fengzhe', 'west-lake-heart', 'biaoyi']
const badu = ['badu-wulong', 'badu-ginkgo']
const pairsOf = (ids) => ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => [a, b]))
const around = '外围为按高程绘制的地形示意，不是卫星影像'

// ---- 浏览器的空壳 ----
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
let words = []
let dashed = 0
const pen = new Proxy({}, {
  get: (_, key) =>
    key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : key === 'measureText' ? (s) => ({ width: s.length * 12 })
    : key === 'createRadialGradient' ? () => ({ addColorStop() {} })
    : key === 'fillText' ? (s) => void words.push(s)
    : key === 'setLineDash' ? (list) => void (dashed += list.length ? 1 : 0)
    : () => {},
  set: () => true,
})
const element = (w = 0, h = 0) => ({ style: {}, clientWidth: w, clientHeight: h, addEventListener() {}, getContext: (kind) => (kind === '2d' ? pen : null), cloneNode: () => element(w, h), replaceWith() {} })
define('window', globalThis)
define('addEventListener', () => {})
define('document', { hidden: false, addEventListener() {}, createElement: () => element(), querySelector: () => null, querySelectorAll: () => [], getElementById: () => null })
define('matchMedia', () => ({ matches: false }))
define('requestAnimationFrame', () => 1)
define('Path2D', class { moveTo() {} lineTo() {} })
define('Image', class { decode() { return Promise.resolve() } })

let asked = []
let net = {}
define('fetch', async (url, { signal } = {}) => {
  asked.push(url)
  signal?.throwIfAborted()
  const cut = new Promise((_, no) => signal?.addEventListener('abort', () => no(signal.reason)))
  cut.catch(() => {})
  const answer = net[url]
  if (answer) return Promise.race([answer(), cut])
  const [, id] = /^\/routes\/(.+)\.bin$/.exec(url) ?? []
  if (id) return new Response(pack(grid(`terrain/${id}.bin`), grid(`horizon/${id}.bin`)))
  return existsSync(new URL('../public' + url, import.meta.url)) ? new Response(file(url.slice(1))) : new Response('', { status: 404 })
})
const gate = () => {
  let open
  const wait = new Promise((go) => (open = go))
  return { open, wait }
}
const slowly = (url, hold) => (net[url] = async () => (await hold.wait, new Response(file(url.slice(1)))))
const rest = () => new Promise((go) => setTimeout(go, 20))

// 真的渲染器每次作画前也更新相机矩阵，投影要用它。
const renderer = { capabilities: { getMaxAnisotropy: () => 1 }, render: (_, camera) => camera.updateMatrixWorld(),setSize() {}, dispose() {} }
function open(w = 390, h = 844, solid = false) {
  asked = []
  net = {}
  const compass = { style: {}, ownerDocument: document }
  const stage = new Stage(element(w, h), element(w, h), compass)
  if (solid) Object.assign(stage, { renderer, scene: new Landscape(renderer) })
  return stage
}
async function show(id, small = false, ...size) {
  const stage = open(...size)
  assert.equal(await stage.load(detail(route(id), trails, 1, false), small), true)
  return stage
}
const tracks = () => asked.filter((u) => u.startsWith('/tracks/'))
const paint = (stage) => {
  words = []
  dashed = 0
  stage.render()
  return { words, dashed }
}
const url = (id) => `/tracks/${id}.json`

// ---- 登记和检索 ----
test('两个目的地用同一种登记：顺序、同组走法和图例短名', () => {
  const group = (id) => book.destinationOf(id)
  assert.deepEqual(book.destinations.map((d) => d.choices.map((c) => c.id)), [xihu, badu])
  assert.equal(group('west-lake').name, '杭州 · 西湖群山')
  assert.equal(group('badu-ginkgo').name, '八都岕')
  for (const ids of [xihu, badu])
    for (const id of ids) {
      assert.equal(group(id), group(ids[0]))
      assert.deepEqual(book.choicesOf(id).map((c) => c.id), ids)
    }
  // 短名只截自已核实的现名，不另起说法。
  for (const { choices } of book.destinations)
    for (const { id, name } of choices) assert.ok(name && route(id).name.includes(name), `${id} ${name}`)
  for (const id of ['jiuxi', 'yubeng', '', 'constructor']) {
    assert.equal(group(id), undefined)
    assert.deepEqual(book.choicesOf(id), [])
  }
})
test('默认双线仍只有八都岕，外围说明可按实际画面复用', () => {
  assert.deepEqual(listing.companionOf('badu-wulong'), { id: 'badu-ginkgo', name: '银杏长廊' })
  assert.deepEqual(listing.companionOf('badu-ginkgo'), { id: 'badu-wulong', name: '乌龙古道' })
  assert.deepEqual(trails.filter((t) => listing.companionOf(t.id)).map((t) => t.id).sort(), [...badu].sort())
  assert.equal(listing.surroundOf('west-lake'), '')
  assert.equal(listing.surroundOf('west-lake', true), around)
  assert.equal(listing.surroundOf('badu-wulong'), around)
  assert.equal(listing.surroundOf('badu-wulong', false), '')
  for (const id of xihu) assert.equal(detail(route(id), trails, 1, false).mate, undefined)
})
test('搜目的地名就是这四条，不替人选，也不动别名的唯一命中', () => {
  const search = (scope, query) => listing.directory(trails, new Set())(scope).filter((row) => listing.searchListing(row, query.toLowerCase().trim().split(/\s+/)))
  for (const scope of ['全部', '中国', '江浙沪'])
    for (const query of ['西湖群山', '杭州西湖群山', '杭州 西湖群山', '杭州 · 西湖群山']) {
      const rows = search(scope, query)
      assert.deepEqual(rows.map((r) => r.trail?.id).sort(), [...xihu].sort(), `${scope} ${query}`)
      assert.equal(listing.enterMatch(search('全部', query), rows, query), undefined, query)
    }
  for (const [query, id] of [['西湖爱心线', 'west-lake-heart'], ['西湖十里琅珰', 'west-lake'], ['标毅线', 'biaoyi'], ['风浙线', 'fengzhe'], ['九溪', 'jiuxi'], ['乌龙古道', 'badu-wulong'], ['银杏长廊', 'badu-ginkgo']])
    assert.equal(listing.enterMatch(search('全部', query), search('江浙沪', query), query)?.id, id, query)
  assert.deepEqual(search('江浙沪', '八都岕').map((r) => r.trail?.id).sort(), [...badu].sort())
})

// ---- 投影 ----
test('西湖 12 组方向都落在外围地形内，原始点一个不少', () => {
  const pairs = pairsOf(xihu)
  assert.equal(pairs.length, 12)
  const outside = []
  for (const [a, b] of pairs) {
    const t = route(a)
    const { points } = track(b)
    const spots = points.map((p) => project(p, t))
    const reach = Math.max(...spots.flatMap((p) => [Math.abs(p.x), Math.abs(p.z)]))
    assert.ok(reach < 1.5, `${a} ${b} ${reach}`)
    if (reach > 0.5) outside.push(a + ' ' + b)
    const path = trace(points, t, grid(`terrain/${a}.bin`), grid(`horizon/${a}.bin`))
    let i = 0
    for (const p of path) if (i < spots.length && Math.hypot(p.x - spots[i].x, p.z - spots[i].z) < 1e-9) i++
    assert.equal(i, spots.length, `${a} ${b}`)
    assert.ok(path.every((p) => Number.isFinite(p.altitude)))
  }
  // 以十里琅珰为主线时都在卫星图内，其余九组要靠外围地形。
  assert.equal(outside.length, 9)
  assert.ok(outside.every((s) => !s.startsWith('west-lake ')))
})

// ---- 按需加载 ----
test('西湖首屏只取主线自己的文件，选了才取一条副线，重复选不再取', async () => {
  const stage = await show('west-lake')
  assert.deepEqual(asked.sort(), ['/horizon/west-lake.bin', '/terrain/west-lake.bin', url('west-lake')])
  assert.equal(stage.compared, undefined)
  assert.equal(paint(stage).dashed, 0)
  asked = []
  assert.deepEqual(await stage.compare('fengzhe'), { state: 'drawn', id: 'fengzhe' })
  assert.deepEqual(asked, [url('fengzhe')])
  assert.deepEqual(await stage.compare('fengzhe'), { state: 'drawn', id: 'fengzhe' })
  assert.deepEqual(asked, [url('fengzhe')])
})
test('替换和取消：只有一条虚线，主线和里程不变，取景重算，不留旧线', async () => {
  const stage = await show('biaoyi')
  const { path } = stage
  stage.seek(0.4)
  stage.changeZoom(3)
  const alone = stage.camera(390, 844).width * 3
  for (const id of ['west-lake', 'west-lake-heart']) {
    assert.deepEqual(await stage.compare(id), { state: 'drawn', id })
    assert.equal(stage.compared, id)
    assert.equal(stage.companion, book.choicesOf(id).find((c) => c.id === id).name)
    const { x, z } = project(track(id).points[0], route('biaoyi'))
    assert.ok(Math.hypot(stage.other.path[0].x - x, stage.other.path[0].z - z) < 1e-9)
    assert.equal(paint(stage).dashed, 1)
    assert.ok(stage.pose.width > alone, '取景放宽到两条都在')
    assert.equal(stage.position, 0.4)
    assert.equal(stage.path, path)
  }
  assert.equal(stage.uncompare(), true)
  assert.equal(stage.compared, undefined)
  assert.equal(stage.companion, undefined)
  assert.equal(paint(stage).dashed, 0)
  assert.ok(Math.abs(stage.pose.width - alone) < 1e-9)
  assert.equal(stage.position, 0.4)
})
test('不同组、自己、未知编号、没准备好和漫游中都不取文件', async () => {
  const empty = open()
  assert.deepEqual(await empty.compare('fengzhe'), { state: 'failed', reason: 'not-ready' })
  const stage = await show('west-lake')
  asked = []
  for (const id of ['west-lake', 'jiuxi', 'badu-wulong', '../catalog', ''])
    assert.deepEqual(await stage.compare(id), { state: 'failed', reason: 'not-grouped' }, id)
  assert.equal((await stage.compare('biaoyi')).state, 'drawn')
  asked = []
  stage.locate(0.5)
  assert.deepEqual(await stage.compare('fengzhe'), { state: 'failed', reason: 'not-ready' })
  assert.equal(stage.uncompare(), false)
  assert.equal(stage.compared, 'biaoyi')
  assert.equal(stage.position, 0.5)
  assert.deepEqual(asked, [])
})
test('慢请求不覆盖后来的选择、取消、换线、清除、漫游和看照片', async () => {
  const after = {
    另选: async (s) => assert.equal((await s.compare('biaoyi')).state, 'drawn'),
    取消: (s) => assert.equal(s.uncompare(), true),
    换线: (s) => s.load(route('west-lake-heart')),
    清除: (s) => s.clear(),
    漫游: (s) => s.play(true),
    看照片: (s) => s.setHidden(true),
  }
  for (const [what, act] of Object.entries(after)) {
    const stage = await show('west-lake')
    const hold = gate()
    slowly(url('fengzhe'), hold)
    const late = stage.compare('fengzhe')
    await act(stage)
    const { zoom, fit } = stage
    hold.open()
    assert.deepEqual(await late, { state: 'stale' }, what)
    await rest()
    assert.equal(stage.compared, what === '另选' ? 'biaoyi' : undefined, what)
    assert.deepEqual([stage.zoom, stage.fit], [zoom, fit], what)
  }
})
test('换线还没载完时不接受对照，载完后不带旧虚线', async () => {
  const stage = await show('west-lake')
  await stage.compare('fengzhe')
  const hold = gate()
  slowly('/terrain/biaoyi.bin', hold)
  const next = stage.load(route('biaoyi'))
  assert.deepEqual(await stage.compare('west-lake-heart'), { state: 'failed', reason: 'not-ready' })
  hold.open()
  assert.equal(await next, true)
  assert.equal(stage.compared, undefined)
  assert.equal(paint(stage).dashed, 0)
  assert.equal((await stage.compare('west-lake')).state, 'drawn')
})
test('断网、出错、编号不符、点不对或超出范围都说失败，保留已画好的一条', async () => {
  const stage = await show('west-lake')
  await stage.compare('biaoyi')
  const { other } = stage
  const right = track('fengzhe')
  const say = (body) => async () => Response.json(body)
  const cases = [
    ['unread', async () => { throw new TypeError('Failed to fetch') }],
    ['unread', async () => new Response('', { status: 503 })],
    ['unread', async () => new Response('<html>')],
    ['invalid', say(null)],
    ['invalid', say({ ...right, id: 'west-lake-heart' })],
    ['invalid', say({ id: 'fengzhe' })],
    ['invalid', say({ ...right, points: right.points.slice(0, 1) })],
    ['invalid', say({ ...right, points: [right.points[0], right.points[0]] })],
    ['invalid', say({ ...right, points: [...right.points, [null, 30.2]] })],
    ['invalid', say({ ...right, points: [...right.points, ['120.1', '30.2']] })],
    ['invalid', say({ ...right, points: [...right.points, [121.5, 30.2]] })],
  ]
  for (const [i, [reason, answer]] of cases.entries()) {
    net[url('fengzhe')] = answer
    assert.deepEqual(await stage.compare('fengzhe'), { state: 'failed', reason }, String(i))
    assert.equal(stage.other, other, String(i))
    assert.equal(paint(stage).dashed, 1)
  }
  net = {}
  assert.deepEqual(await stage.compare('fengzhe'), { state: 'drawn', id: 'fengzhe' })
})
test('没有外围地形或外围不完整：不取副线，主线照常', async () => {
  for (const answer of [async () => new Response('', { status: 404 }), async () => new Response(new Uint8Array(1000))]) {
    const stage = open()
    net['/horizon/west-lake.bin'] = answer
    assert.equal(await stage.load(route('west-lake')), true)
    asked = []
    assert.deepEqual(await stage.compare('fengzhe'), { state: 'failed', reason: 'no-surroundings' })
    assert.deepEqual(asked, [])
    assert.equal(paint(stage).dashed, 0)
  }
})
test('近景载入不改选择：选中的留下，外围没载到也留下，不再取副线', async () => {
  const stage = await show('fengzhe', true)
  await stage.compare('west-lake')
  net['/horizon/fengzhe.bin'] = async () => new Response('', { status: 503 })
  asked = []
  await stage.refine()
  assert.equal(stage.coarse, false)
  assert.equal(stage.compared, 'west-lake')
  assert.deepEqual(tracks(), [url('fengzhe')])
  // 近景在途时另选，也以后选的为准。
  const second = await show('fengzhe', true)
  await second.compare('west-lake')
  const hold = gate()
  slowly('/terrain/fengzhe.bin', hold)
  const closer = second.refine()
  assert.equal((await second.compare('biaoyi')).state, 'drawn')
  hold.open()
  await closer
  assert.equal(second.coarse, false)
  assert.equal(second.compared, 'biaoyi')
})
test('清除之后，还在路上的近景不把旧地图和旧虚线带回来', async () => {
  const stage = await show('fengzhe', true)
  await stage.compare('west-lake')
  const hold = gate()
  slowly('/terrain/fengzhe.bin', hold)
  const closer = stage.refine()
  stage.clear()
  hold.open()
  await closer
  assert.equal(stage.ready, false)
  assert.equal(stage.compared, undefined)
})
test('八都岕默认互绘不变，取消后近景不把它带回来，换线后恢复默认', async () => {
  for (const [a, b] of pairsOf(badu)) {
    const stage = await show(a)
    assert.equal(stage.compared, b)
    assert.equal(stage.companion, listing.companionOf(a).name)
    assert.deepEqual(tracks().sort(), [url(a), url(b)].sort())
    assert.equal(paint(stage).dashed, 1)
  }
  const stage = await show('badu-wulong', true)
  const hold = gate()
  slowly('/terrain/badu-wulong.bin', hold)
  const closer = stage.refine()
  assert.equal(stage.uncompare(), true)
  hold.open()
  await closer
  assert.equal(stage.coarse, false)
  assert.equal(stage.compared, undefined)
  await stage.load(route('badu-ginkgo'))
  assert.equal(stage.compared, 'badu-wulong')
})
test('八都岕默认副线读不到或不对时，主线照常，之后仍可再选', async () => {
  for (const answer of [async () => new Response('', { status: 503 }), async () => Response.json(track('jiuxi')), async () => Response.json({ id: 'badu-ginkgo', points: [[0, 0], [1, 1]] })]) {
    const stage = open()
    net[url('badu-ginkgo')] = answer
    assert.equal(await stage.load(route('badu-wulong')), true)
    assert.equal(stage.compared, undefined)
    net = {}
    assert.equal((await stage.compare('badu-ginkgo')).state, 'drawn')
  }
})

// ---- 画面 ----
const sizes = [[320, 568], [390, 844], [667, 375], [844, 390], [1440, 900]]
for (const solid of [false, true])
  test(`${solid ? '3D' : '无 WebGL 平面图'}：每组两条路线都完整落在画面内`, async () => {
    for (const [a, b] of [...pairsOf(xihu), ...pairsOf(badu)]) {
      const stage = await show(a, true, 390, 844, solid)
      assert.equal(stage.isFlat, !solid)
      assert.equal((await stage.compare(b)).state, 'drawn')
      for (const [w, h] of sizes) {
        Object.assign(stage.overlay, { clientWidth: w, clientHeight: h })
        stage.resize()
        stage.render()
        const { cx, cy, focus, width } = stage.pose
        for (const path of [stage.path, stage.other.path])
          for (const p of path) {
            const at = solid
              ? stage.scene.project(stage.world(p), w, h)
              : { x: cx * w + ((p.x - focus.x) * w) / width, y: cy * h + ((p.z - focus.z) * w) / width, visible: true }
            assert.ok(at.visible && at.x > 0 && at.x < w && at.y > 0 && at.y < h, `${a} ${b} ${w}×${h} ${JSON.stringify(at)}`)
          }
      }
    }
  })
test('切换 2D/3D、恢复全景和 3D 重建失败都保留对照线', async () => {
  const stage = await show('west-lake-heart', true, 390, 844, true)
  await stage.compare('west-lake')
  stage.setFlat(true)
  assert.equal(paint(stage).dashed, 1)
  stage.setFlat(false)
  assert.equal(paint(stage).dashed, 1)
  stage.reset()
  stage.seek(0.3)
  // 重建失败时改用平面图，对照线和里程还在。
  stage.recover(true)
  assert.equal(stage.isFlat, true)
  assert.equal(stage.compared, 'west-lake')
  assert.equal(stage.position, 0.3)
  assert.equal(paint(stage).dashed, 1)
})
test('画了对照线，远看时起点和终点仍分开写，也不写同起点', async () => {
  const stage = await show('west-lake-heart', false, 390, 844)
  await stage.compare('west-lake')
  const { words } = paint(stage)
  assert.ok(words.includes('起点') && words.includes('终点'), words.join())
  assert.ok(!words.some((s) => /起终点|同起点/.test(s)), words.join())
})

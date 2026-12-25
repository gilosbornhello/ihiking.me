// V6 卡07：西湖群山走法的断网恢复、换线先后和回到原来的清单。
// 只替换浏览器的空壳，运行的是真正的 main.ts、清单、弹窗和地图代码。离线运行。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { Landscape } from '../src/landscape.ts'
import { brief, detail, pack } from '../src/routes.ts'
import { Stage } from '../src/stage.ts'

registerHooks({
  load: (url, context, next) =>
    url.split('?')[0].endsWith('.css') ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, context),
})
const file = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const trails = JSON.parse(file('catalog.json'))
const route = (id) => trails.find((t) => t.id === id)
const grid = (name) => new Int16Array(new Uint8Array(file(name)).buffer)
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
const pause = globalThis.setTimeout
define('setTimeout', (...a) => {
  const timer = pause(...a)
  timer.unref()
  return timer
})
// 页面把读取失败写到控制台，这里都是故意断网。
console.warn = () => {}
const until = async (ready, what) => {
  for (let i = 0; i < 400; i++) {
    if (ready()) return
    await new Promise((go) => pause(go, 5))
  }
  assert.fail('没有等到：' + what)
}
const rest = () => new Promise((go) => pause(go, 60))
const gate = () => {
  let open
  const wait = new Promise((go) => (open = go))
  return { open, wait }
}

const names = { 'west-lake': '五云山经十里琅珰', fengzhe: '老和山游步道', biaoyi: '标毅线凤凰山段' }
const absent = ['#card', 'dialog[open]', '.share-panel', '.host-player']
let dashed = 0
const pen = new Proxy({}, {
  get: (_, key) =>
    key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : key === 'measureText' ? (s) => ({ width: s.length * 12 })
    : key === 'createRadialGradient' ? () => ({ addColorStop() {} })
    : key === 'setLineDash' ? (list) => void (dashed += list.length ? 1 : 0)
    : () => {},
  set: () => true,
})
function shell(tag) {
  const nodes = {}
  const heard = {}
  const node = {
    tag, style: { setProperty() {} }, dataset: {}, children: [], attributes: {}, hidden: false, textContent: '', innerHTML: '', outerHTML: '<svg></svg>', className: '',
    value: '', selectedOptions: [], scrollTop: 0, clientWidth: 0, clientHeight: 0, isConnected: true, open: false,
    classList: { toggle: () => false, add() {}, remove() {}, contains: () => false },
    querySelector: (s) => (absent.includes(s) ? null : (nodes[s] ??= shell(s))),
    querySelectorAll: () => [],
    contains: () => true,
    getContext: (kind) => (kind === '2d' ? pen : null),
    getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
    setAttribute: (key, value) => (node.attributes[key] = value),
    addEventListener: (type, run) => (heard[type] ??= []).push(run),
    appendChild() {}, remove() {}, focus() {}, scrollIntoView() {},
    append: (...list) => node.children.push(...list),
    replaceChildren: (...list) => (node.children = list),
    showModal: () => (node.open = true),
    close: () => {
      if (!node.open) return
      node.open = false
      for (const run of heard.close ?? []) run({})
    },
    renew: () => {
      node.open = false
      node.className = node.innerHTML = ''
      heard.close = []
    },
    empty: () => {
      for (const key of Object.keys(nodes)) {
        nodes[key].isConnected = false
        delete nodes[key]
      }
    },
  }
  return node
}
// 清单模块整个测试只载入一次，一直用同一个弹窗。换内容时，里面原来的节点都离开页面。
const dialog = shell('dialog')
{
  let html = ''
  Object.defineProperty(dialog, 'innerHTML', {
    get: () => html,
    set: (text) => {
      html = text
      dialog.empty()
    },
  })
}

let net = {}
let asked = []
define('fetch', async (url, { signal } = {}) => {
  asked.push(url)
  signal?.throwIfAborted()
  const cut = new Promise((_, no) => signal?.addEventListener('abort', () => no(signal.reason)))
  cut.catch(() => {})
  const answer = net[url]
  if (answer === 'down') throw new TypeError('Failed to fetch')
  if (answer) return Promise.race([answer(), cut])
  return usual(url)
})
function usual(url) {
  const [, id, kind] = /^\/routes\/(.+)\.(json|bin)$/.exec(url) ?? []
  if (id === 'index') return Response.json(trails.map(brief))
  if (kind === 'json') return Response.json(detail(route(id), trails, 1, false))
  if (kind === 'bin') return new Response(pack(grid(`terrain/${id}.bin`), grid(`horizon/${id}.bin`)))
  return existsSync(new URL('../public' + url, import.meta.url)) ? new Response(file(url.slice(1))) : new Response('', { status: 404 })
}
const slowly = (hold, url) => async () => (await hold.wait, usual(url))
const count = (url) => asked.filter((u) => u === url).length
const track = (id) => `/tracks/${id}.json`
const words = (id) => `/routes/${id}.json`
const horizon = (id) => `/horizon/${id}.bin`

// 打开一个地址。before 是它之前已有的历史。
let visits = 0
async function visit(path, answers = {}, before = []) {
  const root = shell('document')
  const find = root.querySelector
  // 清单的控件在弹窗里，重开清单时都是新的，不留上次填的内容。
  const controls = ['#q', '#sort', '#availability', '#scenic', '#province', '#city', '.results']
  root.querySelector = (s) => (s === 'dialog' ? dialog : controls.includes(s) ? dialog.querySelector(s) : find(s))
  dialog.renew()
  net = answers
  asked = []
  const heard = {}
  const listen = (type, run) => (heard[type] ??= []).push(run)
  const entries = [...before, { path, state: null }].map(({ path, state }) => ({ url: new URL(path, 'https://ihiking.me/'), state }))
  let at = entries.length - 1
  const write = (state, url) => ({ state: structuredClone(state), url: new URL(url || entries[at].url, entries[at].url) })
  const page = { entries, copied: '', get url() { return entries[at].url }, get id() { return page.url.searchParams.get('trail') } }
  define('window', globalThis)
  define('addEventListener', listen)
  define('document', Object.assign(root, { createElement: shell, createElementNS: (_, tag) => shell(tag), addEventListener: listen, title: '', body: shell('body'), head: shell('head') }))
  define('location', { get href() { return page.url.href }, get origin() { return page.url.origin }, get pathname() { return page.url.pathname }, get search() { return page.url.search } })
  define('history', {
    get state() { return entries[at].state },
    replaceState: (state, _, url) => void (entries[at] = write(state, url)),
    pushState: (state, _, url) => void (entries.splice(at + 1, Infinity, write(state, url)), at++),
    back: () => page.back(),
  })
  define('localStorage', { getItem: () => null, setItem() {}, removeItem() {} })
  define('navigator', { userAgent: '', clipboard: { writeText: async (text) => void (page.copied = text) } })
  define('matchMedia', () => ({ matches: false }))
  define('requestAnimationFrame', () => 1)
  // 空闲由测试说了算，上一个页面的预取不会落到下一个页面上。
  define('requestIdleCallback', (run) => void (page.idle = run))
  define('ResizeObserver', class { observe() {} disconnect() {} })
  define('Image', class { decode() { return Promise.reject(Error('没有图片')) } })
  define('__ROUTE_IDS__', trails.map((t) => t.id))
  define('__VERSION__', 'test')
  page.back = () => {
    at--
    for (const run of heard.popstate) void run()
  }
  const press = (dataset, inside) => {
    const button = { dataset, closest: (s) => (s === 'button' || (inside && s === 'dialog') ? button : null), click: () => press(dataset, inside) }
    if (inside) dialog.querySelector('.walks').onclick?.({ target: { closest: () => button } })
    for (const run of heard.click) run({ target: { closest: () => button } })
  }
  page.press = (dataset) => press(dataset, false)
  page.tap = (dataset) => press(dataset, true)
  page.find = root.querySelector
  page.panel = () => (dialog.open && dialog.className === 'choices' ? dialog.querySelector('.walks').innerHTML : '')
  page.say = () => dialog.querySelector('.say').innerHTML
  page.legend = () => root.querySelector('.legend').innerHTML
  page.track = () => root.querySelector('#track').attributes['aria-label'] ?? ''
  page.title = () => /<h1[^>]*>([^<]*)<\/h1>/.exec(root.querySelector('#route').innerHTML)?.[1]
  // 与真的页面一样，换成新文字后旧的重试按钮就没了。
  const status = root.querySelector('#status')
  Object.defineProperty(status, 'textContent', { get: () => status.innerHTML, set: (text) => (status.innerHTML = text) })
  page.status = () => (status.hidden ? '' : status.innerHTML)
  page.retry = () => root.querySelector('[data-act="retry"]').onclick()
  page.failed = () => until(() => page.status().includes('data-act="retry"'), '载入失败的提示')
  page.shows = (id) => until(() => !page.status() && page.title() === names[id], '换到 ' + id)
  page.listed = () => dialog.open && dialog.className === 'library'
  page.move = (f) => {
    const seek = root.querySelector('#seek')
    seek.valueAsNumber = f * 1000
    seek.oninput()
  }
  page.open = async (id = 'west-lake') => {
    page.press({ spot: id })
    await until(() => page.panel().includes('data-choice'), '四条走法')
  }
  // 顶栏搜索，按里程排序，再从引导进走法窗口。
  page.search = async (q) => {
    page.press({ act: 'search' })
    await until(page.listed, '清单')
    page.find('#q').value = q
    page.find('#q').oninput()
    page.find('#sort').value = 'short'
    page.find('#sort').onchange()
    page.tap({ spot: 'west-lake' })
    await until(() => page.panel().includes('data-choice'), '四条走法')
  }
  // 分享出去的地址。
  page.shared = async () => {
    page.copied = ''
    page.press({ act: 'share' })
    await until(() => page.copied, '复制')
    return new URL(page.copied.split('\n').at(-1))
  }
  await import('../src/main.ts?recovery=' + ++visits)
  return page
}
const same = async (page, id, entries) => {
  assert.equal(page.title(), names[id])
  assert.equal(page.id, id, '地址是当前路线')
  assert.equal((await page.shared()).searchParams.get('trail'), id, '分享的是当前路线')
  assert.equal(page.entries.length, entries, '历史条数')
}

// ---- 一、失败后重试要做完原来的换线 ----
test('查看时详情断网：不偷换路线；再失败再重试，成功后地址、主线、分享一致，历史只多一条', async () => {
  const page = await visit('/?trail=west-lake', { [words('fengzhe')]: 'down' })
  await page.shows('west-lake')
  await page.open()
  page.tap({ view: 'fengzhe' })
  for (let i = 0; i < 2; i++) {
    await page.failed()
    assert.equal(page.title(), names['west-lake'])
    assert.equal(page.id, 'west-lake')
    assert.equal(page.entries.length, 1)
    if (i) break
    page.retry()
    assert.doesNotMatch(page.status(), /data-act="retry"/, '重试时先收起旧提示')
  }
  net = {}
  page.retry()
  await page.shows('fengzhe')
  await same(page, 'fengzhe', 2)
  page.back()
  await page.shows('west-lake')
  await same(page, 'west-lake', 2)
})
test('连点两次重试，历史也只多一条', async () => {
  const page = await visit('/?trail=west-lake', { [words('fengzhe')]: 'down' })
  await page.shows('west-lake')
  await page.open()
  page.tap({ view: 'fengzhe' })
  await page.failed()
  net = {}
  page.retry()
  page.retry()
  await page.shows('fengzhe')
  await rest()
  await same(page, 'fengzhe', 2)
})
test('从搜索来，失败后重试成功：后退回到原来的搜索和排序', async () => {
  const page = await visit('/?trail=west-lake', { [words('fengzhe')]: 'down' })
  await page.shows('west-lake')
  await page.search('老和山')
  page.tap({ view: 'fengzhe' })
  await page.failed()
  net = {}
  page.retry()
  await page.shows('fengzhe')
  await same(page, 'fengzhe', 2)
  page.back()
  await until(page.listed, '回到清单')
  assert.equal(page.id, 'west-lake')
  assert.equal(page.find('#q').value, '老和山')
  assert.equal(page.find('#sort').value, 'short')
})
test('详情到了、地形断网：文字和地址都是新路线，重试后不再多记历史', async () => {
  const page = await visit('/?trail=west-lake', { [words('fengzhe')]: 'down', [track('fengzhe')]: 'down' })
  await page.shows('west-lake')
  await page.open()
  page.tap({ view: 'fengzhe' })
  await page.failed()
  assert.equal(page.id, 'west-lake')
  net = { [track('fengzhe')]: 'down' }
  page.retry()
  await until(() => page.status().includes('文字说明完整'), '只有文字')
  await same(page, 'fengzhe', 2)
  net = {}
  page.retry()
  await page.shows('fengzhe')
  await same(page, 'fengzhe', 2)
})
test('后退时详情断网，重试成功后清单和里程照样恢复，不多记历史', async () => {
  const list = { scope: '全部', q: '老和山', province: '', city: '', filter: 'all', sort: 'short', scenic: false, scroll: 0 }
  const page = await visit('/?trail=biaoyi', { [words('west-lake')]: 'down' }, [{ path: '/?trail=west-lake&at=0.400000', state: { list } }])
  await page.shows('biaoyi')
  page.back()
  await page.failed()
  assert.equal(page.title(), names.biaoyi)
  net = {}
  page.retry()
  await until(page.listed, '回到清单')
  assert.equal(page.find('#q').value, '老和山')
  assert.equal(page.find('#sort').value, 'short')
  dialog.close()
  await same(page, 'west-lake', 2)
  assert.equal(Number((await page.shared()).searchParams.get('at')), 0.4)
})
test('后退时地形断网，重试成功后里程仍与地址一致，清单不重复弹出', async () => {
  const list = { scope: '全部', q: '老和山', province: '', city: '', filter: 'all', sort: 'short', scenic: false, scroll: 0 }
  const page = await visit('/?trail=biaoyi', { [track('west-lake')]: 'down' }, [{ path: '/?trail=west-lake&at=0.400000', state: { list } }])
  await page.shows('biaoyi')
  page.back()
  await page.failed()
  await until(page.listed, '回到清单')
  dialog.close()
  net = {}
  page.retry()
  await page.shows('west-lake')
  await rest()
  assert.equal(dialog.open, false)
  assert.equal(Number((await page.shared()).searchParams.get('at')), 0.4)
  assert.equal(Number(page.url.searchParams.get('at')), 0.4)
})

// ---- 二、后选的必须赢 ----
test('先选的地形在后选的详情之前到：不改标题、地址和历史，后选的照样到', async () => {
  const [ground, text] = [gate(), gate()]
  const page = await visit('/?trail=west-lake', { [track('fengzhe')]: slowly(ground, track('fengzhe')), [words('biaoyi')]: slowly(text, words('biaoyi')) })
  await page.shows('west-lake')
  await page.open()
  page.tap({ view: 'fengzhe' })
  await until(() => count(track('fengzhe')), '在取老和山的轨迹')
  await page.open()
  page.tap({ view: 'biaoyi' })
  await until(() => count(words('biaoyi')), '在取凤凰山段的详情')
  ground.open()
  await rest()
  assert.equal(page.title(), names['west-lake'])
  assert.equal(page.id, 'west-lake')
  assert.equal(page.entries.length, 1)
  assert.match(page.status(), /正在载入/)
  text.open()
  await page.shows('biaoyi')
  await same(page, 'biaoyi', 2)
})
test('后选的详情断网：地图仍是原路线的，不混进先选的那条；重试成功', async () => {
  const [ground, text] = [gate(), gate()]
  const page = await visit('/?trail=west-lake', {
    [track('fengzhe')]: slowly(ground, track('fengzhe')),
    [words('biaoyi')]: async () => (await text.wait, new Response('', { status: 503 })),
  })
  await page.shows('west-lake')
  await page.open()
  page.tap({ view: 'fengzhe' })
  await until(() => count(track('fengzhe')), '在取老和山的轨迹')
  await page.open()
  page.tap({ view: 'biaoyi' })
  await until(() => count(words('biaoyi')), '在取凤凰山段的详情')
  ground.open()
  await rest()
  text.open()
  await page.failed()
  assert.equal(page.title(), names['west-lake'])
  // 地图若已换成老和山，它就不能再与自己对照。
  net = {}
  await page.open()
  page.tap({ compare: 'fengzhe' })
  await until(() => page.legend(), '图例')
  assert.match(page.track(), new RegExp(`亮线为${names['west-lake']}，虚线为${names.fengzhe}$`))
  page.retry()
  await page.shows('biaoyi')
  assert.equal(page.legend(), '')
  await same(page, 'biaoyi', 2)
})
test('甲乙甲连选：甲的旧失败不冒充新请求的失败，历史只多一条', async () => {
  const [old, other, latest] = [gate(), gate(), gate()]
  let calls = 0
  const page = await visit('/?trail=west-lake', {
    [words('fengzhe')]: () => (++calls === 1 ? old.wait.then(() => new Response('', { status: 503 })) : slowly(latest, words('fengzhe'))()),
    [words('biaoyi')]: slowly(other, words('biaoyi')),
  })
  await page.shows('west-lake')
  for (const id of ['fengzhe', 'biaoyi', 'fengzhe']) {
    await page.open()
    page.tap({ view: id })
  }
  await until(() => calls === 2, '第二次取老和山')
  old.open()
  other.open()
  await rest()
  assert.doesNotMatch(page.status(), /重试/)
  assert.equal(page.title(), names['west-lake'])
  latest.open()
  await page.shows('fengzhe')
  await same(page, 'fengzhe', 2)
})
test('换线途中后退：旧请求到了也不改地址和主线', async () => {
  const ground = gate()
  const page = await visit('/?trail=fengzhe', { [track('biaoyi')]: slowly(ground, track('biaoyi')) }, [{ path: '/?trail=west-lake', state: null }])
  await page.shows('fengzhe')
  await page.open('fengzhe')
  page.tap({ view: 'biaoyi' })
  await until(() => count(track('biaoyi')), '在取凤凰山段的轨迹')
  page.back()
  ground.open()
  await page.shows('west-lake')
  await rest()
  await same(page, 'west-lake', 2)
})

// ---- 三、外围地形断网后可以恢复 ----
test('外围断网：先说明，不自动重取；点重试才取一次外围和副线，主线、里程和地址不动', async () => {
  const page = await visit('/?trail=west-lake', { [horizon('west-lake')]: 'down' })
  await page.shows('west-lake')
  page.move(0.4)
  const { href } = page.url
  await page.open()
  net = {}
  asked = []
  page.tap({ compare: 'fengzhe' })
  await until(() => page.say().includes('外围地形没有载入'), '失败提示')
  await rest()
  assert.deepEqual(asked, [], '没有主动重试就不取')
  assert.equal(page.legend(), '')
  assert.doesNotMatch(page.track(), /虚线/)
  page.tap({ compare: 'fengzhe' })
  await until(() => page.legend(), '图例')
  assert.deepEqual(asked.sort(), [horizon('west-lake'), track('fengzhe')])
  assert.match(page.track(), /虚线为老和山游步道$/)
  assert.equal(page.url.href, href)
  assert.equal(Number((await page.shared()).searchParams.get('at')), 0.4)
  await same(page, 'west-lake', 1)
  // 外围已在，另选不再取。
  asked = []
  await page.open()
  page.tap({ compare: 'biaoyi' })
  await until(() => page.legend().includes('凤凰山段'), '图例')
  assert.deepEqual(asked, [track('biaoyi')])
})
test('重试时又断网、只缺副线、取消和关闭都能退出，之后还能成功', async () => {
  const page = await visit('/?trail=west-lake', { [horizon('west-lake')]: 'down' })
  await page.shows('west-lake')
  await page.open()
  const ask = async (what) => {
    page.tap({ compare: 'fengzhe' })
    await until(() => page.say().includes(what), what)
    assert.match(page.say(), /重试<\/button><button data-hush>取消/)
    assert.equal(page.legend(), '')
  }
  await ask('外围地形没有载入')
  await ask('外围地形没有载入')
  assert.equal(count(horizon('west-lake')), 2)
  net = { [track('fengzhe')]: 'down' }
  await ask('没有读到')
  page.tap({ hush: '' })
  assert.equal(page.say(), '')
  // 取外围途中取消或关闭，晚到的结果不出现。
  for (const quit of [() => page.tap({ hush: '' }), () => dialog.close()]) {
    const hold = gate()
    net = { [horizon('west-lake')]: slowly(hold, horizon('west-lake')) }
    page.tap({ compare: 'fengzhe' })
    await until(() => page.say().includes('正在读取'), '读取中')
    quit()
    hold.open()
    await rest()
    assert.equal(page.legend(), '')
  }
  net = {}
  await page.open()
  await ask('外围地形没有载入')
  page.tap({ compare: 'fengzhe' })
  await until(() => page.legend(), '图例')
  await same(page, 'west-lake', 1)
})

const renderer = { capabilities: { getMaxAnisotropy: () => 1 }, render: (_, camera) => camera.updateMatrixWorld(), setSize() {}, dispose() {} }
async function map(id, answers = {}, solid = false) {
  define('window', globalThis)
  define('addEventListener', () => {})
  define('document', { hidden: false, addEventListener() {}, createElement: shell, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null })
  define('matchMedia', () => ({ matches: false }))
  define('requestAnimationFrame', () => 1)
  define('requestIdleCallback', () => {})
  define('Path2D', class { moveTo() {} lineTo() {} })
  define('Image', class { decode() { return Promise.resolve() } })
  net = answers
  const canvas = () => Object.assign(shell('canvas'), { clientWidth: 390, clientHeight: 844 })
  const stage = new Stage(canvas(), canvas(), { style: {}, ownerDocument: document })
  if (solid) Object.assign(stage, { renderer, scene: new Landscape(renderer) })
  assert.equal(await stage.load(detail(route(id), trails, 1, false)), true)
  net = {}
  asked = []
  return stage
}
for (const solid of [false, true])
  test(`${solid ? '3D' : '平面图'}：恢复的外围是本线自己的，两条线都画出来，里程不变`, async () => {
    // 宝石山看五云山，副线大半在卫星图外，必须靠外围。
    const stage = await map('west-lake-heart', { [horizon('west-lake-heart')]: 'down' }, solid)
    const installed = []
    if (solid) {
      const { install } = stage.scene
      stage.scene.install = function (...a) {
        installed.push(a[2])
        return install.apply(this, a)
      }
    }
    stage.seek(0.4)
    assert.deepEqual(await stage.compare('west-lake'), { state: 'failed', reason: 'no-surroundings' })
    assert.deepEqual(asked, [])
    assert.deepEqual(await stage.compare('west-lake', true), { state: 'drawn', id: 'west-lake' })
    assert.deepEqual(asked.sort(), [horizon('west-lake-heart'), track('west-lake')])
    assert.deepEqual(stage.ground.broad, grid('horizon/west-lake-heart.bin'))
    if (solid) assert.deepEqual(installed, [stage.ground.broad], '3D 地形也换上外围')
    assert.equal(stage.position, 0.4)
    dashed = 0
    stage.render()
    assert.equal(dashed, 1)
    // 近景、重建和切换模式都用恢复的外围。
    stage.setFlat(!solid)
    stage.render()
    assert.equal(dashed, 2)
  })
test('恢复途中换线：旧外围不进新地图；外围坏了、副线坏了都不改地图', async () => {
  const stage = await map('west-lake', { [horizon('west-lake')]: 'down' })
  for (const [url, answer, reason] of [
    [horizon('west-lake'), async () => new Response(new Uint8Array(1000)), 'no-surroundings'],
    [track('fengzhe'), async () => Response.json(null), 'invalid'],
    [track('fengzhe'), 'down', 'unread'],
  ]) {
    net = { [url]: answer }
    assert.deepEqual(await stage.compare('fengzhe', true), { state: 'failed', reason })
    assert.equal(stage.ground.broad, undefined)
    assert.equal(stage.compared, undefined)
  }
  const hold = gate()
  net = { [horizon('west-lake')]: slowly(hold, horizon('west-lake')) }
  const late = stage.compare('fengzhe', true)
  assert.equal(await stage.load(route('biaoyi')), true)
  hold.open()
  assert.deepEqual(await late, { state: 'stale' })
  await rest()
  assert.deepEqual(stage.ground.broad, grid('horizon/biaoyi.bin'))
  assert.equal(stage.compared, undefined)
})
test('外围本来就在时，重试只取副线；八都岕缺外围时照旧只画主线，不自动重取', async () => {
  const stage = await map('west-lake')
  assert.equal((await stage.compare('fengzhe', true)).state, 'drawn')
  assert.deepEqual(asked, [track('fengzhe')])
  const badu = await map('badu-wulong', { [horizon('badu-wulong')]: 'down' })
  assert.equal(badu.compared, undefined)
  await rest()
  assert.deepEqual(asked, [])
})

// ---- 四、直接对照也记得来源 ----
test('搜索、改排序、进走法直接对照，再打开清单：搜索词和排序还在', async () => {
  const page = await visit('/?trail=west-lake')
  await page.shows('west-lake')
  await page.search('老和山')
  page.tap({ compare: 'fengzhe' })
  await until(() => page.legend(), '图例')
  assert.equal(dialog.open, false)
  page.press({ act: 'list' })
  await until(page.listed, '清单')
  assert.equal(page.find('#q').value, '老和山')
  assert.equal(page.find('#sort').value, 'short')
  assert.equal(page.entries.length, 1)
  assert.equal(page.id, 'west-lake')
})
test('从地图上直接进走法对照，没有来源就照旧打开默认清单，也不丢更早的来源', async () => {
  const page = await visit('/?trail=west-lake')
  await page.shows('west-lake')
  const compare = async (id) => {
    page.tap({ compare: id })
    await until(() => page.legend().includes(`data-id="${id}"`), '图例')
  }
  const listed = async () => {
    page.press({ act: 'list' })
    await until(page.listed, '清单')
    const got = [page.find('#q').value, page.find('#sort').value]
    dialog.close()
    return got
  }
  await page.open()
  await compare('fengzhe')
  assert.deepEqual(await listed(), ['', ''])
  await page.search('老和山')
  await compare('biaoyi')
  await page.open()
  await compare('fengzhe')
  assert.deepEqual(await listed(), ['老和山', 'short'])
})

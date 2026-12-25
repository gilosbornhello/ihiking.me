// V6 卡04：西湖群山四条走法的入口、目的地弹窗、地图图例和按需载入。
// 只替换浏览器的空壳，运行的是真正的 main.ts、清单、弹窗和地图代码。离线运行。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { brief, detail, pack } from '../src/routes.ts'

registerHooks({
  load: (url, context, next) =>
    url.split('?')[0].endsWith('.css') ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, context),
})
const file = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const source = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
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
const until = async (ready, what) => {
  for (let i = 0; i < 400; i++) {
    if (ready()) return
    await new Promise((go) => pause(go, 5))
  }
  assert.fail('没有等到：' + what)
}
const rest = () => new Promise((go) => pause(go, 60))

// 期望值逐条写在这里，不从被测代码推出。
const rows = {
  'west-lake': { name: '五云山经十里琅珰', ends: '五云山横路口 → 北高峰附近', km: '7.9', up: '573' },
  fengzhe: { name: '老和山游步道', ends: '北高峰附近 → 老和山游步道西溪路口', km: '4.4', up: '135' },
  'west-lake-heart': { name: '宝石山葛岭段', ends: '宝石山下一弄路口 → 栖霞岭路附近岔口', km: '2.1', up: '123' },
  biaoyi: { name: '标毅线凤凰山段', short: '凤凰山段', ends: '老玉皇山路口 → 万松书院一带', km: '1.9', up: '125' },
}
const ids = Object.keys(rows)
const short = (id) => rows[id].short ?? rows[id].name
const gapOf = (id) => {
  const metres = JSON.parse(file(`views/${id}.json`)).map((s) => s.metres)
  const edges = [0, ...metres, route(id).length].sort((a, b) => a - b)
  const [a, b] = edges.slice(1).map((b, i) => [edges[i], b]).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a))
  return `${(a / 1000).toFixed(2)}–${(b / 1000).toFixed(2)}`
}
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const absent = ['#card', 'dialog[open]', '.share-panel', '.host-player']
const pen = new Proxy({}, { get: (_, key) => (key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : key === 'measureText' ? () => ({ width: 9 }) : () => {}), set: () => true })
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
    // 换一次访问，旧页面的监听和内容都不留。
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
// 清单模块整个测试只载入一次，一直用同一个弹窗。
const dialog = shell('dialog')
{
  // 换内容时，里面原来的节点都离开页面。
  let html = ''
  Object.defineProperty(dialog, 'innerHTML', {
    get: () => html,
    set: (text) => {
      html = text
      dialog.empty()
    },
  })
}

let visits = 0
async function visit(path, net = {}) {
  const root = shell('document')
  const find = root.querySelector
  root.querySelector = (s) => (s === 'dialog' ? dialog : find(s))
  dialog.renew()
  const heard = {}
  const listen = (type, run) => (heard[type] ??= []).push(run)
  const entries = [{ url: new URL(path, 'https://ihiking.me/'), state: null }]
  let at = 0
  const write = (state, url) => ({ state: structuredClone(state), url: new URL(url || entries[at].url, entries[at].url) })
  const page = { net, asked: [], entries, get url() { return entries[at].url }, get id() { return page.url.searchParams.get('trail') } }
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
  define('navigator', { userAgent: '', clipboard: { writeText: async () => {} } })
  define('matchMedia', () => ({ matches: false }))
  define('requestAnimationFrame', () => 1)
  // 空闲由测试说了算，上一个页面的预取不会落到下一个页面上。
  define('requestIdleCallback', (run) => void (page.idle = run))
  define('ResizeObserver', class { observe() {} disconnect() {} })
  define('Image', class { decode() { return Promise.reject(Error('没有图片')) } })
  define('__ROUTE_IDS__', trails.map((t) => t.id))
  define('__VERSION__', 'test')
  define('fetch', async (url, { signal } = {}) => {
    page.asked.push(url)
    signal?.throwIfAborted()
    const cut = new Promise((_, no) => signal?.addEventListener('abort', () => no(signal.reason)))
    cut.catch(() => {})
    const answer = page.net[url]
    if (answer === 'down') throw new TypeError('Failed to fetch')
    if (answer) return Promise.race([answer(), cut])
    const [, id, kind] = /^\/routes\/(.+)\.(json|bin)$/.exec(url) ?? []
    if (id === 'index') return Response.json(trails.map(brief))
    if (kind === 'json') return Response.json(detail(route(id), trails, 1, false))
    if (kind === 'bin') return new Response(pack(grid(`terrain/${id}.bin`), grid(`horizon/${id}.bin`)))
    return existsSync(new URL('../public' + url, import.meta.url)) ? new Response(file(url.slice(1))) : new Response('', { status: 404 })
  })
  page.back = () => {
    at--
    for (const run of heard.popstate) void run()
  }
  page.find = root.querySelector
  const press =(dataset, inside) => {
    const button = { dataset, closest: (s) => (s === 'button' || (inside && s === 'dialog') ? button : null), click: () => press(dataset, inside) }
    // 弹窗里的按钮先由弹窗自己处理，再冒泡到整页。
    if (inside) dialog.querySelector('.walks').onclick?.({ target: { closest: () => button } })
    for (const run of heard.click) run({ target: { closest: () => button } })
  }
  page.press = (dataset) => press(dataset, false)
  page.tap = (dataset) => press(dataset, true)
  page.dialog = dialog
  page.panel = () => (dialog.open && dialog.className === 'choices' ? dialog.querySelector('.walks').innerHTML : '')
  page.say = () => dialog.querySelector('.say').innerHTML
  page.legend = () => root.querySelector('.legend').innerHTML
  page.head = () => root.querySelector('#route').innerHTML
  page.track = () => root.querySelector('#track').attributes['aria-label'] ?? ''
  page.status = () => root.querySelector('#status')
  page.tracks = () => page.asked.filter((u) => u.startsWith('/tracks/'))
  page.move = (f) => {
    const seek = root.querySelector('#seek')
    seek.valueAsNumber = f * 1000
    seek.oninput()
  }
  page.mapped = () => until(() => page.status().hidden && page.head(), '地图载完')
  page.shows = (id) => until(() => page.id === id && page.status().hidden && page.head().includes(`>${rows[id].name}</h1>`), '换到 ' + id)
  // 打开面板并等四行出来。
  page.open = async (id = 'west-lake') => {
    page.press({ spot: id })
    await until(() => page.panel().includes('data-choice'), '四条走法')
  }
  await import('../src/main.ts?walks=' + ++visits)
  return page
}
const url = (id) => `/tracks/${id}.json`
const cards = (html) => [...html.matchAll(/<li[^>]*data-choice="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)].map(([whole, id, body]) => ({ id, whole, body, text: words(body) }))

// ---- 入口 ----
test('四条路线都有「西湖群山 · 4 条走法」按钮，来源入口还在，首屏不多取文件', async () => {
  for (const id of ids) {
    const page = await visit('/?trail=' + id)
    await page.mapped()
    const place = /<div class="place">([\s\S]*?)<\/div>/.exec(page.head())[1]
    const [first, second, ...more] = place.match(/<button[\s\S]*?<\/button>/g)
    assert.equal(more.length, 0)
    assert.equal(words(first), '西湖群山 · 4 条走法')
    assert.equal(first.match(/<svg/g).length, 2, '定位标和箭头')
    assert.match(first, new RegExp(`data-spot="[a-z-]+"`))
    assert.match(second, /data-act="sources"/)
    assert.equal(words(second), '选段 · 来源')
    assert.equal(page.legend(), '')
    await rest()
    assert.deepEqual(page.tracks(), [url(id)])
    assert.ok(!page.asked.includes('/routes/index.json'), '没有预取清单')
    assert.ok(!page.dialog.open)
  }
})
test('其他路线照旧写地名，不出现这个按钮', async () => {
  for (const [id, place] of [['jiuxi', '中国 · 浙江 · 杭州'], ['badu-wulong', '中国 · 浙江 · 长兴'], ['fuji', '日本']]) {
    const page = await visit('/?trail=' + id)
    await page.mapped()
    assert.ok(!page.head().includes('data-spot'), id)
    assert.ok(words(/<div class="place">([\s\S]*?)<\/div>/.exec(page.head())[1]).startsWith(place), id)
  }
})

// ---- 弹窗 ----
test('四条按登记顺序排开，全名、选段、起终点和四个数字都在，写法与路线页一致', async () => {
  const page = await visit('/?trail=fengzhe')
  await page.mapped()
  await page.open('fengzhe')
  assert.equal(page.dialog.querySelector('[data-act=close]').onclick instanceof Function, true)
  assert.match(page.dialog.innerHTML, /<h2 id="modal-title">杭州 · 西湖群山<\/h2>/)
  const list = cards(page.panel())
  assert.deepEqual(list.map((c) => c.id), ids)
  for (const { id, body, text } of list) {
    const { name, ends, km, up } = rows[id]
    assert.match(body, new RegExp(`<h3>${name}</h3>`), id)
    for (const part of [`选段 · ${ends}`, `本段里程 ${km} km`, `估算爬升 ${up} m`, `最长未拍 ${gapOf(id)} km`, '照片 5 张']) assert.ok(text.includes(part), `${id} 缺「${part}」：${text}`)
  }
  const text = words(page.panel())
  assert.equal(text.split('返程').length, 2, '返程只集中写一次')
  for (const part of ['返程都未知', '起点各不相同', '分享', '剖面', '当前路线', '仅供预览，不能用于导航']) assert.ok(text.includes(part), part)
  // 只有这两条相接，用的是同一个坐标。其余怎么走没有依据，不写接驳。
  const ends = (id) => { const { points } = JSON.parse(file(`tracks/${id}.json`)); return [points[0], points.at(-1)].map(String) }
  assert.equal(ends('west-lake')[1], ends('fengzhe')[0])
  assert.equal(new Set(ids.map((id) => ends(id)[0])).size, 4)
  assert.match(text, /五云山经十里琅珰的终点，就是老和山游步道的起点，在北高峰附近/)
  assert.doesNotMatch(text, /同起点|公交|地铁|分钟|推荐|最美|必走/)
})
test('当前线标亮实线，其余三条都能查看和对照，按钮名说明是哪一条', async () => {
  const page = await visit('/?trail=biaoyi')
  await page.mapped()
  await page.open('biaoyi')
  for (const { id, whole, body, text } of cards(page.panel())) {
    const { name } = rows[id]
    if (id === 'biaoyi') {
      assert.match(whole, /aria-current="true"/)
      assert.match(text, /当前路线/)
      assert.match(body, /<i><\/i>/)
      assert.doesNotMatch(body, /<button/)
      continue
    }
    assert.doesNotMatch(whole, /aria-current/)
    assert.match(body, new RegExp(`<button[^>]*data-view="${id}"[^>]*aria-label="查看${name}"[^>]*>查看</button>`))
    assert.match(body, new RegExp(`<button[^>]*data-compare="${id}"[^>]*aria-label="对照${name}"[^>]*>对照</button>`))
  }
})

// ---- 对照 ----
test('12 个方向：点一次就画一条虚线，图例写两条短名，主线、里程和地址不动', async () => {
  for (const main of ids) {
    const page = await visit('/?trail=' + main)
    await page.mapped()
    page.move(0.4)
    await page.open(main)
    page.asked.length = 0
    const address = page.url.href
    for (const other of ids.filter((id) => id !== main)) {
      if (!page.panel()) await page.open(main)
      page.tap({ compare: other })
      await until(() => page.legend().includes(short(other)), `${main} 对照 ${other}`)
      assert.equal(page.dialog.open, false, '画好就关，不弹别的窗口')
      const html = page.legend()
      assert.equal(words(html), `当前 ${short(main)} 对照 ${short(other)} 换过去 取消 外围为按高程绘制的地形示意，不是卫星影像`)
      assert.equal(html.match(/<i>/g).length, 1)
      assert.equal(html.match(/<i class="dashed">/g).length, 1)
      assert.match(html, new RegExp(`aria-label="换过去：${short(other)}"[^>]*data-id="${other}"`))
      assert.match(page.track(), new RegExp(`亮线为${rows[main].name}，虚线为${rows[other].name}$`))
      assert.equal(page.url.href, address)
      assert.equal(page.entries.length, 1)
      await page.open(main)
      const [second, ...more] = cards(page.panel()).filter((c) => /对照中/.test(c.text))
      assert.equal(more.length, 0)
      assert.equal(second.id, other)
      assert.match(second.body, /<i class="dashed"><\/i>/)
      assert.match(second.body, new RegExp(`data-cancel[^>]*aria-label="取消对照${rows[other].name}"`))
    }
    assert.deepEqual(page.tracks(), ids.filter((id) => id !== main).map(url))
    page.tap({ cancel: '' })
    assert.equal(page.legend(), '')
    assert.ok(page.panel(), '取消后留在弹窗，可以另选')
    assert.doesNotMatch(words(page.panel()), /对照中/)
    assert.doesNotMatch(page.track(), /虚线/)
    assert.equal(page.url.href, address)
  }
})
test('图例上能直接取消，也能换过去；换过去后不留旧虚线，后退回到原路线', async () => {
  const page = await visit('/?trail=west-lake&collection=jzh&city=杭州&province=浙江')
  await page.mapped()
  const compare = async () => {
    await page.open()
    page.tap({ compare: 'fengzhe' })
    await until(() => page.legend().includes('老和山游步道'), '图例')
  }
  await compare()
  page.press({ act: 'uncompare' })
  assert.equal(page.legend(), '')
  await compare()
  const [, id, local, province, city] = /data-id="([^"]*)" data-local="([^"]*)" data-province="([^"]*)" data-city="([^"]*)"/.exec(page.legend())
  page.press({ id, local, province, city })
  await page.shows('fengzhe')
  assert.equal(page.legend(), '')
  assert.equal(page.url.searchParams.get('city'), '杭州', '清单范围还在')
  page.back()
  await page.shows('west-lake')
  assert.equal(page.legend(), '')
})
test('「查看」一次就换主线，地址正确，能后退', async () => {
  const page = await visit('/?trail=west-lake')
  await page.mapped()
  for (const id of ['west-lake-heart', 'biaoyi']) {
    await page.open()
    page.tap({ view: id })
    await page.shows(id)
    assert.equal(page.dialog.open, false)
  }
  assert.equal(page.entries.length, 3)
  page.back()
  await page.shows('west-lake-heart')
})
test('漫游中从搜索打开，再选对照：先回全景，里程不变', async () => {
  const page = await visit('/?trail=west-lake')
  await page.mapped()
  page.move(0.3)
  page.press({ act: 'play' })
  await page.open()
  page.tap({ compare: 'biaoyi' })
  await until(() => page.legend().includes('凤凰山段'), '图例')
  assert.ok(Math.abs(Number(page.url.searchParams.get('at')) - 0.3) < 1e-3, page.url.href)
})

// ---- 失败和先后 ----
test('副线读不到：说清楚，能重试或取消，不画失败的线，原来的对照还在', async () => {
  const page = await visit('/?trail=west-lake', { [url('fengzhe')]: 'down' })
  await page.mapped()
  await page.open()
  page.tap({ compare: 'fengzhe' })
  await until(() => page.say().includes('没有读到'), '失败提示')
  assert.match(words(page.say()), /老和山游步道.*没有读到.*地图没有变.*重试 取消/)
  assert.match(page.say(), /data-compare="fengzhe"/)
  assert.equal(page.legend(), '')
  assert.ok(page.panel())
  page.tap({ hush: '' })
  assert.equal(page.say(), '')
  // 先画好一条，再失败一次。
  page.tap({ compare: 'biaoyi' })
  await until(() => page.legend().includes('凤凰山段'), '图例')
  await page.open()
  page.tap({ compare: 'fengzhe' })
  await until(() => page.say().includes('没有读到'), '失败提示')
  assert.match(words(page.legend()), /对照 凤凰山段/)
  page.net = {}
  page.tap({ compare: 'fengzhe' })
  await until(() => page.legend().includes('老和山游步道'), '重试成功')
})
test('清单读不到：弹窗里说明并可重试，主线不丢', async () => {
  const page = await visit('/?trail=biaoyi', { '/routes/index.json': 'down' })
  await page.mapped()
  const before = page.head()
  page.press({ spot: 'biaoyi' })
  await until(() => page.panel().includes('没有载入'), '失败提示')
  assert.match(page.panel(), /<button data-spot="biaoyi">重试<\/button>/)
  assert.equal(page.head(), before)
  page.net = {}
  page.tap({ spot: 'biaoyi' })
  await until(() => page.panel().includes('data-choice'), '重试成功')
})
test('慢的旧结果不盖住后来的选择、取消、关闭和换线', async () => {
  const later = {
    另选: async (page) => (page.tap({ compare: 'biaoyi' }), await until(() => page.legend().includes('凤凰山段'), '图例')),
    取消: (page) => page.tap({ hush: '' }),
    关闭: (page) => page.dialog.close(),
    换线: async (page) => (page.tap({ view: 'west-lake-heart' }), await page.shows('west-lake-heart')),
  }
  for (const [what, act] of Object.entries(later)) {
    let open
    const gate = new Promise((go) => (open = go))
    const page = await visit('/?trail=west-lake', { [url('fengzhe')]: async () => (await gate, new Response(file('tracks/fengzhe.json'))) })
    await page.mapped()
    await page.open()
    page.tap({ compare: 'fengzhe' })
    await until(() => page.say().includes('正在读取'), '读取中')
    await act(page)
    open()
    await rest()
    assert.ok(!page.legend().includes('老和山'), what)
    assert.equal(page.legend().includes('凤凰山段'), what === '另选', what)
    assert.ok(!page.say().includes('没有读到'), what)
  }
})
test('清单还没读到就关掉弹窗，读到后不会自己再打开', async () => {
  let open
  const gate = new Promise((go) => (open = go))
  const page = await visit('/?trail=west-lake', { '/routes/index.json': async () => (await gate, Response.json(trails.map(brief))) })
  await page.mapped()
  page.press({ spot: 'west-lake' })
  assert.ok(page.dialog.open, '立即有反应')
  page.dialog.close()
  open()
  await rest()
  assert.equal(page.dialog.open, false)
})

// ---- 清单 ----
test('搜目的地、搜其中一条和杭州清单都有引导，其他清单不变', async () => {
  define('document', Object.assign(shell('document'), { createElementNS: shell }))
  const { library } = await import('../src/library.ts?hint')
  const html = (scope, q, province = '', city = '') => {
    library(trails, trails[0], new Set(), scope, undefined, false, province, city, { scope, q, province, city, filter: 'all', sort: 'default', scenic: false, scroll: 0 })
    return document.querySelector('.results').innerHTML
  }
  for (const [scope, q, ...area] of [['全部', '西湖群山'], ['中国', '西湖群山'], ['江浙沪', '杭州西湖群山'], ['全部', '西湖'], ['全部', '杭州'], ['全部', '老和山'], ['全部', '标毅线'], ['江浙沪', '', '浙江', '杭州'], ['中国', '', '浙江', '杭州']]) {
    const text = html(scope, q, ...area)
    const [hint, ...more] = text.match(/<button class="spots"[\s\S]*?<\/button>/g) ?? []
    assert.ok(hint, `${scope} ${q} ${area}`)
    assert.equal(more.length, 0)
    assert.equal(words(hint), '西湖群山 · 4 条走法')
  }
  assert.equal(html('全部', '西湖群山').match(/ data-id="/g).length, 4)
  for (const [scope, q, ...area] of [['全部', ''], ['中国', ''], ['江浙沪', ''], ['收藏', ''], ['海外', ''], ['全部', '九溪'], ['全部', '八都岕'], ['全部', '实景'], ['江浙沪', '', '浙江', '湖州']])
    assert.doesNotMatch(html(scope, q, ...area), /class="spots"/, `${scope} ${q} ${area}`)
})
test('从清单进弹窗再查看：后退回到原来的清单', async () => {
  const page = await visit('/?trail=jiuxi')
  await page.mapped()
  page.press({ act: 'search' })
  await until(() => page.dialog.open && page.dialog.className === 'library', '清单')
  page.find('#q').value = '西湖群山'
  page.find('#q').oninput()
  page.tap({ spot: 'west-lake' })
  await until(() => page.panel().includes('data-choice'), '四条走法')
  // 地图上不是这四条之一，先只能查看。
  const text = page.panel()
  assert.equal(text.match(/ data-view="/g).length, 4)
  assert.doesNotMatch(text, / data-compare="/)
  assert.match(words(text), /先查看其中一条/)
  page.tap({ view: 'fengzhe' })
  await page.shows('fengzhe')
  assert.equal(page.entries[0].state.list.q, '西湖群山')
  page.back()
  await until(() => page.dialog.open && page.dialog.className === 'library', '回到清单')
  assert.equal(page.find('#q').value, '西湖群山')
})

// WebKit 点按钮不会让它得到焦点，弹窗关闭时就没有可以还原的地方。
test('从路线页打开弹窗前入口先得到焦点；从清单或弹窗里打开时不动页面焦点', async () => {
  const page = await visit('/?trail=west-lake')
  await page.mapped()
  const calls = []
  page.find('.place .spots').focus = (options) => calls.push([page.dialog.open, options])
  await page.open()
  assert.deepEqual(calls, [[false, { preventScroll: true }]])
  page.tap({ spot: 'west-lake' })
  await until(() => page.panel().includes('data-choice'), '弹窗里重新载入')
  page.dialog.close()
  page.press({ act: 'search' })
  await until(() => page.dialog.open && page.dialog.className === 'library', '清单')
  page.tap({ spot: 'west-lake' })
  await until(() => page.panel().includes('data-choice'), '四条走法')
  assert.equal(calls.length, 1)
})

// ---- 八都岕 ----
test('八都岕的默认对照、说明和换过去一字不改', async () => {
  for (const [id, own, other, name] of [['badu-wulong', '乌龙古道', 'badu-ginkgo', '银杏长廊'], ['badu-ginkgo', '银杏长廊', 'badu-wulong', '乌龙古道']]) {
    const page = await visit('/?trail=' + id)
    await page.mapped()
    assert.equal(page.legend(), `<p class="pair"><span><i></i>当前 ${own}</span><span><i class="dashed"></i>同起点 ${name}</span><button aria-label="换到${name}" data-id="${other}" data-local="false" data-province="" data-city="">换过去</button></p><p class="ground">外围为按高程绘制的地形示意，不是卫星影像</p>`)
    assert.ok(page.track().endsWith(`亮线为${route(id).name}，虚线为${route(other).name}`), page.track())
  }
})

// ---- 版面 ----
// 按屏幕尺寸取出生效的样式。只比较写法相同的选择器，不算优先级。
function sheet(name, width, height) {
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
  collect(source(name).replace(/\/\*[\s\S]*?\*\//g, ''))
  const get = (selector, property) => list.filter(([names]) => names.includes(selector)).flatMap(([, body]) => body.split(';')).map((d) => /^\s*([\w-]+)\s*:\s*(.+?)\s*$/s.exec(d)).filter((d) => d?.[1] === property).at(-1)?.[2]
  const pixels = (value) => {
    let text = value
    while (text.includes('var(')) text = text.replace(/var\((--[\w-]+)\)/g, (_, key) => `(${get(':root', key)})`)
    text = text.replace(/env\([^)]*\)/g, '0px').replace(/([\d.]+)(px|vw|vh)/g, (_, n, unit) => String(n * { px: 1, vw: width / 100, vh: height / 100 }[unit])).replace(/calc/g, '')
    return Function('min', 'max', 'clamp', 'return ' + text)(Math.min, Math.max, (a, b, c) => Math.max(a, Math.min(b, c)))
  }
  return Object.assign((...a) => pixels(get(...a)), { get })
}
// 汉字按一个字号，其余按 0.62 个字号，略宽于实际。
const wide = (text, size) => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x2e80 ? size : size * 0.62), 0)
const sides = (value) => { const v = value.split(/\s+/).map(parseFloat); return [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]] }
const sizes = [[360, 568], [932, 430], [761, 760], [820, 1180], [1024, 751], [1024, 768], [1366, 768], [320, 568], [360, 640], [360, 740], [390, 844], [568, 320], [667, 375], [740, 360], [844, 390], [761, 531], [761, 590], [820, 650], [1000, 531], [1024, 540], [1000, 700], [1280, 540], [1366, 650], [1440, 900]]
test('走法按钮和来源按钮放得进一行，热区够 44 且不相碰', () => {
  for (const [w, h] of sizes) {
    const px = sheet('src/style.css', w, h)
    const own = (key) => px.get('.place .spots', key) ?? px.get('.place button', key)
    const size = parseFloat(own('font-size'))
    const [, right, , left] = sides(own('padding'))
    const first = wide('西湖群山 · 4 条走法', size) + 11 * parseFloat(own('letter-spacing')) + 2 * parseFloat(px.get('.place .spots svg', 'width') ?? 13) + 2 * parseFloat(own('gap')) + left + right + 2
    const small = px('.place button', 'font-size')
    const second = wide('选段 · 来源', small) + 7 * px('.place button', 'letter-spacing') + 13 + 2 + 11 + 2
    const between = px('.place button', 'margin-left')
    const outer = w <= 760 && h > w ? w - 2 * px(':root', '--margin') - (h <= 710 ? 50 : 0) : px('article', 'max-width')
    assert.ok(first + between + second <= outer, `${w}×${h} 要 ${first + between + second}，只有 ${outer}`)
    // 来源的热区向左多出 7，走法按钮的热区不超出自己的外框。
    assert.equal(px.get('.place .spots::after', 'width'), '100%')
    assert.ok(between >= 8 && first >= 44, `${w}×${h}`)
    // 行高与原来的来源按钮一样，标题不会被推下去。
    assert.equal(own('line-height'), px.get('.place button', 'line-height'))
  }
  assert.match(source('src/style.css'), /\.place button::after \{\s*content:'';[^}]*height:44px/)
})
test('对照图例固定两行，出现后地名热区仍在视角按钮之下，两个按钮的热区不相碰', () => {
  for (const [w, h] of sizes) {
    const px = sheet('src/style.css', w, h)
    const at = `${w}×${h} `
    const low = h <= 530 && w > h
    const size = px('.pair', 'font-size')
    const [row, column = row] = px.get('.pair.chosen', 'gap').split(' ').map(parseFloat)
    assert.equal(px.get('.pair.chosen span:first-child', 'flex-basis'), '100%', at + '第一行只放当前线')
    const names = wide('对照 五云山经十里琅珰', size) + 28
    const line = names + column + 3 * size + column + parseFloat(px.get('.pair.chosen button+button', 'margin-left')) + 2 * size
    const box = w <= 760 && h > w ? w - 2 * px(':root', '--margin') : Math.min(px('article', 'max-width'), px.get('.pair', 'max-width') === 'none' ? Infinity : Math.min(36 * size, 0.4 * w))
    assert.ok(line <= box, `${at}第二行要 ${line}，只有 ${box}`)
    // 展开的剖面在矮横屏从这里开始，按钮要在它左边。
    if (low) assert.ok(px('article', 'left') + line + 10 <= w - px('#profile.fold', 'right') - px('#profile:not(.fold)', 'width'), at + '按钮伸进剖面')
    const apart = column + parseFloat(px.get('.pair.chosen button+button', 'margin-left'))
    assert.ok(apart >= 8 + (44 - 2 * size) / 2, `${at}按钮相距 ${apart}`)

    const hidden = (s) => px.get(`article:has(.chosen) ${s}`, 'display') === 'none'
    const lens = px('.lens', 'top') + (px('.lens button', 'font-size') * 1.55 + 2 * sides(px.get('.lens button', 'padding'))[0] + 2) / 2 + 22
      // 竖屏手机的视角按钮占两行。
      + (w <= 760 && h > w ? 47 : 0)
    for (const id of ids) {
      const t = route(id)
      const long = t.name.length > 7
      const title = px(long ? 'h1.long' : 'h1', 'font-size')
      const [over, , under] = sides(px.get('h1', 'margin'))
      const after = (s) => (px.get(s, 'margin-bottom') ? px(s, 'margin-bottom') : sides(px.get(s, 'margin'))[2])
      const lines = (text, font, room) => Math.ceil(wide(text, font) / room)
      const room = w <= 760 && h > w ? w - 2 * px(':root', '--margin') : px('article', 'max-width')
      let tall = Math.max(px('.place button', 'line-height') + 2, px('.place', 'font-size') * 1.55) + over + lines(t.name, title, room) * title * 1.18 + under
      if (!hidden('.range')) tall += lines(`${rows[id].ends} · 返程未知`, px('.range', 'font-size'), Math.min(room, px.get('.range', 'max-width') === 'none' ? room : 0.31 * w)) * px('.range', 'font-size') * 1.5 + after('.range')
      if (!hidden('.gap')) tall += px('.gap', 'font-size') * 1.5 + after('.gap')
      if (!hidden('.intro') && px.get('.intro:not(.restricted)', 'display') !== 'none') tall += lines(t.description, px('.intro', 'font-size'), Math.min(room, px.get('.intro', 'max-width') === 'none' ? room : 0.31 * w)) * px('.intro', 'font-size') * 1.78
      tall += 2 * size * 1.5 + row + after('.pair')
      // 平面图多一行外围说明。矮横屏时它在文字旁边，不占高度。
      if (px.get('.ground', 'position') !== 'absolute') tall += lines('外围为按高程绘制的地形示意，不是卫星影像', 12, room) * 18 + 8
      // 四条都有照片，生效的是带缺口那一行时的间距。缺口收起后元素还在，间距不变。
      const figures = ['article:has(.gap) .stats', 'article:has(.range) .stats', '.stats'].find((s) => px.get(s, 'margin'))
      const [above, , below] = sides(figures ? px.get(figures, 'margin') : `${px.get('.stats', 'margin-top')} 0 ${px.get('.stats', 'margin-bottom')}`)
      // 小标题行高 1，由 16 高的图标撑开。最矮的横屏上与数字同一行。
      const label = px.get('.stats div', 'display') === 'flex' ? 0 : 16 + px('.stats small', 'margin-bottom')
      tall += above + label + px('.stats strong', 'font-size') * 1.2 + below + px('.primary', 'height')
      const top = h - (px.get('article', 'bottom') === 'var(--bottom)' ? px(':root', '--bottom') : 0) - tall - 10.5
      assert.ok(top >= lens, `${at}${t.name} 地名热区从 ${top.toFixed(1)}，视角按钮到 ${lens.toFixed(1)}`)
    }
  }
})
test('宽过 760 的矮横屏：顶栏文字按钮占到的最后一行像素之下，才是下一条路线的 44 像素热区', () => {
  for (const [w, h] of [[761, 345], [800, 360], [844, 390], [932, 430], [1000, 530]]) {
    const px = sheet('src/style.css', w, h)
    // 按钮比顶栏略高，居中后伸出不足一像素，WebKit 把那一整行都算给它。
    const tall = px('nav button', 'font-size') * 1.55 + 2 * sides(px.get('nav button', 'padding'))[0]
    const nav = Math.ceil((px('header', 'height') + tall) / 2)
    const next = px('.switch', 'top') + px('.switch', 'height') / 2 - 22
    assert.ok(next >= nav, `${w}×${h} 顶栏按钮到 ${nav}，热区从 ${next}`)
  }
})
test('弹窗：按钮够 44，数字分列对齐，不靠悬停，窄屏放得下', () => {
  const css = source('src/choices.css')
  assert.match(css, /\.walks button[^{]*\{[^}]*min-height:44px/)
  assert.match(css, /\.walks button[^{]*\{[^}]*min-width:(4[4-9]|[5-9]\d)px/)
  assert.match(css, /\.walks \{[^}]*overflow:hidden auto/)
  assert.doesNotMatch(css, /:hover/)
  assert.doesNotMatch(css, /(^|[^-])width:\s*(3[2-9]\d|[4-9]\d\d)px/)
})
test('构建出的弹窗单独成一个文件，只有点击才载入：首页、分享页和所有脚本都不静态引用', async () => {
  const { build } = await import('vite')
  const { fileURLToPath } = await import('node:url')
  const { output } = await build({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'silent', build: { write: false } })
  const own = output.filter((f) => /^assets\/choices-/.test(f.fileName))
  assert.deepEqual(own.map((f) => /\.\w+$/.exec(f.fileName)[0]), ['.js'], '样式随脚本一起到，重试时不会缺样式')
  const [{ fileName, code }] = own
  assert.match(code, /\.walks/)
  const name = fileName.slice('assets/'.length)
  let pages = 0
  let calls = 0
  for (const f of output) {
    if (f === own[0]) continue
    const text = f.code ?? (typeof f.source === 'string' ? f.source : '')
    if (f.fileName.endsWith('.html')) {
      pages++
      assert.ok(!text.includes(name) && !text.includes('.walks'), f.fileName)
    } else if (f.type === 'chunk') {
      assert.ok(!f.imports.includes(fileName), f.fileName)
      calls += f.dynamicImports.filter((x) => x === fileName).length
    }
  }
  assert.equal(pages, 124)
  assert.equal(calls, 1)
})

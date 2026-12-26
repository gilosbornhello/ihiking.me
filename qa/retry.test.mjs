// 照片清单整体读不到时，链接点名的一站不能丢；用户点「重试」后仍打开原来的画面。
// 只替换浏览器的空壳，运行的是真正的 main.ts、地图和实景窗口代码。离线运行。
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { runInNewContext, runInThisContext } from 'node:vm'
import { test } from 'node:test'
import { detail, brief, pack } from '../src/routes.ts'
import { earlyScript } from '../scripts/early.ts'
import { download } from '../src/download.ts'

registerHooks({
  load: (url, context, next) =>
    url.split('?')[0].endsWith('.css') ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, context),
})
const file = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const read = (name) => JSON.parse(file(name))
const trails = read('catalog.json')
const route = (id) => trails.find((t) => t.id === id)
const views = (id) => read(`views/${id}.json`)
const idOf = (shot) => 'p' + shot.src.slice('/views/'.length, -'.webp'.length)
const pictureOf = (id) => statSync(new URL(`../public/sentinel/${id}.webp`, import.meta.url)).size
const grid = (name) => new Int16Array(new Uint8Array(file(name)).buffer)
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

// 页面自己的定时器不拖住测试进程。
const pause = globalThis.setTimeout
define('setTimeout', (...a) => {
  const timer = pause(...a)
  timer.unref()
  return timer
})
const until = async (ready, what) => {
  for (let i = 0; i < 1000; i++) {
    if (ready()) return
    await new Promise((go) => pause(go, 5))
  }
  assert.fail('没有等到：' + what)
}
const rest = () => new Promise((go) => pause(go, 60))

const absent = ['#card', 'dialog[open]', '.share-panel', '.host-player']
const pen = new Proxy({}, { get: (_, key) => (key === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}), set: () => true })
let made = []
function shell(tag) {
  const nodes = {}
  const node = {
    tag, style: { setProperty() {} }, dataset: {}, children: [], hidden: false, textContent: '', innerHTML: '', outerHTML: '',
    clientWidth: 0, clientHeight: 0,
    classList: { toggle: () => false, add() {}, remove() {}, contains: () => false },
    querySelector: (s) => (absent.includes(s) ? null : (nodes[s] ??= shell(s))),
    querySelectorAll: () => [],
    getContext: (kind) => (kind === '2d' ? pen : null),
    setAttribute() {}, addEventListener() {}, appendChild() {}, remove() {},
    append: (...list) => node.children.push(...list),
    replaceChildren: (...list) => (node.children = list),
    showModal: () => (node.open = true),
    close: () => (node.open = false),
  }
  made.push(node)
  return node
}

// 窗口只有一个，各模块拿到的是同一个。和浏览器一样，关闭的通知不当场发，攒着由测试说何时送到。
const dialog = shell('dialog')
let closers = [], late = []
Object.assign(dialog, {
  open: false,
  addEventListener: (type, run) => type === 'close' && closers.push(run),
  close: () => { if (dialog.open) { dialog.open = false; late.push(...closers) } },
})
const deliver = () => { for (const run of late.splice(0)) run() }

const code = earlyScript(trails, pictureOf)
// 打开一个地址。net 决定哪些文件读得到，可以中途改。
let visits = 0
async function visit(path, net = {}, card = false, ahead = false) {
  made = []
  const root = shell('document')
  // 分享页的静态卡片，地图载完才消失。
  const find = root.querySelector
  const paper = Object.assign(shell('#card'), { remove: () => (card = false) })
  root.querySelector = (s) => (s === 'dialog' ? dialog : s === '#card' && card ? paper : find(s))
  dialog.open = false
  closers = []
  late = []
  const heard = {}
  const listen = (type, run) => (heard[type] ??= []).push(run)
  const entries = [{ url: new URL(path, 'https://ihiking.me/'), state: null }]
  let at = 0
  const write = (state, url) => ({ state: structuredClone(state), url: new URL(url || entries[at].url, entries[at].url) })
  const page = { net, asked: [], copied: '', entries, get url() { return entries[at].url }, get spot() { return entries[at].url.searchParams.get('spot') } }
  define('window', globalThis)
  define('addEventListener', listen)
  define('document', Object.assign(root, {
    createElement: shell, createElementNS: (_, tag) => shell(tag), addEventListener: listen, title: '', hidden: false, head: shell('head'),
  }))
  define('location', { get href() { return page.url.href }, get origin() { return page.url.origin }, get pathname() { return page.url.pathname }, get search() { return page.url.search } })
  define('history', {
    get state() { return entries[at].state },
    replaceState: (state, _, url) => void (entries[at] = write(state, url)),
    pushState: (state, _, url) => void (entries.splice(at + 1, Infinity, write(state, url)), at++),
    back: () => page.back(),
  })
  define('localStorage', { getItem: () => null, setItem: (key) => assert.fail('写入了本地存储 ' + key), removeItem() {} })
  define('navigator', { onLine: true, userAgent: '', clipboard: { writeText: async (text) => void (page.copied = text) } })
  define('matchMedia', () => ({ matches: false }))
  define('requestAnimationFrame', () => 1)
  // 空闲由测试说了算，上一个页面的预取不会落到下一个页面上。
  define('requestIdleCallback', (run) => void (page.idle = run))
  define('ResizeObserver', class { observe() {} disconnect() {} })
  define('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  define('Image', class { set src(url) { page.asked.push(url) } decode() { return Promise.reject(Error('没有图片')) } })
  define('__ROUTE_IDS__', trails.map((t) => t.id))
  define('__VERSION__', 'test')
  define('fetch', async (url) => {
    page.asked.push(url)
    const answer = Object.entries(page.net).find(([part]) => url.includes(part))?.[1]
    if (answer === 'down') throw new TypeError('Failed to fetch')
    if (answer) return answer()
    const [, id, kind] = /^\/routes\/(.+)\.(json|bin)$/.exec(url) ?? []
    if (id === 'index') return Response.json(trails.map(brief))
    if (kind === 'json') return Response.json(detail(route(id), trails, pictureOf(id), false))
    if (kind === 'bin') return new Response(pack(grid(`terrain/${id}.bin`), grid(`horizon/${id}.bin`)))
    return existsSync(new URL('../public' + url, import.meta.url)) ? new Response(file(url.slice(1))) : new Response('', { status: 404 })
  })
  page.back = () => {
    at--
    for (const run of heard.popstate) void run()
  }
  page.forward = () => {
    at++
    for (const run of heard.popstate) void run()
  }
  page.press = (button) => { for (const run of heard.click) run({ target: { closest: () => button } }) }
  page.act = (name) => page.press({ dataset: { act: name } })
  page.pick = (id) => {
    const button = { dataset: { id, local: 'true' }, closest: () => null, click: () => page.press(button) }
    page.press(button)
  }
  const notice = root.querySelector('.notice')
  notice.hidden = true
  page.notice = () => (notice.hidden ? '' : notice.children.map((p) => p.textContent).join('\n'))
  page.buttons = () => notice.children.flatMap((p) => p.children)
  page.again = () => page.buttons().find((b) => b.textContent === '重试')
  page.window = () => made.find((n) => n.className === 'real' && n.open)
  page.shot = () => page.window()?.querySelector('.vista img').src
  page.lists = () => page.asked.filter((url) => /^\/views\/.*\.json$/.test(url)).length
  page.move = (f) => {
    const seek = root.querySelector('#seek')
    seek.valueAsNumber = f * 1000
    seek.oninput()
  }
  page.close = () => page.window().querySelector('.leave').onclick()
  page.status = () => root.querySelector('#status').innerHTML
  page.reload = () => root.querySelector('[data-act="retry"]').onclick()
  page.mapped = () => until(() => root.querySelector('#status').hidden, '地图载完')
  page.failed = () => until(() => page.notice().includes('实景读取失败') && page.again(), '读取失败的提示')
  page.shown = () => until(() => page.shot(), '实景窗口')
  define('early', undefined)
  if (ahead) runInThisContext(code)
  await import('../src/main.ts?visit=' + ++visits)
  return page
}
const near = (page, t, metres, what) => {
  const at = Number(page.url.searchParams.get('at')) || 0
  assert.ok(Math.abs(at * t.length - metres) <= 10, `${what} 停在 ${at * t.length}，应为 ${metres}`)
}
const down = () => ({ '/views/': 'down' })
const [fuji, jiuxi] = [route('fuji'), route('jiuxi')]
const third = views('fuji')[2]
const second = views('jiuxi')[1]

for (const [path, t, shot, start] of [
  ['/r/fuji/?view=real&spot=3', fuji, third],
  ['/?trail=fuji&view=real&spot=p55187634', fuji, third],
  ['/r/jiuxi/?view=real&spot=2', jiuxi, second],
  ['/r/fuji/?view=real&spot=p55187634&at=0.250000', fuji, third, 0.25],
])
  test('清单断网后重试，仍打开链接点名的一站：' + path, async () => {
    const page = await visit(path, down())
    await page.failed()
    const link = page.url.href
    assert.equal(link, new URL(path, 'https://ihiking.me/').href, '失败后地址不变')
    await page.mapped()
    await rest()
    assert.equal(page.url.href, link, '地图载完后地址不变')
    assert.ok(page.again(), '地图载完后仍可重试')
    assert.equal(page.lists(), 1, '没有自动重试')
    page.press(page.again())
    await page.failed()
    assert.equal(page.lists(), 2)
    assert.equal(page.url.href, link, '再次失败后地址不变')
    page.net = {}
    page.press(page.again())
    await page.shown()
    assert.equal(page.shot(), shot.src)
    assert.equal(page.spot, idOf(shot))
    assert.equal(page.notice(), '')
    assert.match(page.window().innerHTML, /class="facts"/, '链接接收者仍看到本段事实')
    assert.match(document.title, new RegExp(`${t.name} · 沿途实景 本段约 ${(shot.metres / 1000).toFixed(2)} km`))
    const share = page.window().querySelector('.share-spot')
    share.onclick()
    await until(() => page.copied, '复制')
    const sent = new URL(page.copied.split('\n').at(-1))
    assert.equal(sent.searchParams.get('spot'), idOf(shot))
    assert.ok(Math.abs(sent.searchParams.get('at') * t.length - shot.metres) <= 10)
    page.close()
    assert.equal(page.spot, null)
    near(page, t, start == null ? shot.metres : start * t.length, '关闭后')
    assert.equal(page.entries.length, 1, '没有多出历史')
  })

test('服务器临时出错与断网一样，不丢点名的站', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3', { '/views/': () => Response.json([], { status: 503 }) })
  await page.failed()
  assert.equal(page.spot, '3')
  page.net = {}
  page.press(page.again())
  await page.shown()
  assert.equal(page.shot(), third.src)
})
test('地图还没载完就重试成功，标题和里程不被地图改掉', async () => {
  let open
  const gate = new Promise((go) => (open = go))
  const page = await visit('/r/fuji/?view=real&spot=3', { ...down(), '/tracks/': async () => (await gate, new Response(file('tracks/fuji.json'))) })
  await page.failed()
  page.net = { '/tracks/': page.net['/tracks/'] }
  page.press(page.again())
  await page.shown()
  open()
  await page.mapped()
  assert.match(document.title, /沿途实景 本段约/)
  page.close()
  near(page, fuji, third.metres, '关闭后')
})
test('清单和地形一起断网：重新载入地形不丢实景的重试，也不丢链接里的里程', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3&at=0.250000', { ...down(), '/tracks/': 'down' }, true)
  await page.failed()
  await until(() => page.status().includes('地形读取失败'), '地形读取失败的提示')
  page.net = down()
  page.reload()
  await page.mapped()
  assert.ok(page.again())
  assert.equal(page.spot, '3')
  page.net = {}
  page.press(page.again())
  await page.shown()
  assert.equal(page.shot(), third.src)
  page.close()
  near(page, fuji, 0.25 * fuji.length, '关闭后')
})
test('失败后拖动剖面：点名的站还在，重试打开它，关闭回到拖到的里程', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3', down())
  await page.failed()
  await page.mapped()
  page.move(0.8)
  await rest()
  assert.equal(page.spot, '3')
  page.net = {}
  page.press(page.again())
  await page.shown()
  assert.equal(page.shot(), third.src)
  page.close()
  near(page, fuji, 0.8 * fuji.length, '关闭后')
})
test('重试读到清单，但里面没有这一站：说明不可用，不换站', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3', down())
  await page.failed()
  page.net = { '/views/': () => Response.json(views('fuji').filter((s) => s.src !== third.src)) }
  page.press(page.again())
  await until(() => page.notice().includes('第 3 站现在不可用'), '缺站提示')
  assert.equal(page.window(), undefined)
  assert.equal(page.spot, '3')
  assert.equal(page.again(), undefined)
})
test('失败后换了路线：不再打开旧站；退回原链接时仍是点名的站', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3', down())
  await page.failed()
  await page.mapped()
  page.pick('jiuxi')
  await until(() => page.url.searchParams.get('trail') === 'jiuxi', '换到九溪')
  assert.equal(page.notice(), '')
  assert.equal(page.spot, null)
  page.net = {}
  page.act('real')
  await page.shown()
  assert.equal(page.shot(), views('jiuxi')[0].src)
  page.close()
  page.back()
  await until(() => page.url.searchParams.get('trail') === 'jiuxi' || page.shot(), '退回')
  if (!page.shot()) page.back()
  await page.shown()
  assert.equal(page.shot(), third.src)
})
test('失败后自己点「实景」是另选画面：再失败也不留旧站', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3', down())
  await page.failed()
  await page.mapped()
  page.act('real')
  await until(() => page.lists() === 2, '再读一次')
  await page.failed()
  assert.equal(page.spot, null)
  page.net = {}
  page.press(page.again())
  await page.shown()
  assert.equal(page.shot(), views('fuji')[0].src)
})
// 「关闭」是明确放弃：不必等联网，地址换成地图现在的位置，之后不再打开点名的站。
const quit = (page) => {
  const button = page.buttons().find((b) => b.textContent === '关闭')
  assert.ok(button, '提示里有「关闭」')
  page.press(button)
}
const plain = (page, t, metres) => {
  assert.equal(page.notice(), '')
  assert.equal(page.spot, null)
  assert.equal(page.url.searchParams.get('view'), null)
  assert.equal(page.url.searchParams.get('trail'), t.id)
  near(page, t, metres, '放弃后')
}
for (const [path, t, start] of [
  ['/r/fuji/?view=real&spot=3', fuji, 0],
  ['/?trail=fuji&view=real&spot=p55187634&at=0.250000', fuji, 0.25],
  ['/r/jiuxi/?view=real&spot=2', jiuxi, 0],
])
  test('断网时关闭提示，回到普通地图，不再打开点名的站：' + path, async () => {
    const page = await visit(path, down())
    await page.failed()
    await page.mapped()
    quit(page)
    plain(page, t, start * t.length)
    assert.equal(page.url.pathname, new URL(path, 'https://ihiking.me/').pathname, '地址写法不变')
    assert.equal(page.entries.length, 1, '没有多出历史')
    page.net = {}
    await rest()
    assert.equal(page.window(), undefined)
    assert.equal(page.lists(), 1, '放弃后不再读清单')
    page.move(0.8)
    await rest()
    plain(page, t, 0.8 * t.length)
    page.act('real')
    await page.shown()
    const gap = (s) => Math.abs(s.metres - 0.8 * t.length)
    assert.equal(page.shot(), views(t.id).reduce((a, b) => (gap(b) < gap(a) ? b : a)).src, '之后点「实景」是就近打开')
  })
test('地图还没载完就关闭：地址立刻恢复，载完后跟上地图现在的位置', async () => {
  let open
  const gate = new Promise((go) => (open = go))
  const page = await visit('/r/fuji/?view=real&spot=3&at=0.250000', { ...down(), '/tracks/': async () => (await gate, new Response(file('tracks/fuji.json'))) }, true)
  await page.failed()
  quit(page)
  plain(page, fuji, 0.25 * fuji.length)
  page.move(0.6)
  open()
  await page.mapped()
  await rest()
  plain(page, fuji, 0.6 * fuji.length)
  assert.equal(page.window(), undefined)
})
test('清单和地形一起断网也能关闭，重新载入地形后仍是普通地图', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3&at=0.250000', { ...down(), '/tracks/': 'down' }, true)
  await page.failed()
  await until(() => page.status().includes('地形读取失败'), '地形读取失败的提示')
  quit(page)
  plain(page, fuji, 0.25 * fuji.length)
  page.net = {}
  page.reload()
  await page.mapped()
  await rest()
  plain(page, fuji, 0.25 * fuji.length)
  assert.equal(page.lists(), 1)
})
test('关闭后换路线再退回，是普通地图，不是点名的站', async () => {
  const page = await visit('/r/fuji/?view=real&spot=3&at=0.250000', down())
  await page.failed()
  await page.mapped()
  quit(page)
  page.net = {}
  page.pick('jiuxi')
  await until(() => page.url.searchParams.get('trail') === 'jiuxi', '换到九溪')
  assert.equal(page.spot, null)
  page.back()
  await page.mapped()
  await rest()
  plain(page, fuji, 0.25 * fuji.length)
  assert.equal(page.window(), undefined)
})
test('从地图点开时失败后关闭：地址和历史都不动', async () => {
  const page = await visit('/?trail=fuji&at=0.600000', down())
  await page.mapped()
  page.act('real')
  await page.failed()
  const { href } = page.url
  const { state } = page.entries[0]
  quit(page)
  plain(page, fuji, 0.6 * fuji.length)
  assert.equal(page.url.href, href)
  assert.deepEqual(page.entries.map((e) => e.state), [state])
})
test('从地图点开时失败：仍按当前里程就近打开，只多一层历史，关闭回原处', async () => {
  const page = await visit('/?trail=fuji&at=0.600000', down())
  await page.mapped()
  page.act('real')
  await page.failed()
  assert.equal(page.url.searchParams.get('view'), null)
  near(page, fuji, 0.6 * fuji.length, '失败后')
  page.net = {}
  page.press(page.again())
  await page.shown()
  const gap = (s) => Math.abs(s.metres - 0.6 * fuji.length)
  assert.equal(page.shot(), views('fuji').reduce((a, b) => (gap(b) < gap(a) ? b : a)).src)
  assert.doesNotMatch(page.window().innerHTML, /class="facts"/)
  assert.equal(page.entries.length, 2)
  page.close()
  near(page, fuji, 0.6 * fuji.length, '关闭后')
})

// ---- 地址没写路线，或写错了 ----
test('没写路线和写错路线都打开九溪；旧的路线链接、清单链接照旧', async () => {
  for (const [path, name, told] of [
    ['/', '九溪十八涧', ''],
    ['/?find=2', '九溪十八涧', /不认识，没有打开/],
    ['/?trail=not-a-route', '九溪十八涧', /没有找到路线.*现在显示的是默认路线/],
    ['/r/not-a-route/', '九溪十八涧', /没有找到路线/],
    ['/?at=0.5', '九溪十八涧', /缺少路线名.*现在显示的是默认路线/],
    ['/?collection=nowhere', '九溪十八涧', /没有路线合集/],
    ['/?trail=yubeng', '雨崩冰湖线', ''],
    ['/r/yubeng/', '雨崩冰湖线', ''],
    ['/?collection=china', '雨崩冰湖线', ''],
    ['/?province=云南', '雨崩冰湖线', ''],
    ['/?collection=jzh', '五峰山', ''],
  ]) {
    const page = await visit(path)
    await page.mapped()
    await rest()
    assert.ok(document.title.startsWith(name), path + ' ' + document.title)
    if (told) assert.match(page.notice(), told, path)
    else assert.equal(page.notice(), '', path)
    assert.equal(page.url.href, new URL(path, 'https://ihiking.me/').href, '地址不变')
  }
  // 目录顺序没有动，雨崩仍是第一条。
  assert.equal(trails[0].id, 'yubeng')
})

// ---- 地图画好后，空闲时先取好清单、搜索和说明 ----
const indexed = (page) => page.asked.filter((url) => url === '/routes/index.json').length
test('地图画好后才登记空闲时取窗口和摘要，只取一次；看照片时不登记', async () => {
  let open
  const gate = new Promise((go) => (open = go))
  const page = await visit('/r/jiuxi/', { '/tracks/': async () => (await gate, new Response(file('tracks/jiuxi.json'))) })
  await rest()
  assert.equal(page.idle, undefined, '地图没画好')
  open()
  await page.mapped()
  await until(() => page.idle, '画好后登记')
  assert.equal(indexed(page), 0, '空闲之前不取')
  page.idle()
  await rest()
  assert.equal(indexed(page), 1)
  page.idle = undefined
  page.pick('fuji')
  await until(() => page.url.search.includes('fuji'), '换到富士山')
  await rest()
  assert.equal(page.idle, undefined, '取好以后不再登记')

  const photo = await visit('/r/jiuxi/?view=real&spot=2')
  await photo.shown()
  await rest()
  assert.equal(photo.idle, undefined, '看照片时')
  photo.close()
  await photo.mapped()
  await until(() => photo.idle, '关掉照片、画好地图后')
})
test('预取失败不出声，点开时再试', async () => {
  const page = await visit('/r/jiuxi/', { '/routes/index.json': 'down' })
  await page.mapped()
  await until(() => page.idle, '登记')
  const said = () => [page.notice(), document.querySelector('.toast').textContent, document.querySelector('dialog').open]
  const before = said()
  page.idle()
  await rest()
  assert.equal(indexed(page), 1)
  assert.deepEqual(said(), before)
  page.net = {}
  page.act('next')
  await until(() => indexed(page) === 2 && page.url.searchParams.get('trail') !== 'jiuxi', '用到时再取，照常换路线')
})

// V7.2：小脚本提前取的，必须正好是主脚本随后要用的那几个。少一个就又排队，多一个就是白下载或重复下载。
function early(path) {
  const asked = []
  const window = {}
  runInNewContext(code, {
    window, URLSearchParams, AbortController,
    location: new URL(path, 'https://ihiking.me/'),
    fetch: async (url) => (asked.push(url), new Response()),
    document: { createElement: () => ({}), head: { append: ({ rel, as, href }) => (assert.deepEqual([rel, as], ['preload', 'image']), asked.push(href)) } },
  })
  return asked
}
for (const path of ['/', '/?find=1', '/r/jiuxi/', '/r/yubeng/', '/r/badu-wulong/', '/r/jiuxi/index.html?at=0.3', '/?trail=jiuxi', '/?trail=yubeng&view=walk', '/?trail=badu-ginkgo', '/?trail=fuji&trail=jiuxi', '/r/fuji/?trail=jiuxi'])
  test('提前取的正好是主脚本要用的，不多不少：' + path, async () => {
    // 上一项测试留下的下载不算进来。
    await rest()
    const page = await visit(path)
    await page.mapped()
    const asked = page.asked.filter((url) => !/^\/find/.test(url))
    assert.equal(new Set(asked).size, asked.length, '主脚本自己取了两遍')
    assert.deepEqual(early(path).sort(), asked.sort())
    // 小脚本先跑时，主脚本接过去用，每个文件仍只有一次请求。
    await rest()
    const joined = await visit(path, {}, false, true)
    await joined.mapped()
    const files = joined.asked.filter((url) => !/^\/(find|sentinel)/.test(url))
    assert.deepEqual(files.sort(), asked.filter((url) => !/^\/sentinel/.test(url)).sort())
  })
test('提前取的断了，重试后不会拿到旧的失败', async () => {
  await rest()
  const page = await visit('/r/jiuxi/', { '/routes/': 'down', '/tracks/': 'down' }, false, true)
  await until(() => page.status().includes('重新加载') || page.status().includes('重试'), '失败的提示')
  page.net = {}
  await rest()
  const refresh = document.querySelector('[data-act="refresh"]')
  await (refresh.onclick ?? document.querySelector('[data-act="retry"]').onclick)()
  await page.mapped()
})
test('提前取的断了，主脚本不自动多取一次，和以前一样', async () => {
  await rest()
  const page = await visit('/?trail=jiuxi', { '/horizon/': 'down' }, false, true)
  await page.mapped()
  assert.equal(page.asked.filter((url) => url.startsWith('/horizon/')).length, 1)
})
test('小脚本比主脚本晚到，就什么都不取', async () => {
  await rest()
  const page = await visit('/r/jiuxi/')
  runInThisContext(code)
  await page.mapped()
  assert.equal(new Set(page.asked).size, page.asked.length, page.asked.join())
})
test('接过去的下载仍听主脚本的取消，也只能接一次', async () => {
  const control = new AbortController()
  define('early', { '/a': { answer: Promise.resolve('甲'), control } })
  define('fetch', async (url, { signal }) => [url, signal])
  const mine = new AbortController()
  assert.equal(await download('/a', mine.signal), '甲')
  mine.abort()
  assert.ok(control.signal.aborted)
  assert.deepEqual(await download('/a', mine.signal), ['/a', mine.signal])
})
test('123 条路线都认得出；看照片的链接只提前取资料，不取地图', () => {
  for (const { id } of trails) {
    assert.ok(early(`/r/${id}/`).includes(`/routes/${id}.bin`), id)
    assert.equal(early(`/r/${id}/`).includes(`/sentinel/${id}.webp`), pictureOf(id) <= 150000, id)
    assert.ok(early(`/?trail=${id}`).includes(`/terrain/${id}.bin`), id)
    for (const view of ['real', '360']) assert.deepEqual(early(`/r/${id}/?view=${view}&spot=1`), [`/routes/${id}.json`], id)
  }
})
test('认不出的路线、写错的参数和只要清单的地址，什么都不提前取', () => {
  for (const path of ['/?trail=nope', '/?trail=', '/?trail=toString', '/?trail=jiuxi%20', '/r/nope/', '/r/%E0%A4%A/', '/r/', '/?province=浙江', '/?city=杭州', '/?collection=jzh', '/?view=walk', '/?view=globe', '/?at=0.5', '/?spot=3', '/other/'])
    assert.deepEqual(early(path), [], path)
})

// 后退关窗的通知在浏览器里要晚一点才到。这时已经前进、窗口又开了，不能把它当成刚被人关掉。
test('发现下一站：后退后立刻前进，窗口每次都重新打开', async () => {
  await rest()
  const page = await visit('/r/jiuxi/')
  await page.mapped()
  page.act('find')
  assert.ok(dialog.open)
  const link = page.url.href
  assert.match(link, /find=1/)
  for (const slow of [true, false, true]) {
    page.back()
    assert.ok(!dialog.open, '后退关上窗口')
    assert.equal(page.url.pathname, '/r/jiuxi/')
    if (!slow) deliver()
    page.forward()
    deliver()
    await rest()
    deliver()
    assert.ok(dialog.open, '前进后窗口开着')
    assert.equal(page.url.href, link)
  }
  // 真的用手关掉，仍回到打开它的那一页。
  dialog.close()
  deliver()
  await rest()
  assert.ok(!dialog.open)
  assert.equal(page.url.pathname, '/r/jiuxi/')
  assert.equal(page.url.search, '')
})

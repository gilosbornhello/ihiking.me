// V3 浏览器验收：静态分享页、地址同步、带数字的分享、一键回话。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v3.mjs [page gap place old share reply layout replies contrast]
// 单独点名 contrast-src 时，把 src/style.css 的回话样式临时加进页面再验，不必先构建。
// 不给 SITE 时直接读取 dist，并带上线上的 CSP。外部请求、系统分享和剪贴板一律用替身。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expected, trails } from './expected.mjs'
import { bad, invalid, linkCases, stations } from './links.mjs'

const site = process.env.SITE || 'http://ihiking.test/'
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.OUT || fileURLToPath(new URL('../build/qa-v3', import.meta.url))
mkdirSync(out, { recursive: true })
const registry = JSON.parse(readFileSync(new URL('../data/stations.json', import.meta.url)))
const trail = (id) => trails.find((t) => t.id === id)
const four = ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo']
const failures = []
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const policy = "script-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'"
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'],
})
const report = (name, rows) => {
  writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
  for (const r of rows.filter((r) => !r.ok)) failures.push(`${name} ${r.name} ${r.detail ?? ''}`)
  console.log(name, rows.filter((r) => r.ok).length + '/' + rows.length)
}
const at = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
const sizes = [
  ['桌面1280×800', {}],
  ['平板768×1024', at(768, 1024)],
  ['模拟390×844', at(390, 844)],
  ['模拟375×667', at(375, 667)],
  ['模拟360×740', at(360, 740)],
  ['模拟360×640', at(360, 640)],
  ['模拟320×568', at(320, 568)],
  ['模拟横屏740×360', at(740, 360)],
  ['模拟横屏568×320', at(568, 320)],
]
const pick = (pattern) => sizes.filter(([s]) => pattern.test(s))
// means：shared 系统分享成功，cancelled 用户取消，ok 只有剪贴板，denied 剪贴板被拒，none 都没有。
async function open(options = {}, means = 'ok', more = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options, ...more.context })
  const outside = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (!url.href.startsWith(site)) {
      outside.push(url.href)
      return route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' })
    }
    if (process.env.SITE) return route.continue()
    let file = join(dist, decodeURIComponent(url.pathname))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return route.fulfill({ status: 404, body: '' })
    return route.fulfill({ contentType: types[extname(file)] ?? 'application/octet-stream', headers: { 'content-security-policy': policy }, body: readFileSync(file) })
  })
  await context.addInitScript(
    ([means, webgl]) => {
      Object.assign(window, { copied: [], shared: [], pushes: 0, replaces: 0, execs: 0 })
      const refuse = (name) => async () => { throw new DOMException('x', name) }
      const share = { shared: async (m) => void window.shared.push(m), cancelled: refuse('AbortError') }[means]
      const clipboard = means === 'none' ? undefined : { writeText: means === 'denied' ? refuse('NotAllowedError') : async (s) => void window.copied.push(s) }
      Object.defineProperty(navigator, 'share', { value: share, configurable: true })
      Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
      document.execCommand = () => (window.execs++, false)
      for (const [name, key] of [['pushState', 'pushes'], ['replaceState', 'replaces']]) {
        const run = history[name]
        history[name] = function (...a) { window[key]++; return run.apply(this, a) }
      }
      if (webgl) return
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...a) }
    },
    [means, more.webgl ?? true],
  )
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.outside = outside
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && failures.push('CSP ' + m.text()))
  page.on('response', (r) => r.status() >= 400 && failures.push(r.status() + ' ' + r.url()))
  return page
}
const ready = async (page) => {
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
}
async function visit(page, path) {
  await page.goto('about:blank')
  await page.goto(path.startsWith('http') ? path : site + path, { timeout: 30000 })
  await ready(page)
}
const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
const seek = (page, f) =>
  page.locator('#seek').evaluate((input, v) => {
    input.value = v
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, f * 1000)
const viewer = 'dialog.real[open],dialog.hosted[open]'
const position = async (page) => Number(await page.inputValue('#seek')) / 1000
const query = (page) => new URL(page.url()).searchParams
const job = (rows, prefix) => (name, ok, detail = '') => rows.push({ name: prefix + ' ' + name, ok: !!ok, detail: ok ? '' : String(detail) })
const guard = async (check, run) => run().catch((e) => check('中断', false, e.message.split('\n').slice(0, 3).join(' ')))

// 1. 禁用脚本时首屏能读全，脚本接手后数字不变。
async function page() {
  const rows = []
  for (const [size, options] of sizes) {
    const still = await open(options, 'ok', { context: { javaScriptEnabled: false } })
    for (const id of [...four, 'li-river', 'mont-blanc']) {
      const check = job(rows, `${size} ${trail(id).name} 无脚本`)
      await guard(check, async () => {
        await still.goto(site + `r/${id}/`)
        const words = (await still.locator('#card').innerText()).replace(/\s+/g, ' ')
        const want = expected(trail(id))
        for (const text of [trail(id).name, '起点', '终点', want.length.replace('本段 ', ''), want.gap, '仅供预览，不能用于导航']) check('写明 ' + text, words.includes(text), words)
        const boxes = await Promise.all(['#card', '#card h1', '#card .warning'].map((s) => still.locator(s).boundingBox()))
        const { width, height } = still.viewportSize()
        check('都在首屏', boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height), JSON.stringify(boxes))
        check('不显示载入中', !(await still.locator('#status').isVisible()))
        if (id === 'jiuxi' || id === 'badu-ginkgo') await still.screenshot({ path: join(out, `${size}-无脚本-${id}.jpg`), type: 'jpeg', quality: 86 })
      })
    }
    await still.context().close()
  }
  for (const [size, options] of pick(/1280|360×740|320/)) {
    const live = await open(options)
    const check = job(rows, size + ' 接手')
    await guard(check, async () => {
      let release
      // V4 起分享页只取自己这条的详情，不再取完整目录。
      await live.route('**/routes/jiuxi.json', async (r) => { await new Promise((go) => (release = go)); await r.fallback() })
      await live.goto(site + 'r/jiuxi/')
      await live.locator('header .brand').waitFor()
      check('准备好之前卡片还在', await live.locator('#card').isVisible())
      const [card, status] = await Promise.all(['#card', '#status'].map((s) => live.locator(s).boundingBox()))
      check('载入提示不压卡片', status.y >= card.y + card.height || status.y + status.height <= card.y, JSON.stringify([card, status]))
      await live.screenshot({ path: join(out, size + '-接手前.jpg'), type: 'jpeg', quality: 86 })
      release()
      await ready(live)
      check('标题不变', (await live.title()) === expected(trail('jiuxi')).title, await live.title())
      check('地址不变', live.url() === site + 'r/jiuxi/', live.url())
      check('没有外部请求', !live.outside.length, live.outside.join())
    })
    await live.context().close()
  }
  const bare = await open(at(360, 740), 'ok', { webgl: false })
  const check = job(rows, '没有 WebGL')
  await guard(check, async () => {
    await visit(bare, 'r/xiongying/?at=0.4')
    check('平面图和文字都在', (await bare.locator('#atlas.flat-mode').count()) && (await bare.locator('.stats').isVisible()) && (await position(bare)) === 0.4)
  })
  await bare.context().close()
  report('静态分享页', rows)
}
// 有照片的路线，路线页写的缺口和分享页一致，也不压住别的内容。
async function gap() {
  const rows = []
  const pictured = trails.filter((t) => t.photoCount)
  const queue = pick(/1280|390|360×640|768|320|740/)
  await Promise.all([0, 1, 2].map(async () => {
    for (let next; (next = queue.shift()); ) {
      const [size, options] = next
      const live = await open(options)
      for (const t of pictured) {
        const check = job(rows, `${size} ${t.name}`)
        await guard(check, async () => {
          await visit(live, `r/${t.id}/`)
          const gap = live.locator('.gap')
          check('路线页缺口一致', (await gap.count()) === 1 && (await gap.innerText()).trim() === expected(t).gap, await gap.allInnerTexts())
          const clashes = (hide) => live.evaluate((hide) => {
            document.querySelector('.gap')?.style.setProperty('display', hide ? 'none' : '')
            const boxes = ['.switch', '.lens', '.place', 'h1', '.gap', '.stats', '.actions', '#controls', '#profile', 'header'].map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r?.width)
            return boxes.flatMap(([s, a], i) => boxes.slice(i + 1).filter(([, b]) => a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 1 > b.top).map(([o]) => s + '×' + o))
          }, hide)
          const old = await clashes(true)
          const now = (await clashes(false)).filter((c) => !old.includes(c))
          check('缺口不带来重叠', !now.length, now.join())
        })
      }
      await live.context().close()
    }
  }))
  report('缺口', rows)
}

// 2. 手动换位置后刷新不回旧处，不多出后退，路径不残留上一条路线。
async function place() {
  const rows = []
  await Promise.all(pick(/1280|360×740/).map(async ([size, options]) => {
    const p = await open(options)
    for (const start of ['?trail=xiongying&at=0.842871', 'r/xiongying/?at=0.842871']) {
      const check = job(rows, `${size} ${start}`)
      await guard(check, async () => {
        const { length } = trail('xiongying')
        const near = async (f) => Math.abs((await position(p)) - f) * length <= 10 && Math.abs(Number(query(p).get('at')) - f) * length <= 10
        const path = '/' + start.split('?')[0]
        await visit(p, start)
        const depth = await p.evaluate(() => { history.replaceState({ mark: 7 }, ''); window.replaces = 0; return history.length })
        await seek(p, 0.349)
        await settle(p)
        await p.reload()
        await ready(p)
        check('点到 3.8 km 后刷新还在', await near(0.349), p.url())
        check('保留 history.state', (await p.evaluate(() => history.state?.mark)) === 7)
        check('路径不变', new URL(p.url()).pathname === path, p.url())
        await p.evaluate(() => (window.replaces = 0))
        for (let i = 1; i <= 60; i++) await seek(p, i / 100)
        await p.waitForTimeout(600)
        check('连续拖动停在最后', await near(0.6), p.url())
        check('不频繁写地址', (await p.evaluate(() => window.replaces)) <= 5, await p.evaluate(() => window.replaces))
        check('不多出后退', (await p.evaluate(() => history.length)) === depth && !(await p.evaluate(() => window.pushes)))
        await p.waitForTimeout(450)
        await seek(p, 0)
        await settle(p)
        await p.reload()
        await ready(p)
        check('拖回起点后刷新仍在起点', (await position(p)) === 0 && !Number(query(p).get('at')), p.url())
        // 实景开着时，底下那一处不变。
        await p.waitForTimeout(450)
        await seek(p, 0.7)
        await p.click('[data-act=real]')
        await p.locator('.strip button').nth(2).click()
        const [spot, metres] = registry.xiongying.real[2]
        check('换站后地址是这一站', query(p).get('spot') === spot && query(p).get('trail') === 'xiongying', p.url())
        check('换站后标题是这一站', (await p.title()) === `虞山雄鹰线 · 沿途实景 本段约 ${(metres / 1000).toFixed(2)} km`, await p.title())
        check('看实景时没有挪动地图', (await position(p)) === 0.7)
        await p.reload()
        await p.locator('dialog[open] .leave').click()
        check('刷新后关闭仍回原处', await near(0.7), p.url())
        check('关闭后标题回到路线', (await p.title()) === expected(trail('xiongying')).title, await p.title())
        await p.goBack()
        await settle(p)
        await p.reload()
        await ready(p)
        check('后退再刷新仍是原处', await near(0.7), p.url())
        await p.click('[data-act=flat]')
        await p.waitForTimeout(450)
        await seek(p, 0.25)
        await p.reload()
        await ready(p)
        check('平面图和里程刷新后还在', (await p.locator('#atlas.flat-mode').count()) === 1 && (await near(0.25)), p.url())
        await p.click('[data-act=flat]')
        await p.click('[data-act=eye]')
        await p.click('[data-act=play]')
        await p.waitForTimeout(450)
        await seek(p, 0)
        await p.reload()
        await ready(p)
        await p.waitForTimeout(500)
        check('第一视角停在起点，刷新后不自己走', (await p.locator('#atlas.walking').count()) === 1 && (await position(p)) === 0, p.url())
        await p.click('.exit')
        // 切线：路径和参数都换成新的一条，后退回到原来那条的原处。
        await p.waitForTimeout(450)
        await seek(p, 0.5)
        await p.click('[data-act=next]')
        await p.waitForURL((u) => u.searchParams.get('trail') !== 'xiongying')
        await ready(p)
        const id = query(p).get('trail')
        check('切线后路径不残留', new URL(p.url()).pathname === (path === '/' ? '/' : `/r/${id}/`) && !query(p).has('at'), p.url())
        check('切线后标题是新路线', (await p.title()) === expected(trail(id)).title, await p.title())
        await p.goBack()
        await p.waitForFunction((name) => document.querySelector('#route h1').textContent === name, trail('xiongying').name)
        await ready(p)
        check('后退回到原路线原处', await near(0.5), p.url())
        check('没有误报', !(await p.locator('.notice:visible').count()))
      })
    }
    const check = job(rows, size + ' 坏地址')
    await guard(check, async () => {
      await visit(p, 'r/jiuxi/?trail=xiongying&view=real&spot=3')
      check('路径与参数冲突时说明', /两个不同的路线/.test(await p.locator('.notice').innerText()) && (await p.locator('#route h1').textContent()) === '九溪十八涧' && !(await p.locator(viewer).count()))
      await visit(p, 'r/jiuxi/')
      await p.locator('[data-act=info]:visible').first().click()
      const info = JSON.parse(readFileSync(join(dist, 'version.json')))
      const build = (await p.locator('.build').innerText()).trim()
      check('帮助版本与 version.json 一致', build === `版本 ${info.version} · 构建于 ${info.date}`, build + ' / ' + JSON.stringify(info))
      await p.locator('dialog a[href*="plan-aiguille"]').click()
      await p.locator(viewer).waitFor()
      check('帮助里的示例链接不与路径冲突', (await p.locator('#route h1').textContent()) === trail('plan-aiguille').name)
    })
    await p.context().close()
  }))
  report('地址同步', rows)
}

// 旧根链接按原规则打开：留在根地址，不跳转，不换线，该提示的照旧提示。
async function old() {
  const rows = []
  const links = linkCases().map((l) => {
    const q = new URLSearchParams(l.query)
    const known = stations[q.get('trail')]
    if (q.get('view') !== '360' || !known) return l
    if (known.yun.some((s) => String(s.number) === q.get('spot'))) return bad(l.query, q.get('trail'), /这个画面改为在原网站查看/)
    return known.google ? l : bad(l.query, q.get('trail'), /没有站内实景.*原网站/)
  })
  await pool([[0], [1], [2]], async ([part]) => {
    const p = await open()
    for (const { query: text, route, notice } of [...links, ...invalid].filter((_, i) => i % 3 === part)) {
      const check = job(rows, text || '/')
      await guard(check, async () => {
        await visit(p, text)
        const q = new URLSearchParams(text)
        const id = notice ? route : q.get('trail')
        if (!notice && /^(real|360)$/.test(q.get('view') ?? '')) await p.locator(viewer).waitFor()
        const told = (await p.locator('.notice p').allTextContents()).join(' ')
        check('留在根地址', new URL(p.url()).pathname === '/', p.url())
        check('还是这条路线', !id || (await p.locator('#route h1').textContent()) === trail(id).name)
        check('提示照旧', notice ? notice.test(told) : !told, told)
        const f = Number(q.get('at'))
        if (id && !notice && f && !/real|360/.test(q.get('view') ?? '')) check('停在原里程', Math.abs((await position(p)) - f) * trail(id).length <= 10)
      })
    }
    await p.context().close()
  })
  report('旧链接', rows)
}

const link = /^(https?:\S+)$/
// 复制的内容：前面是文案，最后一行是新链接。
function parcel(text, id, body) {
  const lines = text.split('\n')
  const url = new URL(link.exec(lines.at(-1))?.[1] ?? 'about:blank')
  const problems = []
  if (lines.slice(0, -1).join('\n') !== body) problems.push('正文「' + lines.slice(0, -1).join('/') + '」')
  if (url.pathname !== `/r/${id}/` || url.searchParams.get('trail') !== id) problems.push('链接 ' + url.href)
  const extra = [...url.searchParams.keys()].filter((k) => !['trail', 'view', 'spot', 'at', 'flat', 'collection', 'province', 'city'].includes(k))
  if (extra.length || url.hash || /1380000|me@/.test(text)) problems.push('多余内容 ' + extra + url.hash)
  return { url, problems }
}
const words = (id) => `${expected(trail(id)).title}。${expected(trail(id)).gap}。`
const dirt = '&utm_source=wx&phone=13800000000#me@example.com'
const spots = (id, view) => (view === 'real' ? registry[id].real : [['g2']])
const scenes = [
  ...four.map((id) => [id, '路线', `r/${id}/?at=0.4`]),
  ...four.map((id) => [id, '平面图', `r/${id}/?at=0.4&flat=1`]),
  ...four.map((id) => [id, '第一视角', `r/${id}/?view=walk&at=0.4`]),
  ...['jiuxi', 'xiongying'].flatMap((id) => [
    [id, '照片', `r/${id}/?view=real&spot=${spots(id, 'real')[1][0]}`],
    [id, '全景', `r/${id}/?view=360&spot=g2`],
  ]),
  ['mont-blanc', '本站全景', 'r/mont-blanc/?view=real&spot=360'],
  ['li-river', '路线', 'r/li-river/?at=0.4'],
]
const shareButton = '[data-act=share]:visible,[data-act=share-eye]:visible,dialog[open] .share-spot'
const replyButton = '[data-act=reply]:visible,dialog[open] .reply-spot'
const what = (p) =>
  p.evaluate(() => [
    document.querySelector('#route h1').textContent,
    document.querySelector('.host-player iframe')?.src ?? document.querySelector('.real .credit a')?.href,
    document.querySelector('#seek').value,
    document.querySelector('#atlas').classList.contains('walking'),
    document.querySelector('#atlas').classList.contains('flat-mode'),
  ].join(' '))
const arrive = async (p, path) => {
  await visit(p, path)
  if (/view=(real|360)/.test(path)) await p.locator(viewer).waitFor()
  await settle(p)
}

// 尺寸和环境的组合，同时最多跑三组。
const settings = pick(/1280|360×740/).flatMap(([size, options]) =>
  (size.startsWith('桌面') ? ['ok', 'denied'] : ['shared', 'cancelled', 'ok', 'denied', 'none']).map((means) => [size, options, means]),
)
async function pool(items, run) {
  const queue = [...items]
  await Promise.all([0, 1, 2].map(async () => { for (let next; (next = queue.shift()); ) await run(next) }))
}

// 3. 五种环境下的分享：正文、路径、站号、里程，另验只复制链接。
async function share() {
  const rows = []
  await pool([...settings, ...pick(/1280|360×740/)], async ([size, options, means]) => {
    if (means) {
      const receiver = await open(options)
      const p = await open(options, means)
      for (const [id, kind, path] of scenes) {
        const check = job(rows, `${size} ${means} ${trail(id).name} ${kind}`)
        await guard(check, async () => {
          await arrive(p, path + dirt)
          const before = await what(p)
          const address = p.url()
          const button = p.locator(shareButton).last()
          await button.click()
          await settle(p)
          const panel = p.locator('.share-panel')
          let got
          if (means === 'shared') {
            const [m] = await p.evaluate(() => window.shared)
            check('系统分享带 text 和 url', m && !m.text.includes('http') && m.title === expected(trail(id)).title, JSON.stringify(m))
            got = m.text + '\n' + m.url
          } else if (means === 'cancelled') {
            check('取消后不误报', !(await panel.count()) && !(await p.locator('.toast:visible').count()) && !/已/.test(await button.innerText()) && !(await p.evaluate(() => window.copied.length)))
          } else if (means === 'ok') {
            got = await p.evaluate(() => window.copied.pop())
            if (size.startsWith('模拟')) check('提示右上角', /点右上角 ··· 发给朋友/.test(await p.locator('.toast').innerText()) && (await p.locator('.toast').isVisible()))
          } else {
            await panel.waitFor()
            const field = p.locator('#share-text')
            got = await field.inputValue()
            check('文字已选中', await field.evaluate((e) => document.activeElement === e && e.selectionStart === 0 && e.selectionEnd === e.value.length))
            check('提示右上角', /点右上角 ··· 发给朋友/.test(await panel.innerText()))
            await p.click('#copy-url')
            const only = p.locator('#share-url')
            check('链接也能手动复制', (await only.inputValue()) === got.split('\n').at(-1) && (await only.evaluate((e) => document.activeElement === e && e.selectionEnd === e.value.length)) && /长按/.test(await p.locator('#copy-url').innerText()))
            await p.click('.share-panel [data-act=close]')
          }
          check('自己的画面和地址不变', (await what(p)) === before && p.url() === address, p.url())
          if (!got) return
          const { url, problems } = parcel(got, id, words(id))
          check('正文和链接', !problems.length, problems.join())
          await arrive(receiver, url.href)
          check('对方打开同一处', (await what(receiver)) === before && !(await receiver.locator('.notice:visible').count()), `${before} / ${await what(receiver)}`)
        })
      }
      await p.context().close()
      await receiver.context().close()
      return
    }
    // 每个站点都能从新链接打开，再分享仍是同一站。
    const p = await open(options)
    for (const id of ['jiuxi', 'xiongying'])
      for (const [view, list] of [['real', registry[id].real], ['360', registry[id][360].filter((s) => s.startsWith('g')).map((s) => [s])]])
        for (const [i, [spot, metres]] of list.entries()) {
          const check = job(rows, `${size} ${trail(id).name} ${view} ${i + 1}`)
          await guard(check, async () => {
            await arrive(p, `r/${id}/?view=${view}&spot=${spot}`)
            await p.locator('dialog[open] .share-spot').click()
            await settle(p)
            const { url, problems } = parcel(await p.evaluate(() => window.copied.pop()), id, words(id))
            const q = url.searchParams
            check('站号与里程', !problems.length && q.get('view') === view && q.get('spot') === spot && (metres == null ? q.has('at') : Math.abs(q.get('at') * trail(id).length - metres) <= 10), url.href + problems)
          })
        }
    const check = job(rows, size + ' 只复制链接')
    await guard(check, async () => {
      for (const path of ['r/jiuxi/?at=0.4', 'r/jiuxi/?view=real&spot=p56223472']) {
        await arrive(p, path)
        await p.locator(replyButton).last().click()
        await p.click('#copy-url')
        await p.waitForFunction(() => window.copied.length)
        const text = await p.evaluate(() => window.copied.pop())
        check('只有链接', link.test(text) && new URL(text).pathname === '/r/jiuxi/' && /已复制/.test(await p.locator('#copy-url').innerText()), text)
      }
    })
    await p.context().close()
  })
  report('分享', rows)
}

// 4. 四种回话，在路线页和两种实景窗口里都由本人发出。
async function reply() {
  const rows = []
  await pool(settings, async ([size, options, means]) => {
      const p = await open(options, means)
      const requests = []
      p.on('request', (r) => requests.push(r.url()))
      for (const [id, kind, path] of scenes.filter(([, kind]) => /路线|照片|全景/.test(kind))) {
        const check = job(rows, `${size} ${means} ${trail(id).name} ${kind}`)
        await guard(check, async () => {
          await arrive(p, path + dirt)
          // 路线页空闲时会自己取好清单窗口。等它取完，后面多出来的请求才算是回话发的。
          if (kind.includes('路线')) await p.waitForFunction(() => ['/assets/library-', '/routes/index.json'].every((part) => performance.getEntriesByType('resource').some((e) => e.name.includes(part) && e.responseEnd)))
          const before = await what(p)
          const address = p.url()
          await p.locator(replyButton).last().click()
          const panel = p.locator('.share-panel')
          await panel.waitFor()
          // 弹窗画出来之前，浏览器仍把点击交给下面的全景网页，见 gate2 的同一处说明。
          await settle(p)
          const sent = requests.length
          for (const choice of ['去', '不去', '换一条', '还不确定']) {
            await panel.getByRole('button', { name: choice, exact: true }).click()
            const want = expected(trail(id))
            const body = `我看完${trail(id).name}（${want.length}，${want.climb}）：${choice}`
            check(choice + ' 点选后不自动发出', !(await p.evaluate(() => window.copied.length + window.shared.length)))
            const pressed = await panel.locator('[aria-pressed=true]').allInnerTexts()
            check(choice + ' 只选中一个', pressed.join() === choice, pressed.join())
            const { problems } = parcel(await p.inputValue('#share-text'), id, body)
            check(choice + ' 正文和链接', !problems.length, problems.join())
            if (means === 'shared' || means === 'cancelled') {
              await p.click('.share-panel .system')
              const m = await p.evaluate(() => window.shared.pop())
              check(choice + ' 系统分享', means === 'cancelled' ? !m && !/已/.test(await panel.innerText()) : m?.text === body && m.url.includes(`/r/${id}/`), JSON.stringify(m))
            } else {
              await p.click('#copy-text')
              if (means === 'ok') {
                await p.waitForFunction(() => window.copied.length)
                const text = await p.evaluate(() => window.copied.pop())
                check(choice + ' 复制', !parcel(text, id, body).problems.length && /已复制/.test(await p.locator('#copy-text').innerText()), text)
              } else {
                await p.waitForFunction(() => window.execs)
                await p.evaluate(() => (window.execs = 0))
                check(choice + ' 可手动复制', /长按/.test(await p.locator('#copy-text').innerText()) && (await p.locator('#share-text').evaluate((e) => document.activeElement === e && e.selectionEnd === e.value.length)))
              }
            }
          }
          check('没有发出请求', requests.length === sent, requests.slice(sent).join())
          await p.keyboard.press('Escape')
          await panel.waitFor({ state: 'detached' })
          check('收起后画面、地址和焦点都在原处', (await what(p)) === before && p.url() === address && (await p.locator(replyButton).last().evaluate((e) => e === document.activeElement)))
        })
      }
      await p.context().close()
  })
  report('一键回话', rows)
}

// 5. 可点范围按最上层元素逐像素量，和 gate2 的口径相同。
const reach = (p, root) =>
  p.evaluate((root) =>
    [...document.querySelector(root).querySelectorAll('button')]
      .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.disabled && !e.closest('footer'))
      .flatMap((e) => {
        const b = e.getBoundingClientRect()
        const strip = e.closest('.strip,.host-stops,.reading')?.getBoundingClientRect()
        if (strip && (b.left < strip.left - 1 || b.right > strip.right + 1 || b.top < strip.top - 1 || b.bottom > strip.bottom + 1)) return []
        const own = (x, y) => { const hit = document.elementFromPoint(x, y); return !!hit && e.contains(hit) }
        const x = Math.floor(b.x + b.width / 2) + 0.5, y = Math.floor(b.y + b.height / 2) + 0.5
        const go = (dx, dy) => { let n = 0; while (n < 900 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
        const w = own(x, y) ? go(-1, 0) + go(1, 0) + 1 : 0, h = own(x, y) ? go(0, -1) + go(0, 1) + 1 : 0
        const stolen = [[b.left + 1.5, y], [b.right - 1.5, y], [x, b.top + 1.5], [x, b.bottom - 1.5]].some(([x, y]) => !own(x, y))
        return w < 44 || h < 44 || stolen ? [`${e.ariaLabel || e.innerText.trim()} ${w}×${h}${stolen ? ' 被抢' : ''}`] : []
      }), root)
async function layout() {
  const rows = []
  await pool([...sizes, ['模拟横屏667×375', at(667, 375)]], async ([size, options]) => {
      const p = await open(options)
      for (const [name, path] of [['路线 九溪', 'r/jiuxi/'], ['路线 虞山', 'r/xiongying/'], ['路线 银杏', 'r/badu-ginkgo/'], ['照片 九溪', 'r/jiuxi/?view=real&spot=3'], ['照片 虞山', 'r/xiongying/?view=real&spot=5'], ['照片 布雷旺', 'r/mont-blanc/?view=real&spot=1'], ['全景 九溪', 'r/jiuxi/?view=360&spot=1'], ['全景 虞山', 'r/xiongying/?view=360&spot=2']]) {
        const check = job(rows, `${size} ${name}`)
        await guard(check, async () => {
          await arrive(p, path)
          const inside = !name.startsWith('路线')
          if (name.startsWith('照片')) await p.locator('.load-state').waitFor({ state: 'hidden' })
          const root = inside ? 'dialog[open]' : '#app'
          await settle(p)
          // 量的时候会把它藏起来，所以取元素本身，不用按可见性找的定位器。
          const button = await p.locator(replyButton).last().elementHandle()
          check('看得见回话按钮', await button.isVisible())
          // 568×320 的路线页和横屏全景窗口，原来就有按钮被压住，只比较新按钮带来的变化。
          const measure = async (hide) => {
            await button.evaluate((e, hide) => (e.style.display = hide ? 'none' : ''), hide)
            const sizes = await p.evaluate((root) => Object.fromEntries([...document.querySelectorAll(['.vista', '.host-player', '.real-bottom', '.host-panel', '#track', '.strip', '.host-stops', '.host-controls', '#profile', '.stats div', '.actions button:not(.reply)'].map((s) => root + ' ' + s).join())].map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.ariaLabel || e.className || e.innerText.split('\n')[0], [b.width, b.height].map(Math.round).join('×')] })), root)
            return { sizes, bad: await reach(p, root) }
          }
          const old = await measure(true)
          const now = await measure(false)
          const known = new Set(old.bad.map((s) => s.split(' ')[0]))
          const worse = now.bad.filter((s) => !known.has(s.split(' ')[0]))
          check('按钮都点得到', !worse.length, worse.join('、'))
          const moved = Object.keys(old.sizes).filter((k) => old.sizes[k] !== now.sizes[k])
          check('画面和原区域不变', !moved.length, moved.map((k) => `${k} ${old.sizes[k]}→${now.sizes[k]}`).join('、'))
          const over = await button.evaluate((e) => {
            const a = e.getBoundingClientRect()
            if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) return '出屏'
            const root = e.closest('dialog') ?? document
            return ['.host-meta [role=status]', '.retry', '.station', '.host-title', '.host-distance', '.caution', '.facts', '.credit', '.stats', '#profile'].filter((s) => { const o = root.querySelector(s)?.getBoundingClientRect(); return o?.width && a.left < o.right && a.right > o.left && a.top < o.bottom - 1 && a.bottom - 1 > o.top }).join()
          })
          check('没盖住文字', !over, over)
          await p.screenshot({ path: join(out, `${size}-${name}.jpg`.replaceAll(' ', '-')), type: 'jpeg', quality: 86 })
          if (!/九溪/.test(name)) return
          await p.evaluate(() => { window.hits = []; addEventListener('click', (e) => window.hits.push(e.target.className || e.target.tagName), true) })
          await button.click()
          await settle(p)
          const opened = await p.locator('.share-panel').count()
          check('点一下就打开面板', opened, '点击落在 ' + (await p.evaluate(() => window.hits.join() || '别的网页')))
          if (!opened) return
          const wide =await p.locator('.share-panel').evaluate((e) => {
            const b = e.getBoundingClientRect()
            const out = b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight ? ['面板出屏'] : []
            return [...out, ...[...e.querySelectorAll('button,p,textarea,input,h2')].filter((x) => { const r = x.getBoundingClientRect(); return r.left < b.left || r.right > b.right }).map((x) => x.id || x.textContent)]
          })
          check('面板在屏幕内', !wide.length, wide.join())
          const tight = await reach(p, '.share-panel')
          check('面板按钮都点得到', !tight.length, tight.join('、'))
          const choices = await p.locator('.share-panel .replies button').evaluateAll((x) => x.map((e) => { const b = e.getBoundingClientRect(); return b.width >= 44 && b.height >= 44 && b.bottom <= innerHeight }))
          check('四个选择同时看得到', choices.length === 4 && choices.every(Boolean), choices.join())
          await p.screenshot({ path: join(out, `${size}-${name}-面板.jpg`.replaceAll(' ', '-')), type: 'jpeg', quality: 86 })
        })
      }
      await p.context().close()
  })
  report('回话布局', rows)
}

// 6. 四个回话同宽、同高、同字体、同强调度，文字完整；面板打开后不移动，第一下就选中。
async function replies() {
  const rows = []
  const views = [['桌面1280×800', {}], ['模拟360×640', at(360, 640)], ['模拟360×740', at(360, 740)], ['模拟320×568', at(320, 568)], ['模拟横屏667×375', at(667, 375)]]
  await pool(views, async ([size, options]) => {
    for (const means of ['none', 'shared']) {
      const p = await open(options, means)
      for (const [kind, path] of [['路线', 'r/jiuxi/'], ['照片', 'r/jiuxi/?view=real&spot=3'], ['全景', 'r/jiuxi/?view=360&spot=g2']]) {
        const check = job(rows, `${size} ${means} ${kind}`)
        await guard(check, async () => {
          await arrive(p, path)
          await p.locator(replyButton).last().click()
          const panel = p.locator('.share-panel')
          await panel.waitFor()
          const place = () => panel.evaluate((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].join() })
          const first = await place()
          const boxes = await panel.locator('.replies button').evaluateAll((x) => x.map((e) => {
            const b = e.getBoundingClientRect(), c = getComputedStyle(e), range = document.createRange()
            range.selectNodeContents(e)
            const t = range.getBoundingClientRect()
            return { name: e.textContent, w: b.width, h: b.height, look: [c.fontSize, c.fontWeight, c.fontFamily, c.color, c.backgroundColor, c.borderColor, c.opacity].join(), room: Math.min(t.left - b.left, b.right - t.right), lines: range.getClientRects().length, seen: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight }
          }))
          const spread = (k) => Math.max(...boxes.map((b) => b[k])) - Math.min(...boxes.map((b) => b[k]))
          const told = boxes.map((b) => `${b.name} ${b.w.toFixed(1)}×${b.h.toFixed(1)} 留白${b.room.toFixed(1)}`).join('、')
          check('四个等宽', boxes.length === 4 && spread('w') <= 0.5, told)
          check('四个等高且不小于 44', spread('h') <= 0.5 && boxes.every((b) => b.w >= 44 && b.h >= 44), told)
          check('字体和强调度相同', new Set(boxes.map((b) => b.look)).size === 1, boxes.map((b) => b.look).join(' / '))
          check('文字完整不挤', boxes.every((b) => b.lines === 1 && b.room >= 4 && b.seen), told)
          await settle(p)
          check('打开后面板不移动', (await place()) === first, first + ' → ' + (await place()))
          await panel.getByRole('button', { name: '去', exact: true }).click()
          const pressed = await panel.locator('[aria-pressed=true]').allInnerTexts()
          check('第一下选中去', pressed.join() === '去', pressed.join())
          check('选中后面板不移动', (await place()) === first, first + ' → ' + (await place()))
          if (kind === '全景' && means === 'shared' && size.includes('360×740')) {
            // 面板一出现就点，不等画面稳定，看有没有点击漏给下面的全景网页。
            const spot = await panel.locator('.replies button').first().boundingBox()
            const lost = []
            for (let i = 0; i < 12 && !lost.length; i++) {
              await p.keyboard.press('Escape')
              await panel.waitFor({ state: 'detached' })
              await settle(p)
              await p.locator(replyButton).last().click()
              await panel.waitFor()
              await p.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2)
              if ((await panel.locator('[aria-pressed=true]').allInnerTexts()).join() !== '去') lost.push(`第 ${i + 1} 次，焦点在 ${await p.evaluate(() => document.activeElement.tagName + ' ' + document.activeElement.textContent.slice(0, 8))}`)
            }
            check('一出现就点也不丢', !lost.length, lost.join())
            if (!lost.length) {
              await p.keyboard.press('Escape')
              await panel.waitFor({ state: 'detached' })
              check('关闭后全景照常能拖', (await p.locator('.host-player iframe').evaluate((e) => getComputedStyle(e).pointerEvents)) === 'auto')
            }
          }
          if (means === 'none') await p.screenshot({ path: join(out, `${size}-${kind}-等宽.jpg`), type: 'jpeg', quality: 86 })
        })
      }
      await p.context().close()
    }
  })
  report('回话等宽', rows)
}

// 7. 触屏点选后，选中的回话在悬停、聚焦和按住时都是深字浅底，其余三项仍是浅字深底。
async function contrast(source = false) {
  const rows = []
  const p = await open(at(390, 844), 'shared')
  await guard(job(rows, '全程'), async () => {
    await arrive(p, 'r/xiongying/?view=360&spot=g3')
    if (source) {
      const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
      await p.addStyleTag({ content: css.split('\n').filter((l) => /^\.(replies|send) /.test(l)).join('\n') })
    }
    await p.locator(replyButton).last().tap()
    const panel = p.locator('.share-panel')
    await panel.waitFor()
    await settle(p)
    // 透明的底色一层层叠到父元素上，再算亮度。
    const read = (which = '.replies button') => panel.locator(which).evaluateAll((all) => all.map((e) => {
      const parse = (c) => { const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); return [r, g, b, a] }
      const light = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
      const layers = []
      for (let x = e; x; x = x.parentElement) layers.unshift(parse(getComputedStyle(x).backgroundColor))
      const under = layers.reduce((b, c) => b.map((v, i) => c[i] * c[3] + v * (1 - c[3])), [0, 0, 0])
      const style = getComputedStyle(e)
      const text = light(parse(style.color)), back = light(under)
      const ratio = (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05)
      return { name: e.textContent, on: e.getAttribute('aria-pressed') === 'true', text, back, ratio, told: `${e.textContent} 字 ${style.color} 底 ${style.backgroundColor} 对比 ${ratio.toFixed(1)}` }
    }))
    for (const choice of ['去', '不去', '换一条', '还不确定']) {
      const button = panel.getByRole('button', { name: choice, exact: true })
      const verify = async (state, wait, pseudo) => {
        const check = job(rows, `${choice} ${state}`)
        await p.waitForTimeout(wait)
        if (pseudo) check('状态已生效', await button.evaluate((e, s) => e.matches(s), pseudo))
        const all = await read()
        const told = all.map((b) => b.told).join('、')
        const [mine, ...more] = all.filter((b) => b.on)
        check('只选中这一项', mine?.name === choice && !more.length, told)
        check('选中项深字浅底', mine && mine.text < 0.05 && mine.back > 0.6 && mine.ratio >= 7, mine?.told)
        check('其余三项浅字深底', all.filter((b) => !b.on && b.text > 0.6 && b.back < 0.05 && b.ratio >= 7).length === 3, told)
      }
      await button.tap()
      await verify('点选后', 660)
      await button.hover()
      await verify('悬停', 300, ':hover')
      await p.keyboard.press('Tab')
      await p.keyboard.press('Shift+Tab')
      await verify('聚焦', 300, ':focus-visible')
      await p.mouse.down()
      await verify('按住', 300, ':active')
      // 移到旁边一项再松开，不算点击。
      const other = await panel.locator('.replies [aria-pressed=false]').first().boundingBox()
      await p.mouse.move(other.x + other.width / 2, other.y + other.height / 2)
      await p.mouse.up()
      await verify('移开后', 300)
    }
    await p.screenshot({ path: join(out, '模拟390×844-回话选中.jpg'), type: 'jpeg', quality: 86 })
    // “分享”按钮同样量，旁边的复制按钮仍是浅字深底；全程不松手点它，不调用分享。
    const sheet = panel.locator('.system')
    const inspect = async (state, pseudo) => {
      const check = job(rows, `分享 ${state}`)
      await p.waitForTimeout(300)
      if (pseudo) check('状态已生效', await sheet.evaluate((e, s) => e.matches(s), pseudo))
      const [mine] = await read('.send .system')
      const [copy] = await read('#copy-text')
      check('深字浅底', mine && mine.text < 0.05 && mine.back > 0.6 && mine.ratio >= 7, mine?.told)
      check('复制按钮浅字深底', copy && copy.text > 0.6 && copy.back < 0.05 && copy.ratio >= 7, copy?.told)
    }
    await inspect('未碰时')
    await sheet.hover()
    await inspect('悬停', ':hover')
    await sheet.focus()
    await p.keyboard.press('Tab')
    await p.keyboard.press('Shift+Tab')
    await inspect('聚焦', ':focus-visible')
    await p.mouse.down()
    await inspect('按住', ':active')
    const copy = await panel.locator('#copy-text').boundingBox()
    await p.mouse.move(copy.x + copy.width / 2, copy.y + copy.height / 2)
    await p.mouse.up()
    await inspect('移开后')
    job(rows, '分享')('没有调用分享或复制', !(await p.evaluate(() => window.shared.length + window.copied.length)))
  })
  await p.context().close()
  report('回话对比度', rows)
}

const jobs = { page, gap, place, old, share, reply, layout, replies, contrast }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs))
    await (name === 'contrast-src' ? contrast(true) : jobs[name]()).catch((e) => failures.push(name + ' 中断 ' + e.stack.split('\n').slice(0, 3).join(' ')))
} finally {
  await browser.close()
}
if (failures.length) console.log(failures.length + ' 项不符\n' + failures.slice(0, 60).join('\n'))
assert.equal(failures.length, 0)

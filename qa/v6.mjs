// V6 浏览器验收：西湖群山四条走法的入口、弹窗、12 个对照方向、替换取消、清单、实景往返、2D/3D、失败和矮屏。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v6.mjs [routes pairs switch badu search viewer modes fail low recovery lazy narrow]
// 不给 SITE 时脚本自己临时读取 dist，跑完即关。不给 OUT 时写到 OSSTACK_SCRATCH_ROOT。ENGINE=webkit 换 WebKit。
// 外部请求一律用替身并记为失败，不联网。同时最多开两个页面。每条路线的耗时写在「耗时.json」。
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium, webkit } from 'playwright'
import { ends, expected, trails } from './expected.mjs'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-v6')
mkdirSync(out, { recursive: true })
const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain' }
let server
if (!process.env.SITE) {
  server = createServer((req, res) => {
    let file = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return res.writeHead(404).end()
    const type = types[extname(file)] ?? 'application/octet-stream'
    const zip = /text|json|svg/.test(type)
    const body = readFileSync(file)
    res.writeHead(200, { 'content-type': type, ...(zip ? { 'content-encoding': 'gzip' } : {}) }).end(zip ? gzipSync(body) : body)
  })
  await new Promise((go) => server.listen(0, '127.0.0.1', go))
}
const site = process.env.SITE || `http://127.0.0.1:${server.address().port}/`
const safari = process.env.ENGINE === 'webkit'
const browser = safari ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'] })

const failures = []
const report = (name, rows) => {
  writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
  for (const r of rows.filter((r) => !r.ok)) failures.push(`${name} ${r.name} ${r.detail}`)
  console.log(name, rows.filter((r) => r.ok).length + '/' + rows.length)
}
const job = (rows, prefix) => (name, ok, detail = '') => rows.push({ name: prefix + ' ' + name, ok: !!ok, detail: String(detail) })
const guard = (check, run) => run().then(() => true, (e) => {
  check('中断', false, e.message.split('\n').slice(0, 3).join(' '))
  return false
})
const phone = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
const desk = { viewport: { width: 1440, height: 900 } }
async function open(options = desk, script) {
  const context = await browser.newContext(options)
  await context.route((url) => !url.href.startsWith(site), (route) => {
    failures.push('外部请求 ' + route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' })
  })
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => void (window.copied = text) } })
  })
  if (script) await context.addInitScript(script)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  page.asked = []
  page.on('request', (r) => page.asked.push(new URL(r.url()).pathname))
  page.press = (selector) => (options.hasTouch ? page.locator(selector).tap() : page.locator(selector).click())
  return page
}
// 两个页面分头做同一张清单，每项用新页面，互不影响。
async function share(list, run) {
  const queue = [...list]
  await Promise.all(Array.from({ length: 2 }, async () => {
    for (let item; (item = queue.shift()) !== undefined; ) await run(item)
  }))
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
async function mapped(page) {
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
  await settle(page)
}
async function visit(page, path) {
  await page.goto(site + path, { waitUntil: 'domcontentloaded' })
  await mapped(page)
}

const ids = ['west-lake', 'fengzhe', 'west-lake-heart', 'biaoyi']
const names = { 'west-lake': '五云山经十里琅珰', fengzhe: '老和山游步道', 'west-lake-heart': '宝石山葛岭段', biaoyi: '凤凰山段' }
const trail = (id) => trails.find((t) => t.id === id)
const spots = '.place .spots'
const panel = 'dialog.choices[open]'
const row = (id) => `${panel} [data-choice="${id}"]`
async function choose(page) {
  await page.press(spots)
  await page.locator(row(ids[3])).waitFor()
}
async function compare(page, id) {
  await page.press(`${panel} [data-compare="${id}"]`)
  await page.locator('.pair.chosen', { hasText: names[id] }).waitFor()
  await page.locator(panel).waitFor({ state: 'hidden' })
  await settle(page)
}
// 画布上亮线色和虚线色各有多少像素，以及整张画面的指纹。
const lines = (page) => page.evaluate(() => {
  const canvas = document.querySelector('#track')
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  let lime = 0, pale = 0, print = 0
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
    print = (Math.imul(print, 31) + ((r << 24) ^ (g << 16) ^ (b << 8) ^ a)) | 0
    if (a < 240) continue
    if (Math.abs(r - 208) < 6 && Math.abs(g - 251) < 6 && Math.abs(b - 98) < 8) lime++
    if (Math.abs(r - 242) < 3 && Math.abs(g - 246) < 3 && Math.abs(b - 244) < 3) pale++
  }
  return { lime, pale, print }
})
// 镜头的全部依据：叠加画布的完整无损图、朝向、比例尺和模式。做法与 trust.mjs 相同。
// 不读像素：Chrome 连读两次 getImageData 会差 1，还会把画布转成 CPU 绘制。
const camera = (page) => page.evaluate(() => {
  const track = document.querySelector('#track')
  const scale = document.querySelector('#mapScale')
  const blank = Object.assign(document.createElement('canvas'), { width: track.width, height: track.height })
  const overlay = track.toDataURL()
  return {
    overlay,
    drawn: overlay !== blank.toDataURL(),
    yaw: document.querySelector('#needle').style.transform,
    scale: scale.textContent + ' ' + scale.style.width,
    mode: ['flat-mode', 'walking', 'tour'].filter((name) => document.querySelector('#atlas').classList.contains(name)).join(),
  }
})
const state = (page) => page.evaluate(() => ({
  id: new URLSearchParams(location.search).get('trail') ?? location.pathname.split('/')[2],
  url: location.href,
  seek: Number(document.querySelector('#seek').value) / 1000,
  title: document.querySelector('#route h1').textContent,
  legend: document.querySelector('.legend').textContent,
  graphs: document.querySelectorAll('#profile .graph').length,
  km: document.querySelector('#profile .km').textContent,
  length: document.querySelector('.stats strong').textContent,
  dialogs: document.querySelectorAll('dialog[open]').length,
}))
const shot = (page, name) => page.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 80 })
// 每个露全的按钮，从中心往四边数有多少像素归自己。
const reach = (page) => page.evaluate(() => {
  const root = document.querySelector('dialog[open]') ?? document.querySelector('#app')
  const label = (e) => (e.ariaLabel || e.innerText?.trim() || e.title || e.className).replace(/\s+/g, ' ').slice(0, 20)
  return [...root.querySelectorAll('button')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.disabled && !e.closest('footer')).flatMap((e) => {
    const strip = e.closest('.walks,.results')?.getBoundingClientRect()
    const b = e.getBoundingClientRect()
    if (strip && (b.top < strip.top - 1 || b.bottom > strip.bottom + 1)) return []
    const own = (x, y) => { const hit = document.elementFromPoint(x, y); return !!hit && e.contains(hit) }
    const x = Math.floor(b.x + b.width / 2) + 0.5, y = Math.floor(b.y + b.height / 2) + 0.5
    const go = (dx, dy) => { let n = 0; while (n < 900 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
    const [w, h] = own(x, y) ? [go(-1, 0) + go(1, 0) + 1, go(0, -1) + go(0, 1) + 1] : [0, 0]
    return w >= 44 && h >= 44 ? [] : [`${label(e)} ${w}×${h}`]
  })
})
const parts = ['header', '.switch', '.lens button', '#mapScale', spots, '.place [data-act=sources]', '#route h1', '.range', '.gap', '.pair', '.ground', '.stats', '.actions button', '#controls', '#profile']
const clashes = (page) => page.evaluate((selectors) => {
  const boxes = selectors.flatMap((s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => [s, e.getBoundingClientRect()])).filter(([, r]) => r.width && r.height)
  const off = boxes.filter(([, r]) => r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5).map(([s]) => s + ' 出屏')
  return [...off, ...boxes.flatMap(([s, a], i) => boxes.slice(i + 1).filter(([, b]) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 1 && a.bottom - 1 > b.top).map(([o]) => s + '×' + o))]
}, parts)
const times = {}
const clock = () => { const from = performance.now(); return () => Math.round(performance.now() - from) }

// 四条主线：首屏不预取，入口和弹窗内容齐全。
async function routes() {
  const rows = []
  await share(ids, async (id) => {
    const check = job(rows, names[id])
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      const whole = clock()
      let since = clock()
      await visit(page, `r/${id}/`)
      const first = since()
      await page.waitForTimeout(800)
      const extra = page.asked.filter((p) => /\/choices-|\/tracks\//.test(p) && p !== `/tracks/${id}.json`)
      // 总目录在空闲后预取：地图要的文件都到了才能开始。
      const early = await page.evaluate((id) => {
        const all = performance.getEntriesByType('resource')
        const map = Math.max(...all.filter((e) => e.name.includes('/tracks/' + id)).map((e) => e.responseEnd))
        return all.filter((e) => e.name.endsWith('/routes/index.json') && !(e.startTime >= map)).map((e) => `${Math.round(e.startTime)}<${Math.round(map)}`)
      }, id)
      extra.push(...early)
      check('首屏不预取清单、弹窗和别的轨迹', !extra.length, extra.join())
      check('入口在初始页看得见', await page.locator(spots).isVisible())
      check('入口文字', (await page.locator(spots).innerText()).trim() === '西湖群山 · 4 条走法')
      check('来源入口还在', await page.locator('.place [data-act=sources]').isVisible())
      since = clock()
      await choose(page)
      const opened = since()
      const list = await page.locator(`${panel} [data-choice]`).evaluateAll((all) => all.map((e) => ({ id: e.dataset.choice, text: e.innerText.replace(/\s+/g, ' ') })))
      check('四条按登记顺序', list.map((x) => x.id).join() === ids.join(), list.map((x) => x.id).join())
      for (const { id: own, text } of list) {
        const t = trail(own)
        const gap = expected(t).gap.replace('没有实拍最长一段 ', '')
        const lost = [t.name, '选段', ends[own].join(' → '), `${(t.length / 1000).toFixed(1)} km`, `${t.ascent} m`, gap, `${t.photoCount} 张`].filter((s) => !text.includes(s))
        check('内容齐全 ' + own, !lost.length, lost.join() + ' | ' + text)
      }
      check('当前线只标一条', (await page.locator(`${panel} [aria-current=true]`).getAttribute('data-choice')) === id)
      check('写明仅供预览', (await page.locator(panel).innerText()).includes('仅供预览，不能用于导航'))
      await shot(page, `主线-${id}-弹窗`)
      await page.keyboard.press('Escape')
      check('Esc 关闭，不弹别的窗口', (await state(page)).dialogs === 0)
      check('焦点回到入口', await page.evaluate((s) => document.activeElement === document.querySelector(s), spots))
      times[id] = { ...times[id], 首屏: first, 打开弹窗: opened, 主线合计: whole() }
    })
    await page.context().close()
  })
  report('主线', rows)
}

// 12 个有向组合：同一页里依次替换。两条线都画出来，主线数据不动。
async function pairs() {
  const rows = []
  await share(ids, async (id) => {
    const page = await open(phone(390, 844))
    const whole = clock()
    const each = {}
    await guard(job(rows, names[id]), async () => {
      await visit(page, `?trail=${id}&at=0.400000`)
      const before = await state(page)
      const alone = await lines(page)
      for (const other of ids.filter((x) => x !== id)) {
        const check = job(rows, `${names[id]} 对照 ${names[other]}`)
        await guard(check, async () => {
          await choose(page)
          page.asked.length = 0
          const since = clock()
          await compare(page, other)
          each[other] = since()
          const now = await state(page)
          const drawn = await lines(page)
          // 空闲后预取的清单窗口脚本可能正好落在这一刻，和换对照无关。
          const asked = page.asked.filter((p) => !p.startsWith('/assets/library-'))
          check('只取这一条轨迹', asked.join() === `/tracks/${other}.json`, page.asked.join())
          check('一实一虚都画出来', drawn.lime > 100 && drawn.pale > alone.pale + 100, JSON.stringify([alone, drawn]))
          check('图例短名', now.legend.includes('当前 ' + names[id]) && now.legend.includes('对照 ' + names[other]) && !now.legend.includes('同起点'), now.legend)
          check('主线、里程、剖面和地址不动', ['id', 'url', 'seek', 'title', 'km', 'length'].every((k) => now[k] === before[k]), JSON.stringify(now))
          check('只有一张剖面', now.graphs === 1)
          await shot(page, `对照-${id}-${other}`)
        })
      }
    })
    times[id] = { ...times[id], 对照: each, 对照合计: whole() }
    await page.context().close()
  })
  job(rows, '总数')('12 个方向', rows.filter((r) => r.name.endsWith('一实一虚都画出来')).length === 12)
  report('对照', rows)
}

// 换线、取消、换过去和后退。
async function change() {
  const rows = []
  await share([desk, phone(360, 740)], async (options) => {
    const check = job(rows, `${options.viewport.width}×${options.viewport.height}`)
    const page = await open(options)
    await guard(check, async () => {
      await visit(page, '?trail=west-lake&collection=jzh&province=浙江&city=杭州&at=0.300000')
      const alone = await lines(page)
      await choose(page)
      await compare(page, 'fengzhe')
      await choose(page)
      check('弹窗标出对照中', (await page.locator(row('fengzhe')).innerText()).includes('对照中'))
      await page.press(`${panel} [data-cancel]`)
      check('弹窗里取消，弹窗不关', (await page.locator(panel).isVisible()) && !(await page.locator('.pair').count()))
      await compare(page, 'biaoyi')
      await page.press('[data-act=uncompare]')
      await settle(page)
      check('图例上取消后没有虚线', (await lines(page)).pale <= alone.pale + 30 && !(await page.locator('.pair').count()))
      check('焦点到入口', await page.evaluate((s) => document.activeElement === document.querySelector(s), spots))
      check('里程还在', Math.abs((await state(page)).seek - 0.3) * trail('west-lake').length <= 10)
      await choose(page)
      await compare(page, 'fengzhe')
      await page.press('.pair [data-id=fengzhe]')
      await page.waitForURL((u) => u.searchParams.get('trail') === 'fengzhe')
      await mapped(page)
      const now = await state(page)
      check('换过去后是新主线，不留旧虚线', now.title === trail('fengzhe').name && !now.legend, JSON.stringify(now))
      check('清单范围还在', now.url.includes('city='), now.url)
      await choose(page)
      await page.press(`${panel} [data-view=biaoyi]`)
      await page.waitForURL((u) => u.searchParams.get('trail') === 'biaoyi')
      await mapped(page)
      check('查看一次就换主线', (await state(page)).title === trail('biaoyi').name)
      for (const id of ['fengzhe', 'west-lake']) {
        await page.goBack()
        await page.waitForURL((u) => u.searchParams.get('trail') === id)
        await mapped(page)
        check('后退到 ' + id, (await state(page)).title === trail(id).name)
      }
    })
    await page.context().close()
  })
  report('换线', rows)
}

async function badu() {
  const rows = []
  await share([['badu-wulong', '乌龙古道', '银杏长廊'], ['badu-ginkgo', '银杏长廊', '乌龙古道']], async ([id, own, other]) => {
    const check = job(rows, own)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      await visit(page, `?trail=${id}`)
      const now = await state(page)
      check('默认对照和说明不变', now.legend === `当前 ${own}同起点 ${other}换过去外围为按高程绘制的地形示意，不是卫星影像`, now.legend)
      check('没有西湖入口', !(await page.locator(spots).count()))
      check('虚线画着', (await lines(page)).pale > 100)
      await page.press('.pair button')
      await page.locator('.pair', { hasText: '当前 ' + other }).waitFor()
      check('换过去仍是默认对照', (await state(page)).legend.includes('同起点 ' + own))
    })
    await page.context().close()
  })
  report('八都岕', rows)
}

// 搜索和杭州清单都能到弹窗，回来时清单原样。
async function search() {
  const rows = []
  const list = (page) => page.evaluate(() => ({ q: document.querySelector('#q').value, city: document.querySelector('#city').value, scroll: document.querySelector('.results').scrollTop, n: document.querySelectorAll('.entry').length }))
  await share([['搜目的地', '?trail=jiuxi', '西湖群山'], ['搜一条', '?trail=jiuxi', '老和山'], ['杭州清单', '?collection=jzh&province=浙江&city=杭州']], async ([name, path, q]) => {
    const check = job(rows, name)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      await visit(page, path)
      if (q) {
        await page.press('[data-act=search]')
        await page.fill('#q', q)
      }
      await page.locator('dialog.library .spots').waitFor()
      if (q === '西湖群山') {
        const got = await page.locator('.entry').evaluateAll((all) => all.map((e) => e.dataset.id).sort().join())
        check('正好四条', got === [...ids].sort().join(), got)
      }
      const before = await list(page)
      await page.press('dialog.library .spots')
      await page.locator(row('biaoyi')).waitFor()
      const main = await page.locator(`${panel} [aria-current=true]`).count()
      check('不在这四条时只能查看', main || !(await page.locator(`${panel} [data-compare]`).count()))
      const target = main ? 'biaoyi' : 'fengzhe'
      const pick = (await page.locator(`${panel} [data-view="${target}"]`).count()) ? target : 'fengzhe'
      await page.press(`${panel} [data-view="${pick}"]`)
      await page.waitForURL((u) => u.searchParams.get('trail') === pick)
      await mapped(page)
      check('打开所选路线', (await state(page)).title === trail(pick).name)
      await page.goBack()
      await page.locator('dialog.library[open]').waitFor()
      await settle(page)
      const after = await list(page)
      check('后退时清单原样', JSON.stringify(after) === JSON.stringify(before), JSON.stringify([before, after]))
      await shot(page, '清单-' + name)
    })
    await page.context().close()
  })
  report('清单', rows)
}

// 画着对照线打开实景再关上：里程、镜头和两条线都不变。
async function viewer() {
  const rows = []
  await share(ids, async (id) => {
    const check = job(rows, names[id])
    const other = ids.find((x) => x !== id)
    // 触屏上先走系统分享。换成替身，只记下交给它的文案和地址，不弹真实面板。
    const page = await open(phone(390, 844), () => {
      Object.defineProperty(navigator, 'share', { value: async ({ text, url }) => void (window.sent = { text, url }), configurable: true })
    })
    await guard(check, async () => {
      await visit(page, `?trail=${id}&at=0.250000`)
      await choose(page)
      await compare(page, other)
      const before = { ...(await state(page)), ...(await camera(page)) }
      await page.press('#route [data-act=real]')
      await page.locator('dialog.real[open]').waitFor()
      await page.waitForFunction(() => document.querySelector('dialog.real[open] .vista img')?.naturalWidth > 0)
      await page.press('dialog.real .leave')
      await page.locator('dialog.real').waitFor({ state: 'detached' })
      await settle(page)
      const after = { ...(await state(page)), ...(await camera(page)) }
      check('里程误差不超过 10 米', Math.abs(after.seek - before.seek) * trail(id).length <= 10)
      // 整张图逐字比较，记录里只写长度。
      const brief = ({ overlay, legend, yaw, scale, mode }) => JSON.stringify({ 图长: overlay.length, legend, yaw, scale, mode })
      check('镜头和两条线不变', before.drawn && ['overlay', 'legend', 'yaw', 'scale', 'mode'].every((k) => after[k] === before[k]), `图${after.overlay === before.overlay ? '相同' : '不同'} ${brief(before)} ${brief(after)}`)
      await page.press('#route [data-act=share]')
      const sent = await (await page.waitForFunction(() => window.sent)).jsonValue()
      const text = sent.text + '\n' + sent.url
      const link = new URL(text.split('\n').at(-1))
      check('分享只带当前路线', link.pathname === `/r/${id}/` && !text.includes(names[other]) && [...link.searchParams.keys()].every((k) => ['trail', 'at'].includes(k)), text)
      check('分享带着当前路线和里程', link.searchParams.get('trail') === id && Number(link.searchParams.get('at')) === 0.25, link.search)
    })
    await page.context().close()
  })
  report('实景', rows)
}

// 2D/3D、漫游和没有 WebGL。
async function modes() {
  const rows = []
  const bare = () => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest) }
  }
  await share([['有 WebGL', undefined], ['无 WebGL', bare]], async ([name, script]) => {
    const check = job(rows, name)
    const page = await open(phone(390, 844), script)
    await guard(check, async () => {
      await visit(page, '?trail=west-lake-heart')
      await choose(page)
      await compare(page, 'west-lake')
      if (!script) {
        check('3D 不写外围说明', !(await page.locator('.ground').isVisible()))
        await page.press('[data-act=flat]')
        await settle(page)
      }
      check('平面图写明外围是示意', await page.locator('.ground').isVisible())
      check('平面图两条线都在', (await lines(page)).lime > 100 && (await page.locator('.pair.chosen').isVisible()))
      await shot(page, `平面-${name}`)
      if (!script) {
        await page.press('[data-act=flat]')
        await settle(page)
        check('回到 3D 对照还在', (await lines(page)).pale > 100)
        await page.press('#route [data-act=play]')
        await page.waitForTimeout(1500)
        check('漫游时收起入口和图例', !(await page.locator(spots).isVisible()) && !(await page.locator('.pair').isVisible()))
        await page.press('#route .exit')
        await settle(page)
        check('退出后都回来', (await page.locator(spots).isVisible()) && (await page.locator('.pair').isVisible()))
      }
    })
    await page.context().close()
  })
  report('视图', rows)
}

// 断网、慢网、连点、切后台和切走。
async function fail() {
  const rows = []
  const track = '**/tracks/fengzhe.json'
  const run = async (name, work) => {
    const page = await open(phone(360, 640))
    await guard(job(rows, name), () => work(page, job(rows, name)))
    await page.context().close()
  }
  // 副线等 ms 毫秒才到。
  const slow = (page, ms) => page.route(track, async (route) => { await new Promise((go) => setTimeout(go, ms)); await route.continue().catch(() => {}) })
  const cases = {
    轨迹断网: async (page, check) => {
      let broken = true
      await page.route(track, (route) => (broken ? route.abort('internetdisconnected') : route.continue()))
      await visit(page, '?trail=west-lake')
      const before = await state(page)
      await choose(page)
      await page.press(`${row('fengzhe')} [data-compare]`)
      const say = page.locator(`${panel} .say`, { hasText: '没有读到' })
      await say.waitFor()
      check('说明并能重试或取消', (await say.innerText()).includes('重试') && (await say.innerText()).includes('取消'))
      check('没有失败的虚线，主线不变', JSON.stringify(await state(page)) === JSON.stringify({ ...before, dialogs: 1 }))
      check('按钮够大', !(await reach(page)).length, (await reach(page)).join('、'))
      await shot(page, '失败-轨迹')
      await page.press(`${panel} .say [data-hush]`)
      check('取消后提示收起', !(await page.locator(`${panel} .say`).innerText()))
      await page.press(`${row('fengzhe')} [data-compare]`)
      await say.waitFor()
      broken = false
      await page.press(`${panel} .say [data-compare]`)
      await page.locator('.pair.chosen', { hasText: names.fengzhe }).waitFor()
      check('重试成功', true)
    },
    清单断网: async (page, check) => {
      let broken = true
      await page.route('**/routes/index.json', (route) => (broken ? route.abort('internetdisconnected') : route.continue()))
      await visit(page, '?trail=biaoyi')
      await page.press(spots)
      await page.locator(`${panel} .walks`, { hasText: '没有载入' }).waitFor()
      check('主线还在', (await state(page)).title === trail('biaoyi').name)
      broken = false
      await page.press(`${panel} .walks [data-spot]`)
      await page.locator(row('fengzhe')).waitFor()
      check('重试后四条都在', (await page.locator(`${panel} [data-choice]`).count()) === 4)
    },
    连点换另一条: async (page, check) => {
      await slow(page, 1500)
      await visit(page, '?trail=west-lake')
      await choose(page)
      await page.press(`${row('fengzhe')} [data-compare]`)
      await compare(page, 'biaoyi')
      await page.waitForTimeout(2000)
      check('只留后选的', (await state(page)).legend.includes('对照 ' + names.biaoyi))
    },
    读取中关闭: async (page, check) => {
      await slow(page, 1500)
      await visit(page, '?trail=west-lake')
      await choose(page)
      await page.press(`${row('fengzhe')} [data-compare]`)
      await page.press(`${panel} [data-act=close]`)
      await page.waitForTimeout(2000)
      check('旧结果不出现', !(await state(page)).legend)
    },
    读取中换主线: async (page, check) => {
      await slow(page, 1500)
      await visit(page, '?trail=west-lake')
      await choose(page)
      await page.press(`${row('fengzhe')} [data-compare]`)
      await page.press(`${panel} [data-view=west-lake-heart]`)
      await page.waitForURL((u) => u.searchParams.get('trail') === 'west-lake-heart')
      await page.waitForTimeout(2000)
      const now = await state(page)
      check('新主线上没有旧虚线', now.title === trail('west-lake-heart').name && !now.legend, JSON.stringify(now))
    },
    切后台再回来: async (page, check) => {
      await slow(page, 1200)
      await visit(page, '?trail=west-lake&at=0.200000')
      await choose(page)
      await page.press(`${row('fengzhe')} [data-compare]`)
      const turn = (hidden) => page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }, hidden)
      await turn(true)
      await page.waitForTimeout(400)
      await turn(false)
      await page.locator('.pair.chosen', { hasText: names.fengzhe }).waitFor()
      const now = await state(page)
      check('里程和主线不变', now.title === trail('west-lake').name && Math.abs(now.seek - 0.2) < 0.002, JSON.stringify(now))
    },
  }
  await share(Object.entries(cases), ([name, work]) => run(name, work))
  report('失败', rows)
}

// 平面图上亮线和起点圆有多少像素落在走法按钮的位置，按钮会盖住它们。
const covered = (page) => page.evaluate((selector) => {
  const canvas = document.querySelector('#track')
  const b = document.querySelector(selector).getBoundingClientRect()
  const c = canvas.getBoundingClientRect()
  const k = canvas.width / c.width
  const { data } = canvas.getContext('2d').getImageData(Math.floor((b.x - c.x) * k), Math.floor((b.y - c.y) * k), Math.ceil(b.width * k), Math.ceil(b.height * k))
  let n = 0
  for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 208) < 6 && Math.abs(data[i + 1] - 251) < 6 && Math.abs(data[i + 2] - 98) < 8) n++
  return n
}, spots)
// 路线文字的右边到展开的剖面还有多少像素。按文字本身量，溢出外框的也算。
const beside = (page) => page.evaluate(() => {
  const range = document.createRange()
  const right = [...document.querySelectorAll('#route h1,.pair>*,.stats>*')].map((e) => {
    range.selectNodeContents(e)
    return range.getBoundingClientRect().right
  })
  return document.querySelector('#profile').getBoundingClientRect().left - Math.max(...right)
})
const topOf = (page) => page.locator('article').evaluate((e) => e.getBoundingClientRect().top)
// 每条主线各配一条对照。
const mates = { 'west-lake': 'fengzhe', fengzhe: 'west-lake', 'west-lake-heart': 'west-lake', biaoyi: 'fengzhe' }

// 各种尺寸：入口、弹窗每个按钮、图例和展开的剖面都点得到、不相碰、不横向溢出。
async function low() {
  const rows = []
  await share([[320, 568], [360, 640], [360, 740], [390, 844], [568, 320], [667, 375], [740, 360], [844, 390], [1000, 700], [1440, 900]], async ([w, h]) => {
    const touch = w <= 844
    const page = await open(touch ? phone(w, h) : { viewport: { width: w, height: h } })
    await guard(job(rows, `${w}×${h}`), async () => {
      for (const [id, other] of Object.entries(mates)) {
        const check = job(rows, `${w}×${h} ${names[id]}`)
        // 320 只要求可用，360 起按钮至少 44×44。
        const size = async (where) => {
          const bad = await reach(page)
          check(where + '按钮够大', w < 360 ? !bad.some((s) => s.endsWith(' 0×0')) : !bad.length, bad.join('、'))
        }
        const apart = async (where) => {
          const hit = await clashes(page)
          check(where + '不重叠、不出屏', !hit.length, hit.join('、'))
        }
        await visit(page, `?trail=${id}`)
        await size('初始页')
        await apart('初始页')
        await shot(page, `${w}×${h}-${id}-初始`)
        await choose(page)
        const wide = await page.evaluate(() => [...document.querySelectorAll('dialog.choices,dialog.choices .walks,dialog.choices li,dialog.choices dd,dialog.choices h3')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.textContent))
        check('弹窗不横向溢出', !wide.length, wide.join('、'))
        await shot(page, `${w}×${h}-${id}-弹窗`)
        const buttons = page.locator(`${panel} .walks button`)
        check('弹窗六个按钮', (await buttons.count()) === 6, await buttons.count())
        for (let i = 0; i < (await buttons.count()); i++) {
          await buttons.nth(i).scrollIntoViewIfNeeded()
          const name = await buttons.nth(i).getAttribute('aria-label')
          const top = await buttons.nth(i).evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) })
          check('滚到就点得到 ' + name, top)
        }
        await size('弹窗')
        await compare(page, other)
        await size('对照后')
        await apart('对照后')
        await shot(page, `${w}×${h}-${id}-对照`)
        const solid = await topOf(page)
        await page.press('[data-act=flat]')
        await settle(page)
        await size('平面对照')
        await apart('平面对照')
        check('平面对照的外围说明看得见', await page.locator('.ground').isVisible())
        if (w <= 760 && h > w) {
          const flat = await topOf(page)
          check('外围说明不把文字顶高', flat >= solid - 1, `${solid} ${flat}`)
          const n = await covered(page)
          check('起点圆不压在走法按钮上', n === 0, n)
        }
        await shot(page, `${w}×${h}-${id}-平面`)
        await page.press('[data-act=flat]')
        await page.press('[data-act=fold]')
        await settle(page)
        await size('剖面切换后')
        await apart('剖面切换后')
        if (h <= 530 && w > h) {
          const space = await beside(page)
          check('文字离展开的剖面至少 6 像素', space >= 6, space)
        }
        check('仍只有一张剖面', (await state(page)).graphs === 1)
        await shot(page, `${w}×${h}-${id}-剖面`)
        await page.press('[data-act=fold]')
        if (await page.locator('.pair').isVisible()) {
          await page.press('[data-act=uncompare]')
          check('取消点得到', !(await page.locator('.pair').count()))
        } else check('取消点得到', false, '图例不见了')
      }
    })
    await page.context().close()
  })
  report('尺寸', rows)
}

// 卡07：断网后重试要做完原来的换线、后选的赢、外围可以恢复、直接对照也记得来源。
async function recovery() {
  const rows = []
  const hold = () => { let open; const wait = new Promise((go) => (open = go)); return { open, wait, reached: false } }
  const stall = (page, url, gate) => page.route(url, async (route) => { gate.reached = true; await gate.wait; await route.continue().catch(() => {}) })
  const reached = async (gate) => { for (let i = 0; i < 200 && !gate.reached; i++) await new Promise((go) => setTimeout(go, 50)); if (!gate.reached) throw Error('请求没有发出') }
  const cut = async (page, url) => {
    const net = { broken: true }
    await page.route(url, (route) => (net.broken ? route.abort('internetdisconnected') : route.continue()))
    return net
  }
  const steps = (page) => page.evaluate(() => history.length)
  const retry = '#status [data-act=retry]'
  const find = async (page) => {
    await page.press('[data-act=search]')
    await page.fill('#q', '老和山')
    await page.selectOption('#sort', 'short')
    await page.press('dialog.library .spots')
    await page.locator(row('biaoyi')).waitFor()
  }
  const kept = (page) => page.evaluate(() => document.querySelector('#q').value + '|' + document.querySelector('#sort').value)
  const cases = {
    详情断网后重试: async (page, check) => {
      const net = await cut(page, '**/routes/fengzhe.json')
      await visit(page, '?trail=west-lake')
      const before = await steps(page)
      await find(page)
      await page.press(`${panel} [data-view=fengzhe]`)
      await page.locator(retry).waitFor()
      let now = await state(page)
      check('失败时不偷换路线', now.title === trail('west-lake').name && now.id === 'west-lake', JSON.stringify(now))
      net.broken = false
      await page.press(retry)
      await page.waitForURL((u) => u.searchParams.get('trail') === 'fengzhe')
      await mapped(page)
      now = await state(page)
      check('地址和主线一致', now.title === trail('fengzhe').name && now.id === 'fengzhe', JSON.stringify(now))
      check('历史只多一条', (await steps(page)) === before + 1)
      await page.press('#route [data-act=share]')
      const text = await (await page.waitForFunction(() => window.copied)).jsonValue()
      check('分享的是当前路线', new URL(text.split('\n').at(-1)).searchParams.get('trail') === 'fengzhe', text)
      await page.goBack()
      await page.locator('dialog.library[open]').waitFor()
      check('后退回到原来的搜索和排序', (await kept(page)) === '老和山|short', await kept(page))
      await page.goForward()
      await page.waitForURL((u) => u.searchParams.get('trail') === 'fengzhe')
      await mapped(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await mapped(page)
      check('刷新后仍是新路线', (await state(page)).title === trail('fengzhe').name)
    },
    地形断网后重试: async (page, check) => {
      const net = await cut(page, '**/tracks/fengzhe.json')
      await visit(page, '?trail=west-lake')
      const before = await steps(page)
      await choose(page)
      await page.press(`${panel} [data-view=fengzhe]`)
      await page.locator(retry).waitFor()
      const now = await state(page)
      check('文字和地址都是新路线', now.title === trail('fengzhe').name && now.id === 'fengzhe', JSON.stringify(now))
      net.broken = false
      await page.press(retry)
      await mapped(page)
      check('重试后画出路线，历史只多一条', (await lines(page)).lime > 100 && (await steps(page)) === before + 1)
    },
    后选的赢: async (page, check) => {
      const [ground, text] = [hold(), hold()]
      await stall(page, '**/tracks/fengzhe.json', ground)
      await stall(page, '**/routes/biaoyi.json', text)
      await visit(page, '?trail=west-lake')
      const before = await steps(page)
      await choose(page)
      await page.press(`${panel} [data-view=fengzhe]`)
      await reached(ground)
      await choose(page)
      await page.press(`${panel} [data-view=biaoyi]`)
      await reached(text)
      ground.open()
      await page.waitForTimeout(650)
      let now = await state(page)
      check('先选的到了也不改标题和地址', now.title === trail('west-lake').name && now.id === 'west-lake', JSON.stringify(now))
      text.open()
      await page.waitForURL((u) => u.searchParams.get('trail') === 'biaoyi')
      await mapped(page)
      now = await state(page)
      check('最后是后选的', now.title === trail('biaoyi').name && now.id === 'biaoyi', JSON.stringify(now))
      check('历史只多一条', (await steps(page)) === before + 1)
    },
    外围断网后恢复: async (page, check) => {
      const net = await cut(page, '**/horizon/west-lake.bin')
      const taken = () => page.asked.filter((p) => p === '/horizon/west-lake.bin').length
      await visit(page, '?trail=west-lake&at=0.400000')
      const before = await state(page)
      const alone = await lines(page)
      await choose(page)
      await page.press(`${row('fengzhe')} [data-compare]`)
      const say = page.locator(`${panel} .say`, { hasText: '外围地形没有载入' })
      await say.waitFor()
      net.broken = false
      await page.waitForTimeout(800)
      check('不自动重取，也不说画了虚线', taken() === 1 && !(await state(page)).legend, taken())
      await page.press(`${panel} .say [data-compare]`)
      await page.locator('.pair.chosen', { hasText: names.fengzhe }).waitFor()
      await settle(page)
      check('点重试只取一次外围', taken() === 2, taken())
      const now = await state(page)
      check('主线、里程和地址不动', ['id', 'url', 'seek', 'title', 'length'].every((k) => now[k] === before[k]), JSON.stringify(now))
      check('3D 画出虚线', (await lines(page)).pale > alone.pale + 100)
      await shot(page, '恢复-3D')
      await page.press('[data-act=flat]')
      await settle(page)
      check('平面图两条线和外围说明都在', (await lines(page)).lime > 100 && (await page.locator('.ground').isVisible()))
      await shot(page, '恢复-平面')
    },
    直接对照记得来源: async (page, check) => {
      await visit(page, '?trail=west-lake')
      await find(page)
      await compare(page, 'fengzhe')
      await page.press('.switch [data-act=list]')
      await page.locator('dialog.library[open]').waitFor()
      check('搜索和排序还在', (await kept(page)) === '老和山|short', await kept(page))
    },
  }
  const sizes = [desk, phone(390, 844)]
  await share(sizes.flatMap((options) => Object.entries(cases).map(([name, work]) => [options, name, work])), async ([options, name, work]) => {
    // 触屏上的系统分享会弹真实面板，换成复制。
    const page = await open(options, () => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }))
    const check = job(rows, `${options.viewport.width} ${name}`)
    await guard(check, () => work(page, check))
    await page.context().close()
  })
  report('恢复', rows)
}

// 卡09：照片分享页和主线都不预取走法弹窗，点了才取，而且只取一次。首屏预算据此不计这个文件。
async function lazy() {
  const rows = []
  const shots = [['jiuxi', 10], ...ids.map((id) => [id, 1])].map(([id, n]) => {
    const [, photo] = /([a-f0-9-]+)\.webp$/.exec(read(`public/views/${id}.json`)[n - 1].src)
    return { id, spot: 'p' + photo, name: `${trail(id).name} 第 ${n} 张` }
  })
  const later = (page) => page.asked.filter((p) => /\/(choices|film|studio)-/.test(p))
  const walks = (page) => page.asked.filter((p) => /\/choices-[^/]+\.js$/.test(p))
  // 等网络安静，再多等一会儿，空闲时才发出的预取也算。
  const quiet = async (page) => {
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)
  }
  const fake = () => {
    window.shares = []
    Object.defineProperty(navigator, 'share', { value: async ({ text, url }) => void window.shares.push({ text, url }), configurable: true })
  }
  const press = async (page, check) => {
    await choose(page)
    await quiet(page)
    check('点走法后才取，只取一次', walks(page).length === 1 && later(page).length === 1, later(page).join())
    await page.press(`${panel} [data-act=close]`)
    await page.locator(panel).waitFor({ state: 'hidden' })
    await choose(page)
    await quiet(page)
    check('再打开不重取', walks(page).length === 1 && later(page).length === 1, later(page).join())
  }
  const cases = [
    ...shots.map(({ id, spot, name }) => [name, async (page, check) => {
      await page.goto(site + `r/${id}/?view=real&spot=${spot}`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => document.querySelector('dialog.real[open] .vista img')?.naturalWidth > 0)
      await quiet(page)
      check('照片页不预取', !later(page).length, later(page).join())
      await page.press('dialog.real .share-spot')
      const [sent] = await (await page.waitForFunction(() => window.shares.length && window.shares)).jsonValue()
      const link = new URL(sent.url)
      check('分享的是这一张', link.pathname === `/r/${id}/` && link.searchParams.get('spot') === spot, sent.url)
      await page.press('dialog.real .leave')
      await page.locator('dialog.real').waitFor({ state: 'detached' })
      await mapped(page)
      await quiet(page)
      check('分享并回到地图后仍不预取', !later(page).length, later(page).join())
      if (ids.includes(id)) await press(page, check)
    }]),
    ...ids.map((id) => [`${names[id]} 主线`, async (page, check) => {
      await visit(page, `r/${id}/`)
      await quiet(page)
      check('打开主线不预取', !later(page).length, later(page).join())
      await press(page, check)
    }]),
  ]
  await share(cases, async ([name, work]) => {
    const page = await open(phone(390, 844), fake)
    const check = job(rows, name)
    await guard(check, () => work(page, check))
    await page.context().close()
  })
  report('按需', rows)
}

// 卡10：窄横屏。单线时线、圆、标签不碰路线文字；平面对照 12 个方向，外围说明不盖住它们。
async function narrow() {
  const rows = []
  // 记下最近一帧里起终点圆和标签的位置。
  const record = () => {
    const pen = CanvasRenderingContext2D.prototype
    const { clearRect, arc, roundRect } = pen
    window.marks = []
    pen.clearRect = function (...a) { if (this.canvas.id === 'track') window.marks = []; return clearRect.apply(this, a) }
    pen.arc = function (x, y, r, ...a) { if (this.canvas.id === 'track' && r === 6.5) window.marks.push(['圆', x - 7.6, y - 7.6, x + 7.6, y + 7.6]); return arc.call(this, x, y, r, ...a) }
    pen.roundRect = function (x, y, w, h, ...a) { if (this.canvas.id === 'track') window.marks.push(['标签', x, y, x + w, y + h]); return roundRect.call(this, x, y, w, h, ...a) }
  }
  const bare = () => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest) }
  }
  // 文字按字的实际外框量，按钮按整块量。返回碰到的圆、标签和亮线。
  const touched = (page) => page.evaluate(() => {
    const canvas = document.querySelector('#track')
    const k = canvas.width / canvas.clientWidth
    const range = document.createRange()
    const visible = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ visibilityProperty: true }))
    const parts = [
      ...visible('.place button,.actions button,#profile').map((e) => [e.innerText.trim() || e.id || e.title, e.getBoundingClientRect()]),
      ...visible('#route h1,.range,.gap,.pair>*,.stats>*,.ground').flatMap((e) => { range.selectNodeContents(e); return [...range.getClientRects()].map((r) => [e.innerText.replace(/\s+/g, ' ').slice(0, 12), r]) }),
    ].filter(([, r]) => r.width && r.height)
    return {
      rings: window.marks.filter(([kind]) => kind === '圆').length,
      bad: parts.flatMap(([name, r]) => {
        const hits = window.marks.filter(([, left, top, right, bottom]) => left < r.right && right > r.left && top < r.bottom && bottom > r.top).map(([kind]) => kind + '×' + name)
        const { data } = canvas.getContext('2d').getImageData(Math.floor(r.x * k), Math.floor(r.y * k), Math.ceil(r.width * k), Math.ceil(r.height * k))
        let n = 0
        for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 208) < 6 && Math.abs(data[i + 1] - 251) < 6 && Math.abs(data[i + 2] - 98) < 8) n++
        return n ? [...hits, `亮线×${name} ${n}`] : hits
      }),
    }
  })
  const sizes = [[568, 320], [667, 320], [667, 375], [740, 360]]
  await share(sizes.flatMap((size) => [['有 WebGL', false], ['无 WebGL', true]].map((mode) => [...size, ...mode])), async ([w, h, name, without]) => {
    const page = await open(phone(w, h), record)
    if (without) await page.context().addInitScript(bare)
    await guard(job(rows, `${w}×${h} ${name}`), async () => {
      for (const id of ids) {
        const check = job(rows, `${w}×${h} ${name} ${names[id]}`)
        const clear = async (where) => {
          const { rings, bad } = await touched(page)
          check(where + '线、圆和标签不碰文字', rings === 2 && !bad.length, `圆 ${rings} ${bad.join('、')}`)
          const hit = await clashes(page)
          check(where + '不重叠、不出屏', !hit.length, hit.join('、'))
          const small = await reach(page)
          check(where + '按钮够大', !small.length, small.join('、'))
        }
        await visit(page, `r/${id}/`)
        await clear('单线')
        await shot(page, `窄横屏-${w}×${h}-${name}-${id}`)
        for (const other of ids.filter((x) => x !== id)) {
          await choose(page)
          await compare(page, other)
          if (!without) await page.press('[data-act=flat]')
          await settle(page)
          check(`对照 ${names[other]} 外围说明看得见`, await page.locator('.ground').isVisible())
          await clear(`平面对照 ${names[other]} `)
          await shot(page, `窄横屏-${w}×${h}-${name}-${id}-${other}`)
          if (!without) await page.press('[data-act=flat]')
        }
      }
    })
    await page.context().close()
  })
  report('窄横屏', rows)
}

const groups = { routes, pairs, switch: change, badu, search, viewer, modes, fail, low, recovery, lazy, narrow }
const wanted = process.argv.slice(2)
const unknown = wanted.filter((name) => !groups[name])
try {
  if (unknown.length) throw Error('没有这一组：' + unknown.join())
  for (const name of wanted.length ? wanted : Object.keys(groups)) {
    const since = clock()
    await groups[name]()
    console.log('  用时', since(), 'ms')
  }
  if (Object.keys(times).length) {
    writeFileSync(join(out, '耗时.json'), JSON.stringify({ 引擎: safari ? 'webkit' : 'chrome', 单位: '毫秒', 路线: times }, null, 1))
    console.log(JSON.stringify(times))
  }
} finally {
  await browser.close()
  server?.close()
}
for (const f of failures) console.error('✗', f)
if (failures.length) process.exit(1)
console.log('全部通过，证据在', out)

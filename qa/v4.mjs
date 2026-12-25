// V4 浏览器验收：手机加载、3D 恢复、慢网与断网、矮屏布局、返回清单。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v4.mjs [load photo still recover slow bare layout labels back trips]
// 只量一部分冷启动：node qa/v4.mjs load:view=real
// 不给 SITE 时脚本自己临时读取 dist（文本按 gzip 发送，.bin 不压缩），跑完即关。
// 不给 OUT 时写到 OSSTACK_SCRATCH_ROOT。外部请求一律用替身，不联网。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { trails } from './expected.mjs'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-v4')
mkdirSync(out, { recursive: true })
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
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'] })
const failures = []
const report = (name, rows) => {
  writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
  for (const r of rows.filter((r) => !r.ok)) failures.push(`${name} ${r.name} ${r.detail ?? ''}`)
  console.log(name, rows.filter((r) => r.ok).length + '/' + rows.length)
}
const job = (rows, prefix) => (name, ok, detail = '') => rows.push({ name: prefix + ' ' + name, ok: !!ok, detail: String(detail) })
const guard = (check, run) => run().catch((e) => check('中断', false, e.message.split('\n').slice(0, 3).join(' ')))
const at = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
const small = [[360, 640], [320, 568], [667, 375], [740, 360], [568, 320]]
const trail = (id) => trails.find((t) => t.id === id)
async function open(options = at(390, 844), { webgl = true, script } = {}) {
  const context = await browser.newContext(options)
  const outside = []
  await context.route((url) => !url.href.startsWith(site), (route) => {
    outside.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' })
  })
  await context.addInitScript((webgl) => {
    window.webgl = webgl
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind.startsWith('webgl') && !window.webgl ? null : get.call(this, kind, ...a) }
  }, webgl)
  if (script) await context.addInitScript(script)
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.outside = outside
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  return page
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
async function ready(page) {
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
  await settle(page)
}
const visit = async (page, path) => {
  await page.goto('about:blank')
  await page.goto(site + path)
  await ready(page)
}
const seek = (page, f) => page.locator('#seek').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })) }, f * 1000)
const state = (page) => page.evaluate(() => ({
  route: document.querySelector('#route h1').textContent,
  seek: document.querySelector('#seek').value,
  yaw: document.querySelector('#needle').style.transform,
  // 第一视角里比例尺不显示，也不更新。
  scale: document.querySelector('#mapScale').checkVisibility() ? document.querySelector('#mapScale').textContent + document.querySelector('#mapScale').style.width : '',
  mode: ['walking', 'flat-mode', 'tour'].filter((c) => document.querySelector('#atlas').classList.contains(c)).join(),
}))
const same = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => `${k} ${a[k]}→${b[k]}`).join('；')

// 冷启动：每条新开一个没有缓存的窗口。1.6 Mbps、每次往返 150 毫秒、处理器慢 4 倍。
async function load(only = '') {
  const rows = []
  const big = ['jiuxi', 'xiongying', 'badu-ginkgo', 'annapurna', 'bonan', 'tiger-leaping-gorge', 'banshanya']
  for (const path of [...big.map((id) => `r/${id}/`), 'r/jiuxi/?view=real&spot=3', 'r/jiuxi/?view=real&spot=p56223472', 'r/mont-blanc/?view=real&spot=360', 'r/xiongying/?view=360&spot=2'].filter((p) => p.includes(only))) {
    const check = job(rows, path)
    const page = await open(at(390, 844), { script: () => {
      window.shifts = []
      new PerformanceObserver((l) => window.shifts.push(...l.getEntries().map((e) => e.value))).observe({ type: 'layout-shift', buffered: true })
    } })
    await guard(check, async () => {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      const seen = new Map()
      let last = 0
      cdp.on('Network.requestWillBeSent', (e) => { last = Date.now(); seen.set(e.requestId, { url: e.request.url, bytes: 0, at: e.timestamp }) })
      // 没下完的也按已收到的字节算，不漏。
      cdp.on('Network.dataReceived', (e) => { last = Date.now(); if (seen.has(e.requestId)) seen.get(e.requestId).bytes += e.encodedDataLength })
      cdp.on('Network.loadingFailed', (e) => { last = Date.now(); if (seen.has(e.requestId)) seen.get(e.requestId).done = true })
      cdp.on('Network.loadingFinished', (e) => { last = Date.now(); if (seen.has(e.requestId)) Object.assign(seen.get(e.requestId), { bytes: e.encodedDataLength, done: true }) })
      await page.goto(site + path, { waitUntil: 'commit' })
      await page.locator('#route h1').waitFor({ state: 'attached', timeout: 30000 })
      await page.locator('#status').waitFor({ state: 'hidden', timeout: 30000 })
      const usable = await page.evaluate(() => performance.now())
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(2000)
      // networkidle 可能在照片开始下载前就已触发：等到全部下完，并再安静 2 秒。
      const loaded = () => [...seen.values()].every((r) => r.done || !r.url.startsWith(site))
      for (const until = Date.now() + 30000; Date.now() < until && !(loaded() && Date.now() - last > 2000); ) await page.waitForTimeout(100)
      check('全部请求都已下完', loaded(), [...seen.values()].filter((r) => !r.done).map((r) => r.url).join())
      const timing = await page.evaluate(() => ({
        paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        blocking: performance.getEntriesByType('resource').filter((e) => e.renderBlockingStatus === 'blocking').map((e) => e.name),
        shift: window.shifts.reduce((a, b) => a + b, 0),
      }))
      const list = [...seen.values()].filter((r) => r.url.startsWith(site)).map((r) => ({ ...r, url: '/' + r.url.slice(site.length) }))
      const total = list.reduce((n, r) => n + r.bytes, 0)
      const blocking = list.filter((r, i) => !i || timing.blocking.some((b) => b.endsWith(r.url))).reduce((n, r) => n + r.bytes, 0)
      rows.push({ name: path + ' 明细', ok: true, firstCard: Math.round(timing.paint), usable: Math.round(usable), blocking, total, shift: timing.shift, requests: list })
      console.log(path, `首卡 ${Math.round(timing.paint)} ms，可用 ${Math.round(usable)} ms，阻塞 ${(blocking / 1000).toFixed(1)} KB，全部 ${(total / 1000).toFixed(1)} KB，${list.length} 个请求`)
      check('首卡 1.5 秒内可读', timing.paint <= 1500, Math.round(timing.paint))
      check('冷启动不超过 500 KB', total <= 500000, total)
      // 地图画好、空闲后才取的两份单独列出，仍算在上面的总量里。它们必须排在地图要用的文件之后。
      const spare = list.filter((r) => /^\/(assets\/library-|routes\/index\.json)/.test(r.url))
      const needed = Math.max(...list.filter((r) => /^\/(tracks|sentinel)\/|^\/routes\/.*\.bin$/.test(r.url)).map((r) => r.at))
      check('空闲后才取的两份排在地图后面，看照片时不取', path.includes('view=real') ? !spare.length : spare.length === 2 && spare.every((r) => r.at > needed), JSON.stringify(spare))
      const idle = spare.reduce((n, r) => n + r.bytes, 0)
      console.log(`  第一眼 ${((total - idle) / 1000).toFixed(1)} KB，空闲后再取 ${(idle / 1000).toFixed(1)} KB`)
      const urls = list.filter((r) => !spare.includes(r)).map((r) => r.url)
      check('只取这一条的详情', urls.filter((u) => u.startsWith('/routes/') && u.endsWith('.json')).length === 1 && !urls.some((u) => /catalog\.json|routes\/index/.test(u)), urls.join())
      check('首屏不跳动', timing.shift < 0.02, timing.shift)
    })
    await page.context().close()
  }
  report('加载', rows)
}
// 小屏照片链接：先看手机版，点了才取原图；关掉后才取地图，并回到这一站。
async function photo() {
  const rows = []
  const shot = JSON.parse(readFileSync(new URL('../public/views/jiuxi.json', import.meta.url))).find((v) => v.src.includes('56223472'))
  await Promise.all([[320, 568], [360, 640], [390, 844], [568, 320]].map(async ([w, h]) => {
    const check = job(rows, `${w}×${h}`)
    const page = await open(at(w, h))
    const asked = []
    page.on('request', (r) => asked.push(new URL(r.url()).pathname))
    await guard(check, async () => {
      await visit(page, 'r/jiuxi/?view=real&spot=p56223472')
      const image = page.locator('.vista img')
      const look = () => image.evaluate((e) => ({ src: e.getAttribute('src'), shown: new URL(e.currentSrc).pathname, width: e.naturalWidth }))
      await page.locator('.vista img:visible').waitFor()
      const first = await look()
      check('先看清楚的手机版', first.shown.startsWith('/views/mobile/') && first.width >= 1200 && first.src === shot.src, JSON.stringify(first))
      const words = () => page.locator('.station,.credit').allInnerTexts().then((l) => l.join())
      const before = await words()
      check('署名和许可', before.includes(shot.author) && before.includes(shot.license) && (await page.locator('.credit a').first().getAttribute('href')) === shot.source, before)
      await page.waitForTimeout(12000)
      check('不点就不取原图和地图', !asked.some((p) => p === shot.src || /\.bin$|sentinel|tracks/.test(p)), asked.join())
      const thumbs = asked.filter((p) => p.includes('/small/')).length
      check('只取露出来的缩略图', thumbs > 0 && thumbs <= 7, thumbs)
      await page.screenshot({ path: join(out, `照片-${w}x${h}.jpg`), type: 'jpeg', quality: 85 })
      const button = page.locator('.original')
      const box = await button.boundingBox()
      check('按钮够大', box.width >= 44 && box.height >= 44, JSON.stringify(box))
      const small = await reach(page)
      check('所有按钮都点得到', !small.length, small.join())
      const url = page.url()
      await button.click()
      await page.waitForFunction((src) => { const e = document.querySelector('.vista img'); return !e.hidden && new URL(e.currentSrc).pathname === src }, shot.src)
      check('原图仍是同一站', page.url() === url && (await words()) === before)
      check('看原图后按钮收起', !(await button.isVisible()))
      const spot = Number(new URL(url).searchParams.get('at')) || shot.metres / trail('jiuxi').length
      await page.click('.real .leave')
      await ready(page)
      check('关掉后地图回到这一站', asked.some((p) => p.endsWith('/jiuxi.bin')) && Math.abs(Number(await page.inputValue('#seek')) / 1000 - spot) * trail('jiuxi').length <= 10 && Math.abs(Number(new URL(page.url()).searchParams.get('at')) - spot) * trail('jiuxi').length <= 10, page.url())
      check('没有外部请求', !page.outside.length, page.outside.join())
    })
    await page.context().close()
  }))
  report('照片', rows)
}
// 没有脚本：底部没有空框；脚本接手前后卡片不动。
async function still() {
  const rows = []
  for (const [w, h] of [...small, [390, 844], [1280, 800]]) {
    const check = job(rows, `${w}×${h}`)
    const page = await open({ ...at(w, h), javaScriptEnabled: false })
    await guard(check, async () => {
      await page.goto(site + 'r/jiuxi/')
      const empty = await page.locator('#profile,#controls,#status').evaluateAll((l) => l.filter((e) => e.getClientRects().length && e.offsetHeight > 0 && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').map((e) => e.id))
      check('没有空框', !empty.length, empty.join())
      check('提示完整', /仅供预览，不能用于导航/.test(await page.locator('#card').innerText()))
      const quiet = await page.locator('#card').boundingBox()
      await page.screenshot({ path: join(out, `无脚本-${w}x${h}.jpg`), type: 'jpeg', quality: 80 })
      const live = await open(at(w, h))
      let go
      await live.route(/\/routes\/jiuxi\.json|catalog\.json/, async (r) => { await new Promise((ok) => (go = ok)); await r.fallback() })
      await live.goto(site + 'r/jiuxi/')
      await live.locator('header .brand').waitFor()
      await live.evaluate(() => document.fonts.ready)
      const box = await live.locator('#card').boundingBox()
      check('接手前后位置相同', Math.abs(box.x - quiet.x) < 1 && box.width === quiet.width, JSON.stringify([quiet, box]))
      const heading = await live.locator('#card h1').boundingBox()
      check('标题在屏幕内', heading.y >= 0 && heading.y + heading.height < h)
      go?.()
      await live.context().close()
    })
    await page.context().close()
  }
  report('静态首屏', rows)
}
const lose = (page) => page.evaluate(() => {
  const land = document.querySelector('#land')
  land.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
})
const alive = (page) => page.evaluate(() => { const c = document.querySelector('#land'); return !c.hidden && !c.getContext('webgl2').isContextLost() })
async function recover() {
  const rows = []
  const setups = {
    转动放大: async (p) => { await seek(p, 0.4); await p.mouse.move(180, 330); await p.mouse.wheel(0, -200); await p.locator('#track').focus(); await p.keyboard.press('ArrowLeft') },
    第一视角: async (p) => { await p.click('[data-act=eye]'); await seek(p, 0.4) },
    平面图: async (p) => { await p.click('[data-act=flat]'); await seek(p, 0.4) },
  }
  for (const [mode, prepare] of Object.entries(setups)) {
    const check = job(rows, mode)
    const page = await open()
    await guard(check, async () => {
      await visit(page, 'r/jiuxi/')
      await prepare(page)
      await page.waitForLoadState('networkidle')
      await settle(page)
      const before = await state(page)
      await lose(page)
      await page.waitForFunction(() => !document.querySelector('#land').getContext('webgl2').isContextLost())
      await settle(page)
      check('自动恢复，画面状态不变', !same(before, await state(page)), same(before, await state(page)))
      check('只有一个地形画布', (await page.locator('canvas#land').count()) === 1)
      if (mode === '平面图') return
      await lose(page)
      const again = page.locator('.notice button', { hasText: '重新载入 3D' })
      await again.waitFor()
      const flat = await state(page)
      check('第二次改平面图，路线和进度还在', /flat-mode/.test(flat.mode) && flat.seek === before.seek && flat.route === before.route, JSON.stringify(flat))
      await page.evaluate(() => (window.webgl = false))
      await again.click()
      await again.waitFor()
      check('仍失败时按钮还在', true)
      await page.evaluate(() => (window.webgl = true))
      await again.click()
      await settle(page)
      check('点按钮恢复原画面', (await alive(page)) && !same(before, await state(page)), same(before, await state(page)))
      check('提示收起', !(await again.count()) || !(await again.isVisible()))
    })
    await page.context().close()
  }
  const page = await open()
  const check = job(rows, '播放中')
  await guard(check, async () => {
    await visit(page, 'r/jiuxi/')
    await page.click('[data-act=play]')
    await page.waitForTimeout(500)
    await lose(page)
    await page.waitForTimeout(800)
    const was = Number(await page.inputValue('#seek'))
    const drawn = await page.evaluate(async () => {
      let n = 0
      const clear = CanvasRenderingContext2D.prototype.clearRect
      CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas.id === 'track') n++; return clear.apply(this, a) }
      for (let i = 0; i < 30; i++) await new Promise(requestAnimationFrame)
      CanvasRenderingContext2D.prototype.clearRect = clear
      return n
    })
    check('恢复后继续播放', Number(await page.inputValue('#seek')) > was)
    check('每帧只画一次', drawn > 0 && drawn <= 31, drawn)
    // 切到后台时丢失，回来才重建。
    const hide = (hidden) => page.evaluate((hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, hidden)
    await visit(page, 'r/jiuxi/?at=0.4')
    const before = await state(page)
    await hide(true)
    await lose(page)
    await page.waitForTimeout(200)
    check('后台不重建', !(await alive(page)))
    await hide(false)
    await settle(page)
    check('回来后恢复', (await alive(page)) && !same(before, await state(page)), same(before, await state(page)))
  })
  await page.context().close()
  // 帧率低：只降地形画布，线路画布和按钮不变。
  const weak = await open(at(390, 844), { script: () => { const raf = requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => setTimeout(() => raf(f), window.lag ?? 0) } })
  const low = job(rows, '低帧率')
  await guard(low, async () => {
    await visit(weak, 'r/jiuxi/')
    const size = () => weak.evaluate(() => ['#land', '#track'].map((s) => document.querySelector(s).width))
    const [land, track] = await size()
    await weak.evaluate(() => (window.lag = 70))
    await weak.click('[data-act=play]')
    await weak.waitForFunction((w) => document.querySelector('#land').width < w, land)
    const now = await size()
    low('地形降低、线路仍清晰', now[0] < land && now[1] === track, now.join())
  })
  await weak.context().close()
  report('3D 恢复', rows)
}
async function slow() {
  const rows = []
  const run = (name, path, pattern, how, task) => (async () => {
    const page = await open(at(360, 640))
    const check = job(rows, name)
    await guard(check, async () => {
      let broken = true
      await page.route(pattern, (r) => (!broken ? r.fallback() : how === '断网' ? r.abort('internetdisconnected') : new Promise(() => {})))
      await page.goto(site + path)
      await task(page, check, () => (broken = false))
      await page.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 80 })
    })
    await page.context().close()
  })()
  const words = async (page, check) => {
    check('说明完整', (await page.locator('#route h1').innerText()) === '九溪十八涧' && (await page.locator('.stats').innerText()).includes('1.7') && /仅供预览，不能用于导航/.test(await page.locator('footer').innerText()))
  }
  const terrain = (hint) => async (page, check, fix) => {
    const retry = page.locator('#status button')
    await retry.waitFor({ timeout: 14000 })
    check('有提示', hint.test(await page.locator('#status').innerText()), await page.locator('#status').innerText())
    await words(page, check)
    const box = await retry.boundingBox()
    check('重试够大', box.width >= 44 && box.height >= 44, JSON.stringify(box))
    fix()
    await retry.click()
    await ready(page)
    check('重试后回到链接位置', (await page.inputValue('#seek')) === '400', await page.inputValue('#seek'))
  }
  const photo = async (page, check, fix) => {
    const hint = page.locator('.load-state', { hasText: '重试' })
    await hint.waitFor({ timeout: 14000 })
    check('站点说明还在', /km/.test(await page.locator('.station').innerText()))
    const box = await hint.boundingBox()
    check('重试够大', box.width >= 44 && box.height >= 44, JSON.stringify(box))
    fix()
    await hint.click()
    await page.locator('.vista img:visible').waitFor()
    check('重试成功', true)
  }
  await Promise.all([
    run('地形断网', 'r/jiuxi/?at=0.4', /\.bin$/, '断网', terrain(/没有载入|失败/)),
    run('地形慢网', 'r/jiuxi/?at=0.4', /\.bin$/, '慢', terrain(/较慢/)),
    run('照片断网', 'r/jiuxi/?view=real&spot=3', /\/views\/(?!small).*\.webp$/, '断网', photo),
    run('照片慢网', 'r/jiuxi/?view=real&spot=3', /\/views\/(?!small).*\.webp$/, '慢', photo),
    run('近景断网', 'r/jiuxi/', /\/terrain\//, '断网', async (page, check, fix) => {
      await ready(page)
      await page.click('[data-act=in]')
      const retry = page.locator('.notice button', { hasText: '重试' })
      await retry.waitFor()
      await words(page, check)
      fix()
      await retry.click()
      await retry.waitFor({ state: 'hidden' })
      check('重试成功', true)
    }),
    run('全景断网', 'r/jiuxi/?view=360&spot=1', /不拦截/, '断网', async (page, check) => {
      await page.locator('dialog.hosted[open]').waitFor()
      await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }))
      await page.click('.retry')
      await settle(page)
      check('写明断网', /没有网络/.test(await page.locator('.host-meta [role=status]').innerText()), await page.locator('.host-meta').innerText())
      check('站名和里程还在', /km/.test(await page.locator('.host-distance').innerText()))
    }),
  ])
  report('慢网与断网', rows)
}
async function bare() {
  const rows = []
  for (const id of ['jiuxi', 'tiger-leaping-gorge']) {
    const page = await open(at(360, 640), { webgl: false })
    const check = job(rows, trail(id).name)
    await guard(check, async () => {
      await visit(page, `r/${id}/?at=0.4`)
      check('平面图模式', /flat-mode/.test((await state(page)).mode))
      check('进度正确', (await page.inputValue('#seek')) === '400')
      const shades = await page.locator('#track').evaluate((c) => new Set(c.getContext('2d').getImageData(c.width / 2 - 60, c.height / 2 - 60, 120, 120).data).size)
      check('画出了地面', shades > 30, shades)
      check('没有外部请求', !page.outside.length, page.outside.join())
      await page.screenshot({ path: join(out, `无WebGL-${id}.jpg`), type: 'jpeg', quality: 80 })
    })
    await page.context().close()
  }
  report('没有 WebGL', rows)
}
// 从中心向四边逐像素量真正归按钮自己的范围。
const reach = (page) => page.evaluate(() => {
  const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('#app')
  return [...root.querySelectorAll('button')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.disabled && !e.closest('footer')).flatMap((e) => {
    const b = e.getBoundingClientRect(), strip = e.closest('.strip,.host-stops')?.getBoundingClientRect()
    if (strip && (b.left < strip.left - 1 || b.right > strip.right + 1)) return []
    const own = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && e.contains(h) }
    const x = Math.floor(b.x + b.width / 2) + 0.5, y = Math.floor(b.y + b.height / 2) + 0.5
    const go = (dx, dy) => { let n = 0; while (n < 900 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
    const w = own(x, y) ? go(-1, 0) + go(1, 0) + 1 : 0, h = own(x, y) ? go(0, -1) + go(0, 1) + 1 : 0
    return w < 44 || h < 44 ? [`${e.ariaLabel || e.innerText.trim()} ${w}×${h}`] : []
  })
})
const clashes = (page, selectors) => page.evaluate((selectors) => {
  const root = document.querySelector('dialog[open]') ?? document
  const boxes = selectors.flatMap((s) => [...root.querySelectorAll(s)].map((e) => [s, e.getBoundingClientRect()])).filter(([, r]) => r.width && r.height)
  const off = boxes.filter(([, r]) => r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5).map(([s]) => s + ' 出屏')
  return [...off, ...boxes.flatMap(([s, a], i) => boxes.slice(i + 1).filter(([, b]) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 1 && a.bottom - 1 > b.top).map(([o]) => s + '×' + o))]
}, selectors)
async function layout() {
  const rows = []
  const heights = {}
  await Promise.all(small.map(async ([w, h]) => {
    const page = await open(at(w, h))
    const size = `${w}×${h}`
    for (const id of ['jiuxi', 'xiongying', 'badu-ginkgo', 'badu-wulong', 'mont-blanc', 'yubeng']) {
      const check = job(rows, `${size} 路线 ${trail(id).name}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        const bad = await reach(page)
        check('按钮够大', !bad.length, bad.join('、'))
        const hit = await clashes(page, ['header', '.switch', '.lens button', '.place', '#route h1', '.range', '.gap', '.pair', '.stats', '.actions button', '#controls', '#profile'])
        check('不重叠', !hit.length, hit.join('、'))
        await page.screenshot({ path: join(out, `${size}-路线-${id}.jpg`), type: 'jpeg', quality: 80 })
      })
    }
    for (const id of ['jiuxi', 'xiongying'])
      for (const [view, spot] of [['360', '1'], ['360', '2'], ['real', '3']])
        for (const linked of [true, false]) {
          const check = job(rows, `${size} ${trail(id).name} ${view} ${spot}${linked ? '' : ' 站内打开'}`)
          await guard(check, async () => {
            await visit(page, linked ? `r/${id}/?view=${view}&spot=${spot}` : `r/${id}/`)
            if (!linked) await page.click(`[data-act=${view === '360' ? 'panoramas' : 'real'}]`)
            await page.locator('dialog.hosted[open],dialog.real[open]').waitFor()
            if (view === 'real') await page.locator('.load-state').waitFor({ state: 'hidden' })
            await settle(page)
            const bad = await reach(page)
            check('按钮够大', !bad.length, bad.join('、'))
            const parts = view === '360'
              ? ['.host-origin', '.facts', '.switch-photos', '.host-player', '.host-valley', '.host-title', '.host-distance', '.host-counter', '.locate', '.share-spot', '.report-spot', '.reply-spot', '.prior', '.following', '.host-stops', '.host-meta [role=status]', '.caution', '.retry']
              : ['.facts', '.station', '.locate', '.share-spot', '.reply-spot', '.view-controls', '.credit', '.fit', '.to-tours']
            const hit = await clashes(page, parts)
            check('不重叠', !hit.length, hit.join('、'))
            if (view === '360') {
              // 藏起报告或回话按钮，画面、翻站按钮和站名列表的大小都不变。
              const shifted = await page.evaluate(() => ['.report-spot', '.reply-spot'].filter((s) => {
                const size = () => ['.host-player', '.host-panel', '.host-stops', '.prior', '.following', '.locate'].map((x) => { const b = document.querySelector(x).getBoundingClientRect(); return [b.width, b.height].join() }).join(' ')
                const e = document.querySelector('dialog[open] ' + s), full = size()
                e.style.display = 'none'
                const without = size()
                e.style.display = ''
                return full !== without
              }))
              check('增减按钮不挤画面', !shifted.length, shifted.join())
              const cut = await page.locator('.host-title').evaluate((e) => e.scrollWidth > e.clientWidth + 1 || !e.innerText.trim())
              check('站名完整', !cut)
              const tall = Math.round((await page.locator('.host-player').boundingBox()).height)
              ;(heights[size] ??= []).push(tall)
              // V3 在同一尺寸、从链接打开时量到的高度。
              const least = { '360×640': 243, '320×568': id === 'jiuxi' ? 155 : 163, '667×375': 183, '740×360': 168, '568×320': 128 }[size]
              check('画面比 V3 高', tall > least, `${least}→${tall}`)
            }
            await page.screenshot({ path: join(out, `${size}-${id}-${view}-${spot}-${linked}.jpg`), type: 'jpeg', quality: 80 })
          })
        }
    await page.context().close()
  }))
  console.log('全景画面高度', JSON.stringify(heights))
  report('矮屏', rows)
}
// 起终点标签不压线路，不碰按钮。
async function labels() {
  const rows = []
  const script = () => {
    const line = Path2D.prototype.lineTo, move = Path2D.prototype.moveTo
    const add = (p, x, y) => (p.points ??= []).push([x, y])
    Path2D.prototype.lineTo = function (x, y) { add(this, x, y); return line.call(this, x, y) }
    Path2D.prototype.moveTo = function (x, y) { add(this, x, y); return move.call(this, x, y) }
    const proto = CanvasRenderingContext2D.prototype, { clearRect, roundRect, stroke, fillText } = proto
    proto.clearRect = function (...a) { if (this.canvas.id === 'track') window.drawn = { line: [], boxes: [], words: [] }; return clearRect.apply(this, a) }
    proto.roundRect = function (x, y, w, h, r) { if (h > 24) window.drawn?.boxes.push([x, y, w, h]); return roundRect.call(this, x, y, w, h, r) }
    proto.fillText = function (s, ...a) { window.drawn?.words.push(s); return fillText.call(this, s, ...a) }
    proto.stroke = function (p) { if (p?.points?.length > window.drawn?.line.length) window.drawn.line = p.points; return p ? stroke.call(this, p) : stroke.call(this) }
  }
  await Promise.all(small.map(async ([w, h]) => {
    const page = await open(at(w, h), { script })
    for (const id of ['jiuxi', 'xiongying', 'badu-ginkgo', 'badu-wulong', 'mont-blanc', 'yubeng', 'lantau', 'huangshan']) {
      const check = job(rows, `${w}×${h} ${trail(id).name}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        const got = await page.evaluate(() => {
          const { line, boxes, words } = window.drawn
          const pressed = boxes.filter(([x, y, w, h]) => line.some((p, i) => {
            const q = line[i + 1] ?? p
            return Array.from({ length: 9 }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / 8, p[1] + ((q[1] - p[1]) * k) / 8]).some(([a, b]) => a > x && a < x + w && b > y && b < y + h)
          })).length
          const covered = boxes.filter(([x, y, w, h]) => [...document.querySelectorAll('.lens button,article,#controls,.switch,header')].some((e) => { const b = e.getBoundingClientRect(); return b.left < x + w && b.right > x && b.top < y + h && b.bottom > y })).length
          return { pressed, covered, count: boxes.length, words }
        })
        check('不压线', got.count && !got.pressed, JSON.stringify(got))
        check('不碰按钮文字', !got.covered, JSON.stringify(got))
      })
    }
    await page.context().close()
  }))
  report('起终点标签', rows)
}
const list = (page) => page.evaluate(() => ({ q: document.querySelector('#q')?.value, city: document.querySelector('#city')?.value, count: document.querySelectorAll('.entry').length, scroll: Math.round(document.querySelector('.results')?.scrollTop ?? -1) }))
async function back() {
  const rows = []
  for (const [size, options] of [['手机', at(360, 640)], ['桌面', { viewport: { width: 1280, height: 800 } }]])
    for (const way of ['关闭按钮', 'Esc', '地图上看这里', '开两次', '刷新后关']) {
      const page = await open(options)
      const check = job(rows, `${size} ${way}`)
      await guard(check, async () => {
        await page.goto(site + '?collection=jzh&province=浙江&city=杭州')
        await page.locator('dialog.library[open]').waitFor()
        await page.locator('.results').evaluate((e) => (e.scrollTop = 40))
        await page.waitForTimeout(100)
        const before = await list(page)
        // 直接触发点击，避免测试工具为露出整行而自己滚动清单。
        await page.locator('.entry[data-id=jiuxi]').evaluate((e) => e.click())
        await page.waitForURL((u) => u.searchParams.get('trail') === 'jiuxi')
        await ready(page)
        const viewer = page.locator('dialog.real[open]')
        for (let i = 0; i < (way === '开两次' ? 2 : 1); i++) {
          await page.click('[data-act=real]')
          await viewer.waitFor()
          if (way === '刷新后关') { await page.reload(); await viewer.waitFor() }
          if (way === 'Esc') await page.keyboard.press('Escape')
          else await page.click(way === '地图上看这里' ? '.locate' : '.real .leave')
          await viewer.waitFor({ state: 'detached' })
        }
        check('关掉后地址是路线页', !new URL(page.url()).searchParams.has('view'), page.url())
        await page.goBack()
        await page.locator('dialog.library[open]').waitFor({ timeout: 3000 })
        const after = await list(page)
        check('后退一次回到原清单', JSON.stringify(before) === JSON.stringify(after), JSON.stringify([before, after]))
      })
      await page.context().close()
    }
  const page = await open(at(360, 640))
  const check = job(rows, '深链')
  await guard(check, async () => {
    await visit(page, 'r/jiuxi/?view=real&spot=3')
    await page.click('.real .leave')
    await settle(page)
    const where = await page.inputValue('#seek')
    check('退出停在这一站', Number(where) > 0 && !page.url().includes('view='), page.url())
    await page.reload()
    await ready(page)
    check('刷新仍在原处', (await page.inputValue('#seek')) === where)
    check('没有多余历史', (await page.evaluate(() => history.length)) <= 3)
  })
  await page.context().close()
  report('返回清单', rows)
}
// 实景往返 120 次，镜头和里程不变。
async function trips() {
  const rows = []
  await Promise.all(['jiuxi', 'xiongying', 'mont-blanc'].map(async (id) => {
    const page = await open(at(360, 740))
    await visit(page, `r/${id}/`)
    await page.click('[data-act=in]')
    await page.waitForLoadState('networkidle')
    for (let i = 0; i < 40; i++) {
      const check = job(rows, `${trail(id).name} ${i + 1}`)
      await guard(check, async () => {
        const f = ((i * 37) % 97) / 100
        await seek(page, f)
        await page.locator('#track').focus()
        await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowUp')
        await settle(page)
        const before = await state(page)
        await page.click(`[data-act=${i % 4 === 1 && id !== 'mont-blanc' ? 'panoramas' : 'real'}]`)
        await page.locator('dialog.real[open],dialog.hosted[open]').waitFor()
        if (i % 3 === 2) await page.goBack()
        else await page.click('dialog[open] .leave')
        await page.locator('dialog[open]').waitFor({ state: 'detached' })
        await settle(page)
        const now = Number(new URL(page.url()).searchParams.get('at'))
        const off = Math.abs(now - f) * trail(id).length
        check('原处原镜头', !same(before, await state(page)) && off <= 10, same(before, await state(page)) + ` ${off.toFixed(1)} 米`)
      })
    }
    await page.context().close()
  }))
  report('往返120次', rows)
}

const jobs = { load, photo, still, recover, slow, bare, layout, labels, back, trips }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs)) await jobs[name.split(':')[0]](...name.split(':').slice(1))
} finally {
  await browser.close()
  server?.close()
}
assert.equal(failures.length, 0, '\n' + failures.join('\n'))
console.log('全部通过，输出在', out)

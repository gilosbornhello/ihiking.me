// 我的形象、智能成片、保存视频，以及新入口旁的标签避让。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/movie.mjs [labels avatar movie auto refuse]
// 只查一种宽度的标签：labels:320。各项互不依赖，可以分开同时跑
// 不给 SITE 时脚本自己临时读取 dist，跑完即关。不给 OUT 时写到 OSSTACK_SCRATCH_ROOT。
// 换浏览器：ENGINE=webkit。安卓外观：DEVICE=android（Chrome 内核 + Pixel 屏幕与 UA，不等于真机）。
// 头像由画布现场合成，不读磁盘照片。系统分享一律用替身，不会真的打开或外发。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices, webkit } from 'playwright'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-movie')
mkdirSync(out, { recursive: true })
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain' }
// 与发布时相同的要求：没有内联脚本和 eval，视频只来自本页。
const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:"
let server
if (!process.env.SITE) {
  server = createServer((req, res) => {
    let file = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-security-policy': policy }).end(readFileSync(file))
  })
  await new Promise((go) => server.listen(0, '127.0.0.1', go))
}
const site = process.env.SITE || `http://127.0.0.1:${server.address().port}/`
const safari = process.env.ENGINE === 'webkit'
const browser = safari ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'] })
const failures = []
const check = (name, ok, detail = '') => {
  if (!ok) failures.push(name + ' ' + detail)
  console.log(ok ? '通过' : '失败', name, ok ? '' : detail)
}
const at = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
const phone = process.env.DEVICE === 'android' ? devices['Pixel 7'] : at(390, 844)
async function open(options = phone, script) {
  const context = await browser.newContext({ ...options, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.outside = []
  await context.route((u) => !u.href.startsWith(site) && !/^(blob|data):/.test(u.href), (r) => {
    page.outside.push(r.request().url())
    return r.abort()
  })
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  if (script) await context.addInitScript(script)
  return page
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
async function visit(page, path) {
  await page.goto('about:blank')
  await page.goto(site + path)
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
  await settle(page)
}

// 两种入口都查：/r/ 先用轻地形，旧根地址直接用完整地形，标签位置不同。
async function labels(only = '') {
  const script = () => {
    const proto = CanvasRenderingContext2D.prototype, { clearRect, roundRect, fillText } = proto
    let box
    proto.clearRect = function (...a) { if (this.canvas.id === 'track') window.labels = {}; return clearRect.apply(this, a) }
    proto.roundRect = function (x, y, w, h, r) { box = [x, y, w, h]; return roundRect.call(this, x, y, w, h, r) }
    proto.fillText = function (s, ...a) { if (this.canvas.id === 'track' && box) window.labels[s] = box; return fillText.call(this, s, ...a) }
  }
  await Promise.all([[320, 568], [360, 640], [390, 844], [568, 320], [768, 1024]].filter(([w]) => !only || w === Number(only)).map(async ([w, h]) => {
    const page = await open(at(w, h), script)
    for (const id of ['xiongying', 'jiuxi', 'badu-ginkgo', 'badu-wulong', 'yubeng'])
      for (const path of [`?trail=${id}`, `r/${id}/`]) {
        await visit(page, path)
        const got = await page.evaluate(() => {
          const boxes = (l) => l.flatMap((s) => [...document.querySelectorAll(s)].map((e) => [s + (e.dataset.act ? '=' + e.dataset.act : ''), e.getBoundingClientRect()])).filter(([, r]) => r.width)
          const cross = (r, x, y, w, h) => r.left < x + w - 0.5 && r.right > x + 0.5 && r.top < y + h - 0.5 && r.bottom > y + 0.5
          const hits = Object.entries(window.labels).flatMap(([name, b]) => boxes(['.lens button', '.switch', '#controls>*', '#mapScale', '.place', 'h1']).filter(([, r]) => cross(r, ...b)).map(([s]) => name + '×' + s))
          const all = boxes(['.lens button', '.switch', '#controls>*', '.place', '#route h1', '.range', '.gap', '.pair', '.stats', '.actions button', 'header', '#mapScale'])
          for (const [i, [s, a]] of all.entries()) for (const [o, b] of all.slice(i + 1)) if (cross(a, b.x, b.y, b.width, b.height)) hits.push(s + '×' + o)
          for (const [s, r] of all) if (r.right > innerWidth + 0.5 || r.left < 0) hits.push(s + ' 出屏')
          for (const act of ['me', 'movie']) {
            const e = document.querySelector(`[data-act=${act}]`), r = e?.getBoundingClientRect()
            if (!r?.width) { hits.push('没有入口 ' + act); continue }
            const x = Math.floor(r.x + r.width / 2) + 0.5, y = Math.floor(r.y + r.height / 2) + 0.5
            const reach = (dx, dy) => { let n = 0; while (n < 300 && e.contains(document.elementFromPoint(x + dx * (n + 1), y + dy * (n + 1)))) n++; return n }
            const size = [reach(-1, 0) + reach(1, 0) + 1, reach(0, -1) + reach(0, 1) + 1]
            if (Math.min(...size) < 44) hits.push(act + ' 热区 ' + size.join('×'))
          }
          return { hits, names: Object.keys(window.labels) }
        })
        check(`标签 ${w}×${h} /${path}`, got.names.length && !got.hits.length, got.names.join() + ' ' + got.hits.join('、'))
        if (id === 'xiongying') await page.screenshot({ path: join(out, `标签-${w}x${h}-${path.startsWith('r') ? 'r' : '根'}.png`) })
      }
    await page.context().close()
  }))
}

// 程序合成的几何头像：左半蓝、右半红、中间白色竖条，下方黄色嘴巴。带一段假的拍摄信息。
const portrait = (page, kind = 'image/jpeg') => page.evaluate(async (kind) => {
  const c = document.createElement('canvas')
  c.width = 900; c.height = 1200
  const x = c.getContext('2d')
  x.fillStyle = '#1540ff'; x.fillRect(0, 0, 450, 1200)
  x.fillStyle = '#ff1030'; x.fillRect(450, 0, 450, 1200)
  x.fillStyle = '#fff'; x.fillRect(400, 200, 100, 420)
  x.fillStyle = '#ffe000'; x.fillRect(260, 640, 380, 100)
  const b = new Uint8Array(await (await new Promise((r) => c.toBlob(r, kind, 0.9))).arrayBuffer())
  const note = new TextEncoder().encode('Exif\0\0GPS-SECRET-31.67,120.69')
  const n = note.length + 2
  return [...b.slice(0, 2), 255, 225, n >> 8, n & 255, ...note, ...b.slice(2)]
}, kind)
const choose = async (page, buffer, name = '私人照片-31.67.jpg', mimeType = 'image/jpeg') => {
  await page.locator('.studio .file').setInputFiles({ name, mimeType, buffer: Buffer.from(buffer) })
}
const said = (page, words) => page.waitForFunction((w) => new RegExp(w).test(document.querySelector('.studio-state,.film-state')?.textContent ?? ''), words)
// 截图里蓝、红、黄、白各占多少像素。
const tones = (page, png) => page.evaluate(async (data) => {
  const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]))
  const c = new OffscreenCanvas(image.width, image.height), x = c.getContext('2d')
  x.drawImage(image, 0, 0)
  const { data: d } = x.getImageData(0, 0, c.width, c.height)
  const n = { blue: 0, red: 0, yellow: 0, coat: 0, lime: 0, blueX: 0, redX: 0, coatX: 0, coatTop: 1e9, coatLow: 0 }
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]], at = (i / 4) % c.width
    if (b > 130 && b > r * 2 && b > g * 1.6) { n.blue++; n.blueX += at }
    if (r > 140 && r > g * 2.6 && r > b * 2) { n.red++; n.redX += at }
    if (r > 150 && g > 120 && b < 90) n.yellow++
    if (r > 170 && g > 215 && b < 150) n.lime++
    // 第三种衣服：松针绿。照片里的树林没有这么纯。
    if (g > 110 && g > r * 2 && g > b * 1.45) { const y = Math.floor(i / 4 / c.width); n.coat++; n.coatX += at; n.coatTop = Math.min(n.coatTop, y); n.coatLow = Math.max(n.coatLow, y) }
  }
  return { ...n, blueX: n.blueX / n.blue, redX: n.redX / n.red, coatX: n.coatX / n.coat, width: c.width, size: d.length / 4 }
}, png.toString('base64'))
async function dressUp(page) {
  await page.click('[data-act=me]')
  await page.locator('.studio[open]').waitFor()
  await choose(page, await portrait(page))
  await said(page, '拖动圆形')
  await page.click('.studio [data-key=coat] button:nth-child(3)')
}
async function avatar() {
  const page = await open()
  await visit(page, '?trail=xiongying')
  const early = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /film|studio|avatar/.test(n)))
  check('形象 不用时不载入', !early.length, early.join())
  await dressUp(page)
  await page.locator('.mirror [data-turn="0"]').click()
  await page.waitForTimeout(400)
  const front = await page.locator('.mirror canvas').screenshot({ path: join(out, '形象-正面.png') })
  const a = await tones(page, front)
  check('形象 正面看得到脸，左右没有反', a.blue > 300 && a.red > 300 && a.yellow > 40 && a.blueX < a.redX, JSON.stringify(a))
  await page.locator('.mirror [data-turn="3.14"]').click()
  await page.waitForTimeout(400)
  const b = await tones(page, await page.locator('.mirror canvas').screenshot({ path: join(out, '形象-背面.png') }))
  check('形象 背包有同一徽章', b.blue > 100 && b.red > 100 && b.blueX < b.redX, JSON.stringify(b))
  await page.screenshot({ path: join(out, '形象-窗口.png') })
  const before = await page.locator('.crop').evaluate((c) => c.toDataURL())
  await page.locator('.framing [name=zoom]').evaluate((e) => { e.value = 2; e.dispatchEvent(new Event('input', { bubbles: true })) })
  check('形象 取景可调', (await page.locator('.crop').evaluate((c) => c.toDataURL())) !== before)
  await page.locator('.framing [name=zoom]').evaluate((e) => { e.value = 1; e.dispatchEvent(new Event('input', { bubbles: true })) })
  const small = await page.evaluate(() => [...document.querySelectorAll('.studio button,.studio .framing input')].filter((e) => e.checkVisibility()).map((e) => [e.ariaLabel || e.textContent, e.offsetWidth, e.offsetHeight]).filter(([, w, h]) => w < 44 || h < 44).filter(([n]) => n !== '关闭'))
  check('形象 按钮够大', !small.length, JSON.stringify(small))
  await page.click('.studio .use')
  await said(page, '已换上')
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }))
  const inner = await page.evaluate(() => atob(JSON.parse(localStorage.getItem('ihiking:avatar:1')).picture.split(',')[1]))
  check('形象 只存小图，没有文件名和拍摄信息', stored.length < 120000 && !/私人照片|31\.67/.test(stored) && !/GPS-SECRET|Exif/.test(inner), stored.length)
  for (const [name, buffer, type, words] of [['坏图', [1, 2, 3], 'image/png', '读不出'], ['文件', [1], 'application/pdf', '不是图片'], ['过大', Buffer.alloc(20 * 1024 * 1024 + 1), 'image/jpeg', '20 MB']]) {
    await choose(page, buffer, name, type)
    check('形象 ' + name + '有反馈', await said(page, words).then(() => true, () => false))
  }
  await page.locator('.studio .file').evaluate((e) => e.dispatchEvent(new Event('cancel')))
  check('形象 取消有反馈', await said(page, '没有选择').then(() => true, () => false))
  await page.click('.studio [data-act=close]')
  await page.reload()
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.click('[data-act=play]')
  await page.waitForTimeout(2500)
  await page.click('[data-act=play]')
  await settle(page)
  await page.screenshot({ path: join(out, '形象-行走.png') })
  // 藏起平面标记层，只量 3D 人物自己身上的颜色。镜头转到看得见背包和正面的几个方向。
  const best = { blue: 0, red: 0, coat: 0 }
  for (let i = 0; i < 6; i++) {
    await page.locator('#track').focus()
    for (let k = 0; k < 7; k++) await page.keyboard.press('ArrowRight')
    for (let k = 0; k < 6; k++) await page.keyboard.press('ArrowUp')
    await settle(page)
    await page.locator('#track').evaluate((e) => (e.style.opacity = 0))
    const n = await tones(page, await page.screenshot({ path: join(out, `形象-行走-3D-${i}.png`), clip: { x: 60, y: 200, width: 270, height: 260 } }))
    await page.locator('#track').evaluate((e) => (e.style.opacity = ''))
    for (const k of Object.keys(best)) best[k] = Math.max(best[k], n[k])
  }
  check('形象 刷新后行走时，3D 人物身上仍是自己的头像和衣服', best.blue > 60 && best.red > 60 && best.coat > 200, JSON.stringify(best))
  const link = page.url()
  check('形象 不进地址', !/avatar|data:|coat/.test(link) && link.length < 200, link)
  await page.click('[data-act=me]')
  await page.click('.studio .clear')
  await said(page, '已清除')
  check('形象 彻底清除', (await page.evaluate(() => localStorage.length)) === 0)
  check('形象 没有外部请求', !page.outside.length, page.outside.join())
  await page.context().close()
  const shut = await open(phone, () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await visit(shut, '?trail=xiongying')
  await dressUp(shut)
  await shut.click('.studio .use')
  check('形象 私密模式说明不能保存', await said(shut, '不允许保存').then(() => true, () => false))
  await shut.context().close()
}

const finished = (page) => page.locator('.film .keep').waitFor({ timeout: 60000 })
const place = (page) => page.evaluate(() => ({ url: location.href, seek: document.querySelector('#seek').value, yaw: document.querySelector('#needle').style.transform, scale: document.querySelector('#mapScale').textContent + document.querySelector('#mapScale').style.width, mode: document.querySelector('#atlas').className }))
// 真实生成一段，下载到 OUT，再从文件解码四帧。分享用替身，只记录收到什么。
async function movie(id = 'xiongying') {
  const page = await open(phone, () => {
    window.sent = []
    window.answer = 'AbortError'
    navigator.canShare = ({ files }) => files?.length === 1
    navigator.share = async (d) => { window.sent.push({ keys: Object.keys(d), name: d.files[0].name, type: d.files[0].type, size: d.files[0].size }); if (window.answer) throw new DOMException('', window.answer) }
  })
  await visit(page, `?trail=${id}&at=0.300000`)
  await dressUp(page)
  await page.click('.studio .use')
  await said(page, '已换上')
  await page.click('.studio [data-act=close]')
  await page.locator('#track').focus()
  await page.keyboard.press('ArrowLeft')
  await settle(page)
  const before = await place(page)
  await page.click('[data-act=movie]')
  await page.click('.film .make')
  await page.locator('.film .halt').waitFor()
  await page.waitForFunction(() => document.querySelector('.film progress').value > 8)
  await page.click('.film .halt')
  await said(page, '已取消')
  check('成片 可以取消，取消后没有文件', !(await page.locator('.film .keep').isVisible()))
  await page.click('.film .make')
  await page.waitForFunction(() => document.querySelector('.film progress').value > 40)
  await page.screenshot({ path: join(out, `成片-${id}-生成中.png`) })
  await finished(page)
  const words = await page.locator('.film-state').innerText()
  const mp4 = await page.evaluate(() => MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01F'))
  check('成片 支持时用 MP4 H.264', !mp4 || /MP4 · H\.264/.test(words), words)
  check('成片 写明本机聚类和理由', /本机聚类/.test(await page.locator('.why').innerText()) && (await page.locator('.picks li').count()) === 3)
  await page.screenshot({ path: join(out, `成片-${id}-完成.png`) })
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('.film .load')])
  const path = join(out, download.suggestedFilename())
  await download.saveAs(path)
  const bytes = readFileSync(path)
  const webm = path.endsWith('.webm')
  check('成片 真实文件', bytes.length > 300000 && (webm ? bytes.readUInt32BE(0) === 0x1a45dfa3 : bytes.toString('latin1', 4, 8) === 'ftyp'), bytes.length)
  // 新页面只读这个文件，与生成时的页面无关。
  const look = await open()
  await look.route('**/check.html', (r) => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#000"><video muted playsinline style="height:844px"></video>' }))
  await look.route('**/check.media', (r) => r.fulfill({ contentType: webm ? 'video/webm' : 'video/mp4', body: bytes }))
  await look.goto(site + 'check.html')
  const info = await look.evaluate(async () => {
    const v = document.querySelector('video')
    const blob = await (await fetch('/check.media')).blob()
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(Error('不能解码')); v.src = URL.createObjectURL(blob) })
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e6; await new Promise((r) => (v.onseeked = r)) }
    return { width: v.videoWidth, height: v.videoHeight, seconds: Number.isFinite(v.duration) ? v.duration : v.currentTime }
  })
  check('成片 竖屏、清晰、10 到 16 秒', info.width >= 540 && info.height >= 960 && Math.abs(info.width / info.height - 9 / 16) < 0.01 && info.seconds >= 10 && info.seconds <= 16, JSON.stringify(info))
  const prints = []
  for (const [name, time] of [['开头', 0.6], ['跟拍', 5], ['中段', 7.8], ['全线', info.seconds - 0.4]]) {
    const data = await look.evaluate(async (time) => {
      const v = document.querySelector('video')
      v.currentTime = time
      await new Promise((r) => (v.onseeked = r))
      const c = document.createElement('canvas')
      c.width = v.videoWidth; c.height = v.videoHeight
      c.getContext('2d').drawImage(v, 0, 0)
      return c.toDataURL('image/png').split(',')[1]
    }, time)
    const png = Buffer.from(data, 'base64')
    writeFileSync(join(out, `帧-${id}-${name}.png`), png)
    prints.push(data)
    const n = await tones(look, png)
    if (name === '开头') check('成片 开头近景认得出脸', n.blue > n.size * 0.004 && n.red > n.size * 0.004 && n.blueX < n.redX, JSON.stringify(n))
    if (name === '跟拍' || name === '中段') check(`成片 ${name}人物在画面中间且够大`, n.coat > n.size * 0.004 && Math.abs(n.coatX / n.width - 0.5) < 0.15, JSON.stringify(n))
    if (name === '全线') check('成片 收尾看得到整条路线', n.lime > n.size * 0.004, JSON.stringify(n))
    console.log(name, JSON.stringify(n))
  }
  check('成片 四帧各不相同', new Set(prints).size === 4)
  await look.context().close()
  await page.click('.film .save')
  await page.waitForFunction(() => /视频还在这里/.test(document.querySelector('.how').textContent))
  await page.evaluate(() => (window.answer = 'NotAllowedError'))
  await page.click('.film .save')
  await page.waitForFunction(() => /没有打开/.test(document.querySelector('.how').textContent))
  await page.evaluate(() => (window.answer = ''))
  await page.click('.film .save')
  await page.waitForFunction(() => /以系统提示和相册为准/.test(document.querySelector('.how').textContent))
  const sent = await page.evaluate(() => window.sent)
  check('成片 只在点击时交出这一个文件', sent.length === 3 && sent.every((s) => s.keys.join() === 'files' && s.size === bytes.length), JSON.stringify(sent))
  await page.click('.film [data-act=close]')
  await settle(page)
  const after = await place(page)
  check('成片 地图位置和镜头不变', JSON.stringify(before) === JSON.stringify(after), JSON.stringify([before, after]))
  check('成片 没有外部请求', !page.outside.length, page.outside.join())
  await page.context().close()
}
// 自动成片：真的播完才触发，一次。拖动、刷新到终点都不触发。
async function auto() {
  const page = await open()
  await visit(page, '?trail=xiongying')
  await page.click('[data-act=movie]')
  await page.locator('.film .auto').click()
  await page.click('.film [data-act=close]')
  const films = () => page.locator('.film').count()
  const end = () => page.locator('#seek').evaluate((e) => { e.value = 1000; e.dispatchEvent(new Event('input', { bubbles: true })) })
  await end()
  await page.waitForTimeout(800)
  check('自动 拖到终点不触发', !(await films()))
  await page.reload()
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.waitForTimeout(800)
  check('自动 刷新在终点不触发', (await page.inputValue('#seek')) === '1000' && !(await films()))
  // 从头播放。4 倍速约 13 秒。
  await page.click('[data-act=play]')
  while (!/^4/.test(await page.locator('[data-act=rate]').innerText())) await page.click('[data-act=rate]')
  await page.locator('.film[open]').waitFor({ timeout: 40000 })
  await page.locator('.film .halt').waitFor()
  check('自动 播完后开始合成', (await page.inputValue('#seek')) === '1000')
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  check('自动 切后台安全停止', await said(page, '切到后台|后台').then(() => true, () => false))
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  await page.click('.film [data-act=close]')
  await page.waitForTimeout(800)
  check('自动 只触发一次', !(await films()))
  await page.context().close()
}
// 不支持的分支：没有录制能力、没有 3D、不能分享文件。
async function refuse() {
  const run = async (name, script, words) => {
    const page = await open(phone, script)
    await visit(page, '?trail=xiongying')
    await page.click('[data-act=movie]')
    await page.click('.film .make')
    check('降级 ' + name, await said(page, words).then(() => true, () => false), await page.locator('.film-state').innerText())
    await page.context().close()
  }
  await Promise.all([
    run('没有录制', () => { delete window.MediaRecorder }, '不能在本机录制'),
    run('没有编码', () => { MediaRecorder.isTypeSupported = () => false }, '不能在本机录制'),
    run('没有 3D', () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k.startsWith('webgl') ? null : get.call(this, k, ...a) } }, '没有 3D'),
  ])
}
// 只报告当前浏览器能录什么，供真机和 WebKit 对照。
async function ability() {
  const page = await open()
  await page.goto(site)
  const got = await page.evaluate(() => ({ agent: navigator.userAgent, recorder: typeof MediaRecorder, capture: 'captureStream' in HTMLCanvasElement.prototype, share: 'canShare' in navigator, types: typeof MediaRecorder === 'undefined' ? [] : ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8'].filter((t) => MediaRecorder.isTypeSupported(t)) }))
  writeFileSync(join(out, '能力.json'), JSON.stringify(got, null, 1))
  console.log(JSON.stringify(got))
  await page.context().close()
}

const jobs = { ability, labels, avatar, movie, auto, refuse }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs)) await jobs[name.split(':')[0]](...name.split(':').slice(1)).catch((e) => check(name + ' 中断', false, e.message))
} finally {
  await browser.close()
  server?.close()
}
assert.equal(failures.length, 0, '\n' + failures.join('\n'))
console.log('全部通过，输出在', out)

// V7 小修的浏览器验收：实景窗口的文字对比度、手机全景画面的高度。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v7.mjs [contrast pano]
// 不给 SITE 时脚本自己临时读取 dist（可用 DIST 换目录），跑完即关。ENGINE=webkit 换 WebKit。外部请求一律用替身，不联网。
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium, webkit } from 'playwright'
import sharp from 'sharp'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-v7')
mkdirSync(out, { recursive: true })
const root = fileURLToPath(new URL('..', import.meta.url))
const dist = process.env.DIST || join(root, 'dist')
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
const add = (rows, name, ok, detail = '') => rows.push({ name, ok: !!ok, detail: String(detail) })
// 每张画面都用新页面，最多同时开四个。
async function share(list, run) {
  const queue = [...list]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let item; (item = queue.shift()) !== undefined; ) await run(item)
  }))
}
async function open(w, h) {
  const small = w <= 760 || h <= 530
  const context = await browser.newContext({ viewport: { width: w, height: h }, ...(small ? { hasTouch: true, isMobile: true } : {}) })
  await context.route((url) => !url.href.startsWith(site), (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<body style="margin:0;height:100vh;background:linear-gradient(#58a,#8a6)">全景替身</body>' }))
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  return page
}
const settle = (page) => page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))))

const light = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (d, i) => 0.2126 * light(d[i]) + 0.7152 * light(d[i + 1]) + 0.0722 * light(d[i + 2])
// 真实照片按铺满方式裁到 w×h 后，上下两条文字带里最亮和最暗的一小块。
async function bands(file, w, h) {
  const { data, info } = await sharp(file).resize(w, h, { fit: 'cover' }).resize(48, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const all = []
  for (let y = 0; y < 48; y++) if (y < 8 || y >= 28) for (let x = 0; x < 48; x++) all.push(luminance(data, (y * 48 + x) * info.channels))
  all.sort((a, b) => a - b)
  return { bright: all.slice(-200).reduce((a, b) => a + b) / 200, dark: all.reduce((a, b) => a + b) / all.length }
}
// 逐像素比较：一张把字藏掉，得到字下面的底；一张在字的位置涂满字色，得到字真正显示的颜色，透明度也算在内。
// 文字阴影不算进去，按更严的一边量。
async function contrasts(page) {
  const texts = await page.evaluate(() => {
    const range = document.createRange()
    return [...document.querySelector('dialog[open]').querySelectorAll('*')].flatMap((e) => {
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
      if (!own.length || !e.checkVisibility({ visibilityProperty: true }) || e.closest('button')?.disabled) return []
      const style = getComputedStyle(e), size = parseFloat(style.fontSize)
      const strip = e.closest('.strip,.host-stops,.host-valley')?.getBoundingClientRect()
      e.dataset.measured = ''
      // 字框可能比行高高一点，超出底色块的部分没有笔画。
      const box = e.getBoundingClientRect()
      e.style.setProperty('--ink', style.color)
      const rects = own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()] })
        .map((r) => ({ left: Math.max(r.left, strip?.left ?? 0, 0), right: Math.min(r.right, strip?.right ?? innerWidth, innerWidth), top: Math.max(0, r.top, box.top), bottom: Math.min(innerHeight, r.bottom, box.bottom) }))
        .filter((r) => r.right - r.left > 2 && r.bottom - r.top > 2)
      if (!rects.length) return []
      return [{ name: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 18), size, need: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5, rects }]
    })
  })
  const css = 'dialog[open] *{text-shadow:none!important;text-decoration:none!important;transition:none!important;caret-color:transparent!important}'
  const paint = async (rule) => {
    const tag = await page.addStyleTag({ content: css + rule })
    await settle(page)
    const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    await tag.evaluate((e) => e.remove())
    return { data, width: info.width }
  }
  const back = await paint('dialog[open] *{color:transparent!important}')
  const ink = await paint('dialog[open] [data-measured]{color:transparent!important;background:var(--ink)!important;border-radius:0!important;backdrop-filter:none!important}dialog[open] svg{visibility:hidden}')
  return texts.map(({ name, size, need, rects }) => {
    let ratio = Infinity
    for (const r of rects)
      for (let y = Math.ceil(r.top); y < Math.floor(r.bottom); y++)
        for (let x = Math.ceil(r.left); x < Math.floor(r.right); x++) {
          const i = (y * back.width + x) * 3
          const a = luminance(back.data, i), b = luminance(ink.data, i)
          ratio = Math.min(ratio, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05))
        }
    return { name, size, need, ratio: Math.round(ratio * 100) / 100 }
  })
}
// 实景窗口：全部照片里最亮的四张和最暗的两张（同一条路线只取一张），另加一张纯白图作极限，字下每个像素都量。
async function contrast() {
  const rows = [], worst = {}
  const photos = readdirSync(join(root, 'public/views')).filter((f) => f.endsWith('.json')).flatMap((f) => {
    const id = f.slice(0, -5)
    return JSON.parse(readFileSync(join(root, 'public/views', f))).map(({ src }, i) => ({ id, spot: i + 1, file: join(root, 'public', src) }))
  })
  const jobs = []
  for (const [w, h] of [[1440, 900], [1024, 768], [568, 320], [667, 375], [844, 390], [320, 568], [390, 844]]) {
    const all = await Promise.all(photos.map(async (p) => ({ ...p, ...(await bands(p.file, w, h)) })))
    const one = (list) => list.filter((p, i) => list.findIndex((q) => q.id === p.id) === i)
    const bright = one([...all].sort((a, b) => b.bright - a.bright)).slice(0, 4), dark = one([...all].sort((a, b) => a.dark - b.dark)).slice(0, 2)
    for (const [kind, list] of [['亮', bright], ['暗', dark], ['纯白', bright.slice(0, 1)]]) for (const p of list) jobs.push({ w, h, kind, ...p })
  }
  const blank = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#fff' } }).webp().toBuffer()
  await share(jobs, async ({ w, h, kind, id, spot }) => {
    const page = await open(w, h)
    const what = `${w}×${h} ${kind} ${id} ${spot}`
    try {
      if (kind === '纯白') await page.route('**/views/**/*.webp', (route) => route.fulfill({ contentType: 'image/webp', body: blank }))
      await page.goto(`${site}r/${id}/?view=real&spot=${spot}`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => document.querySelector('dialog.real[open] .vista img')?.naturalWidth > 0)
      await page.locator('dialog.real[open] .load-state').waitFor({ state: 'hidden' })
      // 看得见的缩略图都到了，按钮的过渡也走完，再截图和量。
      await page.waitForFunction(() => {
        const strip = document.querySelector('.strip').getBoundingClientRect()
        return [...document.querySelectorAll('.strip button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= strip.right || r.right <= strip.left || b.querySelector('img').naturalWidth > 0 }) && document.getAnimations().every((a) => a.playState !== 'running')
      })
      await settle(page)
      await page.screenshot({ path: join(out, `对比-${w}×${h}-${kind}-${id}-${spot}.jpg`), type: 'jpeg', quality: 80 })
      const list = await contrasts(page)
      add(rows, what + ' 量到文字', list.length >= 8, list.length)
      for (const { name, size, need, ratio } of list) {
        add(rows, `${what} ${name}`, ratio >= need, `${ratio} 应到 ${need}，${size}px`)
        const key = `${w}×${h} ${kind}`
        if (!(worst[key]?.ratio / worst[key]?.need <= ratio / need)) worst[key] = { name, ratio, need }
      }
    } catch (e) {
      add(rows, what + ' 中断', false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  for (const [key, { name, ratio, need }] of Object.entries(worst)) console.log(' ', key, '最低', ratio, '/', need, name)
  report('对比度', rows)
}

const groups = { contrast }
const wanted = process.argv.slice(2)
try {
  for (const name of wanted.length ? wanted : Object.keys(groups)) {
    if (!groups[name]) throw Error('没有这一组：' + name)
    const since = performance.now()
    await groups[name]()
    console.log('  用时', Math.round(performance.now() - since), 'ms')
  }
} finally {
  await browser.close()
  server?.close()
}
for (const f of failures) console.error('✗', f)
if (failures.length) process.exit(1)
console.log('全部通过，证据在', out)

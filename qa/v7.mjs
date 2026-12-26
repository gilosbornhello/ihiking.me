// V7 小修的浏览器验收：实景窗口的文字对比度、手机全景画面的高度、对照时标签和两条线的位置、城市加地名的搜索、窗口变宽变窄、成片里的路线带、封闭标记、起终点的圆、小屏的取景。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v7.mjs [contrast pano lines search resize profile words film closures ends small]
// SIZES=390x844,320x568 只跑封闭标记里的这几种尺寸，好分几份同时跑；不给就全跑。
// 不给 SITE 时脚本自己临时读取 dist（可用 DIST 换目录），跑完即关。ENGINE=webkit 换 WebKit。外部请求一律用替身，不联网。
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { shut, shutLine } from './expected.mjs'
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
// 每张画面都用新页面，最多同时开四个，PAGES=2 只开两个。
async function share(list, run) {
  const queue = [...list]
  await Promise.all(Array.from({ length: Number(process.env.PAGES) || 4 }, async () => {
    for (let item; (item = queue.shift()) !== undefined; ) await run(item)
  }))
}
async function open(w, h, script) {
  const small = w <= 760 || h <= 530
  const context = await browser.newContext({ viewport: { width: w, height: h }, ...(small ? { hasTouch: true, isMobile: true } : {}) })
  await context.route((url) => !url.href.startsWith(site), (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<body style="margin:0;height:100vh;background:linear-gradient(#58a,#8a6)">全景替身</body>' }))
  if (script) await context.addInitScript(script)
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
async function contrasts(page, root = 'dialog[open]') {
  const texts = await page.evaluate((root) => {
    const range = document.createRange()
    return [...document.querySelector(root).querySelectorAll('*')].flatMap((e) => {
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
      if (!own.length || !e.checkVisibility({ visibilityProperty: true }) || e.closest('button')?.disabled) return []
      const style = getComputedStyle(e), size = parseFloat(style.fontSize)
      const strip = e.closest('.strip,.host-stops,.host-valley')?.getBoundingClientRect()
      e.dataset.measured = ''
      // 字框可能比行高高一点，超出底色块的部分没有笔画。
      // 比例尺的数字本来就高出它的框，涂色时把框撑大。
      const box = e.id === 'mapScale' ? { top: 0, bottom: innerHeight } : e.getBoundingClientRect()
      e.style.setProperty('--ink', style.color)
      const rects = own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()] })
        .map((r) => ({ left: Math.max(r.left, strip?.left ?? 0, 0), right: Math.min(r.right, strip?.right ?? innerWidth, innerWidth), top: Math.max(0, r.top, box.top), bottom: Math.min(innerHeight, r.bottom, box.bottom) }))
        .filter((r) => r.right - r.left > 2 && r.bottom - r.top > 2)
      if (!rects.length) return []
      return [{ name: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 18), size, need: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5, rects }]
    })
  }, root)
  const css = `${root} *{text-shadow:none!important;text-decoration:none!important;transition:none!important;caret-color:transparent!important}#mapScale::after{visibility:hidden}`
  const paint = async (rule) => {
    const tag = await page.addStyleTag({ content: css + rule })
    await settle(page)
    const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    await tag.evaluate((e) => e.remove())
    return { data, width: info.width }
  }
  const back = await paint(`${root} *{color:transparent!important}`)
  const ink = await paint(`${root} [data-measured]{color:transparent!important;background:var(--ink)!important;border-radius:0!important;backdrop-filter:none!important}#mapScale[data-measured]{box-shadow:0 0 0 12px var(--ink)!important;filter:none!important}#mapScale::before{visibility:hidden}${root} svg{visibility:hidden}`)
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

// 手机全景：画面至少这么高（括号里是 V6 从链接打开时量到的），而提示、里程、出处和每个按钮都还在、都点得到。竖屏的外链要全部直接看得见，它比画面高度优先。
const least = { '320×568': 220 /* 188 */, '360×640': 325 /* 289 */, '375×667': 350 /* 316 */, '390×844': 525 /* 493 */, '568×320': 155 /* 139 */, '667×375': 211 /* 211 */, '740×360': 196 /* 196 */ }
async function pano() {
  const rows = [], heights = {}
  const jobs = Object.keys(least).flatMap((size) => [['jiuxi', 2], ['xiongying', 5]].flatMap(([id, n]) => Array.from({ length: n }, (_, i) => ({ size, id, spot: i + 1 }))))
  await share(jobs, async ({ size, id, spot }) => {
    const [w, h] = size.split('×').map(Number)
    const page = await open(w, h)
    const what = `${size} ${id} ${spot}`
    try {
      await page.goto(`${site}r/${id}/?view=360&spot=${spot}`, { waitUntil: 'domcontentloaded' })
      await page.locator('dialog.hosted[open]').waitFor()
      await settle(page)
      const seen = await page.evaluate(() => {
        const box = document.querySelector('dialog.hosted')
        const range = document.createRange()
        const hidden = ['.host-origin strong', '.host-origin a', '.facts span', '.host-counter', '.host-title', '.host-distance', '.host-meta [role=status]', '.caution', '.host-valley span'].flatMap((s) => {
          const e = box.querySelector(s)
          range.selectNodeContents(e)
          return [...range.getClientRects()].filter((r) => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || !e.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2))).map(() => s)
        })
        const small = [...box.querySelectorAll('button')].filter((e) => !e.disabled && e.checkVisibility() && !e.closest('.host-stops')).filter((e) => {
          const b = e.getBoundingClientRect()
          return b.width < 44 || b.height < 44 || !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        }).map((e) => e.ariaLabel || e.innerText)
        const picture = box.querySelector('.host-player').getBoundingClientRect()
        const over = [...box.querySelectorAll('.host-top,.host-valley,.host-panel')].filter((e) => { const b = e.getBoundingClientRect(); return b.top < picture.bottom - 0.5 && b.bottom > picture.top + 0.5 }).map((e) => e.className)
        // 第一条外链不滑动就露出一截，看得出可以滑。
        const link = box.querySelector('.host-valley a').getBoundingClientRect()
        const wide = box.scrollWidth > box.clientWidth
        return { tall: Math.round(picture.height), hidden, small, over, peek: innerWidth - link.left, wide }
      })
      ;(heights[size] ??= {})[id + spot] = seen.tall
      add(rows, what + ' 画面够高', seen.tall >= least[size], `${seen.tall}，应到 ${least[size]}`)
      add(rows, what + ' 提示、里程和出处都看得见', !seen.hidden.length, seen.hidden.join())
      add(rows, what + ' 按钮够大、点得到', !seen.small.length, seen.small.join())
      add(rows, what + ' 没有东西盖住画面，窗口不横向溢出', !seen.over.length && !seen.wide, seen.over.join())
      add(rows, what + ' 看得见第一条外链', seen.peek >= 44, seen.peek)
      const links = page.locator('.host-valley a')
      const away = await links.evaluateAll((all) => all.filter((e) => { const b = e.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth }).map((e) => e.textContent.trim()))
      if (h > w) add(rows, what + ' 竖屏的外链不用滑就都看得见', !away.length, away.join())
      for (let i = 0; i < (await links.count()); i++) {
        await links.nth(i).scrollIntoViewIfNeeded()
        const reach = await links.nth(i).evaluate((e) => { const b = e.getBoundingClientRect(); return b.height >= 44 && b.right > 0 && e.contains(document.elementFromPoint(Math.min(innerWidth - 2, Math.max(2, b.x + b.width / 2)), b.y + b.height / 2)) })
        add(rows, `${what} 第 ${i + 1} 条外链滑过去点得到`, reach)
      }
      await page.locator('.host-valley').evaluate((e) => (e.scrollLeft = 0))
      await page.screenshot({ path: join(out, `全景-${size}-${id}-${spot}.jpg`), type: 'jpeg', quality: 80 })
    } catch (e) {
      add(rows, what + ' 中断', false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  for (const [size, all] of Object.entries(heights)) console.log(' ', size, JSON.stringify(all))
  report('全景高度', rows)
}

// 记下最近一帧画布上的标签、引线、起终点圆、亮线和对照虚线。
const record = () => {
  const pen = CanvasRenderingContext2D.prototype
  const { clearRect, roundRect, moveTo, lineTo, arc, stroke, fillText } = pen
  const { moveTo: start, lineTo: go } = Path2D.prototype
  const fresh = () => ({ labels: [], leaders: [], rings: [], words: [], lime: [], dashed: [] })
  window.frame = fresh()
  const own = (c) => c.canvas.id === 'track'
  let from
  Path2D.prototype.moveTo = function (x, y) { (this.points ??= []).push([x, y, 1]); return start.call(this, x, y) }
  Path2D.prototype.lineTo = function (x, y) { (this.points ??= []).push([x, y, 0]); return go.call(this, x, y) }
  pen.clearRect = function (...a) { if (own(this)) window.frame = fresh(); return clearRect.apply(this, a) }
  pen.roundRect = function (x, y, w, h, ...a) { if (own(this)) window.frame.labels.push([x, y, x + w, y + h]); return roundRect.call(this, x, y, w, h, ...a) }
  pen.moveTo = function (x, y) { from = [x, y]; return moveTo.call(this, x, y) }
  pen.lineTo = function (x, y) { if (own(this)) window.frame.leaders.push([...from, x, y]); return lineTo.call(this, x, y) }
  pen.arc = function (x, y, r, ...a) { if (own(this) && r === 6.5) window.frame.rings.push([x, y]); return arc.call(this, x, y, r, ...a) }
  pen.fillText = function (text, ...a) { if (own(this)) window.frame.words.push(text); return fillText.call(this, text, ...a) }
  pen.stroke = function (path) {
    if (own(this) && path?.points) {
      if (this.getLineDash().length) window.frame.dashed = path.points
      else if (path.points.length > 5 && !window.frame.lime.length) window.frame.lime = path.points
    }
    return path ? stroke.call(this, path) : stroke.call(this)
  }
}
const trio = { 'west-lake': '五云山经十里琅珰', fengzhe: '老和山游步道', 'west-lake-heart': '宝石山葛岭段', biaoyi: '凤凰山段' }
// 12 个对照方向，平面和立体：起终点标签不盖对照虚线、主线、圆、按钮和文字，引线不穿过另一端。
async function lines() {
  const rows = []
  const sizes = [[320, 568], [360, 640], [390, 844], [568, 320], [667, 375], [740, 360], [844, 390], [768, 1024], [820, 1180], [1440, 900]]
  const ids = Object.keys(trio)
  await share(sizes.flatMap(([w, h]) => ids.map((id) => [w, h, id])), async ([w, h, id]) => {
    const page = await open(w, h, record)
    const look = async (what) => {
      await settle(page)
      const bad = await page.evaluate(() => {
        const { labels, leaders, rings, lime, dashed } = window.frame
        const walk = (points) => points.flatMap(([x, y, move], i) => {
          if (move || !i) return [[x, y]]
          const [a, b] = points[i - 1], n = Math.ceil(Math.hypot(x - a, y - b)) || 1
          return Array.from({ length: n }, (_, k) => [a + ((x - a) * (k + 1)) / n, b + ((y - b) * (k + 1)) / n])
        })
        const inside = ([x, y], [l, t, r, b], pad = 0) => x > l - pad && x < r + pad && y > t - pad && y < b + pad
        const ends = labels.slice(-2), bad = []
        if (ends.length !== 2 || rings.length !== 2 || dashed.length < 2) return ['没有画全']
        const all = walk(dashed), main = walk(lime)
        const names = ['起点', '终点']
        ends.forEach((box, i) => {
          const hidden = all.filter((p) => inside(p, box)).length, own = main.filter((p) => inside(p, box)).length
          if (hidden) bad.push(`${names[i]}标签盖住虚线 ${Math.round((hidden / all.length) * 100)}%`)
          if (own) bad.push(`${names[i]}标签盖住主线 ${Math.round((own / main.length) * 100)}%`)
          if (rings.some((p) => inside(p, box, 6))) bad.push(names[i] + '标签压到圆')
          for (const other of labels) if (other !== box && box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]) bad.push(names[i] + '标签和别的标签相叠')
          const line = walk([[...leaders.at(-2 + i).slice(0, 2), 1], [...leaders.at(-2 + i).slice(2), 0]])
          if (line.some((p) => inside(p, ends[1 - i]))) bad.push(names[i] + '引线穿过另一端的标签')
          // 刚离开圆的一小段不算，虚线可能就从那里出发。
          if (line.some((p) => Math.hypot(p[0] - rings[i][0], p[1] - rings[i][1]) > 14 && all.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2))) bad.push(names[i] + '引线压着虚线')
          const [x, y] = rings[1 - i]
          if (Math.hypot(rings[0][0] - rings[1][0], rings[0][1] - rings[1][1]) > 24 && line.some((p) => Math.hypot(p[0] - x, p[1] - y) < 7.6)) bad.push(names[i] + '引线穿过另一端的圆')
          for (const e of document.querySelectorAll('.lens button,.switch,#controls,header,#route h1,.pair,.ground,.stats>*,.actions button,.place button,#profile')) {
            if (!e.checkVisibility({ visibilityProperty: true })) continue
            const r = e.getBoundingClientRect()
            if (box[0] < r.right - 1 && box[2] > r.left + 1 && box[1] < r.bottom - 1 && box[3] > r.top + 1) bad.push(`${names[i]}标签碰到 ${e.id || e.className || e.tagName}`)
          }
        })
        return bad
      })
      add(rows, `${w}×${h} ${what}`, !bad.length, bad.join('、'))
      if (process.env.SHOTS) await page.screenshot({ path: join(out, `对照-${w}×${h}-${what}.jpg`), type: 'jpeg', quality: 80 })
    }
    try {
      await page.goto(`${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#status').waitFor({ state: 'hidden' })
      let flat = false
      for (const other of ids.filter((x) => x !== id)) {
        await page.locator('.place .spots').click()
        await page.locator(`dialog.choices[open] [data-compare="${other}"]`).click()
        await page.locator('.pair.chosen', { hasText: trio[other] }).waitFor()
        for (let i = 0; i < 2; i++) {
          await look(`${flat ? '平面' : '立体'} ${id} 对照 ${other}`)
          if (!i) await page.locator('[data-act=flat]').click()
          if (!i) flat = !flat
        }
      }
    } catch (e) {
      add(rows, `${w}×${h} ${id} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('对照标签', rows)
}

// 城市加地名：桌面和手机上输入后列出候选，唯一命中回车才打开。
async function search() {
  const rows = []
  const cases = [['杭州九溪', 'jiuxi', true], ['常熟虞山', 'xiongying', true], ['杭州老和山', 'fengzhe', false], ['湖州八都岕', 'badu-wulong', false], ['苏州九溪', '', false], ['十里琅铛', '', false]]
  await share([[1440, 900], [390, 844]].flatMap((size) => cases.map((c) => [...size, ...c])), async ([w, h, query, id, opens]) => {
    const page = await open(w, h)
    const what = `${w}×${h} ${query}`
    try {
      await page.goto(`${site}r/taishan/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('[data-act=search]').first().click()
      await page.locator('#q').fill(query)
      const ids = await page.locator('.entry').evaluateAll((all) => all.map((e) => e.dataset.id))
      add(rows, what + ' 候选', id ? ids[0] === id : !ids.length, ids.join())
      await page.screenshot({ path: join(out, `搜索-${w}×${h}-${query}.jpg`), type: 'jpeg', quality: 80 })
      await page.locator('#q').press('Enter')
      if (opens) await page.waitForURL((u) => u.searchParams.get('trail') === id)
      else await page.waitForTimeout(700)
      add(rows, what + (opens ? ' 回车打开' : ' 回车不打开'), opens ? !(await page.locator('dialog.library[open]').count()) : new URL(page.url()).pathname === '/r/taishan/' && (await page.locator('dialog.library[open]').count()) === 1, page.url())
    } catch (e) {
      add(rows, what + ' 中断', false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('搜索', rows)
}

// 窗口宽度变化：桌面缩放、平板分屏、折叠屏开合、转屏，载完再变和载到一半就变，路线卡都要在。
async function resize() {
  const rows = []
  const moves = {
    协调人的重现: [[857, 796], [390, 844]],
    桌面缩到手机宽再放大: [[1440, 900], [360, 740], [1440, 900]],
    桌面缩到窄横条: [[1440, 900], [568, 320], [1440, 900]],
    桌面一格一格缩: [[1000, 800], [780, 800], [761, 800], [760, 800], [500, 800]],
    平板分屏再还原: [[1024, 1366], [507, 1366], [1024, 1366]],
    平板竖屏分屏: [[820, 1180], [402, 1180]],
    折叠屏合上再打开: [[884, 1104], [412, 915], [884, 1104]],
    小折叠屏: [[673, 841], [360, 780], [673, 841]],
    手机转屏: [[390, 844], [844, 390], [390, 844]],
    手机宽度放大到桌面: [[390, 844], [1200, 800]],
  }
  const jobs = Object.entries(moves).flatMap(([name, sizes]) => ['west-lake', 'jiuxi'].flatMap((id) => ['载完', '途中'].map((when) => ({ name, sizes, id, when }))))
  await share(jobs, async ({ name, sizes, id, when }) => {
    const what = `${name} ${id} ${when}`
    const context = await browser.newContext({ viewport: { width: sizes[0][0], height: sizes[0][1] } })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
    await context.route((url) => !url.href.startsWith(site), (route) => route.abort())
    try {
      let release
      if (when === '途中') {
        const wait = new Promise((go) => (release = go))
        await page.route('**/tracks/*.json', async (route) => { await wait; await route.continue().catch(() => {}) })
      }
      await page.goto(`${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      const ready = async () => {
        await page.locator('#card').waitFor({ state: 'detached' })
        await page.locator('#status').waitFor({ state: 'hidden' })
      }
      if (release) await page.locator('#route h1').waitFor({ state: 'attached' })
      else await ready()
      for (const [i, [width, height]] of sizes.entries()) {
        if (i) await page.setViewportSize({ width, height })
        if (release && i === 1) { release(); await ready() }
        if (release && !i) continue
        await settle(page)
        const bad = await page.evaluate(() => {
          const shown = (s) => {
            const e = document.querySelector(s), r = e?.getBoundingClientRect()
            return !!e?.innerText.trim() && r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1
          }
          const bad = ['#route h1', '.stats strong', '.place [data-act=sources]', ...(document.querySelector('.place .spots') ? ['.place .spots'] : []), '.actions .primary'].filter((s) => !shown(s))
          for (const s of ['#route h1', '.stats strong', '.place [data-act=sources]', '.place .spots']) {
            const e = document.querySelector(s)
            if (!e) continue
            const a = e.getBoundingClientRect(), b = document.querySelector('#profile').getBoundingClientRect()
            if (a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 1 > b.top) bad.push(s + ' 被剖面盖住')
          }
          const profile = document.querySelector('#profile'), small = matchMedia('(max-width:760px), (max-height:530px)').matches
          if (profile.classList.contains('fold') !== small) bad.push(small ? '剖面没有收起' : '剖面没有展开')
          if (document.querySelector('[data-act=fold]').getAttribute('aria-expanded') !== String(!small)) bad.push('读屏状态不对')
          // 小屏上点「没有实拍」会展开剖面；大屏剖面本来就在，只是一句话。
          const gaps = [...document.querySelectorAll('.gap')]
          if (gaps.length !== 1 || (gaps[0].tagName === 'BUTTON' && getComputedStyle(gaps[0]).pointerEvents !== 'none' && getComputedStyle(gaps[0]).textDecorationLine === 'underline') !== small) bad.push(small ? '「没有实拍」点不动' : '「没有实拍」不该像按钮')
          return bad
        })
        add(rows, `${what} ${width}×${height}`, !bad.length, bad.join('、'))
        if (i === 1) await page.screenshot({ path: join(out, `变宽-${name}-${id}-${when}.jpg`), type: 'jpeg', quality: 80 })
      }
    } catch (e) {
      add(rows, what + ' 中断', false, e.message.split('\n')[0])
    }
    await context.close()
  })
  // 自己收起或展开过的，变窄再变宽后照旧。
  const page = await open(1200, 800)
  await page.goto(`${site}r/west-lake/`, { waitUntil: 'domcontentloaded' })
  await page.locator('#card').waitFor({ state: 'detached' })
  const folded = () => page.evaluate(() => document.querySelector('#profile').classList.contains('fold'))
  await page.locator('[data-act=fold]').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page)
  await page.setViewportSize({ width: 1200, height: 800 })
  await settle(page)
  add(rows, '桌面上自己收起的剖面，回到桌面宽度仍收着', await folded())
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page)
  await page.locator('[data-act=fold]').click()
  await page.setViewportSize({ width: 400, height: 844 })
  await settle(page)
  add(rows, '手机宽度里自己展开的剖面，微调宽度不收起', !(await folded()))
  await page.context().close()
  // 宽窗口变窄后，点「没有实拍」真的展开剖面。
  const wide = await open(1440, 900)
  await wide.goto(`${site}r/west-lake/`, { waitUntil: 'domcontentloaded' })
  await wide.locator('#card').waitFor({ state: 'detached' })
  await wide.locator('#status').waitFor({ state: 'hidden' })
  await wide.setViewportSize({ width: 390, height: 844 })
  await settle(wide)
  await wide.locator('.gap').click({ timeout: 3000 }).catch(() => {})
  add(rows, '宽窗口变窄后点「没有实拍」会展开剖面', !(await wide.evaluate(() => document.querySelector('#profile').classList.contains('fold'))))
  await wide.context().close()
  // 小屏上自己展开的，转屏或分屏越过大小屏的界线再回来，照旧展开；没动过的照旧收起。
  await share([
    ['小平板转屏', [600, 960], [960, 600]],
    ['矮横窗', [900, 520], [900, 540]],
    ['手机转大屏', [390, 844], [1200, 800]],
  ].flatMap((x) => ['按钮', '没有实拍', '没动过'].map((how) => [...x, how])), async ([name, from, to, how]) => {
    const page = await open(...from)
    const at = async ([width, height]) => { await page.setViewportSize({ width, height }); await settle(page) }
    const folded = () => page.evaluate(() => document.querySelector('#profile').classList.contains('fold'))
    try {
      await page.goto(`${site}r/west-lake/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#status').waitFor({ state: 'hidden' })
      if (how !== '没动过') await page.locator(how === '按钮' ? '[data-act=fold]' : '[data-act=gap]').click()
      await at(to)
      add(rows, `${name} ${how} 大屏上展开`, !(await folded()))
      await at(from)
      add(rows, `${name} ${how} 转回来照旧`, (await folded()) === (how === '没动过'))
      if (how === '按钮') {
        await page.locator('[data-act=fold]').click()
        await at(to)
        await at(from)
        add(rows, `${name} 又收起后转回来照旧收着`, await folded())
      }
    } catch (e) {
      add(rows, `${name} ${how} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('变宽变窄', rows)
}

// 只看一条路：平板和桌面上，起终点标签不躲在展开的剖面后面。这些路线修前都会。
async function profile() {
  const rows = []
  const ids = ['west-lake', 'jiuxi', 'taishan', 'yubeng', 'three-gorges', 'dragons-back', 'tianmu-seven', 'changle', 'xishan', 'huashan', 'fanjing', 'wufengshan', 'maclehose', 'kailash', 'lushan']
  await share([[820, 1180], [1024, 768], [1440, 900]].flatMap(([w, h]) => ids.map((id) => [w, h, id])), async ([w, h, id]) => {
    const page = await open(w, h, record)
    try {
      await page.goto(`${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#status').waitFor({ state: 'hidden' })
      for (const mode of ['立体', '平面']) {
        if (mode === '平面') await page.locator('[data-act=flat]').click()
        await settle(page)
        const hidden = await page.evaluate(() => {
          const b = document.querySelector('#profile').getBoundingClientRect()
          const { labels } = window.frame
          return labels.length ? labels.filter(([l, t, r, u]) => l < b.right && r > b.left && t < b.bottom && u > b.top).length : -1
        })
        add(rows, `${w}×${h} ${mode} ${id}`, hidden === 0, hidden < 0 ? '没有标签' : hidden + ' 块标签被剖面盖住')
        if (process.env.SHOTS) await page.screenshot({ path: join(out, `剖面-${w}×${h}-${mode}-${id}.jpg`), type: 'jpeg', quality: 80 })
      }
    } catch (e) {
      add(rows, `${w}×${h} ${id} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('剖面', rows)
}

// 地图上的走法按钮、来源按钮和比例尺：立体和平面，西湖四条加几处亮地形。
async function words() {
  const rows = [], worst = {}
  const sizes = [[568, 320], [667, 375], [844, 390], [320, 568], [390, 844], [820, 1180], [1440, 900]]
  await share(sizes.flatMap(([w, h]) => ['west-lake', 'fengzhe', 'west-lake-heart', 'biaoyi', 'fuji', 'kailash', 'preikestolen'].map((id) => [w, h, id])), async ([w, h, id]) => {
    const page = await open(w, h)
    try {
      await page.goto(`${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#status').waitFor({ state: 'hidden' })
      for (const mode of ['立体', '平面']) {
        if (mode === '平面') await page.locator('[data-act=flat]').click()
        await settle(page)
        if (process.env.SHOTS) await page.screenshot({ path: join(out, `小字-${w}×${h}-${mode}-${id}.jpg`), type: 'jpeg', quality: 85 })
        for (const [root, least] of [['.place', 1], [':has(>#mapScale)', 1]]) {
          const list = (await contrasts(page, root)).filter(({ name }) => root === '.place' || /^[\d.]+ k?m$/.test(name))
          add(rows, `${w}×${h} ${mode} ${id} 量到文字`, list.length >= least, root)
          for (const { name, ratio, need, size } of list) {
            add(rows, `${w}×${h} ${mode} ${id} ${name}`, ratio >= need, `${ratio} 应到 ${need}，${size}px`)
            const kind = root === '.place' ? name.replace(/ [·›].*/, '') : '比例尺'
            worst[kind] = Math.min(worst[kind] ?? 99, ratio)
          }
        }
      }
    } catch (e) {
      add(rows, `${w}×${h} ${id} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  console.log('  最低', JSON.stringify(worst))
  report('地图小字', rows)
}

// 成片近景的路线带是半透明的。每次画它的前后各读一次像素，算出实际盖了几成：涂一次是五成，叠两次是七成半。
async function film() {
  const rows = []
  await share(['west-lake-heart', 'jiuxi', 'yubeng'], async (id) => {
    const page = await open(390, 844, () => {
      const { drawElements } = WebGL2RenderingContext.prototype
      const seen = (window.seen = { band: 0, twice: 0, frames: 0 })
      let turn = 0
      WebGL2RenderingContext.prototype.drawElements = function (...a) {
        const { width: w, height: h } = this.canvas
        const look = !this.canvas.isConnected && this.isEnabled(this.BLEND) && this.isEnabled(this.DEPTH_TEST) && turn++ % 15 === 0
        const read = () => { const d = new Uint8Array(w * h * 4); this.readPixels(0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, d); return d }
        const before = look && read()
        drawElements.apply(this, a)
        if (!look) return
        const after = read()
        let band = 0
        for (let i = 0; i < before.length; i += 4) {
          if (before[i] > 140) continue
          const part = (after[i] - before[i]) / (208 - before[i])
          if (part > 0.4) band++
          if (part > 0.6) seen.twice++
        }
        seen.band += band
        if (band) seen.frames++
      }
    })
    try {
      await page.goto(`${site}?trail=${id}`)
      await page.locator('#status').waitFor({ state: 'hidden' })
      await page.locator('[data-act=movie]').click()
      await page.locator('.film .make').click()
      await page.locator('.film .keep').waitFor({ timeout: 60000 })
      const { band, twice, frames } = await page.evaluate(() => window.seen)
      add(rows, `${id} 量到路线带`, frames >= 5 && band > 20000, `${frames} 帧 ${band} 像素`)
      add(rows, `${id} 弯道处没有叠涂`, twice < band * 0.001, `${twice} / ${band} 像素叠了两次`)
      console.log(' ', id, frames, '帧，路线带', band, '像素，叠涂', twice)
    } catch (e) {
      add(rows, `${id} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('成片路线带', rows)
}

// 起终点的圆和标签压到了哪些字和按钮。成段的字按笔画所在的行量，按钮按整块量。
const marksOver = () => {
  const { rings, labels } = window.frame
  const marks = [...rings.map(([x, y]) => ['圆', x - 6.5, y - 6.5, x + 6.5, y + 6.5]), ...labels.map((l) => ['标签', ...l])]
  const over = []
  for (const s of ['.place', '#route h1', 'button.closure', '.range', '.gap', '.intro', '.stats', '#mapScale', '.no-views', '.switch', '.lens button', '.actions button', '#controls button', '#profile', 'footer'])
    for (const e of document.querySelectorAll(s)) {
      if (!e.checkVisibility({ visibilityProperty: true })) continue
      const range = document.createRange()
      range.selectNodeContents(e)
      const boxes = e.matches('button,#profile,#mapScale') ? [e.getBoundingClientRect()] : [...range.getClientRects()]
      // 按钮的圆角外面是空的，圆可以挨在那里。圆连白边半径 7.6，擦到半像素看不出来。
      const round = e.matches('button') ? parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 : 0
      const corner = (x, l, t, r, b) => {
        const k = Math.min(round, x.width / 2, x.height / 2), cx = (l + r) / 2, cy = (t + b) / 2
        return Math.hypot(cx - Math.max(x.left + k, Math.min(x.right - k, cx)), cy - Math.max(x.top + k, Math.min(x.bottom - k, cy))) >= k + 7.1
      }
      for (const [name, l, t, r, b] of marks) if (boxes.some((x) => x.width && l < x.right - 1 && r > x.left + 1 && t < x.bottom - 1 && b > x.top + 1 && !(name === '圆' && round && corner(x, l, t, r, b)))) over.push(name + '压住 ' + (e.dataset.act ?? s))
    }
  return { ends: rings.length > 0, over: [...new Set(over)] }
}
// 线有百分之几被挡住：同一画面藏起字和按钮再拍一张，沿线每 2 px 看那一点变没变。出屏的也算。
async function lineUnder(page) {
  const { default: sharp } = await import('sharp')
  const look = async () => sharp(await page.screenshot({ animations: 'disabled', caret: 'hide' })).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const line = await page.evaluate(() => window.frame.lime)
  const scale = await page.evaluate(() => devicePixelRatio) // 拍出来的图按这个倍数放大
  const shown = await look()
  const style = await page.addStyleTag({ content: 'body *:not(#app):not(#atlas):not(#land):not(#track):not(.veil){visibility:hidden!important}' })
  const bare = await look()
  await style.evaluate((e) => e.remove())
  const { width, height } = shown.info
  let all = 0, under = 0
  for (let i = 1; i < line.length; i++) {
    const [[x0, y0], [x1, y1]] = [line[i - 1], line[i]]
    const length = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(length / 2))
    for (let k = 0; k < n; k++) {
      const x = Math.floor((x0 + ((x1 - x0) * k) / n) * scale), y = Math.floor((y0 + ((y1 - y0) * k) / n) * scale), o = (y * width + x) * 3
      all += length / n
      if (x < 0 || y < 0 || x >= width || y >= height || [0, 1, 2].some((c) => Math.abs(shown.data[o + c] - bare.data[o + c]) > 20)) under += length / n
    }
  }
  return (under / all) * 100
}
// 登记为封闭的路线：路名下方写明、点开看来源，清单和搜索有短标记，最窄的屏也不遮里程和按钮。
async function closures() {
  const rows = []
  const list = JSON.parse(readFileSync(new URL('../data/closures.json', import.meta.url)))
  const ids = [...new Set(list.map((c) => c.id))]
  const sizes = [[320, 568], [360, 640], [390, 844], [568, 320], [667, 375], [844, 390], [820, 1180], [1024, 768], [1440, 900]].filter(([w, h]) => !process.env.SIZES || process.env.SIZES.split(',').includes(`${w}x${h}`))
  // 首页不带路线时打开默认那一条，也按同样标准看。
  const home = 'jiuxi'
  // 一条没登记的路线对照。
  const free = JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url))).find((t) => !shut[t.id]).id
  const jobs = sizes.flatMap(([w, h]) => [...ids.map((id) => [w, h, id]), [w, h, free], [w, h, home, true]])
  await share(jobs, async ([w, h, id, first]) => {
    const what = `${w}×${h} ${id}${first ? ' 首页' : ''}`
    const page = await open(w, h, record)
    try {
      await page.goto(first ? site : `${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#route h1').waitFor()
      await page.locator('#status').waitFor({ state: 'hidden' })
      await settle(page)
      const line = page.locator('button.closure')
      if (!ids.includes(id)) {
        add(rows, what + ' 没登记的不显示', !(await line.count()) && !/封山|临时封闭/.test(await page.locator('#route').innerText()))
        return
      }
      const words = (await line.innerText()).replace(/\s+/g, ' ').trim()
      add(rows, what + ' 路名下方写明，带核对日期', words.startsWith(shutLine[id]) && /\d+ 月 \d+ 日核对$|已超过一个月没有核对$/.test(words), words)
      const bad = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect()
        const items = ['.switch', '.lens>button', '.mine', '.no-views', '#mapScale', '.place', '#route h1', 'button.closure', '.range', '.gap', '.intro', '.stats', '.actions .primary', '.actions .reply', '[data-act=bookmark]', '[data-act=share]', '#controls', '#profile', 'footer']
          .map((s) => [s, document.querySelector(s)]).filter(([, e]) => e && box(e).width && e.checkVisibility({ visibilityProperty: true }))
        const bad = []
        // 有实景的路线，「没有实拍」那一行也要看得见。最矮的横屏放不下，剖面里仍写着。
        const line = document.querySelector('.gap')
        if (line && innerHeight > 345 && !line.checkVisibility()) bad.push('不见了 .gap')
        for (const s of ['#route h1', 'button.closure', '.stats', '.actions .primary']) if (!items.some(([n]) => n === s)) bad.push('不见了 ' + s)
        for (const [s, e] of items) { const r = box(e); if (r.left < -1 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1) bad.push('出屏 ' + s) }
        items.forEach(([s, e], i) => items.slice(i + 1).forEach(([o, f]) => {
          const a = box(e), b = box(f)
          if (!e.contains(f) && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) bad.push(s + '×' + o)
        }))
        for (const s of ['button.closure', '.place [data-act=sources]', '.actions .primary', '.actions .reply', '[data-act=bookmark]', '[data-act=share]']) {
          const e = document.querySelector(s), r = box(e)
          if (!e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) bad.push('点不到 ' + s)
        }
        return bad
      })
      add(rows, what + ' 不遮里程和按钮', !bad.length, bad.join('、'))
      // 提示和「没有实拍」挨着，各自都要有 44 高点得到。左中右三处取最小的。
      const low = await page.evaluate(() => ['button.closure', 'button.gap'].flatMap((s) => {
        const e = document.querySelector(s)
        if (!e?.checkVisibility()) return []
        const b = e.getBoundingClientRect()
        const high = Math.min(...[0.1, 0.5, 0.9].map((f) => {
          let n = 0
          for (let y = b.top - 30; y < b.bottom + 30; y += 0.5) if (e.contains(document.elementFromPoint(b.x + b.width * f, y))) n += 0.5
          return n
        }))
        return high < 44 ? [`${s} ${high}`] : []
      }))
      add(rows, what + ' 提示和「没有实拍」都够高', !low.length, low.join('、'))
      for (const mode of ['立体', '平面']) {
        if (mode === '平面') { await page.locator('[data-act=flat]').click(); await settle(page) }
        const { ends, over } = await page.evaluate(marksOver)
        add(rows, `${what} ${mode} 起终点不压字和按钮`, ends && !over.length, ends ? over.join('、') : '没有起终点')
        if (process.env.SHOTS) await page.screenshot({ path: join(out, `封闭-${w}×${h}-${mode}-${id}${first ? '-首页' : ''}.jpg`), type: 'jpeg', quality: 85 })
      }
      await page.locator('[data-act=flat]').click()
      await line.click()
      // 窗口先打开，说明随后才到。
      await page.locator('dialog.information[open] .reading').waitFor()
      const said = await page.locator('dialog[open]').innerText()
      const own = list.filter((c) => c.id === id)
      const links = await page.locator('dialog[open] .outlinks a').evaluateAll((all) => all.map((a) => a.href))
      add(rows, what + ' 点开有来源、日期和说明', own.every((c) => said.includes(c.note) && said.includes(c.source) && said.includes('核对日期 ' + c.checked) && links.includes(c.url)) && links.length === own.length && said.includes('不能用于导航'))
      if (process.env.SHOTS && id === 'tianmu-dashuwang') await page.screenshot({ path: join(out, `封闭-${w}×${h}-点开.jpg`), type: 'jpeg', quality: 85 })
      await page.locator('dialog[open] [data-act=close]').click()
      if (id === 'taizijian') {
        if (await page.locator('#profile.fold').count()) await page.locator('[data-act=fold]').click()
        await settle(page)
        const note = await page.locator('.lane-note').evaluate((e) => { const r = e.getBoundingClientRect(); return e.checkVisibility() && r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.x + 20, r.y + r.height / 2)) ? e.innerText : '' })
        add(rows, what + ' 剖面里看得到没有实拍的区间', /最长无实拍 [\d.]+–[\d.]+ km/.test(note), note)
      }
      if (id !== ids[0] || first) return
      await page.keyboard.press('/')
      await page.locator('#q').waitFor()
      for (const own of ids) {
        await page.fill('#q', JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url))).find((t) => t.id === own).name)
        const tag = await page.locator(`.entry[data-id=${own}] .closure-tag`).innerText()
        add(rows, `${w}×${h} 搜索结果 ${own} 有短标记`, tag === shut[own], tag)
      }
      await page.fill('#q', '')
      const tagged = await page.locator('.entry:has(.closure-tag)').evaluateAll((all) => all.map((e) => e.dataset.id).sort().join())
      add(rows, `${w}×${h} 清单里只有登记的有标记`, tagged === [...ids].sort().join(), tagged)
      if (process.env.SHOTS) { await page.fill('#q', '临安'); await page.screenshot({ path: join(out, `封闭-${w}×${h}-搜索.jpg`), type: 'jpeg', quality: 85 }) }
    } catch (e) {
      add(rows, what + ' 中断', false, e.message.split('\n')[0])
    } finally {
      await page.context().close()
    }
  })
  // 公告写的日期过了再打开，按当天改口，不是构建时写死的。
  const ended = list.find((c) => c.until && c.id === 'wutai')
  const past = await open(390, 844)
  await past.clock.setFixedTime(Date.parse(ended.until) + 2 * 86400e3)
  await past.goto(`${site}r/${ended.id}/`)
  await past.locator('button.closure').waitFor()
  const after = await past.locator('button.closure').innerText()
  add(rows, '结束日期过了，写没有核对，不说还封着', after.includes('是否恢复没有核对') && !after.includes('起临时封闭'), after)
  await past.context().close()
  // 离核对日超过 30 天再打开，提示自己说明已经旧了。
  const later = await open(320, 568)
  await later.clock.setFixedTime(Date.parse(list[0].checked) + 40 * 86400e3)
  await later.goto(`${site}r/${ids[0]}/`)
  await later.locator('button.closure').waitFor()
  add(rows, '超过一个月没有核对', (await later.locator('button.closure').innerText()).includes('这条提醒已超过一个月没有核对'))
  await later.locator('button.closure').click()
  // 窗口先打开，说明随后才到。
  await later.locator('dialog.information[open] .reading').waitFor()
  add(rows, '超过一个月没有核对 点开也写', (await later.locator('dialog[open]').innerText()).includes('这条提醒已超过一个月没有核对'))
  await later.context().close()
  // 关掉脚本，分享页自己说清楚。
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 568 } })
  const page = await context.newPage()
  for (const id of ids) {
    await page.goto(`${site}r/${id}/`)
    const text = await page.locator('#card').innerText()
    add(rows, `无脚本 ${id}`, text.includes(shutLine[id]) && list.filter((c) => c.id === id).every((c) => text.includes(c.note) && text.includes(c.checked)))
    if (process.env.SHOTS && id === ids[0]) await page.screenshot({ path: join(out, '封闭-无脚本.jpg'), type: 'jpeg', quality: 85 })
  }
  await context.close()
  report('封闭标记', rows)
}

// 没有封闭提示的路线：起终点的圆不被剖面、按钮、比例尺和文字盖住。这些路线修前各有一种尺寸会。
async function ends() {
  const rows = []
  const ids = ['west-lake', 'jiuxi', 'taishan', 'maclehose', 'changle', 'xishan', 'feiyun', 'jizu', 'fitz-roy', 'xiongying', 'huishan-flower', 'qiniang']
  await share(ids, async (id) => {
    const page = await open(1440, 900, record)
    try {
      await page.goto(`${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#status').waitFor({ state: 'hidden' })
      for (const mode of ['立体', '平面']) {
        if (mode === '平面') await page.locator('[data-act=flat]').click()
        for (const [width, height] of [[1440, 900], [1024, 768], [820, 1180], [390, 844], [844, 390]]) {
          await page.setViewportSize({ width, height })
          await settle(page)
          const { ends, over } = await page.evaluate(marksOver)
          add(rows, `${width}×${height} ${mode} ${id}`, ends && !over.length, ends ? over.join('、') : '没有起终点')
        }
      }
    } catch (e) {
      add(rows, `${id} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('起终点', rows)
}

// 手机小屏，全部路线：圆的个数和标签文字同 V7 一样。V7 上圆没被盖的一点不动，被盖的要露出来。
// v7-ends.json 是正式版 7dd4c40 上量的，每条依次是圆的位置、标签文字，圆被盖住的末尾写「盖」。
// 让位以后，线被字和按钮挡住的不能比 V7 多。v7-lines.json 是同一版上量的，占全线的百分之几。
// SIZES 只跑其中几种尺寸，PART=1/4 只跑四份里的第一份，好同时跑。
async function small() {
  const rows = []
  const lines = JSON.parse(readFileSync(new URL('./v7-lines.json', import.meta.url)))
  const before = JSON.parse(readFileSync(new URL('./v7-ends.json', import.meta.url)))
  const sizes = [[320, 568], [360, 640], [375, 667]].filter(([w, h]) => !process.env.SIZES || process.env.SIZES.split(',').includes(`${w}x${h}`))
  // 按钮、比例尺和文字之间没有空位，保持 V7 的样子：终点的圆擦到按钮边，盖住不到 2%。
  const stuck = ['320x568 立体 badu-ginkgo']
  const [part, parts] = (process.env.PART || '1/1').split('/').map(Number)
  const ids = Object.keys(before['320x568 立体']).filter((_, i) => i % parts === part - 1)
  await share(sizes.flatMap(([w, h]) => ids.map((id) => [w, h, id])), async ([w, h, id]) => {
    const page = await open(w, h, record)
    try {
      await page.goto(`${site}r/${id}/`, { waitUntil: 'domcontentloaded' })
      await page.locator('#card').waitFor({ state: 'detached' })
      await page.locator('#status').waitFor({ state: 'hidden' })
      for (const mode of ['立体', '平面']) {
        if (mode === '平面') await page.locator('[data-act=flat]').click()
        await settle(page)
        const what = `${w}x${h} ${mode} ${id}`
        const old = before[`${w}x${h} ${mode}`][id]
        const at = old.filter((v) => typeof v === 'number'), words = old.filter((v) => typeof v === 'string' && v !== '盖')
        const now = await page.evaluate(() => ({ at: window.frame.rings.flat(), words: window.frame.words }))
        add(rows, what + ' 圆和标签的数目、文字', now.at.length === at.length && now.words.join() === words.join(), now.words.join('、'))
        if (old.includes('盖') && !stuck.includes(what)) {
          const over = (await page.evaluate(marksOver)).over.filter((o) => o.startsWith('圆'))
          add(rows, what + ' 圆露出来', !over.length, over.join('、'))
          const was = lines[`${w}x${h} ${mode}`][id], share = await lineUnder(page)
          add(rows, what + ' 线没有多挡', share <= was + 0.1, `V7 ${was}%，现在 ${share.toFixed(2)}%`)
        } else add(rows, what + ' 没有动', at.every((v, i) => Math.abs(v - now.at[i]) < 1), now.at.map(Math.round).join())
      }
    } catch (e) {
      add(rows, `${w}x${h} ${id} 中断`, false, e.message.split('\n')[0])
    }
    await page.context().close()
  })
  report('小屏取景', rows)
}

const groups = { contrast, pano, lines, search, resize, profile, words, film, closures, ends, small }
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

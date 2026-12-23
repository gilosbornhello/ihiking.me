// V4 收尾的最小用例：后退、平面图说明、比例尺、成片封面与预览、形象边界。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/edges.mjs [back legend scale studio cover preview]
// 不给 SITE 时直接读取 dist，不起服务。不给 OUT 时写到 OSSTACK_SCRATCH_ROOT。外部请求一律拦下。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { trails } from './expected.mjs'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-edges')
mkdirSync(out, { recursive: true })
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const site = process.env.SITE || 'http://ihiking.test/'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'] })
const failures = []
const check = (name, ok, detail = '') => {
  if (!ok) failures.push(name + ' ' + detail)
  console.log(ok ? '通过' : '失败', name, ok ? '' : detail)
}
const at = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
async function open(options = at(390, 844), script) {
  const context = await browser.newContext(options)
  const outside = []
  await context.route((u) => !/^(blob|data):/.test(u.href), (route) => {
    const url = new URL(route.request().url())
    if (!url.href.startsWith(site)) {
      outside.push(url.href)
      return route.abort()
    }
    if (process.env.SITE) return route.continue()
    let file = join(dist, decodeURIComponent(url.pathname))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return route.fulfill({ status: 404, body: '' })
    return route.fulfill({ contentType: types[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) })
  })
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
async function visit(page, path) {
  await page.goto('about:blank')
  await page.goto(site + path)
  await ready(page)
}
const viewer = (page) => page.locator('dialog.real[open]')

async function back() {
  const { length } = trails.find((t) => t.id === 'xiongying')
  const direct = async (path) => {
    const page = await open(at(360, 740))
    await visit(page, path)
    await page.locator('#seek').evaluate((e) => { e.value = 700; e.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.click('[data-act=real]')
    await page.locator('.strip button').nth(2).click()
    await page.reload()
    await page.locator('dialog.real .leave').click()
    await viewer(page).waitFor({ state: 'detached' })
    await page.goBack()
    // 误跳的第二步是异步的，留出时间让它发生，再看人在哪里。
    await page.waitForTimeout(1000)
    const here = (await page.evaluate(() => location.href)).startsWith(site)
    check(`直接打开 /${path} 后退留在地图`, here && !page.url().includes('view='), await page.evaluate(() => location.href))
    if (here) {
      await ready(page)
      const spots = [Number(await page.inputValue('#seek')) / 1000, Number(new URL(page.url()).searchParams.get('at'))]
      check('直接打开，后退后里程不变', spots.every((f) => Math.abs(f - 0.7) * length <= 10), spots.join())
    }
    await page.context().close()
  }
  await Promise.all(['?trail=xiongying&at=0.842871', 'r/xiongying/?at=0.842871'].map(direct))
  const page = await open(at(360, 640))
  await page.goto(site + '?collection=jzh&province=浙江&city=杭州')
  await page.locator('dialog.library[open]').waitFor()
  await page.locator('.entry[data-id=jiuxi]').evaluate((e) => e.click())
  await page.waitForURL((u) => u.searchParams.get('trail') === 'jiuxi')
  await ready(page)
  await page.reload()
  await ready(page)
  for (let i = 0; i < 2; i++) {
    await page.click('[data-act=real]')
    await viewer(page).waitFor()
    await page.reload()
    await page.locator('dialog.real .leave').click()
    await viewer(page).waitFor({ state: 'detached' })
    await ready(page)
    await page.reload()
    await ready(page)
  }
  await page.goBack()
  check('清单进入，路线页和实景都刷新过、看两次，仍一次回清单', await page.locator('dialog.library[open]').waitFor({ timeout: 4000 }).then(() => true, () => false), page.url())
  await page.context().close()
}

// 说明不与任何东西互相遮盖，剖面收起、展开都量。
async function legend() {
  await Promise.all([[568, 320], [667, 375], [740, 360]].map(async ([w, h]) => {
    const page = await open(at(w, h))
    for (const id of ['badu-wulong', 'badu-ginkgo']) {
      await visit(page, '?trail=' + id)
      await page.click('[data-act=flat]')
      for (const folded of [true, false]) {
        if (!folded) await page.click('[data-act=fold]')
        await settle(page)
        const hits = await page.evaluate(() => {
          const g = document.querySelector('.ground')
          const a = g.getBoundingClientRect()
          if (!g.checkVisibility() || !a.width) return ['没有说明']
          const off = a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight ? ['出屏'] : []
          return [...off, ...['.switch', '.lens button', '#mapScale', '.place', '#route h1', '.range', '.pair', '.stats', '.actions button', '#controls>*', '#profile', 'header', 'footer button'].filter((s) => [...document.querySelectorAll(s)].some((e) => {
            const b = e.getBoundingClientRect()
            return b.width && a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 1 > b.top
          }))]
        })
        check(`说明 ${w}×${h} ${id} 剖面${folded ? '收起' : '展开'}`, !hits.length, hits.join('、'))
        await page.screenshot({ path: join(out, `说明-${w}x${h}-${id}-${folded ? '收起' : '展开'}.png`) })
      }
    }
    await page.context().close()
  }))
}

async function scale() {
  const page = await open(at(320, 568), () => {
    const proto = CanvasRenderingContext2D.prototype, { clearRect, roundRect, fillText } = proto
    let box
    proto.clearRect = function (...a) { if (this.canvas.id === 'track') window.labels = {}; return clearRect.apply(this, a) }
    proto.roundRect = function (x, y, w, h, r) { box = [x, y, w, h]; return roundRect.call(this, x, y, w, h, r) }
    proto.fillText = function (s, ...a) { if (this.canvas.id === 'track' && box) window.labels[s] = box; return fillText.call(this, s, ...a) }
  })
  await visit(page, '?trail=xiongying')
  const got = await page.evaluate(() => {
    const r = document.querySelector('#mapScale').getBoundingClientRect(), b = window.labels['起终点']
    return { b, r: [r.x, r.y, r.width, r.height], hit: !b || (r.left < b[0] + b[2] && r.right > b[0] && r.top < b[1] + b[3] && r.bottom > b[1]) }
  })
  check('320×568 起终点不压比例尺', !got.hit, JSON.stringify(got))
  await page.screenshot({ path: join(out, '比例尺-320x568.png') })
  await page.context().close()
}

const said = (page, words) => page.waitForFunction((w) => new RegExp(w).test(document.querySelector('.studio-state,.film-state')?.textContent ?? ''), words).then(() => true, () => false)
// 整张纯红的合成图，四角的颜色一看便知。
async function pick(page) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = c.height = 400
    const x = c.getContext('2d')
    x.fillStyle = '#e01020'
    x.fillRect(0, 0, 400, 400)
    return [...new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer())]
  })
  await page.locator('.studio .file').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(bytes) })
}
const dot = (page, x, y) => page.locator('.crop').evaluate((c, [x, y]) => [...c.getContext('2d').getImageData(x, y, 1, 1).data], [x, y])
async function studio() {
  const page = await open(undefined, () => {
    const make = window.createImageBitmap
    window.lag = 0
    window.createImageBitmap = async (...a) => { const image = await make(...a); await new Promise((r) => setTimeout(r, window.lag)); return image }
    const refuse = () => { throw new DOMException('denied', 'SecurityError') }
    Storage.prototype.setItem = Storage.prototype.removeItem = refuse
  })
  await visit(page, '?trail=xiongying')
  await page.click('[data-act=me]')
  await pick(page)
  await said(page, '拖动圆形')
  const [middle, corner] = [await dot(page, 128, 128), await dot(page, 8, 8)]
  check('头像 圆内是照片，圆外四角不留原背景', middle[0] > 200 && middle[1] < 60 && corner[0] - corner[1] < 30, JSON.stringify([middle, corner]))
  for (const [button, name] of [['.use', '保存'], ['.clear', '清除']]) {
    await page.click('.studio ' + button)
    const words = await page.locator('.studio-state').innerText()
    check(`头像 不能${name}时说明仅本次、下次可能是旧形象`, /仅本次生效/.test(words) && /下次打开可能仍是/.test(words), words)
  }
  await pick(page)
  await said(page, '拖动圆形')
  await page.evaluate(() => (window.lag = 700))
  await pick(page)
  await said(page, '正在读取')
  await page.click('.studio .remove')
  await page.waitForTimeout(1100)
  const words = await page.locator('.studio-state').innerText()
  check('头像 点「不用头像」后，迟到的图片不再出现', (await dot(page, 128, 128))[3] === 0 && /已从预览中去掉/.test(words), words)
  await page.evaluate(() => (window.lag = 0))
  // 真实浏览器里，输入框没清空时重选同一个文件不会触发 change。
  check('头像 作废后输入框已清空，能重选同一张', (await page.locator('.studio .file').inputValue()) === '')
  await pick(page)
  check('头像 之后还能再选', await said(page, '拖动圆形'))
  await page.context().close()
}

// 缩成 18×32 的亮度，看得出是不是空白，也能比较两幅画面。
const thumb = (page, q) => page.locator(q).evaluate((e) => {
  const c = document.createElement('canvas')
  c.width = 18
  c.height = 32
  const x = c.getContext('2d')
  x.drawImage(e, 0, 0, 18, 32)
  const { data } = x.getImageData(0, 0, 18, 32)
  return Array.from({ length: 576 }, (_, i) => Math.round((data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3))
})
const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
async function cover() {
  for (const [w, h] of [[390, 844], [320, 568], [568, 320]]) {
    const page = await open(at(w, h))
    await visit(page, '?trail=xiongying')
    await page.waitForLoadState('networkidle')
    const asked = []
    page.on('request', (r) => asked.push(new URL(r.url()).pathname))
    await page.click('[data-act=movie]')
    await page.locator('.film[open]').waitFor()
    await settle(page)
    const first = await thumb(page, '.screen canvas')
    check(`封面 ${w}×${h} 不是空白`, Math.max(...first) - Math.min(...first) > 80 && new Set(first).size > 30, `${Math.min(...first)}–${Math.max(...first)}`)
    check('封面 不另取图', !asked.some((p) => !/^\/assets\/.*\.(js|css)$/.test(p)), asked.join())
    await page.screenshot({ path: join(out, `封面-${w}x${h}.png`) })
    if (w === 390) {
      await page.click('.film .make')
      await page.waitForFunction(() => document.querySelector('.film progress').value > 5)
      check('封面 合成时换成短片画面', apart(first, await thumb(page, '.screen canvas')) > 8)
      await page.click('.film .halt')
      await said(page, '已取消')
      const off = apart(first, await thumb(page, '.screen canvas'))
      check('封面 取消后回到封面，可以重试', off < 1 && (await page.locator('.film .make').innerText()) === '重新生成', off)
    }
    await page.context().close()
  }
}
// 真的合成一段：封面不在文件里，切到后台时预览停下。
async function preview() {
  const page = await open()
  await visit(page, '?trail=xiongying')
  await page.click('[data-act=movie]')
  await settle(page)
  const first = await thumb(page, '.screen canvas')
  await page.click('.film .make')
  await page.locator('.film .keep').waitFor({ timeout: 60000 })
  const words = await page.locator('.film').innerText()
  check('成片 文字不说全线', !words.includes('全线'), words)
  await page.waitForFunction(() => !document.querySelector('.film video').paused)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  check('成片 切后台时预览暂停，文件还在', (await page.locator('.film video').evaluate((v) => v.paused)) && (await page.locator('.film .keep').isVisible()))
  for (const time of [0.02, 0.1]) {
    await page.locator('.film video').evaluate((v, time) => new Promise((r) => { v.onseeked = r; v.currentTime = time }), time)
    const off = apart(first, await thumb(page, '.film video'))
    check(`成片 ${time} 秒处不是封面`, off > 8, off)
  }
  await page.locator('.film video').evaluate((v) => new Promise((r) => { v.onseeked = r; v.currentTime = v.duration - 0.3 }))
  await page.locator('.screen').screenshot({ path: join(out, '末帧.png') })
  check('成片 没有外部请求', !page.outside.length, page.outside.join())
  await page.context().close()
}

const jobs = { back, legend, scale, studio, cover, preview }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs)) await jobs[name]().catch((e) => check(name + ' 中断', false, e.message))
} finally {
  await browser.close()
}
assert.equal(failures.length, 0, '\n' + failures.join('\n'))
console.log('全部通过，输出在', out)

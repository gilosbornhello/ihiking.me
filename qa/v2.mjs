// V2 浏览器验收：构建身份、报告问题、八都岕平面图图例。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v2.mjs [build report denied wide narrow legend]
// 不给 SITE 时直接读取 dist，不需要预览服务。外部请求一律用替身，不联网。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const site = process.env.SITE || 'http://ihiking.test/'
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.OUT || join(tmpdir(), 'ihiking-v2')
mkdirSync(out, { recursive: true })
const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const catalog = read('public/catalog.json')
const trail = (id) => catalog.find((t) => t.id === id)
const failures = []
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'],
})
const report = (name, rows) => {
  writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
  for (const r of rows.filter((r) => !r.ok)) failures.push(`${name} ${r.name} ${r.detail ?? ''}`)
  console.log(name, rows.filter((r) => r.ok).length + '/' + rows.length)
}
const phone = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const at = (width, height) => ({ ...phone, viewport: { width, height } })
const sizes = [
  ['桌面1280×800', {}],
  ['平板768×1024', at(768, 1024)],
  ['模拟390×844', at(390, 844)],
  ['模拟360×740', phone],
  ['模拟360×640', at(360, 640)],
  ['模拟320×568', at(320, 568)],
  ['模拟横屏740×360', at(740, 360)],
  ['模拟横屏667×375', at(667, 375)],
  ['模拟横屏568×320', at(568, 320)],
]
// clipboard: ok 记下文本，denied 权限被拒，none 没有接口。系统分享只计数，不应被调用。
async function open(options = {}, clipboard = 'ok', webgl = true) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (!url.href.startsWith(site)) return route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' })
    if (process.env.SITE) return route.continue()
    const file = join(dist, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname))
    if (!existsSync(file)) return route.fulfill({ status: 404, body: '' })
    return route.fulfill({ contentType: types[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) })
  })
  await context.addInitScript(
    ([clipboard, webgl]) => {
      window.copied = []
      window.shared = 0
      const writeText = async (s) => {
        if (clipboard === 'denied') throw new DOMException('x', 'NotAllowedError')
        window.copied.push(s)
      }
      Object.defineProperty(navigator, 'share', { value: async () => void window.shared++, configurable: true })
      Object.defineProperty(navigator, 'clipboard', { value: clipboard === 'none' ? undefined : { writeText }, configurable: true })
      if (webgl) return
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
        return kind.startsWith('webgl') ? null : get.call(this, kind, ...a)
      }
    },
    [clipboard, webgl],
  )
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  return page
}
async function visit(page, query) {
  // 只差锚点的地址不会重新载入，先离开。
  await page.goto('about:blank')
  await page.goto(query.startsWith('http') ? query : site + query, { timeout: 30000 })
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
}
const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
const seek = (page, f) =>
  page.locator('#seek').evaluate((input, v) => {
    input.value = v
    input.dispatchEvent(new Event('input'))
  }, f * 1000)
const viewer = 'dialog.real[open],dialog.hosted[open]'
const picture = (page) =>
  page.evaluate(() => (document.querySelector('.host-player iframe')?.src ?? document.querySelector('.real .credit a')?.href) + ' ' + document.querySelector('#route h1').textContent)
const mapState = (page) =>
  page.evaluate(() => ({
    route: document.querySelector('#route h1').textContent,
    seek: Number(document.querySelector('#seek').value) / 1000,
    eye: document.querySelector('#atlas').classList.contains('walking'),
    flat: document.querySelector('#atlas').classList.contains('flat-mode'),
    globe: document.querySelector('#app').classList.contains('global'),
  }))
const allowed = ['trail', 'view', 'spot', 'at', 'flat', 'collection', 'province', 'city']
const dirt = '&utm_source=wx&phone=13800000000&lat=30.2#me@example.com'
const sphere = read('public/views/mont-blanc.json').findIndex((v) => v.kind === 'sphere') + 1
const windows = [
  ['照片', '?trail=jiuxi&view=real&spot=3'],
  ['照片', '?trail=xiongying&view=real&spot=5'],
  ['本站全景', '?trail=mont-blanc&view=real&spot=' + sphere],
  ['Google 全景', '?trail=xiongying&view=360&spot=2'],
  ['Google 全景', '?trail=jiuxi&view=360&spot=1'],
]
function shape(text, page, view) {
  const { width, height } = page.viewportSize()
  const lines = text.split('\n')
  const want = [/^版本：v\d+$/, /^链接：http\S+$/, /^浏览器：Chrome \d+$/, new RegExp(`^屏幕：${width}×${height}$`), new RegExp(`^3D：${view}$`), /^时间：\d{4}-\d\d-\d\d \d\d:\d\d（北京时间）$/]
  const problems = want.flatMap((re, i) => (re.test(lines[i]) ? [] : ['第 ' + (i + 1) + ' 行：' + lines[i]]))
  if (lines.length !== want.length) problems.push('行数 ' + lines.length)
  if (/Mozilla|wx|138|30\.2|#|example/.test(text)) problems.push('带了多余信息')
  const link = new URL(lines[1].slice(3))
  const extra = [...link.searchParams.keys()].filter((k) => !allowed.includes(k))
  if (extra.length) problems.push('多余参数 ' + extra)
  return { link: link.href, problems }
}

async function buildIdentity() {
  const rows = []
  const page = await open()
  await visit(page, '?trail=jiuxi')
  await page.locator('[data-act=info]:visible').first().click()
  const shown = await page.locator('dialog.information .build').innerText()
  const info = await page.evaluate(() => fetch('/version.json').then((r) => r.json()))
  rows.push({ name: '帮助与 version.json 一致', ok: shown === `版本 ${info.version} · 构建于 ${info.date}`, detail: shown + ' / ' + JSON.stringify(info) })
  await page.context().close()
  report('构建身份', rows)
}

// 报告里的链接在新窗口打开，仍是发出者当时看到的站、进度和视角。
async function copying() {
  const rows = []
  await Promise.all(sizes.filter(([s]) => /1280|360×740|740×360/.test(s)).map(async ([size, options]) => {
    const page = await open(options)
    const receiver = await open(options)
    const requests = []
    page.on('request', (r) => requests.push(r.url()))
    const take = async (name, view, button, check) => {
      const row = { name: `${size} ${name}`, ok: false }
      rows.push(row)
      try {
        await settle(page)
        const url = page.url()
        const sent = requests.length
        await button.click()
        await page.waitForFunction(() => window.copied.length)
        const text = (row.text = await page.evaluate(() => window.copied.pop()))
        const { link, problems } = shape(text, page, view)
        if ((await button.innerText()).trim() !== '已复制') problems.push('按钮没有回应')
        await page.waitForTimeout(150)
        if (requests.length !== sent) problems.push('发出请求 ' + requests.slice(sent))
        if (await page.evaluate(() => window.shared)) problems.push('调用了系统分享')
        if (page.url() !== url) problems.push('地址变了')
        await visit(receiver, link)
        problems.push(...(await check(new URL(link).searchParams)))
        if (await receiver.locator('.notice:visible').count()) problems.push('接收者看到提示')
        row.ok = !problems.length
        row.detail = problems.join('；')
      } catch (e) {
        row.detail = e.message.split('\n')[0]
      }
    }
    for (const [kind, query] of windows) {
      await visit(page, query + dirt)
      await page.locator(viewer).waitFor()
      const id = new URL(page.url()).searchParams.get('trail')
      for (const step of ['打开的站', '翻一站后']) {
        if (step === '翻一站后') {
          const next = page.locator('.following')
          await ((await next.isDisabled()) ? page.locator('.prior') : next).click()
        }
        const what = await picture(page)
        await take(`${kind} ${trail(id).name} ${step}`, '开', page.locator('dialog[open] .report-spot'), async () => {
          await receiver.locator(viewer).waitFor()
          const got = await picture(receiver)
          return got === what ? [] : ['打开的是 ' + got]
        })
      }
    }
    // 帮助：拖动进度、第一视角、平面图都不写进地址栏，报告要写当前画面。
    for (const mode of ['进度', '第一视角', '第一视角起点', '平面图', '全球地图']) {
      await visit(page, '?trail=xiongying&collection=jzh' + dirt)
      if (mode.startsWith('第一视角')) {
        await page.click('[data-act=eye]')
        await seek(page, mode === '第一视角' ? 0.432 : 0)
      }
      if (mode === '平面图') await page.click('[data-act=flat]')
      if (['平面图', '进度'].includes(mode)) await seek(page, 0.617)
      if (mode === '全球地图') await page.locator('[data-act=earth]').click()
      await page.locator('[data-act=info]:visible').first().click()
      const before = await mapState(page)
      await take('帮助 ' + mode, mode === '平面图' ? '关（平面图）' : '开', page.locator('dialog[open] [data-act=report]'), async (q) => {
        await receiver.waitForTimeout(500)
        const after = await mapState(receiver)
        const { length } = trail('xiongying')
        const problems = ['route', 'eye', 'flat', 'globe'].filter((k) => before[k] !== after[k])
        if (Math.abs(before.seek - after.seek) * length > 10 || Math.abs((Number(q.get('at')) || 0) - before.seek) * length > 10) problems.push('里程不符')
        return problems
      })
    }
    await receiver.context().close()
    await page.context().close()
  }))
  const bare = await open(phone, 'ok', false)
  await visit(bare, '?trail=badu-ginkgo')
  await bare.locator('[data-act=info]:visible').first().click()
  await bare.click('dialog[open] [data-act=report]')
  await bare.waitForFunction(() => window.copied.length)
  const { problems } = shape(await bare.evaluate(() => window.copied.pop()), bare, '不可用')
  rows.push({ name: '没有 WebGL 也能报告', ok: !problems.length, detail: problems.join('；') })
  await bare.context().close()
  report('报告问题', rows)
}

async function denied() {
  const rows = []
  await Promise.all(sizes.filter(([s]) => /1280|360×640|320/.test(s)).map(async ([size, options]) => {
    for (const kind of ['denied', 'none']) {
      const page = await open(options, kind)
      for (const [where, query] of [['帮助', '?trail=jiuxi'], ...windows.slice(1, 4)]) {
        const row = { name: `${size} ${kind} ${where}`, ok: false }
        rows.push(row)
        try {
          await visit(page, query)
          if (where === '帮助') {
            await page.locator('[data-act=info]:visible').first().click()
            await page.locator('dialog[open] [data-act=report]').scrollIntoViewIfNeeded()
          } else await page.locator(viewer).waitFor()
          const button = page.locator('dialog[open] [data-act=report],dialog[open] .report-spot')
          const what = await picture(page)
          const scroll = () => page.evaluate(() => document.querySelector('dialog[open] .reading')?.scrollTop ?? 0)
          const was = await scroll()
          await button.click()
          const field = page.locator('.report-copy textarea')
          await field.waitFor()
          await settle(page)
          const problems = []
          const { problems: wrong } = shape(await field.inputValue(), page, '开')
          problems.push(...wrong)
          if (!(await field.evaluate((e) => e.selectionStart === 0 && e.selectionEnd === e.value.length && document.activeElement === e))) problems.push('没有选中')
          const box = await page.locator('.report-copy').evaluate((e) => {
            const b = e.getBoundingClientRect()
            return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight
          })
          if (!box) problems.push('窗口出屏')
          for (const b of await reach(page, '.report-copy')) if (b.bad) problems.push(`${b.name} ${b.bad}`)
          if (where === '帮助') await page.screenshot({ path: join(out, `${size}-${kind}-手动复制.jpg`), type: 'jpeg', quality: 86 })
          await page.click('.report-copy .copy')
          if (!/已复制|长按/.test(await page.locator('.report-copy .copy').innerText())) problems.push('复制按钮没有回应')
          if (kind === 'denied') await page.keyboard.press('Escape')
          else await page.click('.report-copy .tool')
          await page.locator('.report-copy').waitFor({ state: 'detached' })
          if (!(await button.isVisible()) || (await picture(page)) !== what || (await scroll()) !== was) problems.push('没有回到原窗口')
          if (!(await button.evaluate((e) => document.activeElement === e))) problems.push('焦点没有回到按钮')
          row.ok = !problems.length
          row.detail = problems.join('；')
        } catch (e) {
          row.detail = e.message.split('\n')[0]
        }
      }
      // 手动复制开着时按浏览器后退，不留下孤立的窗口。
      const row = { name: `${size} ${kind} 后退`, ok: false }
      rows.push(row)
      try {
        await visit(page, '?trail=jiuxi')
        await page.locator('[data-act=real]').dispatchEvent('click')
        await page.locator('.report-spot').click()
        await page.locator('.report-copy').waitFor()
        await page.goBack()
        await page.locator(viewer).waitFor({ state: 'detached' })
        row.ok = !(await page.locator('dialog[open]').count())
      } catch (e) {
        row.detail = e.message.split('\n')[0]
      }
      await page.context().close()
    }
  }))
  report('复制失败', rows)
}

// 可点范围按最上层元素逐像素量，和 gate2 的口径相同。
const reach = (page, root) =>
  page.evaluate((root) => {
    return [...document.querySelector(root).querySelectorAll('button')]
      .filter((e) => e.checkVisibility() && !e.disabled)
      .flatMap((e) => {
        const b = e.getBoundingClientRect()
        const strip = e.closest('.strip,.host-stops')?.getBoundingClientRect()
        if (strip && (b.left < strip.left - 1 || b.right > strip.right + 1)) return []
        const own = (x, y) => { const hit = document.elementFromPoint(x, y); return !!hit && e.contains(hit) }
        const x = Math.floor(b.x + b.width / 2) + 0.5, y = Math.floor(b.y + b.height / 2) + 0.5
        const go = (dx, dy) => { let n = 0; while (n < 900 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
        const w = own(x, y) ? go(-1, 0) + go(1, 0) + 1 : 0
        const h = own(x, y) ? go(0, -1) + go(0, 1) + 1 : 0
        const stolen = [[b.left + 1.5, y], [b.right - 1.5, y], [x, b.top + 1.5], [x, b.bottom - 1.5]].some(([x, y]) => !own(x, y))
        return [{ name: e.ariaLabel || e.innerText.trim(), bad: w < 44 || h < 44 || stolen ? `${w}×${h}${stolen ? ' 被抢' : ''}` : '' }]
      })
  }, root)
// 把报告按钮藏起来再量一次：原来的按钮大小和画面高度应当不变。
const measure = (page, hidden) =>
  page.evaluate((hidden) => {
    const mine = document.querySelector('dialog[open] .report-spot')
    if (hidden) mine.style.display = 'none'
    const root = document.querySelector('dialog[open]')
    const size = (e) => { const b = e.getBoundingClientRect(); return [b.width, b.height] }
    const result = Object.fromEntries([...root.querySelectorAll('button:not(.report-spot),.host-player,.real-bottom,.host-panel,.host-stops,.strip')].map((e, i) => [i + ' ' + (e.ariaLabel || e.className), size(e)]))
    mine.style.display = ''
    return result
  }, hidden)
async function layout(part = sizes, label = '') {
  const rows = []
  const queue = [...part]
  await Promise.all([0, 1, 2].map(async () => {
    for (let next; (next = queue.shift()); ) {
      const [size, options] = next
      const page = await open(options)
      for (const [i, [kind, query]] of windows.entries())
        // 从链接打开时多一行里程，自己打开时没有，两种都量。
        for (const linked of [true, false]) {
          const name = `${size} ${kind} ${i + 1}${linked ? ' 从链接打开' : ''}`
          try {
            await visit(page, linked ? query : query.replace(/&.*/, ''))
            // 568×320 路线页的实景按钮早就被文字压住，这里只量打开后的窗口，所以直接派发点击。
            if (!linked) await page.locator(`[data-act=${query.includes('360') ? 'panoramas' : 'real'}]`).dispatchEvent('click')
            await page.locator(viewer).waitFor()
            if (query.includes('real')) await page.locator('.load-state').waitFor({ state: 'hidden' })
            await settle(page)
            const known = (b) => /667|568×320/.test(size) && query.includes('360') && ['上一站', '下一站'].includes(b.name)
            const bad = (await reach(page, 'dialog[open]')).filter((b) => b.bad && !known(b))
            rows.push({ name: name + ' 按钮都点得到', ok: !bad.length, detail: bad.map((b) => b.name + ' ' + b.bad).join('、') })
            const [now, before] = [await measure(page, false), await measure(page, true)]
            // 底栏不能变高，其他部分大小不变；不到 1 像素的取整差不算。
            const moved = Object.keys(now)
              .filter((k) => now[k].some((n, i) => (/real-bottom|host-panel/.test(k) ? n - before[k][i] : Math.abs(n - before[k][i])) >= 1))
              .map((k) => `${k} ${before[k]}→${now[k]}`)
            rows.push({ name: name + ' 不挤占原操作', ok: !moved.length, detail: moved.join('、') })
            const covered = await page.evaluate(() => {
              const a = document.querySelector('dialog[open] .report-spot').getBoundingClientRect()
              return a.left < 0 || a.right > innerWidth || a.bottom > innerHeight
                ? ['出屏']
                : ['.station', '.host-title', '.host-distance', '.host-counter', '.caution', '.facts', '.credit', '.host-meta [role=status]'].filter((s) => {
                    const e = document.querySelector('dialog[open] ' + s)
                    if (!e) return false
                    const range = document.createRange()
                    range.selectNodeContents(e)
                    return [...range.getClientRects()].some((b) => b.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
                  })
            })
            rows.push({ name: name + ' 没盖住文字', ok: !covered.length, detail: covered.join() })
            await page.screenshot({ path: join(out, name.replaceAll(' ', '-') + '.jpg'), type: 'jpeg', quality: 86 })
          } catch (e) {
            rows.push({ name, ok: false, detail: e.message.split('\n')[0] })
          }
        }
      await visit(page, '?trail=jiuxi')
      await page.locator('[data-act=info]:visible').first().click()
      const button = page.locator('dialog[open] [data-act=report]')
      if (await button.count()) {
        await button.scrollIntoViewIfNeeded()
        const box = await button.boundingBox()
        rows.push({ name: size + ' 帮助里的按钮', ok: box.width >= 44 && box.height >= 44, detail: `${box.width}×${box.height}` })
        await page.screenshot({ path: join(out, size + '-帮助.jpg'), type: 'jpeg', quality: 86 })
      } else rows.push({ name: size + ' 帮助里的按钮', ok: false, detail: '没有' })
      await page.context().close()
    }
  }))
  report('报告按钮布局' + label, rows)
}

async function legend() {
  const rows = []
  const words = '外围为按高程绘制的地形示意，不是卫星影像'
  const queue = [...sizes, ['没有 WebGL 360×740', phone, false]]
  const run = async ([size, options, webgl]) => {
    const page = await open(options, 'ok', webgl ?? true)
    const note = page.locator('.ground')
    const seen = async () => (await note.count()) > 0 && (await note.isVisible()) && (await note.innerText()).includes(words)
    for (const id of ['badu-wulong', 'badu-ginkgo']) {
      await visit(page, '?trail=' + id)
      const name = `${size} ${trail(id).name}`
      if (webgl !== false) {
        rows.push({ name: name + ' 立体图里不显示', ok: !(await seen()) })
        await page.click('[data-act=flat]')
      }
      await settle(page)
      rows.push({ name: name + ' 平面图里写明', ok: await seen() })
      // 藏起图例再量一次，只报图例带来的重叠。
      const overlaps = (hide) => page.evaluate((hide) => {
        document.querySelector('.ground')?.style.setProperty('display', hide ? 'none' : '')
        const boxes = ['.switch', '.lens', '#mapScale', '.place', 'h1', '.range', '.pair', '.ground', '.stats', '.actions', '#controls', '#profile', 'header'].map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r?.width)
        const wide = boxes.filter(([, r]) => r.left < 0 || r.right > innerWidth + 1).map(([s]) => s + ' 出屏')
        return [...wide, ...boxes.flatMap(([s, a], i) => boxes.slice(i + 1).filter(([o, b]) => !(s === '.lens' && o === '#mapScale') && a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 1 > b.top).map(([o]) => s + '×' + o))]
      }, hide)
      const old = await overlaps(true)
      const clash = (await overlaps(false)).filter((c) => !old.includes(c))
      rows.push({ name: name + ' 不重叠', ok: !clash.length, detail: clash.join() })
      await page.screenshot({ path: join(out, name.replaceAll(' ', '-') + '-平面图.jpg'), type: 'jpeg', quality: 86 })
      await page.click('[data-act=play]')
      await page.click('[data-act=play]')
      rows.push({ name: name + ' 平面漫游时仍写明', ok: await seen() })
    }
    await visit(page, '?trail=jiuxi&flat=1')
    rows.push({ name: size + ' 其他路线没有', ok: !(await note.count()) })
    await page.context().close()
  }
  await Promise.all([0, 1, 2].map(async () => { for (let next; (next = queue.shift()); ) await run(next) }))
  report('平面图图例', rows)
}

// layout 分两半，可以各开一个进程同时跑。
const wide = sizes.filter(([s]) => !s.startsWith('模拟3'))
const narrow = sizes.filter(([s]) => s.startsWith('模拟3'))
const jobs = { build: buildIdentity, report: copying, denied, wide: () => layout(wide, '-宽屏横屏'), narrow: () => layout(narrow, '-竖屏手机'), legend }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs))
    await jobs[name]().catch((e) => failures.push(name + ' 中断 ' + e.stack.split('\n').slice(0, 3).join(' ')))
} finally {
  await browser.close()
}
if (failures.length) console.log(failures.length + ' 项不符\n' + failures.slice(0, 60).join('\n'))
assert.equal(failures.length, 0)

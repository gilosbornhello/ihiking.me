// 「发现下一站」的浏览器验收：入口、结果、往返、链接和分享、失败重试、七种屏。list 组查清单、搜索和说明类窗口：空闲后取好、断网能开，没取到能重试，先打的字不丢。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/find.mjs [door results round links fail list fit]
// 不给 SITE 时脚本自己临时读取 dist，跑完即关。不给 OUT 时写到 OSSTACK_SCRATCH_ROOT。ENGINE=webkit 换 WebKit。
// 外部请求一律用替身并记为失败，不联网；网页一请求定位就算失败。同时最多开两个页面。
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium, webkit } from 'playwright'
import { trails } from './expected.mjs'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-find')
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
    const asked = () => void (window.located = true)
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: asked, watchPosition: asked } })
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
const facts = read('data/find.json')
const closures = read('data/closures.json')
const shut = (id, kind) => closures.some((c) => c.id === id && c.kind === kind)
// 登记里的一条在界面上该怎么说。这里照约定另写一遍，不借用页面自己的函数。
const beijing = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
const told = (c, text) => {
  if (c.kind === 'closed' && c.what === '整片山') return text.includes('已封山，禁止进入')
  if (!text.includes(c.what)) return false
  if (c.until && c.until < beijing) return /公告写到[^；]*是否恢复没有核对/.test(text)
  return text.includes(c.act ?? (c.kind === 'closed' ? '封闭' : c.kind === 'seasonal' ? c.when ?? '季节性封闭' : '临时封闭')) && (c.kind !== 'temporary' || Boolean(c.since) || /起始和恢复日期未知|公告写到/.test(text))
}
const barred = (id) => shut(id, 'closed') || shut(id, 'temporary')
const all = Object.keys(facts.routes)
const box = 'dialog.discover[open]'
const door = '[data-act=find]:visible'
const own = (path) => /^\/(assets\/discover|find\.json|find-sources)/.test(path)
const ready = (page) => page.locator(box + ' .ask').waitFor()
async function enter(page) {
  await page.press(door)
  await ready(page)
}
const pick = (page, key, value) => page.selectOption(`${box} [name=${key}]`, value)
const look = (page) => page.evaluate((box) => {
  const root = document.querySelector(box)
  if (!root) return null
  const ids = (part) => [...root.querySelectorAll(`section.${part} .entry`)].map((e) => e.dataset.id)
  return {
    yes: ids('yes'), unknown: ids('unknown'),
    count: root.querySelector('.count span').textContent,
    now: Object.fromEntries([...root.querySelectorAll('select')].map((e) => [e.name, e.value])),
    scroll: root.querySelector('.results').scrollTop,
    alert: root.querySelector('.alert:not([hidden])')?.innerText ?? '',
    focus: document.activeElement?.dataset?.id ?? '',
    path: location.pathname + location.search,
  }
}, box)
const map = (page) => page.evaluate(() => ({ path: location.pathname + location.search, h1: document.querySelector('#route h1')?.textContent, dialogs: document.querySelectorAll('dialog[open]').length, title: document.title }))
const shot = (page, name) => page.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 80 })
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const until = (page, run, arg) => page.waitForFunction(run, arg).then(() => true, () => false)
async function quiet(check, page) {
  check('没有请求定位', !(await page.evaluate(() => window.located)))
}

// 后退，地址一变就前进。hold 时把「窗口已关闭」的通知扣住，等窗口重新打开才放行，每次都是最坏的先后。
// 返回没开着的几次。
const flip = (page, times, hold = false) =>
  page.evaluate(
    async ([times, hold]) => {
      const dialog = document.querySelector('dialog')
      const rest = (ms) => new Promise((go) => setTimeout(go, ms))
      const moved = () => new Promise((go) => addEventListener('popstate', go, { once: true }))
      const link = location.href
      const bad = []
      for (let i = 1; i <= times; i++) {
        let held = 0
        const stop = (e) => (e.stopImmediatePropagation(), held++)
        if (hold) addEventListener('close', stop, true)
        const back = moved()
        history.back()
        await back
        const forth = moved()
        history.forward()
        await forth
        await rest(hold ? 200 : 0)
        if (hold) {
          removeEventListener('close', stop, true)
          if (held !== 1) bad.push(`第 ${i} 次扣住 ${held} 个通知`)
          dialog.dispatchEvent(new Event('close'))
        }
        await rest(250)
        if (!dialog.open || location.href !== link) {
          bad.push(`第 ${i} 次停在 ${location.pathname + location.search}，窗口${dialog.open ? '开着' : '没开'}`)
          break
        }
      }
      return bad
    },
    [times, hold],
  )

// 入口、开关、退回、刷新。
async function doorway() {
  const rows = []
  await share([['手机', phone(390, 844)], ['电脑', desk]], async ([name, options]) => {
    const check = job(rows, name)
    const page = await open(options)
    await guard(check, async () => {
      await visit(page, '')
      await page.waitForTimeout(600)
      check('首页不预先载入筛选', !page.asked.some(own), page.asked.filter(own).join())
      check('入口只有一个且写着名字', (await page.locator(door).allInnerTexts()).map((x) => x.trim()).join() === '发现下一站')
      const before = await map(page)
      await enter(page)
      check('打开后才载入', page.asked.some((p) => p === '/find.json') && page.asked.some((p) => p.startsWith('/assets/discover')))
      const first = await look(page)
      check('默认徐家汇两小时', first.now.from === 'xujiahui' && first.now.within === '120', JSON.stringify(first.now))
      check('地址不带出发点', first.path === '/?find=1&within=120', first.path)
      await shot(page, `入口-${name}`)
      await page.press(box + ' .tool')
      check('关闭回到原来的地址', await until(page, (p) => !document.querySelector('dialog[open]') && location.pathname + location.search === p, before.path), (await map(page)).path)
      check('地图和路线没变', same(await map(page), before), JSON.stringify(await map(page)))
      await enter(page)
      await pick(page, 'within', '150')
      await page.keyboard.press('Escape')
      check('Esc 也回到原处', await until(page, (p) => !document.querySelector('dialog[open]') && location.pathname + location.search === p, before.path))
      await enter(page)
      check('再打开条件还在', (await look(page)).now.within === '150')
      await page.goBack()
      check('浏览器后退关掉窗口', await until(page, () => !document.querySelector('dialog[open]')))
      check('后退后还是原路线', same(await map(page), before))
      await page.goForward()
      await ready(page)
      check('前进重新打开，条件不变', (await look(page)).now.within === '150' && (await look(page)).now.from === 'xujiahui')
      const again20 = await flip(page, 20)
      check('后退后立刻前进 20 次，窗口每次都重新打开', !again20.length, again20.join('；'))
      const late = await flip(page, 3, true)
      check('关闭的通知到得再晚，窗口也不会被关掉', !late.length, late.join('；'))
      await ready(page)
      await pick(page, 'from', 'suzhou')
      const kept = await look(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await ready(page)
      const again = await look(page)
      check('刷新后结果相同，出发点还在，地址仍不带', same([again.yes, again.now], [kept.yes, kept.now]) && !again.path.includes('from'), again.path)
      check('只有一个窗口', (await map(page)).dialogs === 1)
      await quiet(check, page)
    })
    await page.context().close()
  })
  report('入口', rows)
}

// 结果和数据对得上，卡片内容齐全。
async function results() {
  const rows = []
  const check = job(rows, '电脑')
  const page = await open(desk)
  await guard(check, async () => {
    await visit(page, '')
    await enter(page)
    page.found = await page.evaluate(() => fetch('/find.json').then((r) => r.json()))
    for (const from of facts.origins) for (const within of ['60', '90', '120', '150', '180']) {
      await pick(page, 'from', from)
      await pick(page, 'within', within)
      const at = facts.origins.indexOf(from)
      const got = await look(page)
      const want = all.filter((id) => facts.routes[id].drive[at] != null && facts.routes[id].drive[at] <= Number(within) && !barred(id))
      const over = (id) => facts.routes[id].drive[at] > Number(within)
      const none = all.filter((id) => !shut(id, 'closed') && !over(id) && (facts.routes[id].drive[at] == null || shut(id, 'temporary')))
      const n = got.count.match(/\d+/g).map(Number)
      check(`${from} ${within}`, same([...got.yes].sort(), want.sort()) && same([...got.unknown].sort(), none.sort()) && n[0] + n[1] + n[2] === all.length && n[0] === want.length, got.count)
    }
    // 刚好 90 分钟的算，多一分钟的不算。
    const edge = all.filter((id) => facts.routes[id].drive.some((m) => m && m % 30 === 0))
    check('数据里有刚好压线的路线', edge.length > 0, edge.join())
    for (const [key, value] of [['avoid', 'steps'], ['avoid', 'dirt'], ['avoid', 'both']]) {
      await pick(page, 'from', 'xujiahui')
      await pick(page, 'within', '180')
      await pick(page, key, value)
      const got = await look(page)
      const bad = got.yes.filter((id) => {
        const g = facts.routes[id].ground
        return g.unknown > 0 || (value !== 'dirt' && g.steps > 0) || (value !== 'steps' && g.dirt > 0)
      })
      check(`${value} 只出标注满的`, !bad.length, bad.join() + ' ' + got.count)
    }
    await pick(page, 'avoid', '')
    await pick(page, 'km', '8')
    await pick(page, 'up', '600')
    const got = await look(page)
    const over = [...got.yes].filter((id) => trails.find((t) => t.id === id).length > 8050 || trails.find((t) => t.id === id).ascent > 600.5)
    check('里程和爬升不超上限', got.yes.length > 0 && !over.length, over.join() + got.count)
    await page.press(box + ' .count button')
    check('清除后只剩出发点和时长', same((await look(page)).now, { from: 'xujiahui', within: '180', km: '', up: '', avoid: '' }))
    check('车程说明只在结果上方写一次', (await page.locator(box + ' .results').innerText()).split('自驾估算，不含拥堵').length === 2 && /^车程是自驾估算，不含拥堵 · \d{4}-\d\d-\d\d 计算$/.test(await page.locator(box + ' .basis').innerText()))
    // text 是整张卡，shown 是不点开就看得见的。
    const cards = await page.locator(box + ' .card').evaluateAll((es) => es.map((e) => {
      const flat = (text) => text.replace(/\s+/g, ' ')
      const [entry, more, list] = [e.querySelector('.entry'), e.querySelector('.more'), e.querySelector('.asides')]
      return { id: entry.dataset.id, shown: flat(entry.innerText), text: flat(entry.innerText + ' ' + list.textContent), says: more.innerText.trim(), aside: [...list.children].map((x) => x.textContent), folded: list.checkVisibility() === false && more.getAttribute('aria-expanded') === 'false', direct: [...entry.querySelectorAll('.remark')].map((x) => x.textContent).filter((x) => !x.startsWith('不能确认：')), inside: entry.contains(more) }
    }))
    const count = {}
    for (const { id, text, shown, says, aside, folded, direct, inside } of cards) {
      const f = facts.routes[id]
      const t = trails.find((t) => t.id === id)
      const lost = []
      const need = (what, ok) => ok || lost.push(what)
      need('折叠', folded && !inside && says === `另有 ${aside.length} 条提醒`)
      const f0 = page.found[id]
      const yearly = closures.filter((c) => c.id === id && c.kind === 'seasonal').length
      need('提醒总数', direct.length === f0.limits.length + yearly && f0.limits.every((x) => direct.includes(x)) && f0.more.every((x) => aside.includes(x)) && !direct.some((x) => aside.includes(x)))
      need('范围', /选段|相关段|接驳段|全线/.test(shown))
      need('里程', shown.includes(`本段 ${(t.length / 1000).toFixed(1)} km`))
      if (f.drive[0] != null) need('车程', shown.includes(`约 ${f.drive[0]} 分钟`))
      else need('车程未知', /车程 未知/.test(shown))
      if (f.driveNote && f.drive[0] != null) need('车程提醒', f.driveNote.text.match(/限行|升降杆|未核实|\d+:\d\d–\d+:\d\d|不要开车/g).every((w) => text.includes(w)))
      // 营业时间只写「景区时间」。别处的「开放」只能出现在说不能去或不确定的话里。
      need('没有写开放', !text.replace(/暂停开放|未查到恢复开放的消息|不开放|只能走开放区域|(?:今年林场的)?开放或禁入情况未核实|开放情况|没查到今年的官方开放或封闭公告|不能当作确认开放|不等于确认开放|是否在开放范围未知/g, '').includes('开放'))
      if (f.driveWhy && f.drive[0] == null) need('未知原因', shown.includes(f.driveWhy.slice(0, 6)))
      if (f.ground.unknown) need('路面缺口', /路面未知|路面只查到/.test(shown))
      // 到达点开不到或没核实的，到起点的路也写未核实。
      if (f.walkIn?.m && f.arrive?.drivable) need('停车后先走', shown.includes('停车后先走'))
      if (f.walkIn?.m == null || !f.arrive?.drivable) need('到起点未核实', shown.includes('到起点怎么走未核实'))
      need('开放情况', /开放情况核对于 \d{4}-\d\d-\d\d，出发前看景区公告|开放情况已超过一个月没有核对/.test(text))
      if (!f.limits && !barred(id)) need('没查到限制的说法', text.includes('没查到限制，不等于确认开放'))
      for (const c of closures.filter((c) => c.id === id && c.kind !== 'closed')) need('封闭登记 ' + c.what, told(c, shown))
      if (shut(id, 'closed')) lost.push('封山的路线出了卡片')
      need('实拍', /实景|实拍/.test(text))
      if (/false|true|undefined|null|NaN|\[object/.test(text)) lost.push('印出了程序里的字')
      if (/总分|评分|推荐|★/.test(text)) lost.push('出现了评分或推荐')
      if (lost.length) check('卡片 ' + id, false, lost.join() + ' | ' + text)
      count.done = (count.done ?? 0) + 1
    }
    check('卡片逐张核对', count.done > 40, count.done + ' 张')
    for (const c of closures.filter((c) => c.kind === 'closed' && all.includes(c.id))) check('写明不能去 ' + c.id, (await page.locator(box + ' .closed').allInnerTexts()).some((x) => told(c, x)))
    check('写明仅供预览', (await page.locator(box).innerText()).includes('仅供预览，不能用于导航'))
    await quiet(check, page)
  })
  await page.context().close()
  // 390×844 一屏至少两张完整的卡。
  {
    const check = job(rows, '手机')
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      await visit(page, '')
      await enter(page)
      for (const from of facts.origins) {
        await pick(page, 'from', from)
        await pick(page, 'within', '120')
        const full = await page.evaluate((box) => {
          const r = document.querySelector(box + ' .results').getBoundingClientRect()
          return [...document.querySelectorAll(box + ' .card')].map((e) => e.getBoundingClientRect()).filter((c) => c.top >= r.top && c.bottom <= r.bottom + 0.5).length
        }, box)
        check(`一屏两张完整的卡 ${from}`, full >= 2, full)
      }
    })
    await page.context().close()
  }
  report('结果', rows)
}

// 打开一条再回来，条件、位置和焦点不变；中间看过实景也一样。
async function round() {
  const rows = []
  await share([['手机', phone(390, 844)], ['电脑', desk]], async ([name, options]) => {
    const check = job(rows, name)
    const page = await open(options)
    await guard(check, async () => {
      await visit(page, '')
      await enter(page)
      await pick(page, 'within', '150')
      await pick(page, 'up', '600')
      const id = 'jiuxi'
      await page.locator(`${box} [data-id=${id}]`).evaluate((e) => e.scrollIntoView({ block: 'center' }))
      await settle(page)
      // 展开和收起都在原地，不打开路线。
      const more = page.locator(`${box} .more[aria-controls=more-${id}]`)
      const list = page.locator(`${box} #more-${id}`)
      const size = await more.boundingBox()
      check('展开按钮够大', size.width >= 44 && size.height >= 44, JSON.stringify(size))
      check('读屏读得出路名和条数', /^九溪十八涧，另有 \d+ 条提醒$/.test(await more.getAttribute('aria-label')) && (await more.getAttribute('aria-controls')) === `more-${id}`)
      const press = () => (options === desk ? more.click() : more.tap())
      const at = await look(page)
      await press()
      check('点开就在原地', (await more.getAttribute('aria-expanded')) === 'true' && (await list.isVisible()) && same(await look(page).then((x) => [x.scroll, x.path]), [at.scroll, at.path]))
      await shot(page, `展开-${name}`)
      await press()
      check('再点收起', (await more.getAttribute('aria-expanded')) === 'false' && !(await list.isVisible()) && (await page.locator(box).count()) === 1)
      await more.focus()
      await page.keyboard.press('Enter')
      check('键盘也能展开，不打开路线', (await list.isVisible()) && (await page.locator(box).count()) === 1)
      await page.locator(`${box} .entry[data-id=${id}]`).evaluate((e) => e.scrollIntoView({ block: 'center' }))
      await settle(page)
      const before = await look(page)
      check('列表真的滚动过', before.scroll > 100, before.scroll)
      const back = async (what) => {
        await page.goBack()
        await ready(page)
        await settle(page)
        const after = await look(page)
        check(what + '条件和结果不变', same([after.now, after.yes, after.unknown], [before.now, before.yes, before.unknown]), JSON.stringify(after.now))
        check(what + '位置不变', Math.abs(after.scroll - before.scroll) <= 1, `${before.scroll} ${after.scroll}`)
        check(what + '焦点在那一条', after.focus === id, after.focus)
        check(what + '展开过的还展开，别的没有', (await list.isVisible()) && (await page.locator(box + ' .more[aria-expanded=true]').count()) === 1)
      }
      await page.press(`${box} [data-id=${id}]`)
      await page.waitForFunction((id) => !document.querySelector('dialog[open]') && location.search.includes('trail=' + id), id)
      await mapped(page)
      check('打开的就是点的那条', (await map(page)).h1.includes(trails.find((t) => t.id === id).name), (await map(page)).h1)
      await back('看完路线 ')
      await page.press(`${box} [data-id=${id}]`)
      await page.waitForFunction((id) => !document.querySelector('dialog[open]') && location.search.includes('trail=' + id), id)
      await mapped(page)
      const spot = await map(page)
      await page.press('#route [data-act=real]')
      await page.locator('dialog.real[open]').waitFor()
      await page.press('dialog.real .leave')
      await page.locator('dialog.real').waitFor({ state: 'detached' })
      await settle(page)
      const left = await map(page)
      check('看完实景回到原路线', left.h1 === spot.h1 && left.dialogs === 0, left.path)
      await back('看完实景 ')
      await shot(page, `返回-${name}`)
      await page.press(box + ' .tool')
      check('最后关掉回到首页', await until(page, () => !document.querySelector('dialog[open]') && !location.search.includes('find')), (await map(page)).path)
    })
    await page.context().close()
  })
  report('往返', rows)
}

// 分享、别人打开、写错的值、旧链接。
async function links() {
  const rows = []
  const list = [
    ['分享', async (check, page) => {
      await visit(page, '')
      await enter(page)
      await pick(page, 'from', 'suzhou')
      await pick(page, 'up', '300')
      const mine = await look(page)
      await page.press(box + ' .send-find')
      const area = page.locator('.find-share textarea')
      check('默认不勾出发点', !(await page.locator('.find-share input').isChecked()))
      await page.press('.find-share .copy')
      const text = await page.evaluate(() => window.copied)
      check('默认不含出发点', !!text && !/苏州站|suzhou|from=/.test(text), text)
      const plain = text.split('\n').at(-1)
      await page.locator('.find-share input').check()
      check('勾上才带', (await area.inputValue()).includes('from=suzhou'))
      const full = (await area.inputValue()).split('\n').at(-1)
      await shot(page, '分享')
      await page.press('.find-share .tool')
      await page.press(box + ' .rest button')
      const report = await (await page.waitForFunction(() => window.copied.includes('find=1') && window.copied)).jsonValue()
      check('报告问题不含出发点，带着条件', !/suzhou|from=|苏州站/.test(report) && report.includes('up=300'), report)
      const other = await open(phone(390, 844))
      await other.goto(plain, { waitUntil: 'domcontentloaded' })
      await ready(other)
      const seen = await look(other)
      check('没带出发点时不替人选', seen.now.from === '' && !seen.yes.length, JSON.stringify(seen.now))
      await pick(other, 'from', 'suzhou')
      check('选同一出发点结果相同', same((await look(other)).yes, mine.yes) && same((await look(other)).unknown, mine.unknown))
      await other.press(box + ' .tool')
      check('从链接进来关掉就是地图', await until(other, () => !document.querySelector('dialog[open]') && !location.search.includes('find') && !!document.querySelector('#route h1')))
      await other.context().close()
      const third = await open(desk)
      await third.goto(full, { waitUntil: 'domcontentloaded' })
      await ready(third)
      check('带出发点的链接直接有结果', same((await look(third)).yes, mine.yes))
      await third.context().close()
    }],
    ['错误值', async (check, page) => {
      await page.goto(site + '?find=1&from=xujiahui&within=121&km=5&km=8&up=<img src=x onerror=alert(1)>&avoid=dirt', { waitUntil: 'domcontentloaded' })
      await ready(page)
      const got = await look(page)
      check('错误值空着', got.now.within === '' && got.now.km === '' && got.now.up === '' && got.now.avoid === 'dirt', JSON.stringify(got.now))
      check('每个都有说明', /车程/.test(got.alert) && /里程/.test(got.alert) && /爬升/.test(got.alert), got.alert)
      check('原文不当成网页', !(await page.locator(box + ' .alert img').count()))
      check('没有当作符合', !got.yes.length)
      await shot(page, '错误值')
      await pick(page, 'within', '120')
      check('重选后说明消失', !(await look(page)).alert)
    }],
    ['不认识的写法', async (check, page) => {
      await visit(page, '?find=2')
      check('不打开窗口，有说明', (await map(page)).dialogs === 0 && (await page.locator('.notice').innerText()).includes('发现下一站'))
    }],
    ['带路线时路线优先', async (check, page) => {
      await visit(page, '?trail=jiuxi&find=1')
      check('打开路线，不开窗口', (await map(page)).dialogs === 0 && (await map(page)).h1.includes('九溪') && !page.asked.some(own), (await map(page)).h1)
    }],
    ['旧链接', async (check, page) => {
      for (const path of ['?trail=west-lake&at=0.25', 'r/fengzhe/', '?collection=jzh&trail=jiuxi']) {
        await visit(page, path)
        check(path, !page.asked.some(own) && (await map(page)).dialogs === 0, (await map(page)).path)
      }
    }],
  ]
  await share(list, async ([name, run]) => {
    const check = job(rows, name)
    const page = await open(desk)
    await guard(check, () => run(check, page))
    await page.context().close()
  })
  report('链接', rows)
}

// 数据没载入时能重试，途中关掉不会再弹。
async function fail() {
  const rows = []
  await share(['find.json', 'assets/discover-'], async (what) => {
    const check = job(rows, what)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      await visit(page, '')
      const stop = (url) => url.pathname.startsWith('/' + what)
      await page.route(stop, (r) => r.abort())
      await page.press(door)
      await page.locator(box + ' [role=alert]').waitFor()
      check('说清楚没载入', (await page.locator(box).innerText()).includes('资料没有载入'))
      await shot(page, '失败-' + what.replace(/\W/g, ''))
      const again = await page.locator(box + ' .finder button').boundingBox()
      check('重试按钮够大', again.width >= 44 && again.height >= 44, JSON.stringify(again))
      await page.unroute(stop)
      await page.press(box + ' .finder button')
      check('重试成功', await page.locator(box + ' .ask').waitFor().then(() => true, () => false))
      await page.press(box + ' .tool')
      check('关掉回到地图', await until(page, () => !document.querySelector('dialog[open]') && !location.search.includes('find')))
    })
    await page.context().close()
  })
  // 朋友发的筛选链接：三种文件各自第一次没取到，恢复后点一次重试就好，地图也一起回来，条件不丢。
  const friend = '?find=1&from=suzhou&within=90&km=8'
  const asks = (page) => page.evaluate(() => { const q = new URL(location.href).searchParams; return ['find', 'within', 'km'].map((k) => q.get(k)).join() })
  const chosen = (page) => page.evaluate((box) => ['from', 'within', 'km'].map((k) => document.querySelector(`${box} [name=${k}]`).value).join(), box)
  await share(['routes/index.json', 'find.json', 'assets/discover-'].flatMap((what) => ['重试', '刷新', '关掉再开'].map((how) => [what, how])), async ([what, how]) => {
    const check = job(rows, `朋友的链接 ${what} ${how}`)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      const stop = (url) => url.pathname.startsWith('/' + what)
      await page.route(stop, (r) => r.abort())
      await page.goto(site + friend, { waitUntil: 'domcontentloaded' })
      const alert = page.locator(box + ' [role=alert]')
      await alert.waitFor()
      check('没载入时地址里条件还在', (await asks(page)) === '1,90,8', page.url())
      // 仍然断着：再试一次照样说清楚，不是没反应。
      const before = page.asked.length
      await page.press(box + ' .finder button')
      await page.waitForTimeout(300)
      await alert.waitFor()
      check('还断着时重试真的去取了', page.asked.slice(before).some((p) => p.startsWith('/' + what)))
      if (how === '关掉再开') {
        await page.press(box + ' .tool')
        await page.locator('dialog[open]').waitFor({ state: 'detached' })
        check('没载入就关掉，条件还在地址里', (await asks(page)) === '1,90,8', page.url())
      }
      await page.unroute(stop)
      if (how === '刷新') await page.reload({ waitUntil: 'domcontentloaded' })
      else await page.press(how === '重试' ? box + ' .finder button' : door)
      check('一次就好', await ready(page).then(() => true, () => false))
      check('朋友的条件都在', (await chosen(page)) === 'suzhou,90,8', await chosen(page))
      check('地图和路线也载入了', await until(page, () => document.querySelector('#status').hidden && document.querySelector('#route h1')?.textContent === '九溪十八涧'))
      check('窗口还开着，地址里还是这些条件', (await page.locator(box).count()) === 1 && (await asks(page)) === '1,90,8', page.url())
      await page.press(box + ' .tool')
      check('关掉回到地图', await until(page, () => !document.querySelector('dialog[open]') && !location.search.includes('find')))
    })
    await page.context().close()
  })
  // 地图慢，资料先失败：不等地图，重试就打开。
  {
    const check = job(rows, '地图没好时重试')
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      let go
      const gate = new Promise((r) => (go = r))
      await page.route((url) => url.pathname.endsWith('.bin'), async (r) => { await gate; await r.continue().catch(() => {}) })
      const stop = (url) => url.pathname === '/find.json'
      await page.route(stop, (r) => r.abort())
      await page.goto(site + friend, { waitUntil: 'domcontentloaded' })
      await page.locator(box + ' [role=alert]').waitFor()
      await page.unroute(stop)
      await page.press(box + ' .finder button')
      check('一次就好', await ready(page).then(() => true, () => false))
      check('这时地图确实还没好', !(await page.locator('#route h1').count()))
      go()
      check('地图随后画好，窗口不动', await until(page, () => document.querySelector('#status').hidden && document.querySelector('dialog.discover[open] .ask')))
      check('朋友的条件都在', (await chosen(page)) === 'suzhou,90,8')
    })
    await page.context().close()
  }
  const check = job(rows, '途中关掉')
  const page = await open(phone(390, 844))
  await guard(check, async () => {
    await visit(page, '')
    let go
    const gate = new Promise((r) => (go = r))
    await page.route((url) => url.pathname === '/find.json', async (r) => { await gate; await r.continue() })
    await page.press(door)
    await page.locator(box).waitFor()
    await page.keyboard.press('Escape')
    go()
    await page.waitForTimeout(800)
    check('不会再弹出来', (await map(page)).dialogs === 0 && !(await map(page)).path.includes('find'), (await map(page)).path)
  })
  await page.context().close()
  report('失败', rows)
}

// 清单、搜索和说明类窗口的脚本：地图画好、页面空闲后先取好，取完断网也能开。没取到就断网，点开时说清楚并能重试。
const isList = (url) => url.pathname.startsWith('/assets/library-')
const doors = [['分享页', 'r/jiuxi/', '[data-act=list]:visible'], ['分享页搜索', 'r/jiuxi/', 'header [data-act=search]'], ['首页搜索', '', 'header [data-act=search]'], ['首页说明', '', 'footer [data-act=info]'], ['来源', '?trail=jiuxi', '.place [data-act=sources]'], ['封闭公告', '?trail=dongbaishan', '[data-act=closure]']]
const inside = (name) => (/搜索|^分享页$/.test(name) ? 'dialog.library[open] .entry' : 'dialog.information[open] .reading')
// 记下地图画好的时刻，和脚本开始取的时刻比。
const watchMap = () => new MutationObserver(() => {
  const status = document.querySelector('#status')
  if (!window.drawn && status?.hidden && document.querySelector('#route h1')) window.drawn = performance.now()
}).observe(document, { subtree: true, childList: true, attributes: true })
const begun = (page, part) => page.evaluate((part) => performance.getEntriesByType('resource').filter((e) => e.name.includes(part)).map((e) => e.startTime), part)
async function windows() {
  const rows = []
  const asked = (page) => page.asked.filter((p) => p.startsWith('/assets/library-')).length
  const stocked = (page) => until(page, () => ['/assets/library-', '/routes/index.json'].every((part) => performance.getEntriesByType('resource').some((e) => e.name.includes(part) && e.responseEnd > 0)))
  // 取好以后断网，什么都不用再取。
  await share(doors, async ([name, path, button]) => {
    const check = job(rows, '取好后断网 ' + name)
    const page = await open(phone(390, 844), watchMap)
    await guard(check, async () => {
      await visit(page, path)
      check('没人点也取好了', await stocked(page))
      const [drawn, script] = [await page.evaluate(() => window.drawn), await begun(page, '/assets/library-')]
      check('地图画好之后才取，只取一次', drawn > 0 && script.length === 1 && script[0] >= drawn, JSON.stringify([drawn, script]))
      check('没有弹出任何东西', (await page.locator('dialog[open]').count()) === 0)
      await page.waitForTimeout(300)
      await page.context().setOffline(true)
      await page.locator(button).first().tap()
      check('断网能打开', await page.locator(inside(name)).first().waitFor().then(() => true, () => false))
      if (name.includes('搜索')) {
        await page.fill('#q', '九溪十八涧')
        check('断网能搜', (await page.locator('.library .entry').evaluateAll((all) => all.map((e) => e.dataset.id))).join() === 'jiuxi')
      }
      if (name === '封闭公告') check('公告全文在', (await page.locator('dialog[open]').innerText()).includes(closures.find((c) => c.id === 'dongbaishan').note))
      check('没有「没有载入」', !(await page.locator('dialog[open]').innerText()).includes('没有载入'))
      await shot(page, '断网后打开-' + name)
    })
    await page.context().close()
  })
  // 预取没成功：不出声。点开时说清楚，能重试。
  await share(doors, async ([name, path, button]) => {
    const check = job(rows, '没取到就断网 ' + name)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      await page.route(isList, (r) => r.abort('internetdisconnected'))
      let got = 0
      page.on('response', (r) => { if (isList(new URL(r.url())) && r.ok()) got++ })
      await visit(page, path)
      for (let i = 0; i < 50 && (!asked(page) || !page.asked.includes('/routes/index.json')); i++) await page.waitForTimeout(100)
      check('空闲后试过', asked(page) === 1, asked(page))
      await page.waitForTimeout(400)
      check('失败不出声', await page.evaluate(() => !document.querySelector('dialog[open]') && document.querySelector('.toast').hidden && document.querySelector('.notice').hidden && document.querySelector('#status').hidden))
      await page.context().setOffline(true)
      const target = page.locator(button).first()
      await target.tap()
      await page.locator('dialog[open] [role=alert]').waitFor()
      check('说清楚没载入', (await page.locator('dialog[open]').innerText()).includes('这个窗口没有载入，地图和当前路线都还在'))
      const again = await page.locator('dialog[open] .finder button').boundingBox()
      check('重试按钮够大、在屏内', again.width >= 44 && again.height >= 44 && again.x >= 0 && again.x + again.width <= 390 && again.y + again.height <= 844, JSON.stringify(again))
      await shot(page, '清单窗口失败-' + name)
      await page.context().setOffline(false)
      await page.unroute(isList)
      await page.locator('dialog[open] .finder button').tap()
      check('重试成功', await page.locator(inside(name)).first().waitFor().then(() => true, () => false))
      await page.locator('dialog[open] [data-act=close]').tap()
      check('关掉回到地图', await until(page, () => !document.querySelector('dialog[open]')))
      await target.tap()
      check('第二次立刻打开', await page.evaluate(() => !!document.querySelector('dialog[open]:not(.coming)')))
      check('只取成功一次', got === 1, got)
      await quiet(check, page)
    })
    await page.context().close()
  })
  // 慢网上按 / 就打字：字留着，回车不会关窗或开错，载入后选中的正是打的那条。
  for (const [name, options] of [['电脑', desk], ['手机', phone(390, 844)]]) {
    const check = job(rows, '慢网搜索 ' + name)
    const page = await open(options)
    await guard(check, async () => {
      // 预取也卡在这里，所以要在打开页面之前拦住。
      let go
      const gate = new Promise((r) => (go = r))
      await page.route(isList, async (r) => { await gate; await r.continue() })
      await visit(page, '')
      if (options === desk) await page.keyboard.press('/')
      else await page.press('header [data-act=search]')
      await page.locator('dialog.coming[open]').waitFor()
      const before = await page.locator('dialog[open]').boundingBox()
      await page.keyboard.type('九溪十八涧')
      await page.keyboard.press('Enter')
      check('载入前回车不关窗、不换路线', (await page.locator('dialog.coming[open] .early').inputValue()) === '九溪十八涧')
      await shot(page, '清单窗口等待-' + name)
      go()
      await page.locator('dialog.library[open] .entry').first().waitFor()
      const now = await page.evaluate(() => ({ q: document.querySelector('#q').value, on: document.activeElement?.id, ids: [...document.querySelectorAll('.library .entry')].map((e) => e.dataset.id) }))
      check('打的字还在，光标在搜索框，结果就是它', now.q === '九溪十八涧' && now.on === 'q' && now.ids.join() === 'jiuxi', JSON.stringify(now))
      const after = await page.locator('dialog[open]').boundingBox()
      check('窗口大小没跳', ['x', 'y', 'width', 'height'].every((k) => Math.abs(before[k] - after[k]) < 1), JSON.stringify([before, after]))
      await page.keyboard.press('Enter')
      check('回车打开九溪', await until(page, () => !document.querySelector('dialog[open]') && document.querySelector('#route h1')?.textContent.includes('九溪')))
    })
    await page.context().close()
  }
  // 首页的地图要等总目录，这时还没有；分享页的地图不等它。
  // 总目录没到：点了立刻开窗口，字（带空格）留着，漫游不会开始，键盘不动地图；到了就出结果。
  const isIndex = (url) => url.pathname === '/routes/index.json'
  const isRoute = (url) => url.pathname === '/routes/jiuxi.json'
  const early = 'dialog.coming[open] .early'
  const typing = (page) => page.evaluate((early) => document.activeElement === document.querySelector(early), early)
  const still = (page) => page.evaluate(() => ({ path: location.pathname + location.search, play: [...document.querySelectorAll('[data-act=play],[data-act=tour]')].map((e) => e.getAttribute('aria-label') + e.innerText), value: document.querySelector('input[type=range]')?.value }))
  await share([['首页按键', '', desk], ['分享页按键', 'r/jiuxi/', desk], ['首页点', '', phone(390, 844)], ['分享页点', 'r/jiuxi/', phone(390, 844)]], async ([name, path, options]) => {
    const check = job(rows, '目录没到 ' + name)
    const page = await open(options)
    await guard(check, async () => {
      let go
      const gate = new Promise((r) => (go = r))
      await page.route(isIndex, async (r) => { await gate; await r.continue() })
      if (path) await visit(page, path)
      else {
        await page.goto(site, { waitUntil: 'domcontentloaded' })
        await until(page, () => performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd > 0)
      }
      const before = await still(page)
      if (options === desk) await page.keyboard.press('/')
      else await page.press('header [data-act=search]')
      check('立刻开窗口，光标在输入框', await typing(page))
      await page.keyboard.type('杭州 九溪')
      await page.keyboard.press('Space')
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('Home')
      await page.keyboard.press('End')
      await page.waitForTimeout(600)
      check('字和空格都在', (await page.inputValue(early)) === '杭州 九溪 ', await page.inputValue(early))
      const after = await still(page)
      check('漫游没开始，路线没换', same(before, after) && (!path || before.play.length > 0), JSON.stringify([before, after]))
      await shot(page, '目录没到-' + name)
      await page.fill(early, '九溪十八涧')
      go()
      await page.locator('dialog.library[open] .entry').first().waitFor()
      const now = await page.evaluate(() => ({ q: document.querySelector('#q').value, on: document.activeElement?.id, ids: [...document.querySelectorAll('.library .entry')].map((e) => e.dataset.id) }))
      check('目录到了就出结果', now.q === '九溪十八涧' && now.on === 'q' && now.ids.join() === 'jiuxi', JSON.stringify(now))
      await page.keyboard.press('Escape')
      await mapped(page)
      check('关掉后地图在', (await page.locator('#route h1').innerText()).includes('九溪'))
    })
    await page.context().close()
  })
  // 目录读不到：说清楚，字还在，点一次重试就好。
  await share([['分享页', 'r/jiuxi/', true], ['首页地图也没有', '', false]], async ([name, path, drawn]) => {
    const check = job(rows, '目录读不到 ' + name)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      const cut = (url) => isIndex(url) || (!drawn && isRoute(url))
      await page.route(cut, (r) => r.abort('internetdisconnected'))
      if (drawn) await visit(page, path)
      else {
        await page.goto(site + path, { waitUntil: 'domcontentloaded' })
        await page.locator('#status [data-act=refresh]').waitFor()
      }
      await page.press('header [data-act=search]')
      await page.locator('dialog.coming[open] [role=alert]').waitFor()
      const said = await page.locator('dialog.coming[open] [role=alert]').innerText()
      check('说得对', said === (drawn ? '这个窗口没有载入，地图和当前路线都还在。' : '这个窗口没有载入。'), said)
      await page.fill(early, '宝石山')
      await page.unroute(cut)
      await page.locator('dialog[open] .finder button').tap()
      await page.locator('dialog.library[open] .entry').first().waitFor()
      check('点一次重试就好，字还在', (await page.inputValue('#q')) === '宝石山')
      await page.locator('dialog[open] [data-act=close]').tap()
      await mapped(page)
      check('地图也在', (await page.locator('#route h1').innerText()).includes('九溪'))
    })
    await page.context().close()
  })
  // 地图还没来就搜到并选好：打开的是选的那条，晚到的首页路线不盖掉它。
  await share(['', 'r/jiuxi/'], async (path) => {
    const check = job(rows, '先选路线 ' + (path || '首页'))
    const page = await open(desk)
    await guard(check, async () => {
      let go
      const gate = new Promise((r) => (go = r))
      await page.route(isRoute, async (r) => { await gate; await r.continue() })
      await page.goto(site + path, { waitUntil: 'domcontentloaded' })
      await page.locator('header [data-act=search]').waitFor()
      await page.keyboard.press('/')
      await page.locator('dialog.library[open] .entry').first().waitFor()
      await page.fill('#q', '老和山')
      const entry = page.locator('.library .entry[data-id]').first()
      const id = await entry.getAttribute('data-id')
      await entry.click()
      await mapped(page)
      const chosen = await map(page)
      go()
      await page.waitForTimeout(1200)
      const now = await map(page)
      check('一直是选的那条', id !== 'jiuxi' && now.path.includes(id) && !now.h1.includes('九溪') && now.dialogs === 0 && same(chosen, now), JSON.stringify([id, chosen, now]))
    })
    await page.context().close()
  })
  // 清单地址还在载入时先开了搜索：清单到了不把搜索换掉。
  {
    const check = job(rows, '清单地址先搜索')
    const page = await open(desk)
    await guard(check, async () => {
      let go
      const gate = new Promise((r) => (go = r))
      await page.route(isIndex, async (r) => { await gate; await r.continue() })
      await page.goto(site + '?collection=jzh', { waitUntil: 'domcontentloaded' })
      await page.locator('header [data-act=search]').waitFor()
      await page.keyboard.press('/')
      await page.locator(early).waitFor()
      await page.keyboard.type('九溪十八涧')
      go()
      await page.locator('dialog.library[open] .entry').first().waitFor()
      await page.locator('#status').waitFor({ state: 'hidden' })
      await page.waitForTimeout(500)
      check('搜索和字都还在', (await page.inputValue('#q')) === '九溪十八涧' && (await page.locator('.library .entry').count()) === 1)
    })
    await page.context().close()
  }
  // 拼音还没选字时载入完：等选好字再换，框里不留拼音。Chrome 走真的输入法通道，WebKit 没有，用同样的事件代替。
  {
    const check = job(rows, '拼音')
    const page = await open(desk)
    await guard(check, async () => {
      let go
      const gate = new Promise((r) => (go = r))
      await page.route(isIndex, async (r) => { await gate; await r.continue() })
      await visit(page, 'r/jiuxi/')
      await page.keyboard.press('/')
      await page.locator(early).waitFor()
      const ime = safari ? undefined : await page.context().newCDPSession(page)
      const fake = (type, value) => page.locator(early).evaluate((e, [type, value]) => {
        e.dispatchEvent(new CompositionEvent(type, { bubbles: true, data: value }))
        e.value = value
        e.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: type !== 'compositionend' }))
      }, [type, value])
      if (ime) await ime.send('Input.imeSetComposition', { text: "jiu'xi", selectionStart: 6, selectionEnd: 6 })
      else await fake('compositionstart', "jiu'xi")
      const arrived = page.waitForResponse((r) => isIndex(new URL(r.url())))
      go()
      await (await arrived).finished()
      await page.waitForTimeout(600)
      check('没选好字就不换框', (await page.inputValue(early)) === "jiu'xi" && (await typing(page)))
      if (ime) await ime.send('Input.insertText', { text: '九溪' })
      else await fake('compositionend', '九溪')
      await page.locator('dialog.library[open] .entry').first().waitFor()
      const q = await page.inputValue('#q')
      check('选好后只有「九溪」，有结果', q === '九溪' && (await page.locator('.library .entry[data-id=jiuxi]').count()) === 1, q)
    })
    await page.context().close()
  }
  // 载入途中关掉，不再弹出来。
  {
    const check = job(rows, '途中关掉')
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      // 预取也卡在这里，所以要在打开页面之前拦住。
      let go
      const gate = new Promise((r) => (go = r))
      await page.route(isList, async (r) => { await gate; await r.continue() })
      await visit(page, '')
      await page.press('header [data-act=search]')
      await page.locator('dialog.coming[open]').waitFor()
      await page.locator('dialog[open] [data-act=close]').tap()
      go()
      await page.waitForTimeout(800)
      check('不会再弹出来', (await page.locator('dialog[open]').count()) === 0)
    })
    await page.context().close()
  }
  // 旧的清单地址照旧直接打开清单。照片链接看照片时不取这个脚本。
  await share([['清单地址', '?collection=jzh&province=浙江'], ['照片链接', 'r/jiuxi/?view=real&spot=3']], async ([name, path]) => {
    const check = job(rows, name)
    const page = await open(phone(390, 844))
    await guard(check, async () => {
      await page.goto(site + path, { waitUntil: 'domcontentloaded' })
      if (name === '清单地址') {
        await page.locator('dialog.library[open] .entry').first().waitFor()
        check('打开的是浙江', (await page.locator('.province-tabs [aria-pressed=true]').innerText()).includes('浙江'))
      } else {
        await page.locator('dialog.real[open] .vista img').waitFor()
        // 比预取最晚的 3 秒更久。
        await page.waitForTimeout(3500)
        check('看照片时没取清单脚本', asked(page) === 0)
      }
    })
    await page.context().close()
  })
  report('清单窗口', rows)
}

// 六种屏：不溢出、不截字、按钮够大、入口不压别的东西。
const sizes = [[390, 844], [360, 640], [320, 568], [844, 390], [667, 375], [1440, 900], [568, 320]]
const faults = (page) => page.evaluate((box) => {
  const root = document.querySelector(box)
  const bad = []
  const name = (e) => (e.className || e.name || e.tagName) + ' ' + (e.innerText ?? '').replace(/\s+/g, ' ').slice(0, 16)
  const frame = root.getBoundingClientRect()
  if (frame.left < 0 || frame.right > innerWidth || frame.top < 0 || frame.bottom > innerHeight + 0.5) bad.push('窗口出屏')
  if (document.documentElement.scrollWidth > innerWidth) bad.push('页面横向滚动')
  const list = root.querySelector('.results')
  if (list.scrollWidth > list.clientWidth) bad.push('结果横向滚动')
  if (list.clientHeight < 150) bad.push('结果只有 ' + list.clientHeight)
  const pen = document.createElement('canvas').getContext('2d')
  for (const e of root.querySelectorAll('*')) {
    if (!e.checkVisibility()) continue
    const b = e.getBoundingClientRect()
    if (b.width && (b.left < frame.left - 0.5 || b.right > frame.right + 0.5)) bad.push('出框 ' + name(e))
    if (e.matches('button,select')) {
      // 触摸区可以比看见的大，从中心往四边数有多少像素归自己；滚到外面的只量外框。
      const own = (x, y) => { const hit = document.elementFromPoint(x, y); return !!hit && e.contains(hit) }
      const x = b.x + b.width / 2, y = b.y + b.height / 2
      const go = (dx, dy) => { let n = 0; while (n < 60 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
      const seen = own(x, y) && b.top > frame.top && b.bottom < frame.bottom
      const [w, h] = seen && e.matches('.tool') ? [go(-1, 0) + go(1, 0) + 1, go(0, -1) + go(0, 1) + 1] : [b.width, b.height]
      if (w < 43.9 || h < 43.9) bad.push(`按钮 ${name(e)} ${w.toFixed()}×${h.toFixed()}`)
    }
    if (e.matches('strong,em,small,b,h2,h3,span,button:not(.tool),p') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') bad.push('截字 ' + name(e))
    if (e.matches('select')) {
      const s = getComputedStyle(e)
      pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
      const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
      for (const o of e.options) if (pen.measureText(o.text).width > room + 0.5) bad.push(`选项放不下 ${o.text} ${pen.measureText(o.text).width.toFixed()}>${room.toFixed()}`)
    }
  }
  return [...new Set(bad)]
}, box)
async function fit() {
  const rows = []
  await share(sizes, async ([w, h]) => {
    const check = job(rows, `${w}×${h}`)
    const page = await open(w === 1440 ? desk : phone(w, h))
    await guard(check, async () => {
      await visit(page, '')
      const entry = await page.evaluate(() => {
        const e = [...document.querySelectorAll('[data-act=find]')].find((e) => e.checkVisibility())
        const b = e.getBoundingClientRect()
        const own = (x, y) => e.contains(document.elementFromPoint(x, y))
        const x = b.x + b.width / 2, y = b.y + b.height / 2
        const go = (dx, dy) => { let n = 0; while (n < 200 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
        const others = ['.lens button', '#mapScale', '.place', '#route h1', '.stats', '.actions button', '#controls', '#profile', '.counter', '.no-views', 'header button']
          .flatMap((s) => [...document.querySelectorAll(s)]).filter((o) => o.checkVisibility({ visibilityProperty: true }))
          .filter((o) => { const a = o.getBoundingClientRect(); return a.width && a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 1 && a.bottom - 1 > b.top })
        return { w: go(-1, 0) + go(1, 0) + 1, h: go(0, -1) + go(0, 1) + 1, inside: b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, hit: others.map((o) => o.id || o.className || o.tagName).join() }
      })
      check('入口露全、够大、不压别的', entry.inside && entry.w >= 44 && entry.h >= 44 && !entry.hit, JSON.stringify(entry))
      await shot(page, `首页-${w}x${h}`)
      await enter(page)
      check('窗口 默认', !(await faults(page)).length, (await faults(page)).join('；'))
      await shot(page, `窗口-${w}x${h}`)
      await pick(page, 'within', '180')
      await pick(page, 'avoid', 'dirt')
      await pick(page, 'km', '12')
      await pick(page, 'up', '1000')
      check('窗口 全部条件', !(await faults(page)).length, (await faults(page)).join('；'))
      await page.locator(box + ' .results').evaluate((e) => (e.scrollTop = e.scrollHeight))
      await shot(page, `窗口底部-${w}x${h}`)
      const end = await page.evaluate((box) => {
        const b = document.querySelector(box + ' .rest button').getBoundingClientRect()
        const r = document.querySelector(box + ' .results').getBoundingClientRect()
        return b.bottom <= r.bottom + 0.5
      }, box)
      check('能滚到最后', end)
      await page.press(box + ' .send-find')
      const panel = await page.locator('.find-share').boundingBox()
      check('分享面板在屏内', panel.x >= 0 && panel.x + panel.width <= w && panel.y >= 0 && panel.y + panel.height <= h, JSON.stringify(panel))
      await quiet(check, page)
    })
    await page.context().close()
  })
  report('尺寸', rows)
}

const groups = { door: doorway, results, round, links, fail, list: windows, fit }
const wanted = process.argv.slice(2)
const wrong = wanted.filter((name) => !groups[name])
try {
  if (wrong.length) throw Error('没有这一组：' + wrong.join())
  for (const name of wanted.length ? wanted : Object.keys(groups)) await groups[name]()
} finally {
  await browser.close()
  server?.close()
}
for (const f of failures) console.error('✗', f)
if (failures.length) process.exit(1)
console.log('全部通过，证据在', out)

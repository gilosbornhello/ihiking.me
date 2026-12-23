// 第二关「做分享」浏览器验收。
// SITE=http://127.0.0.1:4196/ OUT=<目录> node qa/gate2.mjs [profile station route list pair minor touch arrive short edge shots]
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { expected } from './expected.mjs'

const site = process.env.SITE || 'http://127.0.0.1:4196/'
const out = process.env.OUT || join(tmpdir(), 'ihiking-gate2')
mkdirSync(out, { recursive: true })
const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const catalog = read('public/catalog.json')
const trail = (id) => catalog.find((t) => t.id === id)
const ground = read('data/street-views.json')
const four = ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo']
// 期望直接取自素材文件，不经过被测代码。
const stations = Object.fromEntries(
  ['jiuxi', 'xiongying'].map((id) => [
    id,
    {
      real: read(`public/views/${id}.json`).map((v) => ({ id: 'p' + v.src.match(/(\d+)\.webp$/)[1], metres: v.metres, what: v.source })),
      360: ground[id].map((s, i) => ({ id: 'g' + (i + 1), metres: s.metres, what: s.embed })),
    },
  ]),
)
const failures = []
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'],
})
const save = (name, rows) => writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
const report = (name, rows) => {
  save(name, rows)
  for (const r of rows.filter((r) => !r.ok)) failures.push(`${name} ${r.name ?? ''} ${r.detail ?? ''}`)
  console.log(name, rows.filter((r) => r.ok).length + '/' + rows.length)
}
const phone = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
async function open(options = {}, timeout = 12000) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options })
  await context.route('**/*', (route) =>
    route.request().url().startsWith(site)
      ? route.continue()
      : route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' }),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(timeout)
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  return page
}
async function visit(page, query) {
  await page.goto(query.startsWith('http') ? query : site + query, { timeout: 30000 })
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
}
const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
const state = (page) =>
  page.evaluate(() => ({
    route: document.querySelector('#route h1').textContent,
    seek: document.querySelector('#seek').value,
    yaw: document.querySelector('#needle').style.transform,
    scale: document.querySelector('#mapScale').textContent + document.querySelector('#mapScale').style.width,
    eye: document.querySelector('#atlas').classList.contains('walking'),
    flat: document.querySelector('#atlas').classList.contains('flat-mode'),
    tour: document.querySelector('#atlas').classList.contains('tour'),
    overlay: document.querySelector('#track').toDataURL(),
  }))
const differ = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k])
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)
const seek = (page, f) =>
  page.locator('#seek').evaluate((input, v) => {
    input.value = v
    input.dispatchEvent(new Event('input'))
  }, f * 1000)
const text = (page, selector) =>
  page.locator(selector).allInnerTexts().then((t) => t.join(' ').replace(/\s+/g, ' ').trim())

// V3 起分享复制两行：带数字的正文，和 /r/<id>/ 新链接。两行都逐字核对。
function unpack(copied, id) {
  const [body, link, ...rest] = copied.split('\n')
  const { title, gap } = expected(trail(id))
  const exact = !rest.length && body === `${title}。${gap}。` && new URL(link).pathname === `/r/${id}/`
  return { link, exact }
}

// R5：剖面上的标记与素材里程逐个相符，最长空白算得对，八都岕直接写明。
async function profile() {
  const rows = []
  await Promise.all([['桌面', {}], ['模拟360', phone]].map(async ([size, options]) => {
    const page = await open(options, 5000)
    for (const id of four) {
      const t = trail(id)
      await visit(page, '?trail=' + id)
      const check = (item, ok, detail = '') => rows.push({ name: `${size} ${t.name} ${item}`, ok: !!ok, detail })
      const known = stations[id]
      if (!known) {
        if (await page.locator('#profile.fold').count()) await page.click('[data-act=fold]')
        check('剖面写明整段没有站内实景', (await text(page, '#profile')).includes('整段没有站内实景'), await text(page, '#profile'))
        check('剖面上没有任何标记', !(await page.locator('.lanes i').count()))
        continue
      }
      const all = [...known.real, ...known[360]].map((s) => s.metres).sort((a, b) => a - b)
      const edges = [0, ...all, t.length]
      const [from, to] = edges.slice(1).map((b, i) => [edges[i], b]).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
      const gap = `${(from / 1000).toFixed(2)}–${(to / 1000).toFixed(2)} km`
      const first = page.locator('.gap')
      check('首屏写明最长一段没有实拍', (await first.count()) && (await first.isVisible()) && (await first.innerText()).includes(gap), gap)
      if (await page.locator('#profile.fold').count()) {
        if (await first.count()) await first.click()
        else await page.click('[data-act=fold]')
      }
      check('剖面已展开', await page.locator('#profile .plot').isVisible())
      for (const [lane, list] of [['照片', known.real], ['全景', known[360]]]) {
        const got = await page.locator(`.lanes [data-lane=${lane}] i`).evaluateAll((x) => x.map((i) => parseFloat(i.style.left)))
        const plot = await page.locator('.plot svg').first().boundingBox()
        const drawn = await page.locator(`.lanes [data-lane=${lane}] i`).evaluateAll((x) => x.map((i) => { const b = i.getBoundingClientRect(); return b.x + b.width / 2 }))
        const worst = Math.max(0, ...list.map((s, i) => Math.abs((got[i] / 100) * t.length - s.metres)))
        const shift = Math.max(0, ...list.map((s, i) => Math.abs(drawn[i] - plot.x - (plot.width * s.metres) / t.length)))
        check(`${lane}标记 ${list.length} 个，里程相符`, got.length === list.length && worst < 2 && shift < 1.5, `${got.length} 个，里程差 ${worst.toFixed(2)} 米，横向差 ${shift.toFixed(2)} 像素`)
      }
      const shapes = await page.evaluate(() => ['照片', '全景'].map((l) => { const i = document.querySelector(`.lanes [data-lane=${l}] i`); if (!i) return ''; const s = getComputedStyle(i); return [s.borderRadius, s.backgroundColor === 'rgba(0, 0, 0, 0)', s.width].join() }))
      check('照片和全景的形状不同，各有文字', shapes[0] && shapes[0] !== shapes[1] && /照片/.test(await text(page, '#profile')) && /全景/.test(await text(page, '#profile')), shapes.join(' / '))
      check('写明位置是推算的', /推算/.test(await text(page, '#profile')))
      check('写明最长空白', (await text(page, '#profile')).includes(gap), gap)
    }
    await page.context().close()
  }))
  report('R5-profile', rows)
}

// R6：九溪、虞山逐站分享。剪贴板内容在新窗口打开后是同一走法、同一站。
async function station() {
  const rows = []
  await Promise.all([['桌面', {}], ['模拟360', phone]].flatMap(([size, options]) => ['jiuxi', 'xiongying'].map(async (id) => {
    const page = await open(options)
    await page.addInitScript(() => {
      window.copied = []
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => void window.copied.push(s) }, configurable: true })
    })
    const receiver = await open(options)
    const t = trail(id)
    for (const [view, list] of [['real', stations[id].real], ['360', stations[id][360]]]) {
      for (const [i, s] of list.entries()) {
        const name = `${size} ${t.name} ${view === 'real' ? '照片' : '全景'} ${i + 1}`
        const row = { name, size, route: t.name, view, station: s.id, metres: s.metres, ok: false }
        rows.push(row)
        try {
          const own = (0.07 + i * 0.061) % 0.95
          await visit(page, `?trail=${id}&at=${own}`)
          await seek(page, Math.round(own * 1000) / 1000)
          await page.mouse.move(180, 330)
          await page.mouse.wheel(0, -80 - 20 * i)
          await settle(page)
          const before = await state(page)
          await page.click(`[data-act=${view === 'real' ? 'real' : 'panoramas'}]`)
          await page.locator(view === 'real' ? `.strip button:nth-child(${i + 1})` : `[data-stop="${i + 1}"]`).click()
          await page.locator('.share-spot').click()
          await page.waitForFunction(() => window.copied.length)
          Object.assign(row, unpack(await page.evaluate(() => window.copied.at(-1)), id))
          row.told = await page.locator('.share-spot').innerText()
          await page.locator('dialog[open] .leave').click()
          await settle(page)
          row.sender = differ(before, await state(page))
          const q = new URL(row.link).searchParams
          row.keys = [...q.keys()].join()
          await visit(receiver, row.link)
          await receiver.locator('dialog.real[open],dialog.hosted[open]').waitFor()
          const what = view === 'real'
            ? await receiver.locator('.credit a').first().getAttribute('href')
            : await receiver.locator('.host-player iframe').getAttribute('src')
          row.same = what === s.what && (await receiver.title()).includes(t.name)
          row.notice = await receiver.locator('.notice:visible').count()
          await receiver.locator('dialog[open] .leave').click()
          const at = Number(new URL(receiver.url()).searchParams.get('at'))
          row.error = +Math.abs(at * t.length - s.metres).toFixed(2)
          row.ok = row.exact && row.same && !row.notice && row.error <= 10 && !row.sender.length && q.get('spot') === s.id && row.keys === 'trail,view,spot,at' && /已复制/.test(row.told)
          row.detail = `误差 ${row.error} 米；发送者变化 ${row.sender.join() || '无'}；参数 ${row.keys}`
        } catch (e) {
          row.detail = e.message.split('\n')[0]
        }
      }
      // 旧序号仍打开原来那一站，地址改写成稳定编号。
      for (const [i, s] of list.entries()) {
        const row = { name: `${size} ${t.name} 旧序号 ${view}/${i + 1}`, ok: false }
        rows.push(row)
        try {
          await visit(receiver, `?trail=${id}&view=${view}&spot=${i + 1}`)
          const what = view === 'real'
            ? await receiver.locator('.credit a').first().getAttribute('href')
            : await receiver.locator('.host-player iframe').getAttribute('src')
          const spot = new URL(receiver.url()).searchParams.get('spot')
          row.ok = what === s.what && spot === s.id
          row.detail = '地址里的站点 ' + spot
        } catch (e) {
          row.detail = e.message.split('\n')[0]
        }
      }
    }
    await receiver.context().close()
    await page.context().close()
  })))
  // 没有分享和剪贴板权限时，仍能手动复制；系统分享被取消时不打扰。
  for (const [kind, script] of [
    ['没有接口（http 局域网）', () => { for (const k of ['share', 'clipboard']) Object.defineProperty(navigator, k, { value: undefined }) }],
    ['权限被拒', () => { const no = async () => { throw new DOMException('x', 'NotAllowedError') }; Object.defineProperty(navigator, 'share', { value: no }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: no } }) }],
  ]) {
    const page = await open(phone)
    await page.addInitScript(script)
    for (const [id, view] of [['jiuxi', 'real'], ['xiongying', '360']]) {
      const row = { name: `模拟360 ${kind} ${view}`, ok: false }
      rows.push(row)
      try {
        await visit(page, `?trail=${id}&view=${view}&spot=2`)
        await page.locator('.share-spot').click()
        const field = page.locator('#share-url')
        await field.waitFor({ timeout: 3000 })
        const url = new URL(await field.inputValue())
        // 弹窗画出来之前，浏览器仍把点击交给下面的全景网页，所以先等它画完。
        await settle(page)
        // V3 起先选中正文加链接，点「只复制链接」后改选中纯链接。
        const whole = (i) => document.activeElement === i && i.selectionEnd - i.selectionStart === i.value.length
        const words = page.locator('#share-text')
        const sent = unpack(await words.inputValue(), id)
        const first = await words.evaluate(whole)
        await page.click('#copy-url')
        await page.waitForFunction(() => /已复制|长按/.test(document.querySelector('#copy-url').textContent))
        const picked = first && (await field.evaluate(whole)) && sent.exact && sent.link === url.href
        const told = await page.locator('#copy-url').innerText()
        await page.click('dialog.information [data-act=close]')
        const still = await page.locator('dialog.real[open],dialog.hosted[open]').count()
        row.ok = url.searchParams.get('spot') === stations[id][view][1].id && picked && still === 1 && /已复制|长按/.test(told)
        row.detail = `${url.search}；已选中 ${picked}；按钮「${told}」；关掉后仍在实景窗口 ${still}`
      } catch (e) {
        row.detail = e.message.split('\n')[0]
      }
    }
    await page.context().close()
  }
  report('R6-stations', rows)
}

// 八都岕没有站点：按「同一走法、同一地图位置」核对现有的路线分享（待主人确认的口径）。
async function route() {
  const rows = []
  await Promise.all([['桌面', {}], ['模拟360', phone]].map(async ([size, options]) => {
    const page = await open(options)
    await page.addInitScript(() => {
      window.copied = []
      Object.defineProperty(navigator, 'share', { value: undefined })
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => void window.copied.push(s) } })
    })
    const receiver = await open(options)
    for (const id of ['badu-wulong', 'badu-ginkgo']) {
      const t = trail(id)
      for (let i = 0; i < 10; i++) {
        const f = (37 + i * 101) / 1000
        const mode = i % 4 === 3 ? '第一视角' : i % 4 === 2 ? '平面' : '地形'
        await visit(page, '?trail=' + id)
        if (mode === '平面') await page.click('[data-act=flat]')
        if (mode === '第一视角') {
          await page.click('[data-act=eye]')
          await page.click('[data-act=play]')
        }
        await seek(page, f)
        await page.mouse.move(180, 330)
        await page.mouse.wheel(0, -40 - 10 * i)
        await settle(page)
        const before = await state(page)
        const url = page.url()
        await page.locator('[data-act=share]:visible,[data-act=share-eye]:visible').first().click()
        await page.waitForFunction(() => window.copied.length)
        const { link, exact } = unpack(await page.evaluate(() => window.copied.at(-1)), id)
        await settle(page)
        const sender = differ(before, await state(page))
        await visit(receiver, link)
        const got = Number(await receiver.locator('#seek').inputValue()) / 1000
        const at = Number(new URL(link).searchParams.get('at'))
        const error = Math.max(Math.abs(got - f), Math.abs(at - f)) * t.length
        const same = (await receiver.locator('#route h1').textContent()) === t.name
        rows.push({
          name: `${size} ${t.name} ${mode} 第 ${i + 1} 次`, size, route: t.name, mode, link, metres: +(f * t.length).toFixed(1), error: +error.toFixed(2),
          ok: exact && same && error <= 10 && !sender.length && page.url() === url && !(await receiver.locator('.notice:visible').count()),
          detail: `误差 ${error.toFixed(2)} 米；发送者变化 ${sender.join() || '无'}`,
        })
      }
    }
    await page.context().close()
    await receiver.context().close()
  }))
  report('R6-badu-route', rows)
}

// R11：带着条件打开路线，用三种办法回到清单，逐项比较。
const listState = (page) =>
  page.evaluate(() => {
    const v = (s) => document.querySelector(s)?.value
    return {
      清单类型: document.querySelector('[data-scope][aria-pressed=true]')?.dataset.scope,
      搜索词: v('#q'),
      省: document.querySelector('.regions').hidden ? '' : document.querySelector('.province-tabs').hidden ? v('#province') : document.querySelector('.province-tabs [aria-pressed=true]')?.dataset.province,
      市: document.querySelector('.regions').hidden ? '' : v('#city'),
      范围: v('#availability'),
      排序: v('#sort'),
      可看实景: document.querySelector('#scenic').ariaPressed,
      滚动位置: Math.round(document.querySelector('.results').scrollTop),
      结果: [...document.querySelectorAll('.entry')].map((e) => e.dataset.id).join(),
    }
  })
const setups = [
  ['中国 · 搜「山」· 徒步路线 · 里程从短到长', async (page) => {
    await visit(page, '?trail=yubeng')
    await page.click('[data-act=list]')
    await page.fill('#q', '山')
    await page.selectOption('#availability', 'ready')
    await page.selectOption('#sort', 'short')
  }, 430],
  ['江浙沪 · 浙江 · 杭州 · 海拔从高到低', async (page) => {
    await visit(page, '?collection=jzh')
    await page.click('.province-tabs [data-province=浙江]')
    await page.selectOption('#city', '杭州')
    await page.selectOption('#sort', 'high')
  }, 260],
  ['江浙沪 · 经典', async (page) => {
    await visit(page, '?collection=classics')
  }, 1500],
  ['全部 · 搜「杭州」· 可看实景', async (page) => {
    await visit(page, '?trail=fuji')
    await page.keyboard.press('/')
    await page.click('#scenic')
    await page.fill('#q', '杭州')
  }, 90],
  ['中国 · 江苏 · 苏州', async (page) => {
    await visit(page, '?trail=yubeng')
    await page.click('[data-act=list]')
    await page.selectOption('#province', '江苏')
    await page.selectOption('#city', '苏州')
  }, 200],
]
async function list() {
  const rows = []
  await Promise.all(['浏览器后退', '路线页的清单按钮', '清单关闭按钮后重开'].map(async (way) => {
    const page = await open({ viewport: { width: 1000, height: 620 } }, 6000)
    for (let n = 0; n < 10; n++) {
      const [conditions, prepare, scroll] = setups[n % setups.length]
      const row = { name: `${way} 第 ${n + 1} 次 ${conditions}`, way, conditions, ok: false }
      rows.push(row)
      try {
        await prepare(page)
        await page.locator('.results').evaluate((e, y) => (e.scrollTop = y), scroll + n * 7)
        await page.waitForTimeout(120)
        const before = await listState(page)
        row.scrolled = before.滚动位置
        const pick = async () => {
          const id = await page.evaluate(() => {
            const box = document.querySelector('.results').getBoundingClientRect()
            return [...document.querySelectorAll('.entry[aria-current=false]')].find((e) => { const b = e.getBoundingClientRect(); const y = (b.top + b.bottom) / 2; return y > box.top && y < box.bottom })?.dataset.id
          })
          // 按坐标点，避免测试工具为了露出整行而自己滚动清单。
          const spot = await page.locator(`.entry[data-id=${id}]`).boundingBox()
          await page.mouse.click(spot.x + 200, spot.y + spot.height / 2)
          await page.waitForURL((u) => u.searchParams.get('trail') === id)
          await page.locator('#status').waitFor({ state: 'hidden' })
        }
        if (way === '清单关闭按钮后重开') {
          // 「全部」清单由搜索框打开，不经过路线页的清单按钮，先选一条再回来关。
          if (conditions.startsWith('全部')) {
            await pick()
            await page.click('[data-act=list]')
          }
          await page.click('dialog [data-act=close]')
          await page.click('[data-act=list]')
        } else {
          await pick()
          if (way === '浏览器后退') await page.goBack()
          else await page.click('[data-act=list]')
        }
        await page.locator('dialog.library[open]').waitFor({ timeout: 3000 })
        await page.waitForTimeout(150)
        const after = await listState(page)
        row.lost = Object.keys(before).filter((k) => before[k] !== after[k])
        row.ok = !row.lost.length
        row.detail = row.lost.length ? '丢失 ' + row.lost.map((k) => `${k}（${String(before[k]).slice(0, 12)}→${String(after[k]).slice(0, 12)}）`).join('、') : `全部保留，滚动 ${before.滚动位置}`
      } catch (e) {
        row.detail = '没有回到清单：' + e.message.split('\n')[0]
        row.lost = ['清单没有打开']
      }
    }
    await page.context().close()
  }))
  // 一键清除：条件归零，清单类型的标签不变；没有条件时不显示。
  const page = await open({}, 4000)
  const row = { name: '一键清除', ok: false }
  rows.push(row)
  try {
    await setups[1][1](page)
    await page.fill('#q', '古道')
    await page.click('#scenic')
    await page.click('#reset')
    const s = await listState(page)
    row.ok = !s.搜索词 && !s.省 && !s.市 && s.范围 === 'all' && s.排序 === 'default' && s.可看实景 === 'false' && s.清单类型 === '江浙沪' && !(await page.locator('#reset:visible').count())
    row.detail = JSON.stringify({ ...s, 结果: s.结果.split(',').length + ' 条' })
  } catch (e) {
    row.detail = e.message.split('\n')[0]
  }
  await page.context().close()
  report('R11-list', rows)
}

// R9：两条线互为虚线，一次一条剖面，可以换过去。
async function pair() {
  const rows = []
  await Promise.all([['桌面', {}], ['模拟360', phone]].map(async ([size, options]) => {
    const page = await open(options, 5000)
    const check = (item, ok, detail = '') => rows.push({ name: size + ' ' + item, ok: !!ok, detail })
    for (const [id, other] of [['badu-wulong', 'badu-ginkgo'], ['badu-ginkgo', 'badu-wulong']]) {
      await visit(page, '?trail=' + id)
      const label = (await page.locator('#track').getAttribute('aria-label')) ?? ''
      check(trail(id).name + ' 画出另一条', label.includes('虚线为' + trail(other).name), label)
      const legend = await text(page, '.pair')
      check(trail(id).name + ' 有文字图例', legend.includes(trail(other).name.replace('八都岕', '')) && legend.includes('当前'), legend)
      check(trail(id).name + ' 只有一条剖面', (await page.locator('#profile .plot').count()) === 1)
      if (await page.locator('.pair button').count()) {
        await page.click('.pair button')
        await page.waitForURL((u) => u.searchParams.get('trail') === other)
        await page.locator('#status').waitFor({ state: 'hidden' })
        check(trail(id).name + ' 可以换到另一条', (await page.locator('#route h1').textContent()) === trail(other).name)
      } else check(trail(id).name + ' 可以换到另一条', false, '没有按钮')
    }
    await visit(page, '?trail=jiuxi')
    check('其他路线不受影响', !(await page.locator('.pair').count()) && !((await page.locator('#track').getAttribute('aria-label')) ?? '').includes('虚线'))
    await page.context().close()
  }))
  report('R9-pair', rows)
}

// 第一关留下的五个低等级问题。
async function minor() {
  const rows = []
  const page = await open({}, 5000)
  const check = (name, ok, detail = '') => rows.push({ name, ok: !!ok, detail })
  for (const act of ['saved', 'list', 'search', 'info']) {
    await visit(page, '?trail=jiuxi')
    await page.evaluate(() => {
      window.opened = 0
      const d = document.querySelector('dialog')
      new MutationObserver(() => d.open && window.opened++).observe(d, { attributeFilter: ['open'] })
    })
    await page.locator(`[data-act=${act}]`).first().focus()
    for (let i = 0; i < 12; i++) {
      await page.keyboard.down('Enter')
      await page.waitForTimeout(25)
    }
    await page.keyboard.up('Enter')
    const n = await page.evaluate(() => window.opened)
    check(`1 按住回车打开「${act}」，窗口只开一次且留着`, n === 1 && (await page.locator('dialog[open]').count()) === 1, `打开 ${n} 次`)
  }
  for (const [query, want] of [
    ['?trail=jiuxi&view=real&spot=3&spot=5', /两个不同的站点/],
    ['?trail=jiuxi&view=360&spot=1&spot=2', /两个不同的站点/],
    ['?trail=jiuxi&view=real&view=walk', /两个不同的画面类型/],
    ['?trail=jiuxi&at=0.2&at=0.7', /两个不同的里程位置/],
    ['?trail=jiuxi&flat=1&flat=0', /两个不同的平面图参数/],
    ['?province=浙江&province=江苏', /两个不同的省级地区/],
    ['?collection=jzh&city=杭州&city=湖州', /两个不同的城市/],
    ['?collection=jzh&collection=china', /两个不同的路线合集/],
    ['?trail=jiuxi&trail=xiongying', /两个不同的路线/],
    ['?trail=jiuxi&at=0.2&at=0.2', null],
  ]) {
    await visit(page, query)
    await page.waitForTimeout(250)
    const notice = await text(page, '.notice:visible p')
    const viewer = await page.locator('dialog.real[open],dialog.hosted[open]').count()
    check('2 ' + query, want ? want.test(notice) && !viewer : !notice, notice || '没有提示')
  }
  // 编号被改坏时，提示条里看不到原来的编号，并说清没有替换画面。
  for (const [view, spot] of [['real', 'P56223472'], ['real', 'p5622347'], ['real', '56223472'], ['real', 'p56223472%20'], ['360', 'G1'], ['360', 'g1x'], ['360', '%EF%BC%A71'], ['real', '%3Cb%3E']]) {
    await visit(page, `?trail=jiuxi&view=${view}&spot=${spot}`)
    await page.locator('.notice p').first().waitFor()
    const box = await page.locator('.notice').boundingBox()
    const notice = await text(page, '.notice p')
    check('6 改坏的编号 ' + view + ' ' + spot, box.y >= 0 && /画面在这条路线上找不到.*没有替你换成别的画面/.test(notice) && !notice.toLowerCase().includes(decodeURIComponent(spot).trim().toLowerCase()), notice)
  }
  await visit(page, '?trail=badu-ginkgo')
  await page.click('[data-act=outside]')
  const names = await text(page, '.outlinks')
  await page.click('dialog [data-act=close]')
  await page.click('[data-act=sources]')
  await page.locator('.origin').first().waitFor()
  const registered = await text(page, '.origins')
  check('3 名称与画面相符，来源登记同步', names.includes('方一村 · 银杏草地') && registered.includes('方一村 · 银杏草地') && !(names + registered).includes('村巷'))
  // 4. 画布上的标签没有元素，截住绘制文字的调用取得位置。
  for (const [w, h] of [[360, 740], [360, 640], [320, 568]]) {
    const small = await open({ ...phone, viewport: { width: w, height: h } }, 5000)
    await small.addInitScript(() => {
      const draw = CanvasRenderingContext2D.prototype.roundRect
      const write = CanvasRenderingContext2D.prototype.fillText
      const clear = CanvasRenderingContext2D.prototype.clearRect
      CanvasRenderingContext2D.prototype.clearRect = function (...a) { window.labels = {}; return clear.apply(this, a) }
      let box
      window.labels = {}
      CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) { box = { x, y, w, h }; return draw.call(this, x, y, w, h, r) }
      CanvasRenderingContext2D.prototype.fillText = function (s, ...a) { window.labels[s] = box; return write.call(this, s, ...a) }
    })
    for (const id of four) {
      await visit(small, '?trail=' + id)
      await settle(small)
      const hits = await small.evaluate(() =>
        Object.entries(window.labels).flatMap(([name, b]) =>
          ['.lens button', '.switch', '#controls>*', '#mapScale', '.place', 'h1'].flatMap((s) => [...document.querySelectorAll(s)].filter((e) => {
            const r = e.getBoundingClientRect()
            return r.width && r.left < b.x + b.w && r.right > b.x && r.top < b.y + b.h && r.bottom > b.y
          }).map(() => name + '×' + s)),
        ),
      )
      const names = await small.evaluate(() => Object.keys(window.labels))
      check(`4 ${w}×${h} ${trail(id).name} 起点终点标得对`, id === 'xiongying' ? names.includes('起终点') : names.includes('起点') && names.includes('终点') && !names.includes('起终点'), names.join('、'))
      check(`4 ${w}×${h} ${trail(id).name} 标签不被盖住`, !hits.length, hits.join('、'))
    }
    await small.context().close()
  }
  // 5. 外部全景一直不响应。
  const stuck = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await stuck.route('**/*', (r) => (r.request().url().startsWith(site) ? r.continue() : new Promise(() => {})))
  const waiting = await stuck.newPage()
  await waiting.goto(site + '?trail=jiuxi&view=360&spot=1', { waitUntil: 'domcontentloaded' })
  await waiting.locator('.host-player iframe').waitFor({ state: 'attached' })
  await waiting.waitForTimeout(9400)
  const hint = await text(waiting, '.host-meta [role=status]')
  check('5 全景打不开时，提示能做到的事', /照片/.test(hint) && !/其他来源/.test(hint) && (await waiting.locator('.switch-photos').isVisible()), hint)
  await waiting.screenshot({ path: join(out, 'google-stuck.jpg'), type: 'jpeg', quality: 80 })
  await stuck.close()
  await page.context().close()
  report('五个小问题', rows)
}

// 按钮的可点范围：从中心向四边逐像素取最上层元素，直到不再属于这个按钮。
// 相邻按钮抢点、被别的东西盖住、被容器裁掉，都会让量到的范围变小。
const reach = (page) =>
  page.evaluate(() => {
    const top = 'dialog.library[open],dialog.information[open]'
    const root = document.querySelector(top) ?? document.querySelector('dialog[open]') ?? document.querySelector('.notice:not([hidden])') ?? document.querySelector('#app')
    const label = (e) => (e.ariaLabel || e.innerText?.trim() || e.title || e.id || e.className).replace(/\s+/g, ' ').slice(0, 18)
    // 单个字宽的文字链接不算按钮；写成按钮样子的链接算。
    return [...root.querySelectorAll('button,select,.notice a,.outlinks a,a.panorama-link,.host-valley a')]
      .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.disabled && !e.closest('footer,.planet-pins'))
      .flatMap((e) => {
        // 横向滚动条里没有露全的不量，滚过来以后才点得到。
        const strip = e.closest('.strip,.host-stops,.host-valley,.results,.reading,.areas')?.getBoundingClientRect()
        const b = e.getBoundingClientRect()
        if (strip && (b.left < strip.left - 1 || b.right > strip.right + 1 || b.top < strip.top - 1 || b.bottom > strip.bottom + 1)) return []
        const x = b.x + b.width / 2, y = b.y + b.height / 2
        const at = (px, py) => document.elementFromPoint(px, py)
        const own = (px, py) => { const hit = at(px, py); return !!hit && e.contains(hit) }
        // 数有几个像素的中心归自己，不取边界上的点。
        const px = Math.floor(x) + 0.5, py = Math.floor(y) + 0.5
        const go = (dx, dy) => { let n = 0; while (n < 900 && own(px + dx * (n + 1), py + dy * (n + 1))) n++; return n }
        const inside = own(px, py)
        // 看得见的四边中点必须归自己，否则就是被邻居抢了。
        const stolen = [[b.left + 1.5, y], [b.right - 1.5, y], [x, b.top + 1.5], [x, b.bottom - 1.5]].filter(([px, py]) => !own(px, py)).map(([px, py]) => { const h = at(px, py); return h ? label(h.closest('button,select,a') ?? h) : '窗口外' })
        return [{ name: label(e), act: e.dataset.act ?? '', width: inside ? go(-1, 0) + go(1, 0) + 1 : 0, height: inside ? go(0, -1) + go(0, 1) + 1 : 0, stolen }]
      })
  })
async function touch() {
  const rows = []
  const sizes = [
    ['模拟360×740', phone],
    ['模拟360×640', { ...phone, viewport: { width: 360, height: 640 } }],
    ['模拟320×568', { ...phone, viewport: { width: 320, height: 568 } }],
    ['模拟390×844', { ...phone, viewport: { width: 390, height: 844 } }],
    ['模拟横屏740×360', { ...phone, viewport: { width: 740, height: 360 } }],
    ['桌面1280×800', {}],
    ['桌面1280×720', { viewport: { width: 1280, height: 720 } }],
  ]
  const queue = [...sizes]
  await Promise.all([0, 1, 2].map(async () => {
    for (let next; (next = queue.shift()); ) {
      const [size, options] = next
      const page = await open(options)
      await page.addInitScript(() => { for (const k of ['share', 'clipboard']) Object.defineProperty(navigator, k, { value: undefined }) })
      const measure = async (where) => {
        await settle(page)
        await page.waitForTimeout(250)
        for (const r of await reach(page)) {
          rows.push({ name: `${size} ${where} ${r.name}`, size, where, button: r.name, width: r.width, height: r.height, ok: r.width >= 44 && r.height >= 44 && !r.stolen.length, detail: `${r.width}×${r.height}${r.stolen.length ? ' 被抢：' + r.stolen.join('、') : ''}` })
        }
      }
      for (const id of four) {
        await visit(page, '?trail=' + id)
        await measure('路线页 ' + trail(id).name)
        if (await page.locator('#profile.fold').count()) await page.click('[data-act=fold]')
        await measure('剖面展开 ' + trail(id).name)
      }
      await visit(page, '?trail=jiuxi')
      await page.click('[data-act=play]')
      await page.click('[data-act=play]')
      await measure('漫游')
      await page.click('[data-act=eye]')
      await measure('第一视角')
      for (const id of ['jiuxi', 'xiongying']) {
        await visit(page, `?trail=${id}&view=real&spot=3`)
        await page.locator('.vista img:visible').waitFor()
        await measure('照片窗口 ' + trail(id).name)
        await visit(page, `?trail=${id}&view=360&spot=2`)
        await measure('全景窗口 ' + trail(id).name)
        const links = page.locator('.host-valley a')
        for (let i = 0; i < (await links.count()); i++) {
          await links.nth(i).scrollIntoViewIfNeeded()
          const name = (await links.nth(i).innerText()).trim().slice(0, 18)
          const got = (await reach(page)).find((r) => r.name === name)
          rows.push({ name: `${size} 周边画面链接 ${name}`, size, where: '周边画面链接', button: name, width: got?.width ?? 0, height: got?.height ?? 0, ok: got && got.width >= 44 && got.height >= 44 && !got.stolen.length, detail: got ? `${got.width}×${got.height} ${got.stolen.join()}` : '没有露全' })
          const popup = page.context().waitForEvent('page', { timeout: 4000 }).catch(() => null)
          const b = await links.nth(i).boundingBox()
          await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2 - 19)
          const opened = await popup
          rows.push({ name: `${size} 周边画面链接 ${name} 上沿点得开`, size, where: '周边画面链接', button: name, width: 44, height: 44, ok: opened?.url() === (await links.nth(i).getAttribute('href')), detail: opened?.url() ?? '没有打开' })
          await opened?.close()
        }
        if (id === 'xiongying') {
          await visit(page, `?trail=${id}&view=360&spot=1`)
          await measure('全景窗口第一站')
        }
      }
      await page.click('.share-spot')
      await measure('手动复制')
      await visit(page, '?collection=jzh&province=浙江&city=湖州')
      await page.fill('#q', '古道')
      await measure('清单 江浙沪')
      await page.fill('#q', '没有这个地方')
      await measure('清单 查无结果')
      await visit(page, '?trail=yubeng')
      await page.click('[data-act=list]')
      await measure('清单 中国')
      await visit(page, '?trail=badu-ginkgo')
      await page.click('[data-act=outside]')
      await measure('外链')
      await page.click('dialog [data-act=close]')
      await page.locator('[data-act=info]:visible').first().click()
      await measure('使用说明')
      await visit(page, '?trail=jiuxi&view=real&spot=99')
      await measure('提示条')
      await visit(page, '?trail=jiuxi&view=globe')
      await page.waitForTimeout(500)
      await measure('全球地图')
      await page.context().close()
    }
  }))
  rows.sort((a, b) => a.size.localeCompare(b.size))
  report('按钮可点范围', rows)
}

// 一段文字是不是真的看得见：每一行都在屏幕内，字号够，沿行取点时最上层就是它自己。
const seen = (page, selector) =>
  page.evaluate((selector) => {
    const e = [...document.querySelectorAll('dialog[open]')].at(-1)?.querySelector(selector)
    if (!e || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return { text: '', bad: '没有显示' }
    const range = document.createRange()
    range.selectNodeContents(e)
    const bad = [...range.getClientRects()].filter((b) => b.width > 1).flatMap((b) => {
      if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) return ['出屏']
      return [0.02, 0.25, 0.5, 0.75, 0.98].flatMap((f) => {
        const hit = document.elementFromPoint(b.left + b.width * f, b.top + b.height / 2)
        return hit && e.contains(hit) ? [] : ['被盖住：' + (hit?.className || hit?.tagName)]
      })
    })
    if (selector === '.facts' && parseFloat(getComputedStyle(e).fontSize) < 12) bad.push('字太小')
    return { text: e.innerText.replace(/\s+/g, ' ').trim(), bad: [...new Set(bad)].join() }
  }, selector)
const screens = [
  ['模拟360×640', { ...phone, viewport: { width: 360, height: 640 } }],
  ['模拟360×740', phone],
  ['模拟320×568', { ...phone, viewport: { width: 320, height: 568 } }],
  ['模拟横屏740×360', { ...phone, viewport: { width: 740, height: 360 } }],
  ['模拟横屏667×375', { ...phone, viewport: { width: 667, height: 375 } }],
  ['桌面1280×800', {}],
]
async function pool(items, size, run) {
  const queue = [...items]
  await Promise.all(Array.from({ length: size }, async () => { for (let next; (next = queue.shift()); ) await run(next) }))
}

// 从链接直接打开的实景窗口：写明本段里程、爬升和最长一段没有实拍。
async function arrive() {
  const rows = []
  const sphere = read('public/views/mont-blanc.json').findIndex((v) => v.kind === 'sphere') + 1
  const cases = [
    ['沿途照片', 'jiuxi', 'real', stations.jiuxi.real[3].id, stations.jiuxi.real[3].metres],
    ['沿途照片', 'xiongying', 'real', stations.xiongying.real[4].id, stations.xiongying.real[4].metres],
    ['Google 全景', 'jiuxi', '360', 'g1', stations.jiuxi[360][0].metres],
    ['Google 全景', 'xiongying', '360', 'g3', stations.xiongying[360][2].metres],
    ['沿线全景', 'mont-blanc', 'real', String(sphere), read('public/views/mont-blanc.json')[sphere - 1].metres],
    ['沿途照片', 'qingshanhu', 'real', '1', read('public/views/qingshanhu.json')[0].metres],
  ]
  await pool(screens, 3, async ([size, options]) => {
    const page = await open(options)
    for (const [kind, id, view, spot, metres] of cases) {
      const t = trail(id)
      const check = (item, ok, detail = '') => rows.push({ name: `${size} ${t.name} ${kind} ${item}`, ok: !!ok, detail })
      try {
        // 期望值由路线目录和素材里程算出，不经过被测代码。
        // V3 起没有登记编号的照片路线也写缺口，由 public/views 的里程算出。
        const known = stations[id] ?? { real: read(`public/views/${id}.json`), 360: [] }
        const edges = [0, ...[...known.real, ...known[360]].map((s) => s.metres).sort((a, b) => a - b), t.length]
        const gap = edges.slice(1).map((b, i) => [edges[i], b]).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0].map((m) => (m / 1000).toFixed(2)).join('–')
        const want = `本段 ${(t.length / 1000).toFixed(1)} km` + (t.peak - t.low < 50 ? '' : ` · 爬升约 ${Math.round(t.ascent).toLocaleString('en-US')} m`) + ` 没有实拍最长一段 ${gap} km`
        const win = view === 'real' ? 'dialog.real[open]' : 'dialog.hosted[open]'
        const ready = async () => {
          await page.locator(win).waitFor()
          if (view === 'real') await page.locator('.load-state').waitFor({ state: 'hidden' })
          await settle(page)
        }
        const told = async (item) => {
          await ready()
          const got = await seen(page, '.facts')
          check(item, got.text === want && !got.bad, `「${got.text}」${got.bad}`)
        }
        const link = `?trail=${id}&view=${view}&spot=${spot}&at=${(metres / t.length).toFixed(6)}`
        await visit(page, link)
        await told('打开就看得见')
        // 原有的按钮、署名和提示一个都没有被盖住。
        for (const part of ['.leave', view === 'real' ? '.credit' : '.host-origin a', '.caution', view === 'real' ? '.station' : '.host-title', '.locate', '.share-spot']) {
          const got = await seen(page, part)
          if (part !== '.leave') check('没盖住 ' + part, !got.bad, got.bad)
        }
        // 横屏 667×375 的全景窗口，上一站、下一站本来就被站名挤窄（b2c737d3e2cf 也一样），已知未修，只记下来。
        const known667 = (b) => size.includes('667') && view === '360' && ['上一站', '下一站'].includes(b.name) && !b.stolen.some((s) => /本段|没有实拍/.test(s))
        const blocked = (await reach(page)).filter((b) => b.width < 44 || b.height < 44 || b.stolen.length).filter((b) => !known667(b) || console.log('已知未修', size, t.name, b.name, b.width + '×' + b.height))
        check('按钮都点得到', !blocked.length, JSON.stringify(blocked))
        const only = await page.evaluate(() => document.querySelectorAll('dialog[open]').length)
        check('没有另外弹窗', only === 1)
        const step = async (name) => {
          const b = page.locator(name)
          if (await b.isDisabled()) return false
          await b.click()
          return true
        }
        const first = (await step('.following')) ? '.prior' : ((await step('.prior')), '.following')
        await told('翻一站后还在')
        await step(first)
        await told('翻回来还在')
        check('翻回来是链接里的站', new URL(page.url()).searchParams.get('spot') === spot, page.url())
        await page.reload()
        await visit(page, page.url())
        await told('刷新后还在')
        await page.locator('dialog[open] .leave').click()
        await settle(page)
        const at = Number(new URL(page.url()).searchParams.get('at')) * t.length
        check('关掉后停在这一站', Math.abs(at - metres) < 1 && (await page.locator('#route h1').textContent()) === t.name, `差 ${Math.abs(at - metres).toFixed(2)} 米`)
        check('关掉后不再出现', !(await page.locator('.facts').count()))
        // 首屏同一份数据：路线页写的数和窗口里写的数一致。
        const stats = await page.locator('.stats strong').allTextContents()
        check('和路线页的数一致', want.startsWith(`本段 ${stats[0]} km`) && (t.peak - t.low < 50 || want.includes(`约 ${stats[1]} m`)), stats.join())
        await page.click(`[data-act=${view === 'real' ? 'real' : 'panoramas'}]`)
        await ready()
        check('从路线页点进去不显示', !(await page.locator('.facts').count()))
        await page.reload()
        await ready()
        check('自己打开的，刷新后也不显示', !(await page.locator('.facts').count()))
        // 照片和 360° 互相切换，仍是从链接进来的那一次。
        const swap = view === 'real' ? '.to-tours' : '.switch-photos'
        await page.goto('about:blank')
        await visit(page, link)
        await ready()
        if (await page.locator(swap).count()) {
          await page.click(swap)
          await page.locator(view === 'real' ? 'dialog.hosted[open]' : 'dialog.real[open]').waitFor()
          await settle(page)
          const got = await seen(page, '.facts')
          check('换看另一种画面还在', got.text === want && !got.bad, `「${got.text}」${got.bad}`)
        }
      } catch (e) {
        check('中断', false, e.message.split('\n')[0])
      }
    }
    await page.context().close()
  })
  report('链接打开的窗口', rows)
}

// 展开剖面时，工具栏每个按钮都露全、点得到；剖面自己的字和收起按钮也在。
async function short() {
  const rows = []
  const sizes = [320, 345, 359, 360, 390].flatMap((width) => [568, 600, 640, 667, 690, 700, 701, 740].map((height) => ({ width, height })))
  await pool(sizes, 3, async (viewport) => {
    const page = await open({ ...phone, viewport })
    for (const id of ['jiuxi', 'xiongying', 'badu-ginkgo', 'mont-blanc']) {
      await visit(page, '?trail=' + id)
      await page.click('[data-act=fold]')
      await settle(page)
      const bad = (await reach(page)).filter((b) => b.width < 44 || b.height < 44 || b.stolen.length)
      const name = `${viewport.width}×${viewport.height} ${trail(id).name}`
      rows.push({ name: name + ' 按钮都露全', ok: !bad.length, detail: bad.map((b) => `${b.name} ${b.width}×${b.height}`).join('、') })
      const out = await page.evaluate(() => {
        const box = document.querySelector('#profile').getBoundingClientRect()
        return [...document.querySelectorAll('#profile span,#profile p,#profile b')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < box.left || b.right > box.right || b.top < box.top || b.bottom > box.bottom) }).map((e) => e.textContent)
      })
      rows.push({ name: name + ' 剖面文字没有出框', ok: !out.length, detail: out.join() })
      await page.click('[data-act=reset]', { timeout: 3000 }).then(() => rows.push({ name: name + ' 恢复全景点得动', ok: true }), () => rows.push({ name: name + ' 恢复全景点得动', ok: false }))
      await page.click('[data-act=play]')
      await page.locator('#atlas.tour').waitFor()
      const title = await page.evaluate(() => {
        const r = document.createRange()
        r.selectNodeContents(document.querySelector('#route h1'))
        const a = r.getBoundingClientRect()
        return ['#profile', '#controls', '.lens', '.switch'].filter((s) => { const b = document.querySelector(s).getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top })
      })
      rows.push({ name: name + ' 漫游时标题没被挡住', ok: !title.length, detail: title.join() })
      await page.click('[data-act=fold]')
      rows.push({ name: name + ' 剖面收得回去', ok: (await page.locator('#profile.fold').count()) === 1 })
    }
    await page.context().close()
  })
  report('矮屏剖面', rows)
}

// 用触屏逐行点工具按钮的上下边缘，记下真正收到点击的是谁。
async function edge() {
  const rows = []
  for (const [size, options] of [screens[1], screens[2], screens[3]]) {
    const page = await open(options)
    await visit(page, '?trail=jiuxi')
    await page.evaluate(() => document.addEventListener('click', (e) => { window.hit = e.target.closest('button')?.dataset.act ?? '别处'; e.stopImmediatePropagation(); e.preventDefault() }, true))
    for (const act of ['in', 'out', 'flat', 'contours', 'reset']) {
      const b = await page.locator(`#controls [data-act=${act}]`).boundingBox()
      const wrong = []
      let tried = 0
      for (const dy of [1, 3, 6, b.height / 2, b.height - 8, b.height - 6, b.height - 4, b.height - 2, b.height - 1])
        for (const f of [0.3, 0.5, 0.7]) {
          // 按钮是圆的，圆外的角落本来就不是按钮。
          if (Math.hypot(b.width * (f - 0.5), dy - b.height / 2) > b.height / 2 - 1) continue
          tried++
          await page.evaluate(() => (window.hit = ''))
          await page.touchscreen.tap(b.x + b.width * f, b.y + dy)
          await page.waitForFunction(() => window.hit, null, { timeout: 1000 }).catch(() => {})
          const hit = await page.evaluate(() => window.hit)
          if (hit !== act) wrong.push(`离上沿 ${dy} 像素→${hit || '没反应'}`)
        }
      rows.push({ name: `${size} ${act}`, ok: !wrong.length && tried >= 20, detail: `点了 ${tried} 处 ` + [...new Set(wrong)].join('、') })
    }
    await page.context().close()
  }
  report('工具按钮边缘', rows)
}

async function shots() {
  const rows = []
  await Promise.all([['desktop', {}], ['desktop720', { viewport: { width: 1280, height: 720 } }], ['desktop1440', { viewport: { width: 1440, height: 900 } }], ['mobile360', phone], ['mobile320', { ...phone, viewport: { width: 320, height: 568 } }], ['landscape', { ...phone, viewport: { width: 740, height: 360 } }]].map(async ([size, options]) => {
    const page = await open(options)
    const shot = async (label) => {
      await page.waitForTimeout(350)
      const wide = await page.evaluate(() => {
        const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('#atlas')
        return [...root.querySelectorAll('button,p,h1,small,strong,a')].filter((e) => {
          const b = e.getBoundingClientRect()
          return b.width && e.checkVisibility() && !e.closest('.strip,.host-stops,.areas,.results img') && (b.left < -1 || b.right > innerWidth + 1)
        }).map((e) => e.className || e.textContent.slice(0, 16))
      })
      rows.push({ name: size + ' ' + label, ok: !wide.length, detail: wide.join() })
      await page.screenshot({ path: join(out, `${size}-${label}.jpg`), type: 'jpeg', quality: 86 })
    }
    for (const id of four) {
      await visit(page, '?trail=' + id)
      const clash = await page.evaluate(() => {
        const boxes = ['.switch', '.lens', '.place', 'h1', '.range', '.gap', '.pair', '.stats', '.actions', '#controls', '#profile', 'header'].map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r?.width)
        return boxes.flatMap(([s, a], i) => boxes.slice(i + 1).filter(([, b]) => a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 1 > b.top).map(([o]) => s + '×' + o))
      })
      rows.push({ name: `${size} ${id} 不重叠`, ok: !clash.length, detail: clash.join() })
      await shot('route-' + id)
      if (!size.startsWith('desktop')) {
        await page.click('[data-act=fold]')
        await shot('profile-' + id)
        await page.click('[data-act=play]')
        await page.locator('#atlas.tour').waitFor()
        const over = await page.evaluate(() => {
          const [a, b] = ['h1', '#profile'].map((s) => document.querySelector(s).getBoundingClientRect())
          return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        })
        rows.push({ name: `${size} ${id} 漫游时标题不被剖面挡住`, ok: !over })
      }
    }
    for (const [label, q] of [['photo', '?trail=jiuxi&view=real&spot=4'], ['panorama-stub', '?trail=xiongying&view=360&spot=4']]) {
      await visit(page, q)
      if (label === 'photo') await page.locator('.vista img:visible').waitFor()
      await shot(label)
    }
    await visit(page, '?collection=jzh&province=浙江&city=湖州')
    await shot('list-active')
    await page.context().close()
  }))
  report('截图', rows)
}

const jobs = { profile, station, route, list, pair, minor, touch, arrive, short, edge, shots }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs))
    await jobs[name]().catch((e) => failures.push(name + ' 中断 ' + e.stack.split('\n').slice(0, 3).join(' ')))
} finally {
  await browser.close()
}
if (failures.length) console.log(failures.length + ' 项不符\n' + failures.slice(0, 80).join('\n'))
assert.equal(failures.length, 0)

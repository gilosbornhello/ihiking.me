// 第一关「修可信」浏览器验收。只看页面表现，因此同一脚本也能对旧版本运行。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/trust.mjs [search within return locate links sources outlinks shots]
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'

const site = process.env.SITE || 'http://127.0.0.1:4186/'
const out = process.env.OUT || join(tmpdir(), 'ihiking-trust')
mkdirSync(out, { recursive: true })
const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const catalog = read('public/catalog.json')
const four = ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo']
const trail = (id) => catalog.find((t) => t.id === id)
const failures = []
// 旧链接里的站点编号。Google 在前，720云 在后；编号一经分享就不能变。
const ground = read('data/street-views.json')
const yun = (first, scenes) => scenes.map((path, i) => ({ number: first + i, url: 'https://www.720yun.com/t/' + path }))
const ginkgo = yun(1, [1747742, 1747745, 1747744, 1747750].map((s) => '2fb20uf8w4g?scene_id=' + s))
const stations = {
  jiuxi: { google: 2, yun: yun(3, ['42529jb5u1s?scene_id=400516', '70124u8djyr?scene_id=1933291']) },
  xiongying: { google: 5, yun: yun(6, [24433724, 24650692, 24433725, 25585845].map((s) => 'f34juOhnvy2?scene_id=' + s)) },
  'badu-wulong': { google: 0, yun: ginkgo },
  'badu-ginkgo': { google: 0, yun: ginkgo },
}
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'],
})
const save = (name, rows) => writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options })
  // 外部播放器一律用替身，不访问第三方。
  await context.route('**/*', (route) =>
    route.request().url().startsWith(site)
      ? route.continue()
      : route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' }),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  return page
}
async function visit(page, query) {
  await page.goto(site + query)
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
}

// 词 → 期望：路线 id 为直接打开，null 为停在候选。
export const queries = [
  ...['九溪十八涧', '九溪', '十八涧', '九溪烟树'].map((q) => [q, 'jiuxi']),
  ...['虞山雄鹰线', '雄鹰线', '常熟雄鹰线', '虞山 雄鹰线'].map((q) => [q, 'xiongying']),
  ...['八都岕乌龙古道', '乌龙古道', '八都岕－乌龙古道', '八都岕-乌龙古道', '长兴乌龙古道'].map((q) => [
    q,
    'badu-wulong',
  ]),
  ...[
    '八都岕银杏长廊',
    '银杏长廊',
    '古银杏长廊',
    '八都岕古银杏长廊',
    '长兴银杏长廊',
    '十里银杏长廊',
    '银杏 长廊',
  ].map((q) => [q, 'badu-ginkgo']),
  ...['银杏', '八都岕', '长兴', '乌龙', '古道', '龙井', ''].map((q) => [q, null]),
]
// 预置了筛选的清单：[入口, 操作, 词, 应打开, 清单外应提到的路线]
const listings = [
  ['?collection=classics', '', '八都岕', null, '八都岕银杏长廊'],
  ['?collection=classics', '', '银杏长廊', null, '八都岕银杏长廊'],
  ['?collection=classics', '', '银杏', null, '八都岕银杏长廊'],
  ['?collection=classics', '', '乌龙古道', 'badu-wulong', ''],
  ['?collection=classics', '', '九溪', 'jiuxi', ''],
  ['?collection=jzh', '', '八都岕', null, ''],
  ['?collection=jzh', '', '麦理浩', null, '麦理浩径第二段'],
  ['?collection=china', '', '银杏长廊', 'badu-ginkgo', ''],
  ['?collection=jzh&city=杭州', '', '银杏长廊', null, '八都岕银杏长廊'],
  ['?trail=badu-wulong', '收藏', '八都岕', null, '八都岕银杏长廊'],
  ['?trail=badu-wulong', '收藏', '乌龙古道', 'badu-wulong', ''],
  ['?trail=yubeng', '海外', '八都岕', null, '八都岕'],
  ['?trail=yubeng', '江浙沪按钮', '乌龙古道', 'badu-wulong', ''],
  ['?collection=jzh', '相关', '五峰山', null, '花山鱼骨线'],
  ['?collection=jzh', '相关', '八都岕', null, '八都岕'],
]
async function searchWithin() {
  const rows = []
  const page = await open()
  for (const [entry, step, query, expected, outside] of listings) {
    await visit(page, entry)
    if (step === '收藏') {
      if ((await page.getAttribute('[data-act=bookmark]', 'aria-pressed')) !== 'true') await page.click('[data-act=bookmark]')
      await page.click('[data-act=saved]')
    }
    if (step === '江浙沪按钮') {
      await visit(page, '?view=globe')
      await page.click('#places [data-act=jzh]')
    }
    if (step === '海外') {
      await page.keyboard.press('/')
      await page.click('[data-scope=海外]')
    }
    await page.locator('dialog.library[open]').waitFor()
    if (step === '相关') await page.selectOption('#availability', 'related')
    await page.fill('#q', query)
    const more = page.locator('.outside')
    const text = (await more.count()) ? (await more.innerText()).replace(/\s+/g, ' ') : ''
    await page.press('#q', 'Enter')
    await page.waitForTimeout(400)
    const stayed = await page.locator('dialog.library[open]').count()
    const opened = stayed ? null : new URL(page.url()).searchParams.get('trail')
    const problems = []
    if (opened !== expected) problems.push(opened ? '直接打开了 ' + opened : '没有打开')
    if (outside ? !text.includes(outside) : text) problems.push('清单外提示为「' + text + '」')
    if (!expected && outside && (await more.count())) {
      // 点一下即可并排比较全部候选。
      await more.locator('button').click()
      const names = await page.locator('.entry-title').allInnerTexts()
      if (!names.some((n) => n.includes(outside)) || (await page.inputValue('#q')) !== query) problems.push('点开后看不到 ' + outside)
    } else if (!expected && outside) problems.push('没有展开入口')
    rows.push({ entry, step, query, expected, opened, outside: text, problems, ok: !problems.length })
  }
  await page.context().close()
  save('R1-within', rows)
  for (const r of rows.filter((r) => !r.ok)) failures.push(`R1 ${r.entry} ${r.step}「${r.query}」${r.problems.join('；')}`)
  console.log('R1 清单内', rows.filter((r) => r.ok).length + '/' + rows.length)
}
async function search() {
  const rows = []
  const page = await open()
  for (const [query, expected] of queries) {
    // 起始路线固定为无关的雨崩，避免“没动”被误当成选对。
    await visit(page, '?trail=yubeng')
    await page.keyboard.press('/')
    await page.fill('#q', query)
    const listed = await page.locator('.entry').evaluateAll((b) => b.map((x) => x.dataset.id))
    await page.press('#q', 'Enter')
    await page.waitForTimeout(150)
    const stayed = await page.locator('dialog.library[open]').count()
    if (!stayed) await page.waitForURL((u) => u.searchParams.get('trail') !== 'yubeng', { timeout: 4000 }).catch(() => {})
    const opened = stayed ? null : new URL(page.url()).searchParams.get('trail')
    const first = expected ? listed[0] === expected : true
    rows.push({ query, expected, opened, first: listed[0], count: listed.length, ok: opened === expected && first })
  }
  await page.context().close()
  save('R1-search', rows)
  for (const r of rows.filter((r) => !r.ok))
    failures.push(`R1「${r.query}」期望 ${r.expected ?? '停在候选'}，实际 ${r.opened ?? '停在候选'}`)
  console.log('R1', rows.filter((r) => r.ok).length + '/' + rows.length)
}

const state = (page) =>
  page.evaluate(() => {
    const track = document.querySelector('#track')
    return {
      route: document.querySelector('#route h1').textContent,
      seek: document.querySelector('#seek').value,
      sample: document.querySelector('#sample').textContent,
      yaw: document.querySelector('#needle').style.transform,
      scale: document.querySelector('#mapScale').textContent + document.querySelector('#mapScale').style.width,
      eye: document.querySelector('#atlas').classList.contains('walking'),
      flat: document.querySelector('#atlas').classList.contains('flat-mode'),
      tour: document.querySelector('#atlas').classList.contains('tour'),
      // 路线在屏幕上的投影，镜头有任何变化都会改变它。
      overlay: track.toDataURL(),
    }
  })
const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)
// 两张截图的最大通道差。不做任何操作时，浏览器合成也会有 1/255 的舍入差。
const maxDelta = (page, a, b) =>
  page.evaluate(
    async (images) => {
      const [x, y] = await Promise.all(
        images.map(async (s) => {
          const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob())
          const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
          ctx.drawImage(bitmap, 0, 0)
          return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
        }),
      )
      return x.reduce((max, v, i) => Math.max(max, Math.abs(v - y[i])), 0)
    },
    [a.toString('base64'), b.toString('base64')],
  )
async function roundTrips(id, act) {
  const t = trail(id)
  const page = await open()
  const rows = []
  await visit(page, '?trail=' + id)
  for (let n = 1; n <= 20; n++) {
    const mode = n % 5 === 0 ? '平面' : n % 4 === 0 ? '第一视角' : n % 3 === 0 ? '跟随' : '全景'
    await page.keyboard.press('Home')
    if (await page.locator('#atlas.flat-mode').count()) await page.click('[data-act=flat]')
    if (mode === '平面') await page.click('[data-act=flat]')
    if (mode === '第一视角') {
      await page.click('[data-act=eye]')
      await page.click('[data-act=play]')
    }
    if (mode === '跟随') {
      await page.click('[data-act=play]')
      await page.waitForTimeout(950)
      await page.click('[data-act=play]')
    }
    const progress = (31 + n * 47) / 1000
    await page.locator('#seek').evaluate((input, v) => {
      input.value = v
      input.dispatchEvent(new Event('input'))
    }, progress * 1000)
    await page.mouse.move(700, 330)
    await page.mouse.wheel(0, -60 - 9 * n)
    await page.mouse.down()
    await page.mouse.move(700 + (n % 2 ? 1 : -1) * (25 + 6 * n), 330 + 2 * n, { steps: 3 })
    await page.mouse.up()
    await settle(page)
    const before = await state(page)
    const picture = mode === '第一视角' ? await page.screenshot({ clip: { x: 640, y: 200, width: 400, height: 300 } }) : null
    await page.click(`[data-act=${act}]`)
    if (act === 'outside') {
      // 没有站内画面的路线：打开原网站，再回到本站关掉清单。
      const link = page.locator('.outlinks a').nth(n % (await page.locator('.outlinks a').count()))
      const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()])
      await tab.close()
      const way = n % 2 ? '关闭按钮' : 'Esc'
      if (n % 2) await page.click('dialog.information [data-act=close]')
      else await page.keyboard.press('Escape')
      await settle(page)
      const after = await state(page)
      const changed = Object.keys(before).filter((k) => before[k] !== after[k])
      if (picture) {
        const delta = await maxDelta(page, picture, await page.screenshot({ clip: { x: 640, y: 200, width: 400, height: 300 } }))
        if (delta > 2) changed.push('第一视角画面 ' + delta)
      }
      const error = Math.abs(Number(after.seek) / 1000 - progress) * t.length
      rows.push({ route: id, viewer: '外链', trip: n, mode, leave: way, stations: 0, startMetres: +(progress * t.length).toFixed(1), errorMetres: +error.toFixed(3), changed, overlay: hash(before.overlay) + '/' + hash(after.overlay), ok: error <= 10 && !changed.length })
      continue
    }
    await page.locator('dialog.real[open],dialog.hosted[open]').waitFor()
    for (let k = 0; k < n % 4; k++) {
      const next = page.locator('.following:not([disabled])')
      if (await next.count()) await next.click()
    }
    const leave = ['关闭按钮', 'Esc', '浏览器后退'][n % 3]
    if (leave === 'Esc') await page.keyboard.press('Escape')
    else if (leave === '浏览器后退') await page.goBack()
    else await page.click('.leave')
    await page.locator('dialog.real,dialog.hosted').waitFor({ state: 'detached' })
    await settle(page)
    const after = await state(page)
    // 关闭按钮和 Esc 会把 6 位小数的进度写进网址；后退时网址是旧的，改用滑杆值。
    const at = Number(new URL(page.url()).searchParams.get('at'))
    const actual = leave === '浏览器后退' ? Number(after.seek) / 1000 : at
    const error = Math.abs(actual - progress) * t.length
    const same = Object.keys(before).filter((k) => before[k] !== after[k])
    if (picture) {
      const delta = await maxDelta(page, picture, await page.screenshot({ clip: { x: 640, y: 200, width: 400, height: 300 } }))
      if (delta > 2) same.push('第一视角画面 ' + delta)
    }
    const row = { route: id, viewer: act === 'real' ? '照片' : '360°', trip: n, mode, leave, stations: n % 4, startMetres: +(progress * t.length).toFixed(1), errorMetres: +error.toFixed(3), changed: same, overlay: hash(before.overlay) + '/' + hash(after.overlay) }
    row.ok = error <= 10 && !same.length
    rows.push(row)
  }
  await page.context().close()
  return rows
}
async function returning() {
  const jobs = four.flatMap((id) => [
    ...(trail(id).photoCount ? [[id, 'real']] : []),
    [id, stations[id].google ? 'panoramas' : 'outside'],
  ])
  const rows = (await Promise.all(jobs.map((job) => roundTrips(...job)))).flat()
  save('R3-roundtrips', rows)
  const bad = rows.filter((r) => !r.ok)
  for (const r of bad) failures.push(`R3 ${r.route} ${r.viewer} 第 ${r.trip} 次：差 ${r.errorMetres} 米，变化 ${r.changed}`)
  console.log('R3', rows.length - bad.length + '/' + rows.length, '最大误差', Math.max(...rows.map((r) => r.errorMetres)), '米')
}
async function locating() {
  // 主动跳转、分享直达、刷新后关闭。
  const page = await open()
  const rows = []
  const check = (name, ok, detail) => {
    rows.push({ name, ok, detail })
    if (!ok) failures.push('R3 ' + name + ' ' + detail)
  }
  const at = () => Number(new URL(page.url()).searchParams.get('at'))
  for (const [id, view, metres] of [
    ['jiuxi', 'real', 529.24],
    ['xiongying', 'real', 1422.73],
    ['xiongying', '360', 4693.9],
  ]) {
    const length = trail(id).length
    const button = view === '360' ? 'panoramas' : 'real'
    const label = id + ' ' + view
    await visit(page, `?trail=${id}&view=${view}&spot=4`)
    await page.locator('dialog[open] .leave').click()
    check(label + ' 分享直达后关闭，停在该站', Math.abs(at() * length - metres) <= 10, (at() * length).toFixed(1) + ' 米')
    await visit(page, `?trail=${id}&at=0.900000`)
    await page.mouse.move(700, 330)
    await page.mouse.wheel(0, -200)
    await settle(page)
    const before = await state(page)
    await page.click(`[data-act=${button}]`)
    await page.locator('dialog[open] .prior').click()
    await page.reload()
    await page.locator('dialog[open] .leave').click()
    await settle(page)
    const after = await state(page)
    check(label + ' 看实景时刷新，再关闭仍回原处', before.overlay === after.overlay && Math.abs(at() - 0.9) * length <= 10, (at() * length).toFixed(1) + ' 米')
    await page.click(`[data-act=${button}]`)
    await page.locator(view === '360' ? '[data-stop="4"]' : '.strip button:nth-child(4)').click()
    const locate = page.locator('dialog[open] .locate')
    if (await locate.count()) await locate.click()
    else await page.click('.leave')
    check(label + ' 在地图上看这里', !!(await page.locator('#atlas.tour').count()) && Math.abs(at() * length - metres) <= 10, (at() * length).toFixed(1) + ' 米')
  }
  await visit(page, '?trail=badu-ginkgo&view=360&spot=2')
  check('外链画面不打开站内窗口，也不提供地图跳转', !(await page.locator('.locate:visible,dialog[open]').count()), '')
  await page.context().close()
  save('R3-locate', rows)
  console.log('R3 跳转', rows.filter((r) => r.ok).length + '/' + rows.length)
}

// 期望：route 页面应显示的路线；view 应打开的画面；notice 是否必须提示。
const bad = (query, route, notice, view = 'none') => ({ query, route, view, notice })
const invalid = [
  bad('?trail=not-a-route', 'yubeng', /没有找到路线/),
  bad('?trail=not-a-route&view=real&spot=3&at=0.5', 'yubeng', /没有找到路线/),
  bad('?trail=<img src=x>', 'yubeng', /没有找到路线/),
  bad('?trail=jiuxi&view=real&spot=99', 'jiuxi', /第 99 站不存在/),
  bad('?trail=jiuxi&view=real&spot=0', 'jiuxi', /第 0 站不存在/),
  bad('?trail=xiongying&view=360&spot=abc', 'xiongying', /画面在这条路线上找不到/),
  bad('?trail=badu-ginkgo&view=360&spot=12', 'badu-ginkgo', /第 12 站不存在/),
  bad('?trail=badu-wulong&view=real', 'badu-wulong', /没有沿途照片/),
  bad('?trail=badu-wulong&view=360', 'badu-wulong', /没有站内实景.*原网站/),
  bad('?trail=badu-ginkgo&view=360&spot=360', 'badu-ginkgo', /没有站内实景.*原网站/),
  bad('?trail=badu-ginkgo&spot=2', 'badu-ginkgo', /这个画面改为在原网站查看/),
  bad('?trail=jiuxi&view=360&spot=5', 'jiuxi', /第 5 站不存在/),
  bad('?trail=xiongying&view=360&spot=10', 'xiongying', /第 10 站不存在/),
  bad('?trail=yubeng&view=360', 'yubeng', /没有.*全景/),
  bad('?trail=jiuxi&view=movie', 'jiuxi', /movie/),
  bad('?trail=jiuxi&at=7', 'jiuxi', /里程位置/),
  bad('?trail=jiuxi&at=abc', 'jiuxi', /里程位置/),
  bad('?collection=nowhere', 'yubeng', /nowhere/),
  bad('?collection=jzh&city=火星', null, /火星/),
  bad('?province=火星', null, /火星/),
  // 缺路线名：里程、站点、画面都无从对应。
  ...['view=real&spot=3', 'spot=3', 'view=real', 'view=360', 'view=walk', 'at=0.5', 'view=movie', 'spot=abc'].map((q) =>
    bad('?' + q, 'yubeng', /缺少路线名/),
  ),
  bad('?view=globe&spot=3', 'yubeng', /缺少路线名/, 'globe'),
  bad('?collection=jzh&view=real&spot=3', 'wufengshan', /缺少路线名/),
  // 有路线、有站点，但没说看照片还是 360°。
  bad('?trail=jiuxi&spot=3', 'jiuxi', /第 3 站.*没有打开/),
  bad('?trail=jiuxi&spot=99', 'jiuxi', /第 99 站不存在/),
  bad('?trail=jiuxi&spot=abc', 'jiuxi', /画面在这条路线上找不到/),
  bad('?trail=yubeng&spot=1', 'yubeng', /第 1 站不存在/),
  bad('?trail=jiuxi&view=walk&spot=3', 'jiuxi', /第 3 站.*没有打开/, 'walk'),
  bad('?trail=jiuxi&view=globe&spot=99', 'jiuxi', /第 99 站不存在/, 'globe'),
  bad('?trail=jiuxi&view=360&spot=2.5', 'jiuxi', /画面在这条路线上找不到/),
  bad('?trail=jiuxi&view=real&spot=1e0', 'jiuxi', /画面在这条路线上找不到/),
  // 省、市、合集、路线互相矛盾。
  bad('?collection=jzh&province=江苏&city=湖州', 'wufengshan', /湖州.*不在.*江苏/),
  bad('?province=云南&city=杭州', 'yubeng', /杭州.*不在.*云南/),
  bad('?collection=jzh&province=云南', 'wufengshan', /江浙沪.*没有.*云南/),
  bad('?collection=classics&city=大理', 'wufengshan', /江浙沪.*没有.*大理/),
  bad('?trail=jiuxi&province=江苏', 'jiuxi', /不在.*江苏/),
  bad('?trail=jiuxi&city=湖州', 'jiuxi', /不在.*湖州/),
  bad('?trail=jiuxi&province=江苏&city=苏州', 'jiuxi', /不在.*江苏/),
  bad('?trail=jiuxi&view=real&spot=2&province=江苏', 'jiuxi', /不在.*江苏/, 'pano'),
  bad('?trail=maclehose&collection=jzh', 'maclehose', /不在.*江浙沪/),
  bad('?trail=tongariro&collection=china', 'tongariro', /不在.*中国/),
  // 同一参数给了两个值，或两种画面互斥。
  bad('?trail=jiuxi&trail=xiongying', 'jiuxi', /两个不同的路线/),
  bad('?trail=jiuxi&view=walk&flat=1', 'jiuxi', /第一视角.*平面/),
  bad('?trail=jiuxi&flat=yes', 'jiuxi', /yes/),
]
function publicLinks() {
  const files = ['README.md', '../../README.md', 'deploy/README.md', ...'中国选线 全球选线 江浙沪 江南 浙西 五峰雄鹰 江苏补线 浙江补线 苏州补线 地形'.split(' ').map((n) => 'data/' + n + '.md')]
  const links = new Map()
  for (const file of files) {
    const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    for (const [, query] of text.matchAll(/(?:https:\/\/(?:www\.)?ihiking\.me|http:\/\/127\.0\.0\.1:5186)\/(\?[^)\s"'<>`]*)?/g))
      if (!links.has(query ?? '')) links.set(query ?? '', file)
  }
  return links
}
async function linkCheck() {
  const links = [...publicLinks()].map(([query, from]) => ({ query, from }))
  // 站内会产生、但文档没写到的组合。
  for (const id of four)
    for (const query of ['', '&at=0.5', '&view=walk&at=0.4', '&flat=1', ...(stations[id].google ? ['&view=360&spot=2'] : []), '&collection=jzh'])
      links.push({ query: `?trail=${id}${query}`, from: '站内分享格式' })
  // 主人决定后，指向 720云 画面的旧链接都要说明去处，文档里的也一样。
  for (const id of four)
    for (const { number } of stations[id].yun) links.push({ query: `?trail=${id}&view=360&spot=${number}&at=0.3`, from: '旧分享链接' })
  for (const link of links) {
    const q = new URLSearchParams(link.query)
    const old = stations[q.get('trail')]
    if (q.get('view') !== '360' || !old) continue
    if (old.yun.some((s) => String(s.number) === q.get('spot'))) Object.assign(link, bad(link.query, q.get('trail'), /这个画面改为在原网站查看/))
    else if (!old.google) Object.assign(link, bad(link.query, q.get('trail'), /没有站内实景.*原网站/))
  }
  // 第二关起地址里写稳定编号：旧序号打开后，应改写成同一站的编号。
  const registry = JSON.parse(readFileSync(new URL('../data/stations.json', import.meta.url)))
  const stable = (q) => [registry[q.get('trail')]?.[q.get('view')]?.[q.get('spot') - 1]].flat()[0]
  const queue = [...links, ...invalid.map((x) => ({ ...x, from: '无效参数' }))]
  const rows = []
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      const page = await open({ viewport: { width: 1000, height: 700 } })
      for (let link; (link = queue.shift()); ) {
        const q = new URLSearchParams(link.query)
        await visit(page, link.query)
        const wanted = link.notice || link.from === '无效参数' ? link.route : q.get('trail')
        const view = q.get('view')
        const expected = link.notice ? link.view : view === '360' ? 'pano' : view === 'real' ? 'pano' : view === 'globe' ? 'globe' : view === 'walk' ? 'walk' : /collection|city|province/.test(link.query) && !q.get('trail') ? 'list' : 'none'
        const probe = { pano: 'dialog.real[open],dialog.hosted[open]', globe: '#app.global', walk: '#atlas.walking', list: 'dialog.library[open]' }
        if (expected !== 'none') await page.locator(probe[expected]).waitFor().catch(() => {})
        else await page.waitForTimeout(250)
        const shown = []
        for (const [name, selector] of Object.entries(probe)) if (await page.locator(selector).count()) shown.push(name)
        const title = await page.locator('#route h1').textContent()
        const notice = (await page.locator('.notice:visible').count()) ? (await page.locator('.notice p').allInnerTexts()).join(' ') : ''
        const entry = await page.locator('.notice:visible button').count()
        const spot = q.get('spot')
        const landed = new URL(page.url()).searchParams.get('spot')
        const problems = []
        if (wanted && title !== trail(wanted)?.name) problems.push('路线变成 ' + title)
        if (expected === 'none' ? shown.length : !shown.includes(expected)) problems.push('画面 ' + (shown.join() || '无') + '，应为 ' + expected)
        if (link.notice ? !link.notice.test(notice) || !entry : notice) problems.push(link.notice ? '没有提示' : '误报 ' + notice)
        if (!link.notice && spot && spot !== '360' && landed !== (stable(q) ?? spot)) problems.push('站点变成 ' + landed)
        rows.push({ from: link.from, query: link.query || '/', route: title, shown: shown.join() || '路线页', notice, problems, ok: !problems.length })
      }
      await page.context().close()
    }),
  )
  rows.sort((a, b) => a.from.localeCompare(b.from) || a.query.localeCompare(b.query))
  save('R7-links', rows)
  for (const r of rows.filter((r) => !r.ok)) failures.push('R7 ' + r.query + ' ' + r.problems.join('；'))
  console.log('R7', rows.filter((r) => r.ok).length + '/' + rows.length)
}

async function sources() {
  // R2、R4、R10：四条线的候选卡、路线页、来源面板原文。
  const page = await open()
  const rows = []
  for (const id of four) {
    const t = trail(id)
    await visit(page, '?trail=' + id)
    const text = (selector) => page.locator(selector).first().innerText().then((s) => s.replace(/\s+/g, ' '), () => '')
    page.setDefaultTimeout(process.env.OLD ? 1500 : 8000)
    const row = { id, name: t.name, place: await text('.place'), range: await text('.range'), stats: await text('.stats'), footer: await text('footer') }
    await page.keyboard.press('/')
    await page.fill('#q', t.name)
    row.card = await text(`.entry[data-id=${id}]`)
    await page.click('[data-act=close]')
    const button = page.locator('[data-act=sources]').first()
    row.sources = (await button.count())
      ? (await button.click(), await page.locator('.origin').first().waitFor(), await page.locator('.origin').evaluateAll((x) => x.map((li) => ({ group: li.dataset.group, title: li.querySelector('a').textContent, link: li.querySelector('a').href, ...Object.fromEntries([...li.querySelectorAll('[data-field]')].map((s) => [s.dataset.field, s.textContent])) }))))
      : []
    page.setDefaultTimeout(15000)
    const groups = new Set(row.sources.map((s) => s.group))
    const need = ['轨迹', '高程', '影像', ...(t.photoCount ? ['照片'] : []), '全景']
    const km = (t.length / 1000).toFixed(1)
    const problems = []
    for (const g of need) if (!groups.has(g)) problems.push('来源缺 ' + g)
    if (row.sources.some((s) => !s.link || !s.author || !s.year || !s.license)) problems.push('来源有空栏')
    if (row.sources.filter((s) => s.group === '照片').length !== t.photoCount) problems.push('照片数量不符')
    if (!row.stats.includes('本段里程 ' + km)) problems.push('里程旁没有本段')
    if (!row.place.includes('选段')) problems.push('没有覆盖类型')
    if (!/返程未知|首尾相接/.test(row.range)) problems.push('没有返程状态')
    if (!row.card.includes('→') || !row.card.includes(`本段 ${km} km`) || !row.card.includes(`估算爬升 ${t.ascent} m`) || !row.card.includes('选段')) problems.push('候选卡不全')
    if (!stations[id].google && (!row.card.includes('没有站内实景') || /360°|全景/.test(row.card))) problems.push('候选卡没写明没有站内实景')
    const outside = row.sources.filter((s) => /720yun|360cities/.test(s.link))
    if (outside.length !== stations[id].yun.length + (stations[id].google ? 0 : 1) || !outside.every((s) => s.title.includes('仅外链') && s.license.startsWith('不明') && s.license.includes('本站不展示'))) problems.push('外链来源登记不符')
    if (!row.footer.includes('仅供预览，不能用于导航')) problems.push('缺导航声明')
    rows.push({ ...row, problems })
    for (const p of problems) failures.push('R2/R4/R10 ' + id + ' ' + p)
  }
  await page.context().close()
  save('R2-R4-R10', rows)
  console.log('R2/R4/R10', rows.filter((r) => !r.problems.length).length + '/' + rows.length)
}

// 720云 只给外链：不点不请求，点了只开新窗口，旧链接说明去处，编号不错位。
async function outlinks() {
  const rows = []
  const run = async (id, size, options) => {
    const page = await open(options)
    const context = page.context()
    const requests = []
    context.on('request', (r) => /(^|\.)720(yun|static)\./.test(new URL(r.url()).hostname) && requests.push(r.url()))
    page.setDefaultTimeout(8000)
    const { google, yun } = stations[id]
    const name = trail(id).name
    const check = (item, ok, detail = '') => {
      rows.push({ route: name, size, item, ok: !!ok, detail })
      if (!ok) failures.push(`外链 ${size} ${name} ${item} ${detail}`)
    }
    const closeAll = async () => {
      if (await page.locator('dialog.real[open] .leave,dialog.hosted[open] .leave').count()) await page.click('dialog[open] .leave')
      else if (await page.locator('dialog[open] [data-act=close]').count()) await page.click('dialog[open] [data-act=close]')
    }
    // 1. 打开全部入口。
    const frames = new Set()
    const entries = []
    const start = `?trail=${id}&at=0.375`
    await visit(page, start)
    for (const act of ['real', 'panoramas', 'outside', 'sources', 'info']) {
      const button = page.locator(`[data-act=${act}]:visible`).first()
      if (!(await button.count())) continue
      entries.push(act)
      await button.click()
      await page.locator('dialog[open]').waitFor()
      if (act === 'real' || act === 'panoramas') {
        const all = page.locator(act === 'real' ? '.strip button' : '[data-stop]')
        const n = await all.count()
        for (let i = 0; i < n; i++) {
          await all.nth(i).click()
          if (act === 'panoramas') frames.add(new URL(await page.locator('.host-player iframe').getAttribute('src')).hostname)
        }
      }
      await page.waitForTimeout(150)
      await closeAll()
    }
    for (const q of ['&view=walk&at=0.4', '&view=globe', '&view=360', '&view=real', ...Array.from({ length: google + yun.length }, (_, i) => '&view=360&spot=' + (i + 1))]) {
      await visit(page, `?trail=${id}${q}`)
      await page.waitForTimeout(150)
      for (const frame of await page.locator('iframe').all()) frames.add(new URL(await frame.getAttribute('src')).hostname)
    }
    check('打开全部入口，发往 720云 的请求为 0', !requests.length, `入口 ${entries.join('、')}；请求 ${requests.length}`)
    check('站内播放器只有 Google', [...frames].every((h) => h === 'www.google.com'), [...frames].join())
    // 2. 其他站点仍是原来那一站。
    for (let n = 1; n <= google; n++) {
      await visit(page, `?trail=${id}&view=360&spot=${n}`)
      const src = await page.locator('.host-player iframe').getAttribute('src').catch(() => '')
      const at = await page.locator('[data-stop][aria-current=true]').getAttribute('data-stop').catch(() => '')
      check(`旧链接第 ${n} 站仍是原画面`, src === ground[id][n - 1].embed && at === String(n), 'data-stop ' + at)
    }
    // 3. 站内入口处的外链。
    await visit(page, start)
    const entry = google ? 'panoramas' : 'outside'
    const box = google ? '.host-valley' : '.outlinks'
    if (!google) {
      check('路线页写明没有站内实景', (await page.locator('.lens').innerText()).includes('没有站内实景'))
      check('没有打不开的实景按钮', !(await page.locator('[data-act=real],[data-act=panoramas]').count()))
    }
    const before = await state(page)
    const url = page.url()
    if (await page.locator(`[data-act=${entry}]`).count()) await page.click(`[data-act=${entry}]`)
    const links = page.locator(box + ' a')
    await links.first().waitFor().catch(() => {})
    const found = await links.evaluateAll((a) => a.map((x) => ({ href: x.href, target: x.target, rel: x.rel })))
    check('外链齐全，都在新窗口打开', yun.every((s) => found.some((a) => a.href === s.url && a.target === '_blank' && a.rel.includes('noopener'))), found.length + ' 个')
    const words = (await page.locator('dialog[open]').innerText().catch(() => '')).replace(/\s+/g, ' ')
    check('标明离开本站、许可不明' + (google ? '' : '、可能有广告'), /离开本站/.test(words) && /许可不明/.test(words) && (google || /可能有广告/.test(words)))
    for (const s of yun) {
      const link = page.locator(`${box} a[href="${s.url}"]`)
      if (!(await link.count())) continue
      const [tab] = await Promise.all([context.waitForEvent('page'), link.click()])
      check(`第 ${s.number} 个画面打开原作品页`, tab.url() === s.url || (await tab.waitForURL(s.url).then(() => true, () => false)), tab.url())
      await tab.close()
    }
    await closeAll()
    await settle(page)
    const after = await state(page)
    const moved = Object.keys(before).filter((k) => before[k] !== after[k])
    check('打开外链后，路线、里程、镜头和视角不变', !moved.length && new URL(page.url()).searchParams.get('trail') === id, moved.join())
    // 4. 旧分享链接。
    for (const s of yun) {
      await visit(page, `?trail=${id}&view=360&spot=${s.number}&at=0.375`)
      const notice = page.locator('.notice:visible')
      const text = (await notice.count()) ? await notice.innerText() : ''
      const link = notice.locator('a')
      const href = (await link.count()) ? await link.getAttribute('href') : ''
      const back = await notice.locator('button').count()
      const title = await page.locator('#route h1').textContent()
      const ok = text.includes('这个画面改为在原网站查看') && href === s.url && back && title === name && !(await page.locator('dialog[open]').count()) && (await page.inputValue('#seek')) === '375'
      check(`旧链接第 ${s.number} 站说明去处`, ok, text.replace(/\s+/g, ' ') || '没有提示')
      if (!ok) continue
      if (s === yun[0]) await page.screenshot({ path: join(out, `${size}-old-link-${id}.jpg`), type: 'jpeg', quality: 86 })
      const was = await state(page)
      const [tab] = await Promise.all([context.waitForEvent('page'), link.click()])
      await tab.waitForURL(s.url)
      await tab.close()
      await settle(page)
      const now = await state(page)
      const drift = Object.keys(was).filter((k) => was[k] !== now[k])
      check(`旧链接第 ${s.number} 站点开后原页不变`, !drift.length && page.url().includes('trail=' + id), drift.join())
      await notice.locator('button').click()
      check(`旧链接第 ${s.number} 站可回到原路线`, await page.locator('.notice').isHidden())
    }
    await context.close()
  }
  const phone = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
  await Promise.all(['desktop', 'mobile360'].flatMap((size) => four.map((id) =>
    run(id, size, size === 'desktop' ? {} : phone).catch((e) => failures.push(`外链 ${size} ${id} 中断 ` + e.message.split('\n')[0])),
  )))
  save('D720-outlinks', rows)
  console.log('外链', rows.filter((r) => r.ok).length + '/' + rows.length)
}

async function shots() {
  const overflow = []
  await Promise.all(
    [
      ['desktop', { viewport: { width: 1440, height: 900 } }],
      ['mobile360', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }],
    ].map(async ([name, options]) => {
      const page = await open(options)
      const shot = (label) => page.screenshot({ path: join(out, name + '-' + label + '.jpg'), type: 'jpeg', quality: 86 })
      const fits = async (label) => {
        const wide = await page.evaluate(() => {
          const root = document.querySelector('dialog[open]') ?? document.querySelector('#atlas')
          return [...root.querySelectorAll('button,p,h1,small,strong,a')].filter((e) => {
            const b = e.getBoundingClientRect()
            if (!b.width || !e.checkVisibility() || e.closest('.strip,.host-stops,.areas,.results img')) return false
            return b.left < -1 || b.right > innerWidth + 1
          }).map((e) => e.className || e.textContent.slice(0, 20))
        })
        if (wide.length) overflow.push(name + ' ' + label + ' ' + wide.join())
      }
      for (const id of four) {
        await visit(page, '?trail=' + id)
        await page.waitForTimeout(500)
        const clash = await page.evaluate(() => {
          const boxes = ['.switch', '.lens', '.place', 'h1', '.range', '.stats', '.actions', '#controls', '#profile'].map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]).filter(([, r]) => r?.width)
          return boxes.flatMap(([s, a], i) => boxes.slice(i + 1).filter(([, b]) => a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 1 > b.top).map(([o]) => s + '×' + o))
        })
        if (clash.length) overflow.push(name + ' ' + id + ' 重叠 ' + clash)
        await fits(id)
        await shot('route-' + id)
        if (await page.locator('[data-act=outside]').count()) {
          await page.click('[data-act=outside]')
          await fits('outside ' + id)
          await shot('outside-' + id)
          await page.click('dialog[open] [data-act=close]')
        }
        await page.click('[data-act=sources]')
        await page.locator('.origin').first().waitFor()
        await fits('sources ' + id)
        await shot('sources-' + id)
      }
      await visit(page, '?trail=yubeng')
      await page.click('.search')
      await page.fill('#q', '银杏')
      await page.press('#q', 'Enter')
      await page.waitForTimeout(400)
      await fits('search')
      await shot('search-银杏')
      await visit(page, '?trail=jiuxi&view=real&spot=4')
      await page.locator('.vista img:visible').waitFor()
      await fits('real')
      await shot('photo')
      await visit(page, '?trail=xiongying&view=360&spot=4')
      await fits('hosted')
      await shot('panorama-stub')
      await page.click('.locate')
      await page.waitForTimeout(400)
      await shot('located')
      await visit(page, '?trail=jiuxi&view=real&spot=99')
      await page.waitForTimeout(400)
      await fits('notice')
      await shot('bad-spot')
      await visit(page, '?trail=not-a-route')
      await page.waitForTimeout(400)
      await shot('bad-route')
      await page.context().close()
    }),
  )
  failures.push(...overflow.map((x) => '布局 ' + x))
  console.log('截图', out, overflow.length ? '布局问题 ' + overflow.length : '布局无溢出、无重叠')
}

const jobs = { search, within: searchWithin, return: returning, locate: locating, links: linkCheck, sources, outlinks, shots }
const chosen = process.argv.slice(2)
try {
  await Promise.all((chosen.length ? chosen : Object.keys(jobs)).map((name) => jobs[name]().catch((e) => failures.push(name + ' 中断 ' + e.stack.split('\n').filter((l) => /Error|Timeout|waiting for|trust\.mjs/.test(l)).slice(0, 4).join(' ')))))
} finally {
  await browser.close()
}
if (failures.length) console.log(failures.length + ' 项不符\n' + failures.slice(0, 60).join('\n'))
assert.equal(failures.length, 0)

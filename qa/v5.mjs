// V5 浏览器验收：25 条 129 站逐站往返、缺站提示、实景回原处、搜索、来源体检、矮屏和无脚本。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/v5.mjs [stations missing offline return search sources layout bare absence returns doubts tight tablet foot]
// 不给 SITE 时脚本自己临时读取 dist，跑完即关。不给 OUT 时写到 OSSTACK_SCRATCH_ROOT。
// 外部请求一律用替身并记为失败，不联网。同时最多开两个页面。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { register } from 'tsx/esm/api'
import { ends, expected, oneway, trails } from './expected.mjs'

const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-v5')
mkdirSync(out, { recursive: true })
// 别名表直接读源码，普通 node 也能运行本脚本。
register()
const { aliases } = await import('../src/directory.ts')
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
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'] })
const failures = []
const report = (name, rows) => {
  writeFileSync(join(out, name + '.json'), JSON.stringify(rows, null, 1))
  for (const r of rows.filter((r) => !r.ok)) failures.push(`${name} ${r.name} ${r.detail}`)
  console.log(name, rows.filter((r) => r.ok).length + '/' + rows.length)
}
const job = (rows, prefix) => (name, ok, detail = '') => rows.push({ name: prefix + ' ' + name, ok: !!ok, detail: String(detail) })
// 中断时写明停在哪一步，并返回 false，让 share 换一个新页面。
const guard = (check, run, step = () => '') => run().then(() => true, (e) => {
  check('中断' + (step() && '在「' + step() + '」'), false, e.message.split('\n').slice(0, 3).join(' '))
  return false
})
const phone = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
async function open(options = { viewport: { width: 1000, height: 700 } }) {
  const context = await browser.newContext(options)
  await context.route((url) => !url.href.startsWith(site), (route) => {
    failures.push('外部请求 ' + route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' })
  })
  // 复制的内容留在页面里，不碰系统剪贴板。
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => void (window.copied = text) } })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => failures.push('页面错误 ' + e.message))
  return page
}
// 两个页面分头做完同一张清单。中断过的页面不再用，免得残留内容影响下一项。
async function share(list, run, options) {
  const queue = [...list]
  await Promise.all(Array.from({ length: 2 }, async () => {
    let page = await open(options)
    for (let item; (item = queue.shift()) !== undefined; ) {
      if ((await run(page, item)) !== false) continue
      await page.context().close()
      page = await open(options)
    }
    await page.context().close()
  }))
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
async function visit(page, path) {
  await page.goto('about:blank')
  await page.goto(site + path, { waitUntil: 'domcontentloaded' })
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
  await settle(page)
}
const pictured = trails.filter((t) => t.photoCount)
const views = (id) => read(`public/views/${id}.json`)
// 以图片文件的原始顺序为准，不读登记表。
const idOf = (shot) => 'p' + shot.src.slice('/views/'.length, -'.webp'.length)
// 窗口还没出现时「提示已隐藏」也算成立，所以先等窗口，再等当前站的图真正载入。
async function shown(page) {
  await page.locator('dialog.real[open]').waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const root = document.querySelector('dialog.real[open]')
    const image = root?.querySelector('.vista img')
    // 载入完成时，原图或全景画布二者露出一个，「全图／回正」按钮同时出现。
    return !!image?.getAttribute('src') && image.complete && image.naturalWidth > 0
      && (!image.hidden || !root.querySelector('.vista canvas').hidden)
      && !root.querySelector('.fit').hidden
      && !!root.querySelector('.strip button[aria-current=true]')
  })
  await page.locator('dialog.real[open] .load-state').waitFor({ state: 'hidden' })
  return page.evaluate(() => {
    const q = new URLSearchParams(location.search)
    const root = document.querySelector('dialog.real[open]')
    return {
      src: new URL(root.querySelector('.vista img').src).pathname,
      nth: [...root.querySelectorAll('.strip button')].findIndex((b) => b.getAttribute('aria-current') === 'true'),
      spot: q.get('spot'),
      credit: root.querySelector('.credit').innerText,
      words: root.innerText,
    }
  })
}

// 窗口关掉后地图才开始载入。等地形载完、分享卡片消失，再读地址和滑杆，并确认之后不再变。
async function landed(page) {
  await page.locator('dialog.real').waitFor({ state: 'detached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
  const read = () => page.evaluate(() => ({ url: location.href, seek: Number(document.querySelector('#seek').value) / 1000, title: document.title }))
  await settle(page)
  const place = await read()
  await settle(page)
  return { ...place, still: JSON.stringify(await read()) === JSON.stringify(place) }
}

// 每站：旧数字链接 → 分享 → 新链接 → 退出。四步都要是同一张原图、同一里程。
async function stations() {
  const rows = []
  const list = pictured.flatMap((t) => views(t.id).map((shot, i) => ({ t, shot, i })))
  await share(list, (page, { t, shot, i }) => {
    const check = job(rows, `${t.name} 第 ${i + 1} 站`)
    let step = '打开旧数字链接'
    return guard(check, async () => {
      const go = async (path) => {
        await page.goto('about:blank')
        await page.goto(new URL(path, site).href, { waitUntil: 'domcontentloaded' })
        return shown(page)
      }
      // 旧地址有两种写法，轮流用。
      const old = await go(i % 2 ? `/?trail=${t.id}&view=real&spot=${i + 1}` : `/r/${t.id}/?view=real&spot=${i + 1}`)
      check('旧数字打开原图', old.src === shot.src && old.nth === i, `${old.src} ${old.nth}`)
      check('地址改写成稳定编号', old.spot === idOf(shot), old.spot)
      check('署名和声明都在', old.credit.includes(shot.author) && old.credit.includes(shot.license) && old.words.includes('仅供预览，不能用于导航'), old.credit)
      check('里程写明本段', old.words.includes(`本段约 ${(shot.metres / 1000).toFixed(2)} km`))
      step = '分享这一站'
      await page.click('.share-spot')
      await page.waitForFunction(() => window.copied)
      const text = await page.evaluate(() => window.copied)
      const link = new URL(text.split('\n').at(-1))
      check('分享文案是这条路线', text.startsWith(`${expected(t).title}。${expected(t).gap}。\n`), text)
      check('分享链接只用稳定编号', link.pathname === `/r/${t.id}/` && link.searchParams.get('spot') === idOf(shot), link.href)
      check('分享里程误差不超过 10 米', Math.abs(link.searchParams.get('at') * t.length - shot.metres) <= 10, link.href)
      step = '打开新链接'
      const fresh = await go(link.pathname + link.search)
      check('新链接打开同一张图', fresh.src === shot.src && fresh.nth === i && fresh.spot === idOf(shot), JSON.stringify(fresh.src))
      step = '退出并等地图载完'
      await page.click('dialog.real .leave')
      const place = await landed(page)
      const left = new URL(place.url).searchParams
      check('退出后停在这一站', !left.has('spot') && !left.has('view') && Math.abs((Number(left.get('at')) || 0) * t.length - shot.metres) <= 10, place.url)
      check('地图载完后滑杆在这一站', Math.abs(place.seek * t.length - shot.metres) <= 10, `${place.seek * t.length} ${shot.metres}`)
      check('之后地址和滑杆不再变', place.still)
    }, () => step)
  })
  check129(rows, list.length)
  report('逐站', rows)
}
const check129 = (rows, n) => job(rows, '总数')('25 条 129 站', pictured.length === 25 && n === 129, n)

// 新旧版本的清单对不上：只从照片清单里去掉目标图。不能打开旁边一站，要说明并留在原路线。
async function missing() {
  const rows = []
  const [fuji, blanc] = ['fuji', 'mont-blanc'].map((id) => trails.find((t) => t.id === id))
  const third = views('fuji')[2]
  const at = (third.metres / fuji.length).toFixed(6)
  const lost = (s) => s !== third.src
  const cases = [
    ['旧数字', fuji, '/?trail=fuji&view=real&spot=3', lost, /第 3 站现在不可用/],
    ['分享页旧数字', fuji, `/r/fuji/?view=real&spot=3&at=${at}`, lost, /第 3 站现在不可用/],
    ['稳定编号', fuji, `/r/fuji/?view=real&spot=${idOf(third)}&at=${at}`, lost, /这一站现在不可用/],
    ['点名 360', blanc, '/r/mont-blanc/?view=real&spot=360', (src) => !views('mont-blanc').some((s) => s.kind === 'sphere' && s.src === src), /360° 全景现在不可用/],
  ].map(([name, t, path, keep, words]) => ({ name, t, path, keep, words }))
  await share(cases, (page, { name, t, path, keep, words }) => {
    const check = job(rows, name)
    let step = '打开链接'
    return guard(check, async () => {
      const left = views(t.id).filter((s) => keep(s.src))
      check('确实少了目标图', left.length === views(t.id).length - 1, left.length)
      await page.route(`**/views/${t.id}.json`, (route) => route.fulfill({ json: left }))
      // 记下是否出现过窗口，哪怕一闪而过。
      await page.addInitScript(() => {
        window.entries = history.length
        new MutationObserver(() => { if (document.querySelector('dialog.real,dialog.hosted')) window.flashed = true }).observe(document, { childList: true, subtree: true })
      })
      await page.goto('about:blank')
      // 离开上一项之后才开始记请求。
      const asked = []
      page.on('request', (r) => asked.push(new URL(r.url()).pathname))
      await page.goto(new URL(path, site).href, { waitUntil: 'domcontentloaded' })
      await page.locator('.notice p').waitFor({ state: 'visible' })
      step = '等地图载完'
      const place = await landed(page)
      const now = await page.evaluate(() => ({ flashed: !!window.flashed, added: history.length - window.entries, name: document.querySelector('#route h1').innerText, notice: document.querySelector('.notice').innerText }))
      check('没有出现过实景窗口', !now.flashed)
      check('没有请求任何实景图', !asked.some((p) => /^\/views\/.*\.webp$/.test(p)), asked.filter((p) => p.startsWith('/views/')).join())
      check('写明该站不可用、没有替换', words.test(now.notice) && now.notice.includes('没有替你换成别的站'), now.notice)
      check('仍是原路线，标题不带站点', now.name === t.name && place.title === expected(t).title, place.title)
      check('地址和历史没有动', place.url === new URL(path, site).href && now.added === 0 && place.still, `${place.url} ${now.added}`)
      const wanted = Number(new URL(place.url).searchParams.get('at')) || 0
      check('停在链接写的里程', Math.abs(place.seek - wanted) * t.length <= 10, place.seek)
      await page.screenshot({ path: join(out, `缺站-${name}.jpg`), type: 'jpeg', quality: 80 })
      step = '分享路线'
      await page.click('#route [data-act=share]')
      await page.waitForFunction(() => window.copied)
      const link = new URL((await page.evaluate(() => window.copied)).split('\n').at(-1))
      check('分享的是路线，不是旁边一站', link.pathname === `/r/${t.id}/` && !link.searchParams.has('spot') && link.searchParams.get('view') !== 'real', link.href)
      step = '自己点开照片'
      await page.click('.notice [data-act=real]')
      const picked = await shown(page)
      check('自己点了才打开现有的照片', left.some((s) => s.src === picked.src), picked.src)
    }, () => step)
  })
  // 图片本身读取失败与缺站是两回事：仍停在这一站，可以重试。
  await share([third], (page, shot) => {
    const check = job(rows, '图片失败')
    return guard(check, async () => {
      let broken = true
      await page.route(`**${shot.src}*`, (route) => (broken ? route.abort() : route.continue()))
      await page.goto(new URL('/r/fuji/?view=real&spot=3', site).href, { waitUntil: 'domcontentloaded' })
      const retry = page.locator('dialog.real .load-state.again')
      await retry.waitFor({ state: 'visible' })
      check('提示读取失败', (await retry.innerText()).includes('点此重试'))
      broken = false
      await retry.click()
      const seen = await shown(page)
      check('重试后仍是这一站', seen.src === shot.src && seen.spot === idOf(shot), seen.src)
    })
  })
  report('缺站', rows)
}

// 整份照片清单读不到：地址保留点名的站，只在用户点「重试」后再读，读到就打开原来那张。
async function offline() {
  const rows = []
  const [fuji, jiuxi] = ['fuji', 'jiuxi'].map((id) => trails.find((t) => t.id === id))
  const third = views('fuji')[2], second = views('jiuxi')[1]
  const list = '**/views/*.json'
  const nearest = (t, metres) => views(t.id).reduce((a, b) => (Math.abs(b.metres - metres) < Math.abs(a.metres - metres) ? b : a))
  const again = (page) => page.locator('.notice button', { hasText: '重试' })
  // 读到失败提示为止。返回清单请求的记录。
  async function broken(page, path) {
    await page.unroute(list)
    await page.route(list, (route) => route.abort('internetdisconnected'))
    await page.addInitScript(() => { window.entries ??= history.length })
    await page.goto('about:blank')
    const asked = []
    page.removeAllListeners('request')
    page.on('request', (r) => { if (/^\/views\/[a-z0-9-]+\.json$/.test(new URL(r.url()).pathname)) asked.push(r.url()) })
    await page.goto(new URL(path, site).href, { waitUntil: 'domcontentloaded' })
    return asked
  }
  const added = (page) => page.evaluate(() => history.length - window.entries)
  const at = (url) => Number(new URL(url).searchParams.get('at')) || 0

  const cases = [
    ['分享页旧数字', fuji, '/r/fuji/?view=real&spot=3', third, third.metres],
    ['稳定编号', fuji, `/?trail=fuji&view=real&spot=${idOf(third)}`, third, third.metres],
    ['九溪旧数字', jiuxi, '/r/jiuxi/?view=real&spot=2', second, second.metres],
    ['带里程的稳定编号', fuji, `/r/fuji/?view=real&spot=${idOf(third)}&at=0.250000`, third, 0.25 * fuji.length],
  ].map(([name, t, path, shot, metres]) => ({ name, t, path, shot, metres }))
  await share(cases, (page, { name, t, path, shot, metres }) => {
    const check = job(rows, name)
    let step = '断网打开链接'
    return guard(check, async () => {
      const link = new URL(path, site).href
      const asked = await broken(page, path)
      await again(page).waitFor()
      const place = await landed(page)
      check('失败后地址和历史没有动', place.url === link && place.still && (await added(page)) === 0, place.url)
      check('没有自动重试', asked.length === 1, asked.length)
      check('地图和文字仍能看', (await page.locator('#route h1').innerText()) === t.name && (await page.locator('.notice').innerText()).includes('文字说明仍完整') && place.title === expected(t).title, place.title)
      const box = await again(page).boundingBox()
      check('重试够大', box.width >= 44 && box.height >= 44, JSON.stringify(box))
      await page.screenshot({ path: join(out, `断网-${name}.jpg`), type: 'jpeg', quality: 80 })
      step = '断网时刷新'
      await page.reload({ waitUntil: 'domcontentloaded' })
      await again(page).waitFor()
      check('刷新后仍是原链接', (await landed(page)).url === link, page.url())
      step = '断网时重试'
      const before = asked.length
      await Promise.all([page.waitForEvent('requestfailed', (r) => r.url().endsWith(`/views/${t.id}.json`)), again(page).click()])
      await again(page).waitFor()
      check('再次失败仍可重试，地址不变', page.url() === link && asked.length === before + 1, `${page.url()} ${asked.length - before}`)
      step = '联网后重试'
      await page.unroute(list)
      await again(page).click()
      const seen = await shown(page)
      check('打开原来的画面', seen.src === shot.src && seen.spot === idOf(shot), `${seen.src} ${seen.spot}`)
      check('仍有本段事实', (await page.locator('dialog.real .facts').innerText()).includes(`本段 ${(t.length / 1000).toFixed(1)} km`))
      const title = await page.title()
      check('标题是这一站', title.startsWith(t.name) && title.includes(`本段约 ${(shot.metres / 1000).toFixed(2)} km`), title)
      check('提示已收起', await page.locator('.notice').isHidden())
      step = '分享这一站'
      await page.click('.share-spot')
      await page.waitForFunction(() => window.copied)
      const sent = new URL((await page.evaluate(() => window.copied)).split('\n').at(-1))
      check('分享的是这一站', sent.pathname === `/r/${t.id}/` && sent.searchParams.get('spot') === idOf(shot) && Math.abs(at(sent.href) * t.length - shot.metres) <= 10, sent.href)
      step = '关闭'
      await page.click('dialog.real .leave')
      const left = await landed(page)
      check('关闭后回到应在的里程', !new URL(left.url).searchParams.has('spot') && Math.abs(at(left.url) * t.length - metres) <= 10 && Math.abs(left.seek * t.length - metres) <= 10, `${left.url} ${left.seek}`)
      check('没有多出历史', (await added(page)) === 0, await added(page))
    }, () => step)
  })

  const others = {
    '重试读到清单但缺站': async (page, check) => {
      await broken(page, '/r/fuji/?view=real&spot=3')
      await again(page).waitFor()
      await landed(page)
      await page.unroute(list)
      await page.route(list, (route) => route.fulfill({ json: views('fuji').filter((s) => s.src !== third.src) }))
      await again(page).click()
      await page.locator('.notice', { hasText: '第 3 站现在不可用' }).waitFor()
      check('没有换站', !(await page.locator('dialog.real').count()) && new URL(page.url()).searchParams.get('spot') === '3', page.url())
      check('不再写重试', !(await again(page).count()))
    },
    '失败后换路线': async (page, check) => {
      await broken(page, '/r/fuji/?view=real&spot=3')
      await again(page).waitFor()
      await landed(page)
      await page.click('#route [data-act=next]')
      await page.waitForFunction(() => ![null, 'fuji'].includes(new URLSearchParams(location.search).get('trail')))
      const next = await landed(page)
      check('新路线不带旧站', !new URL(next.url).searchParams.has('spot') && (await page.locator('.notice').isHidden()) && !(await page.locator('dialog.real').count()), next.url)
      const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))
      check('没有存到浏览器里', !kept.includes('spot') && !kept.includes(idOf(third)), kept)
      await page.unroute(list)
      await page.goBack()
      const seen = await shown(page)
      check('退回原链接仍是点名的站', seen.src === third.src, seen.src)
    },
    '失败后自己点实景': async (page, check) => {
      await broken(page, '/r/fuji/?view=real&spot=3')
      await again(page).waitFor()
      await landed(page)
      await page.unroute(list)
      await page.click('#route [data-act=real]')
      const seen = await shown(page)
      check('按当前里程就近打开，不是旧站', seen.src === nearest(fuji, 0).src && seen.spot !== idOf(third), seen.src)
    },
    '从地图点开时断网': async (page, check) => {
      await broken(page, '/?trail=fuji&at=0.600000')
      await landed(page)
      await page.click('#route [data-act=real]')
      await again(page).waitFor()
      const place = await landed(page)
      check('地址仍是地图', !new URL(place.url).searchParams.has('view') && Math.abs(at(place.url) - 0.6) * fuji.length <= 10, place.url)
      await page.unroute(list)
      await again(page).click()
      const seen = await shown(page)
      check('就近打开', seen.src === nearest(fuji, 0.6 * fuji.length).src, seen.src)
      await page.click('dialog.real .leave')
      const left = await landed(page)
      check('回到原处，只多一层历史', Math.abs(at(left.url) - 0.6) * fuji.length <= 10 && (await added(page)) === 1, `${left.url} ${await added(page)}`)
    },
  }
  await share(Object.keys(others), (page, name) => {
    const check = job(rows, name)
    return guard(check, () => others[name](page, check))
  })

  // 提示不挡任何入口：各尺寸逐个量，再真的点「下一条」「实景」「关闭」。
  const quit = (page) => page.locator('.notice button', { hasText: '关闭' })
  const link = '/r/fuji/?view=real&spot=3&at=0.250000'
  // 中心点被别的东西盖住的按钮。
  const covered = (page) => page.evaluate(() => [...document.querySelectorAll('#app button')]
    .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.disabled && !e.closest('footer'))
    .filter((e) => { const b = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) })
    .map((e) => e.ariaLabel || e.innerText.trim()))
  const small = (page) => page.evaluate(() => [...document.querySelectorAll('.notice button')]
    .map((e) => [e.innerText, e.getBoundingClientRect()]).filter(([, b]) => b.width < 44 || b.height < 44).map(([s, b]) => `${s} ${b.width}×${b.height}`))
  const parts = ['.notice', 'header', '.switch', '.lens button', '.place', '#route h1', '.actions button', '#controls', '#profile']
  const onlyMap = (url) => { const q = new URL(url).searchParams; return !q.has('spot') && !q.has('view') && q.get('trail') === 'fuji' && Math.abs(at(url) - 0.25) * fuji.length <= 10 }
  const press = (page, target) => (page.viewportSize().width === 1000 ? target.click() : target.tap())
  const sizes = [[390, 844], [360, 640], [320, 568], [844, 390], [667, 375], [568, 320], [1000, 700]]
  await share(sizes, async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    const check = job(rows, `${w}×${h} 提示`)
    let step = '量提示的位置'
    return guard(check, async () => {
      await broken(page, link)
      await again(page).waitFor()
      await landed(page)
      const hidden = await covered(page)
      check('没有按钮被挡住', !hidden.length, hidden.join('、'))
      const tiny = await small(page)
      check('重试和关闭都够大', !tiny.length && (await quit(page).count()) === 1, tiny.join('、'))
      const hit = await clashes(page, parts)
      check('不重叠、不出屏', !hit.length, hit.join('、'))
      await page.screenshot({ path: join(out, `断网提示-${w}×${h}.jpg`), type: 'jpeg', quality: 80 })
      step = '换路线再退回'
      await press(page, page.locator('#route [data-act=next]'))
      await page.waitForFunction(() => ![null, 'fuji'].includes(new URLSearchParams(location.search).get('trail')))
      const next = await landed(page)
      check('换到的路线没有旧站和旧提示', !new URL(next.url).searchParams.has('spot') && (await page.locator('.notice').isHidden()), next.url)
      await page.goBack()
      await again(page).waitFor()
      check('仍断网时退回，还是原链接', page.url() === new URL(link, site).href, page.url())
      await landed(page)
      step = '关闭提示'
      await press(page, quit(page))
      await page.locator('.notice').waitFor({ state: 'hidden' })
      const left = await landed(page)
      check('关闭后是普通地图，里程不变', onlyMap(left.url) && left.still && Math.abs(left.seek - 0.25) * fuji.length <= 10, `${left.url} ${left.seek}`)
      step = '联网后刷新'
      await page.unroute(list)
      await page.reload({ waitUntil: 'domcontentloaded' })
      const fresh = await landed(page)
      check('联网刷新后也不再打开旧站', onlyMap(fresh.url) && !(await page.locator('dialog.real').count()) && (await page.locator('.notice').isHidden()), fresh.url)
      step = '自己点实景'
      await press(page, page.locator('#route [data-act=real]'))
      const seen = await shown(page)
      check('就近打开', seen.src === nearest(fuji, 0.25 * fuji.length).src, seen.src)
    }, () => step)
  }, phone(360, 640))

  // 地形也读不到：两条提示同时在，都看得见，不联网也能关闭。
  await share([...sizes, [740, 360]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    const check = job(rows, `${w}×${h} 地形也断网`)
    return guard(check, async () => {
      const tracks = '**/tracks/*.json'
      await page.unroute(tracks)
      await page.route(tracks, (route) => route.abort('internetdisconnected'))
      await broken(page, link)
      await again(page).waitFor()
      await page.locator('#status [data-act=retry]').waitFor()
      await page.locator('#card').waitFor({ state: 'detached' })
      await settle(page)
      const hit = await clashes(page, ['.notice', '#status', '.switch', '.lens button', '#controls'])
      check('两条提示和入口不重叠', !hit.length, hit.join('、'))
      const over = await page.evaluate(() => {
        // 文字按实际笔画所在的范围量，不算右边的空白。
        const box = (e) => {
          if (e.matches('button,#controls,#profile,#status,.notice')) return e.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(e)
          return range.getBoundingClientRect()
        }
        const others = ['.brand', 'nav button', '.right button', '.place', '.place button', '#route h1', '.range', '.gap', '.stats', '.actions button', '#controls', '#profile']
        return ['.notice', '#status'].flatMap((s) => {
          const a = box(document.querySelector(s))
          return others.filter((o) => [...document.querySelectorAll(o)].map(box).some((b) => b.width && b.height && a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 1 && a.bottom - 1 > b.top)).map((o) => s + '×' + o)
        })
      })
      check('两条提示不挡顶栏、地名、标题和说明', !over.length, over.join('、'))
      const hidden = await covered(page)
      check('没有按钮被挡住', !hidden.length, hidden.join('、'))
      const bad = w >= 360 ? await reach(page) : []
      check('按钮够大', !bad.length, bad.join('、'))
      const words = await page.locator('.notice').innerText()
      check('不说地图完整', words.includes('实景读取失败') && !words.includes('仍完整'), words)
      await page.screenshot({ path: join(out, `地形也断网-${w}×${h}.jpg`), type: 'jpeg', quality: 80 })
      await press(page, quit(page))
      await page.locator('.notice').waitFor({ state: 'hidden' })
      check('不联网也能关闭，地址是普通地图', onlyMap(page.url()), page.url())
      check('地形仍可重试', await page.locator('#status [data-act=retry]').isVisible())
    })
  }, phone(360, 640))
  report('断网', rows)
}

// 从路线页打开实景再关掉，回到原来的里程、方向和镜头。
async function back() {
  const rows = []
  const state = (page) => page.evaluate(() => [
    document.querySelector('#route h1').textContent,
    document.querySelector('#seek').value,
    document.querySelector('#needle').style.transform,
    document.querySelector('#mapScale').textContent + document.querySelector('#mapScale').style.width,
  ].join(' | '))
  await share(pictured, async (page, t) => {
    const check = job(rows, t.name)
    return guard(check, async () => {
      await visit(page, `r/${t.id}/?at=0.37`)
      const before = await state(page)
      await page.click('[data-act=real]')
      await shown(page)
      const next = page.locator('.following:enabled')
      if (await next.count()) await next.click()
      await page.click('dialog.real .leave')
      await page.locator('dialog.real').waitFor({ state: 'detached' })
      await settle(page)
      const after = await state(page)
      const now = Number(new URL(page.url()).searchParams.get('at'))
      check('原处原镜头', after === before && Math.abs(now - 0.37) * t.length <= 10, `${before} → ${after} ${now}`)
    })
  })
  report('回原处', rows)
}

// 真实搜索框：输入全名或别名按回车，记下会打开哪条，不真的离开。
async function search() {
  const rows = []
  const names = [
    ...trails.map((t) => [t.name, t.id]),
    ...Object.entries(aliases).flatMap(([id, list]) => list.map((name) => [name, id])),
    ...read('data/classics.json').map((c) => [c.name, c.track]),
  ]
  const inside = {
    全部: () => true,
    中国: (t) => t.country === '中国',
    江浙沪: (t) => t.country === '中国' && ['浙江', '江苏', '上海'].includes(t.region),
  }
  await share(Object.keys(inside), async (page, scope) => {
    const check = job(rows, scope)
    await guard(check, async () => {
      await visit(page, 'r/jiuxi/')
      await page.click('[data-act=search]')
      await page.click(`[data-scope="${scope}"]`)
      const opened = await page.evaluate((words) => {
        let picked
        window.addEventListener('click', (e) => {
          const entry = e.target.closest?.('.entry')
          if (!entry) return
          e.stopImmediatePropagation()
          picked = entry.dataset.id
        }, true)
        const q = document.querySelector('#q')
        return words.map((word) => {
          picked = undefined
          q.value = word
          q.dispatchEvent(new Event('input', { bubbles: true }))
          q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
          return { picked, outside: document.querySelector('.outside')?.innerText ?? '' }
        })
      }, [...names.map((n) => n[0]), '银杏', '古道', '天目', '惠山'])
      names.forEach(([name, id], i) => {
        const t = trails.find((t) => t.id === id)
        const want = inside[scope](t) ? id : undefined
        check(name, opened[i].picked === want && (want || opened[i].outside.includes('当前清单外')), JSON.stringify(opened[i]))
      })
      for (const [i, word] of ['银杏', '古道', '天目', '惠山'].entries())
        check('含糊的「' + word + '」不替人选', !opened[names.length + i].picked, opened[names.length + i].picked)
    })
  })
  report('搜索', rows)
}

// 来源窗口：体检结果、待核原因、外链，与构建时的报告一致。
async function sources() {
  const rows = []
  await share(['jiuxi', 'badu-ginkgo', 'wutai', 'songshan', 'li-river', 'putuo', 'preikestolen', 'tongariro', 'dingshan'], async (page, id) => {
    const t = trails.find((t) => t.id === id)
    const check = job(rows, t.name)
    await guard(check, async () => {
      const asked = []
      page.removeAllListeners('request')
      page.on('request', (r) => asked.push(new URL(r.url()).pathname))
      await visit(page, `r/${id}/`)
      check('首屏不取体检报告', !asked.some((p) => p.startsWith('/audit/')))
      await page.click('[data-act=sources]')
      await page.locator('.health li').first().waitFor()
      await page.locator('.origin').first().waitFor()
      check('只取这一条的体检', asked.filter((p) => p.startsWith('/audit/')).join() === `/audit/${id}.json`, asked.filter((p) => p.startsWith('/audit/')).join())
      const row = await page.evaluate((id) => fetch('/audit/index.json').then((r) => r.json()).then((x) => x.rows.find((r) => r.id === id)), id)
      const words = await page.locator('dialog .reading').innerText()
      const [from, to] = ends[id] ?? ['未知', '未知']
      for (const text of [`起点 ${from}`, `终点 ${to}`, `本段里程 ${(t.length / 1000).toFixed(1)} km`, '返程', '仅供预览，不能用于导航', ...row.doubts, ...row.checks.map((c) => c[1])]) check('写明 ' + text, words.includes(text))
      check('待核与报告一致', words.includes('待核 · ') === row.doubts.length > 0)
      for (const l of row.links) check('只留外链 ' + l.title, (await page.locator(`.origin a[href="${l.link}"]`).count()) === 1)
      await page.screenshot({ path: join(out, `来源-${id}.jpg`), type: 'jpeg', quality: 80 })
    })
  }, phone(360, 740))
  report('来源', rows)
}

// 从中心向四边逐像素量真正归按钮自己的范围，与 v4.mjs 相同。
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
// 起终点文字最长的几条，加上全部未知的和有照片的。
async function layout() {
  const rows = []
  const long = Object.entries(ends).sort((a, b) => b[1].join('').length - a[1].join('').length).slice(0, 5).map((e) => e[0])
  const ids = [...new Set([...long, 'gaolishan', 'huangshan', 'sheshan', 'huashanbone', 'preikestolen', 'mont-blanc', 'yubeng'])]
  await share([[360, 640], [320, 568], [667, 375], [568, 320], [390, 844]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ids) {
      const t = trails.find((t) => t.id === id)
      const check = job(rows, `${w}×${h} ${t.name}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        // 320 只要求可用，360 起按钮至少 44×44。
        const bad = w >= 360 ? await reach(page) : []
        check('按钮够大', !bad.length, bad.join('、'))
        const hit = await clashes(page, ['header', '.switch', '.lens button', '.place', '#route h1', '.range', '.gap', '.stats', '.actions button', '#controls', '#profile'])
        check('不重叠', !hit.length, hit.join('、'))
        await page.screenshot({ path: join(out, `${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
        if (!t.photoCount) return
        await page.goto(`${site}r/${id}/?view=real&spot=1`, { waitUntil: 'domcontentloaded' })
        await shown(page)
        await settle(page)
        const over = await clashes(page, ['.facts', '.station', '.locate', '.share-spot', '.reply-spot', '.view-controls', '.credit', '.fit'])
        check('实景不重叠', !over.length, over.join('、'))
      })
    }
  }, phone(360, 640))
  report('矮屏', rows)
}

// 不运行脚本：卡片完整、不出屏。没有 WebGL：文字完整，有平面图。
async function bare() {
  const rows = []
  await share([[320, 568], [360, 640], [568, 320]], async (page, [width, height]) => {
    await page.setViewportSize({ width, height })
    for (const id of ['gaolishan', 'yubeng', 'sheshan', 'genglou-approach', 'dayangrabbit']) {
      const t = trails.find((t) => t.id === id)
      const check = job(rows, `${width}×${height} 无脚本 ${t.name}`)
      await guard(check, async () => {
        await page.goto(`${site}r/${id}/`)
        const words = (await page.locator('#card').innerText()).replace(/\s+/g, ' ')
        const [from, to] = ends[id] ?? ['未知', '未知']
        const range = { sheshan: '选段', 'genglou-approach': '接驳段', dayangrabbit: '相关段', yubeng: '全线' }[id] ?? '选段'
        for (const text of [`起点 ${from}`, `终点 ${to}`, `范围 ${range}`, '返程', `本段里程 ${(t.length / 1000).toFixed(1)} km`, expected(t).gap, '仅供预览，不能用于导航']) check('写明 ' + text, words.includes(text), words)
        const box = await page.locator('#card').boundingBox()
        check('卡片在屏内', box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, JSON.stringify(box))
      })
    }
  }, { ...phone(360, 640), javaScriptEnabled: false })
  const page = await open(phone(360, 740))
  await page.context().addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...a) }
  })
  const check = job(rows, '无 WebGL')
  await guard(check, async () => {
    await visit(page, 'r/plan-aiguille/')
    check('平面图', await page.locator('#atlas.flat-mode').count())
    check('起终点和缺口', /达尔瀑布旁 → 蓝湖[\s\S]*没有实拍最长一段/.test(await page.locator('#route').innerText()))
    await page.click('[data-act=real]')
    const first = await shown(page)
    check('全景用原图代替', views('plan-aiguille').some((s) => s.src === first.src), first.src)
  })
  await page.context().close()
  report('无脚本', rows)
}

// 没有站内实景的 98 条：静态卡片消失后，路线页和展开的剖面都要写明。
const none = '整段没有站内实景'
const unseen = trails.filter((t) => !t.photoCount)
// 四个 720云 画面加一个 360Cities 画面，只给外链。
const linked = { 'badu-wulong': 5, 'badu-ginkgo': 5 }
async function absent(page, check, t) {
  const want = linked[t.id] ? `${none} · 外链 ${linked[t.id]}` : none
  const seen = await page.evaluate((none) => {
    const found = [...document.querySelectorAll('#route *')].filter((e) => !e.children.length && e.textContent.includes(none))
    const [e] = found
    if (!e) return { count: 0 }
    const b = e.getBoundingClientRect()
    // 文字本身不接点击，量的时候临时打开，看最上层是不是它。
    const old = e.style.pointerEvents
    e.style.pointerEvents = 'auto'
    const y = b.y + b.height / 2
    const top = [b.x + 6, b.x + b.width / 2, b.right - 6].every((x) => document.elementFromPoint(x, y) === e)
    e.style.pointerEvents = old
    return {
      count: found.length,
      text: e.textContent.trim(),
      button: e.tagName === 'BUTTON',
      visible: e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && b.width > 40 && b.height > 8,
      whole: e.scrollWidth <= e.clientWidth + 1,
      top,
      card: !!document.querySelector('#card'),
      words: document.querySelector('#route').innerText,
    }
  }, none)
  check('静态卡片已经消失', seen.card === false, seen.card)
  check('路线页只写一处', seen.count === 1 && seen.text === want && seen.button === !!linked[t.id], `${seen.count} ${seen.text}`)
  check('文字真正可见', seen.visible && seen.whole && seen.top, JSON.stringify({ ...seen, words: undefined }))
  check('没有空范围', !/undefined|NaN|没有实拍最长一段/.test(seen.words ?? 'undefined'), seen.words)
  const boxes = ['header', '.switch', '.lens button', '.no-views', '#mapScale', '.place', '#route h1', '.range', '.pair', '.intro', '.stats', '.actions button', '#controls', '#profile']
  const hit = await clashes(page, boxes)
  check('不重叠', !hit.length, hit.join('、'))
}
async function opened(page, check, t) {
  if (await page.locator('#profile.fold').count()) await page.click('[data-act=fold]')
  await settle(page)
  const note = page.locator('#profile .lane-note')
  const words = (await note.count()) === 1 && (await note.isVisible()) ? await note.innerText() : ''
  check('展开的剖面写明', words.startsWith(none) && !/undefined|NaN|最长|km/.test(words), words)
  check('剖面没有标记', !(await page.locator('.lanes i').count()))
  const hit = await clashes(page, ['.switch', '.lens button', '.no-views', '.actions button', '#profile'])
  check('展开后不重叠', !hit.length, hit.join('、'))
}
async function absence() {
  const rows = []
  const visited = new Set()
  // 国内、海外各一页，从分享页进入，再一直点「下一条」绕回起点。
  const queue = ['yubeng', trails.find((t) => t.country !== '中国' && !t.photoCount).id]
  await Promise.all(queue.map(async (first) => {
    const page = await open(phone(360, 640))
    const outer = job(rows, '逐条 ' + first)
    await guard(outer, async () => {
      await visit(page, `r/${first}/`)
      let id = first
      for (let n = 0; n < trails.length; n++) {
        const t = trails.find((t) => t.id === id)
        const check = job(rows, t.name)
        check('标题是这条路线', (await page.locator('#route h1').innerText()) === t.name)
        if (t.photoCount) {
          const gap = await page.locator('#route .gap').innerText()
          check('有实景的仍写最长一段', gap.trim() === expected(t).gap && !(await page.locator('#route').innerText()).includes(none), gap)
        } else {
          await absent(page, check, t)
          await opened(page, check, t)
        }
        visited.add(id)
        await page.click('[data-act=next]')
        // 新地址在地形载入、文字换好之后才写入。从 /r/ 进入时地址里还没有 trail，不能算换好。
        await page.waitForFunction((old) => ![null, old].includes(new URLSearchParams(location.search).get('trail')), id)
        await page.locator('#status').waitFor({ state: 'hidden' })
        await settle(page)
        id = new URL(page.url()).searchParams.get('trail')
        if (id === first) break
      }
      outer('绕回起点', id === first, id)
    })
    await page.context().close()
  }))
  const total = job(rows, '总数')
  const missed = trails.filter((t) => !visited.has(t.id)).map((t) => t.id)
  total('123 条都到过，其中 98 条没有站内实景', !missed.length && unseen.length === 98, missed.join())

  // 名称、起终点和说明最占地方的几条，加上两条有外链的，直接打开分享页。
  const most = (size) => [...unseen].sort((a, b) => size(b) - size(a)).slice(0, 2).map((t) => t.id)
  const samples = [...new Set([
    'yubeng', 'li-river', 'badu-wulong', 'badu-ginkgo',
    ...most((t) => t.name.length), ...most((t) => (ends[t.id] ?? []).join('').length),
    ...most((t) => (t.description.includes('管控') ? t.description.length : 0)),
  ])]
  await share([[320, 568], [360, 640], [568, 320], [667, 375], [844, 390], [1000, 700]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of samples) {
      const t = trails.find((t) => t.id === id)
      const check = job(rows, `${w}×${h} ${t.name}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        await absent(page, check, t)
        const bad = w >= 360 ? await reach(page) : []
        check('按钮够大', !bad.length, bad.join('、'))
        await page.screenshot({ path: join(out, `无实景-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
        await opened(page, check, t)
        await page.screenshot({ path: join(out, `无实景剖面-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
      })
    }
  }, phone(360, 640))
  report('无实景', rows)
}

// 有原话证明不含返程的 8 条，加上仍是未知、首尾相接、只展示去程的各一条：四处写法一致，窄屏不出框。
async function returns() {
  const rows = []
  const cases = [...Object.entries(oneway).map(([id, [words]]) => [id, words, words]), ['hugouya', '返程未知', '未知'], ['xiongying', '首尾相接', '首尾相接，本段回到起点'], ['gaolishan', '只展示去程', '只展示去程']]
  await share([[360, 640], [320, 568], [568, 320]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const [id, short, long] of cases) {
      const t = trails.find((t) => t.id === id)
      const check = job(rows, `${w}×${h} ${t.name}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        const card = await page.evaluate((id) => fetch(`/r/${id}/`).then((r) => r.text()).then((html) => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('#card dl div')].map((d) => d.textContent.replace(/\s+/g, ' ').trim())), id)
        check('静态卡片', card.includes('返程 ' + long), card.join('、'))
        const range = page.locator('#route .range')
        check('路线页', (await range.innerText()).endsWith('· ' + short), await range.innerText())
        check('没有截断', await range.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
        const hit = await clashes(page, routeParts)
        check('不重叠', !hit.length, hit.join('、'))
        await page.click('[data-act=sources]')
        check('来源窗口', (await page.locator('dialog .reading').innerText()).includes('返程 ' + long))
        await page.click('dialog [data-act=close]')
        await page.click('[data-act=search]')
        await page.fill('#q', t.name)
        check('清单', (await page.locator(`.entry[data-id="${id}"]`).innerText()).includes('· ' + short))
      })
    }
  }, phone(360, 640))
  report('返程', rows)
}

// 待核标记：取有疑问的和没有疑问的。雨崩和南黄古道已核对登记，不该再写待核；接驳段目前没有待核的。分享入口和普通入口都看。
async function doubts() {
  const rows = []
  const ids = ['three-gorges', 'yubeng', 'qingcheng', 'dingshan', 'nanhuang', 'kosciuszko', 'preikestolen', 'jiuxi', 'mont-blanc', 'wufengshan', 'genglou-approach']
  await share([[360, 640], [320, 568], [568, 320]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ids)
      for (const path of [`r/${id}/`, `?trail=${id}`]) {
        const t = trails.find((t) => t.id === id)
        const check = job(rows, `${w}×${h} ${path}`)
        await guard(check, async () => {
          const asked = []
          page.removeAllListeners('request')
          page.on('request', (r) => asked.push(new URL(r.url()).pathname))
          await visit(page, path)
          check('首屏不取体检报告', !asked.some((p) => p.startsWith('/audit/')), asked.join())
          const row = await page.evaluate((id) => fetch('/audit/index.json').then((r) => r.json()).then((x) => x.rows.find((r) => r.id === id)), id)
          const label = `${row.coverage} · ${row.doubts.length ? '待核' : '来源'}`
          const button = page.locator('.place [data-act=sources]')
          check('标记与报告一致', (await button.innerText()).trim() === label, await button.innerText())
          const name = await button.getAttribute('aria-label')
          check('读屏名称', row.doubts.length ? name === label + '，查看待核原因与来源' : name === null, name)
          const box = await button.boundingBox()
          check('首屏看得见', box.x >= 0 && box.y >= 0 && box.x + box.width <= w && box.y + box.height <= h, JSON.stringify(box))
          const bad = w >= 360 ? await reach(page) : []
          check('按钮够大', !bad.length, bad.join('、'))
          const hit = await clashes(page, routeParts)
          check('不重叠', !hit.length, hit.join('、'))
          await page.screenshot({ path: join(out, `待核-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
          await button.click()
          await page.locator('.health li').first().waitFor()
          if (!row.doubts.length) return check('没有疑问就不写', !(await page.locator('.doubts').innerText()).trim())
          const heading = page.locator('.doubts h3')
          check('写明几项', (await heading.innerText()) === `待核 · ${row.doubts.length} 项`)
          const seen = await page.locator('.doubts li').first().evaluate((e) => {
            const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.x + 20, b.y + 16)
            return !!hit && e.contains(hit)
          })
          check('不用滚动就看到原因', seen)
          check('写明没有实地核验', (await page.locator('.health').innerText()).includes('未经实地核验'))
          await page.screenshot({ path: join(out, `待核原因-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
        })
      }
  }, phone(360, 640))
  // 报告读不到时仍写明待核。
  await share(['three-gorges', 'yubeng', 'jiuxi'], (page, id) => {
    const check = job(rows, '报告断网 ' + id)
    return guard(check, async () => {
      await visit(page, `r/${id}/`)
      await page.route('**/audit/**', (route) => route.abort('internetdisconnected'))
      await page.click('[data-act=sources]')
      await page.locator('.health', { hasText: '没有读到' }).waitFor()
      const words = await page.locator('.doubts').innerText()
      check('标记不丢', id === 'three-gorges' ? /待核[\s\S]*原因没有读到/.test(words) : !words.trim(), words)
    })
  }, phone(360, 640))
  // 不运行脚本。
  await share([[320, 568], [360, 640], [568, 320]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const [id, range] of [['three-gorges', '全线 · 待核'], ['yubeng', '全线'], ['qingcheng', '选段 · 待核'], ['dingshan', '相关段 · 待核'], ['nanhuang', '接驳段'], ['jiuxi', '选段']]) {
      const check = job(rows, `${w}×${h} 无脚本 ${id}`)
      await guard(check, async () => {
        await page.goto(`${site}r/${id}/`)
        const words = (await page.locator('#card').innerText()).replace(/\s+/g, ' ')
        const marked = range.includes('待核')
        check('范围', words.includes(`范围 ${range} 返程`), words)
        check('原因', words.includes('待核原因：') === marked && words.includes('待核') === marked, words)
        const box = await page.locator('#card').boundingBox()
        check('卡片在屏内', box.x >= 0 && box.y >= 0 && box.x + box.width <= w && box.y + box.height <= h, JSON.stringify(box))
      })
    }
  }, { ...phone(360, 640), javaScriptEnabled: false })
  report('待核', rows)
}

// 已经实测出错的几处边界，连同相邻的临界尺寸。
const routeParts = ['header', '.switch', '.lens button', '.place', '#route h1', '.range', '.gap', '.stats', '.actions button', '#controls', '#profile']
async function tight() {
  const rows = []
  // 矮横屏的路线切换热区，和 38% 宽的剖面里的动态里程。
  await share([[844, 390], [740, 360], [667, 375], [568, 320]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ['yubeng', 'badu-wulong', 'jiuxi', 'mont-blanc']) {
      const check = job(rows, `${w}×${h} ${id}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/?at=0.99`)
        const bad = await reach(page)
        check('按钮够大', !bad.length, bad.join('、'))
        await reading(page, check)
      })
    }
    if (w > 640) return
    for (const id of ['jiuxi', 'xiongying'])
      for (const spot of [1, 2]) {
        const check = job(rows, `${w}×${h} 全景 ${id} ${spot}`)
        await guard(check, async () => {
          await page.context().unroute('https://www.google.com/**')
          await page.context().route('https://www.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<body>stub</body>' }))
          await page.goto(`${site}r/${id}/?view=360&spot=${spot}`, { waitUntil: 'domcontentloaded' })
          await page.locator('dialog.hosted[open]').waitFor()
          await settle(page)
          const bad = await reach(page)
          check('按钮够大', !bad.length, bad.join('、'))
          const words = page.locator('.host-distance')
          check('本段里程完整', /^本段 [\d.]+ km · 距线/.test(await words.innerText()) && (await words.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().bottom <= innerHeight)), await words.innerText())
          const tall = (await page.locator('.host-player').boundingBox()).height
          check('画面不变矮', tall > 128, tall)
        })
      }
  }, phone(568, 320))
  // 短竖屏展开剖面再漫游：标题在剖面之上、视角按钮之下。
  await share([360, 365, 366, 370, 375, 380, 381, 390].flatMap((w) => [568, 600, 601, 640, 700].map((h) => [w, h])), async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ['mont-blanc', 'jiuxi', 'xiongying', 'yubeng']) {
      const check = job(rows, `${w}×${h} 漫游 ${id}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        await page.click('[data-act=fold]')
        await page.click('[data-act=reset]')
        await page.click('[data-act=play]')
        await page.locator('#atlas.tour').waitFor()
        await settle(page)
        const hit = await page.evaluate(() => {
          const range = document.createRange()
          range.selectNodeContents(document.querySelector('#route h1'))
          const a = range.getBoundingClientRect()
          return ['#profile', '#controls', '.lens', '.switch'].filter((s) => { const b = document.querySelector(s).getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top })
        })
        check('标题没被挡住', !hit.length, hit.join('、'))
      })
    }
  }, phone(360, 640))
  // 地名最长的几条，和原来压到工具列的四条。
  await share([[320, 568], [360, 568], [360, 640]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ['mont-blanc', 'preikestolen', 'plan-aiguille', 'yosemite', 'kosciuszko', 'tongariro', 'fitz-roy', 'zhangli', 'junzhang-baojie']) {
      const check = job(rows, `${w}×${h} 地名 ${id}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        const hit = await clashes(page, routeParts)
        check('不重叠', !hit.length, hit.join('、'))
        const whole = await page.locator('.place').evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && !!e.querySelector('[data-act=sources]').innerText.trim())
        check('地名和按钮完整', whole)
        await page.screenshot({ path: join(out, `地名-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
      })
    }
    const check = job(rows, `${w}×${h} 剖面读数`)
    await guard(check, async () => {
      await visit(page, 'r/mont-blanc/?at=0.99')
      await reading(page, check)
    })
  }, phone(360, 640))
  // 中等高度的宽屏默认展开剖面：有双轨的、按钮最多的和没有实景的各一条。只量剖面与别处。
  await share([[761, 590], [1000, 531], [1000, 650], [1024, 768], [1280, 800], [1366, 768]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ['fuji', 'jiuxi', 'yubeng']) {
      const check = job(rows, `${w}×${h} 剖面 ${id}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/?at=0.25`)
        check('默认展开', !(await page.locator('#profile.fold').count()))
        const hit = (await clashes(page, [...routeParts, '.no-views'])).filter((s) => s.includes('#profile'))
        check('剖面不碰按钮和文字', !hit.length, hit.join('、'))
        const bad = (await reach(page)).filter((s) => /海拔剖面|朝向|放大|缩小|切换至|等高线|恢复全景|全屏/.test(s))
        check('剖面和地图按钮够大', !bad.length, bad.join('、'))
        await reading(page, check)
        await page.screenshot({ path: join(out, `剖面-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
      })
    }
  })
  report('边界', rows)
}
// 小平板和偏矮的窗口：整页逐个量，剖面保持默认展开。另看管控说明最长的和同起点两条线的。
async function tablet() {
  const rows = []
  await share([[761, 531], [761, 590], [768, 1024], [820, 650], [930, 600], [1000, 531], [1024, 540], [1280, 540]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    for (const id of ['fuji', 'jiuxi', 'yubeng', 'taizijian-maxiaoling', 'badu-wulong']) {
      const t = trails.find((t) => t.id === id)
      const check = job(rows, `${w}×${h} ${id}`)
      await guard(check, async () => {
        await visit(page, `r/${id}/?at=0.25`)
        check('默认展开', !(await page.locator('#profile.fold').count()))
        await page.screenshot({ path: join(out, `小平板-${w}×${h}-${id}.jpg`), type: 'jpeg', quality: 80 })
        const hit = await clashes(page, [...routeParts, '.no-views', '#mapScale'])
        check('不重叠、不出屏', !hit.length, hit.join('、'))
        const bad = await reach(page)
        check('按钮够大', !bad.length, bad.join('、'))
        const kept = ['.place', '#route h1', '.range', '.stats', ...(t.photoCount ? ['.gap'] : []), ...(t.description.includes('管控') ? ['.intro'] : [])]
        const lost = []
        for (const s of kept) if (!(await page.locator(s).isVisible())) lost.push(s)
        check('地名、标题、范围、数字、缺口和管控说明都在', !lost.length, lost.join('、'))
        await page.click('#route [data-act=share]')
        await page.waitForFunction(() => window.copied || document.querySelector('.share-panel[open]'))
        check('分享点得到', true)
      })
    }
  })
  // 实景清单断网：提示在视角按钮和剖面之间，重试和关闭都点得到。
  await share([[761, 531], [761, 590], [1000, 531], [1024, 540], [1000, 650]], async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    const check = job(rows, `${w}×${h} 清单断网`)
    await guard(check, async () => {
      const list = '**/views/*.json'
      const button = (name) => page.locator('.notice button', { hasText: name })
      const fail = async () => {
        await page.route(list, (route) => route.abort('internetdisconnected'))
        await page.goto('about:blank')
        await page.goto(`${site}r/fuji/?view=real&spot=3`, { waitUntil: 'domcontentloaded' })
        await button('重试').waitFor()
        await landed(page)
      }
      await fail()
      await page.screenshot({ path: join(out, `小平板断网-${w}×${h}.jpg`), type: 'jpeg', quality: 80 })
      const hit = (await clashes(page, ['.notice', ...routeParts])).filter((s) => s.includes('.notice'))
      check('提示不碰别处', !hit.length, hit.join('、'))
      const bad = await reach(page)
      check('按钮够大', !bad.length, bad.join('、'))
      await button('关闭').click()
      await page.locator('.notice').waitFor({ state: 'hidden' })
      check('能关闭', !(await page.locator('dialog.real').count()))
      await fail()
      await page.unroute(list)
      await button('重试').click()
      check('重试打开原来那一站', (await shown(page)).src === views('fuji')[2].src)
    })
  })
  report('小平板', rows)
}
async function reading(page, check) {
  if (await page.locator('#profile.fold').count()) await page.click('[data-act=fold]')
  await settle(page)
  const seen = await page.evaluate(() => {
    const e = document.querySelector('#sample'), title = document.querySelector('.profile-title')
    const range = document.createRange()
    range.selectNodeContents(e)
    const [a, b] = [range.getBoundingClientRect(), title.getBoundingClientRect()]
    return { text: e.textContent, inside: a.left >= b.left && a.right <= b.right && a.top >= b.top - 2 && a.bottom <= b.bottom + 2, tall: b.height }
  })
  check('动态里程写明本段，没有截断或撑高', /^本段 [\d.]+ km · /.test(seen.text) && seen.inside && seen.tall <= 27, JSON.stringify(seen))
}

// 页脚说明和首页标志：真实命中范围、文字可读、不抢旁边按钮，再点热区边缘看窗口真的打开。
const feet = (page) => page.evaluate(() => {
  const seen = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 0
  const words = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect() }
  const name = (e) => (e.ariaLabel || e.innerText.trim() || e.className).replace(/\s+/g, ' ')
  const own = (e, x, y) => { const h = document.elementFromPoint(x, y); return !!h && e.contains(h) }
  const targets = [...document.querySelectorAll('header .brand,footer button')].filter(seen).map((e) => {
    const b = e.getBoundingClientRect(), x = Math.floor(b.x + b.width / 2) + 0.5, y = Math.floor(b.y + b.height / 2) + 0.5
    const go = (dx, dy) => { let n = 0; while (n < 900 && own(e, x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
    const [left, right, up, down] = own(e, x, y) ? [go(-1, 0), go(1, 0), go(0, -1), go(0, 1)] : [0, 0, 0, 0]
    const hit = own(e, x, y)
    const t = words(e)
    return {
      name: name(e), brand: e.matches('.brand'), text: e.innerText.trim(), x, top: y - up, bottom: y + down,
      width: hit ? left + right + 1 : 0, height: hit ? up + down + 1 : 0,
      inside: t.left >= 0 && t.right <= innerWidth && t.top >= -0.5 && t.bottom <= innerHeight + 0.5,
      font: parseFloat(getComputedStyle(e).fontSize),
      box: [t.left, t.top, t.right, t.bottom],
    }
  })
  // 页脚的字不和任何文字、按钮叠在一起。
  const buttons = [...document.querySelectorAll('.actions button,#profile,#controls,.collections button,.planet-tools,.lens button,.switch')]
  const texts = [...document.querySelectorAll('.place,#route h1,.range,.gap,.pair,.ground,.no-views,.intro,.stats,.gestures,#places h1,#places p')]
  const others = [...buttons.map((e) => [e, e.getBoundingClientRect()]), ...texts.map((e) => [e, words(e)])].filter(([e, r]) => seen(e) && r.width && r.height)
  const over = targets.filter((t) => !t.brand).flatMap(({ box: [l, t, r, b] }) => others.filter(([, o]) => l < o.right - 0.5 && r > o.left + 0.5 && t < o.bottom - 1 && b - 1 > o.top).map(([e]) => name(e)))
  // 旁边的按钮：看得见的那一块，四边中点都还归自己。
  const lost = [...document.querySelectorAll('nav button,.right button,.switch button,.actions button,[data-act=fold],.collections button')].filter((e) => seen(e) && !e.disabled).filter((e) => {
    const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2
    return ![[x, y], [x, b.top + 2], [x, b.bottom - 2], [b.left + 2, y], [b.right - 2, y]].every(([x, y]) => own(e, x, y))
  }).map(name)
  return { targets, over, lost }
})
async function foot() {
  const rows = []
  const look = async (page, check, small) => {
    await settle(page)
    const { targets, over, lost } = await feet(page)
    const notes = targets.filter((t) => t.text.includes('仅供预览，不能用于导航'))
    // V7 起，窄于 480 的手机把「发现下一站」放在页脚；更宽时它在路线切换旁，页脚里不该有。
    const finds = targets.filter((t) => t.text === '发现下一站').length
    const narrow = page.viewportSize().width < 480
    check('标志和说明都在', targets.filter((t) => t.brand).length === 1 && notes.length === 1 && finds === (narrow ? 1 : 0) && targets.length === (small ? 2 : 3) + finds, targets.map((t) => t.name).join('、'))
    const bad = targets.filter((t) => t.width < 44 || t.height < 44)
    check('热区够 44', !bad.length, bad.map((t) => `${t.name} ${t.width}×${t.height}`).join('、'))
    check('文字完整、不缩小', targets.every((t) => t.inside && t.font >= 9), JSON.stringify(targets.map((t) => [t.name, t.font, t.box])))
    check('文字不叠在一起', !over.length, over.join('、'))
    check('不抢旁边的按钮', !lost.length, lost.join('、'))
    return targets
  }
  const run = (small) => async (page, [w, h]) => {
    await page.setViewportSize({ width: w, height: h })
    // 触屏的新 Chrome 有系统分享。与 http 局域网一样去掉它，走复制，不弹原生面板。
    // 每次跳转都重新生效；同一页面做下一个尺寸时会再登记一次，所以要能重复定义。
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }))
    const press = (x, y) => (small ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
    // 点最上和最下一行，而不是正中：旧版这里点不到。
    const opens = async (check, name, t) => {
      for (const y of [t.top + 1, t.bottom - 1]) {
        const find = name === '发现下一站'
        const before = page.url()
        await press(t.x, y)
        const box = page.locator(find ? 'dialog.discover[open]' : 'dialog.information[open]')
        await box.waitFor()
        if (find) check(name + ' 打开发现窗口', await box.locator('.ask').waitFor().then(() => true, () => false))
        else check(name + ' 打开说明窗口', (await box.innerText()).includes('仅供预览，不能用于导航'))
        await box.locator('[data-act=close]').click()
        await page.locator('dialog[open]').waitFor({ state: 'detached' })
        // 发现窗口有自己的地址，关掉后要回到原来的。
        if (find) check(name + ' 关掉后回到原地址', await page.waitForURL(before, { waitUntil: 'commit' }).then(() => true, () => false), page.url())
      }
    }
    for (const id of ['jiuxi', 'badu-wulong']) {
      const check = job(rows, `${w}×${h} ${id}`)
      let step = '路线页'
      const at = (name) => (what, ...rest) => check(name + ' ' + what, ...rest)
      const shot = (name) => page.screenshot({ path: join(out, `页脚-${w}×${h}-${id}-${name}.jpg`), type: 'jpeg', quality: 80 })
      await guard(check, async () => {
        await visit(page, `r/${id}/`)
        const seen = await look(page, at(step), small)
        // 320 只要求可用，360 起其他按钮也不能因此变小。
        const bad = w >= 360 ? await reach(page) : []
        check('其他按钮仍够 44', !bad.length, bad.join('、'))
        await shot(step)
        for (const t of seen.filter((t) => !t.brand)) await opens(check, t.name, t)
        step = '换一下剖面'
        await page.click('[data-act=fold]')
        await look(page, at(step), small)
        await shot(step)
        step = '漫游'
        await page.click('[data-act=play]')
        await page.locator('#atlas.tour').waitFor()
        await look(page, at(step), small)
        await shot(step)
        await page.click('.exit')
        await page.locator('#atlas:not(.tour)').waitFor()
        step = '平面图'
        await page.click('[data-act=flat]')
        await page.locator('#atlas.flat-mode').waitFor()
        for (const name of [step, step + '再换剖面']) {
          await look(page, at(name), small)
          await shot(name)
          await page.click('[data-act=fold]')
        }
        step = '分享'
        // 只认这一次点击复制的内容。
        await page.evaluate(() => { window.copied = undefined })
        await page.click('#route [data-act=share]')
        await page.waitForFunction(() => window.copied || document.querySelector('.share-panel[open]'))
        check('分享点得到', true)
        const sent = String(await page.evaluate(() => window.copied ?? '')).split('\n').at(-1)
        check('复制的是这条路线的地址', URL.canParse(sent) && new URL(sent).pathname === `/r/${id}/`, sent || '没有复制')
      }, () => step)
    }
    const check = job(rows, `${w}×${h} 标志和全球页`)
    let step = '点标志上边缘'
    await guard(check, async () => {
      await visit(page, 'r/jiuxi/')
      const brand = (await feet(page)).targets.find((t) => t.brand)
      await Promise.all([page.waitForURL((url) => url.pathname === '/', { waitUntil: 'commit' }), press(brand.x, brand.top + 1)])
      check('回到首页', true)
      step = '全球页'
      await visit(page, '')
      await page.click('[data-act=earth]')
      await page.locator('.hiking-planet').waitFor()
      const seen = await look(page, (what, ...rest) => check('全球页 ' + what, ...rest), small)
      await page.screenshot({ path: join(out, `页脚-${w}×${h}-全球.jpg`), type: 'jpeg', quality: 80 })
      await opens(check, '全球页说明', seen.find((t) => !t.brand))
    }, () => step)
  }
  await share([[320, 568], [360, 568], [360, 640], [375, 667], [390, 844], [568, 320], [667, 375], [740, 360]], run(true), phone(360, 640))
  await share([[844, 390], [932, 430]], run(true), phone(844, 390))
  await share([[761, 590], [1000, 531], [1280, 800]], run(false))
  report('页脚', rows)
}

const jobs = { stations, missing, offline, return: back, search, sources, layout, bare, absence, returns, doubts, tight, tablet, foot }
const chosen = process.argv.slice(2)
try {
  for (const name of chosen.length ? chosen : Object.keys(jobs)) await jobs[name]()
} finally {
  await browser.close()
  server?.close()
}
assert.equal(failures.length, 0, '\n' + failures.join('\n'))
console.log('全部通过，输出在', out)

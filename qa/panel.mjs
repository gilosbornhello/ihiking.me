// 狭窄横屏：展开海拔剖面不压按钮行，收起后完整恢复；全景选中的站名完整可见。
// SITE=http://127.0.0.1:4186/ OUT=<目录> node qa/panel.mjs
// 站外请求一律拦截。换浏览器：ENGINE=webkit。
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright'

if (!process.env.SITE) throw Error('请用 SITE 指定预览地址')
const site = process.env.SITE.replace(/\/?$/, '/')
const out = process.env.OUT || join(process.env.OSSTACK_SCRATCH_ROOT || tmpdir(), 'qa-panel')
mkdirSync(out, { recursive: true })
const browser = process.env.ENGINE === 'webkit'
  ? await webkit.launch()
  : await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-swiftshader'] })
const failures = []
const check = (name, ok, detail = '') => {
  if (!ok) failures.push(name)
  console.log(ok ? '通过' : '失败', name, ok ? '' : detail)
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))
async function open(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  await context.route((u) => !u.href.startsWith(site) && !/^(blob|data|about):/.test(u.href), (r) => r.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => check('页面没有错误', false, e.message))
  return page
}
async function visit(page, path) {
  await page.goto(site + path)
  await page.locator('#route h1').waitFor({ state: 'attached' })
  await page.locator('#status').waitFor({ state: 'hidden' })
  await page.locator('#card').waitFor({ state: 'detached' })
  await page.evaluate(() => document.fonts.ready.then(() => {}))
  await settle(page)
}
// 按钮行里看得见的按钮：位置、是否碰到剖面、实际可点范围。
const row = (page) => page.evaluate(() => {
  const p = document.querySelector('#profile').getBoundingClientRect()
  return [...document.querySelectorAll('.lens button')].filter((e) => e.checkVisibility()).map((e) => {
    const b = e.getBoundingClientRect()
    const own = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && e.contains(h) }
    const x = Math.floor(b.x + b.width / 2) + 0.5, y = Math.floor(b.y + b.height / 2) + 0.5
    const go = (dx, dy) => { let n = 0; while (n < 300 && own(x + dx * (n + 1), y + dy * (n + 1))) n++; return n }
    const size = own(x, y) ? [go(-1, 0) + go(1, 0) + 1, go(0, -1) + go(0, 1) + 1] : [0, 0]
    return {
      name: e.dataset.act,
      box: [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 10) / 10).join(),
      hit: b.left < p.right && b.right > p.left && b.top < p.bottom && b.bottom > p.top,
      small: size.some((n) => n < 44) ? size.join('×') : '',
    }
  })
})
const brief = (list) => list.map((b) => b.name + ' ' + b.box).join(' | ')

async function guard(name, run) {
  try { await run() } catch (e) { check(name + ' 跑完', false, e.message) }
}
for (const [w, h] of [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430]]) {
  const page = await open(w, h)
  for (const [mode, path] of [['平面图', 'r/jiuxi/?flat=1'], ['3D', '?trail=jiuxi'], ['第一视角', '?trail=jiuxi']]) {
    const name = `${w}×${h} ${mode}`
    await guard(name, async () => {
      await visit(page, path)
      if (mode === '第一视角') {
        await page.click('[data-act=eye]')
        await page.locator('#atlas.walking').waitFor()
        await settle(page)
      }
      const before = await row(page)
      check(name + ' 默认有形象和成片', ['me', 'movie'].every((a) => before.some((b) => b.name === a)), brief(before))
      await page.click('[data-act=fold]')
      await settle(page)
      check(name + ' 剖面已展开', await page.locator('#profile').evaluate((e) => !e.classList.contains('fold')) && await page.getAttribute('[data-act=fold]', 'aria-expanded') === 'true')
      const during = await row(page)
      await page.screenshot({ path: join(out, `${name}-展开.png`) })
      check(name + ' 剖面不压按钮行', !during.some((b) => b.hit), during.filter((b) => b.hit).map((b) => b.name).join())
      check(name + ' 留下的按钮够大', !during.some((b) => b.small), during.filter((b) => b.small).map((b) => b.name + ' ' + b.small).join())
      const kept = ['real', 'panoramas'].filter((a) => before.some((b) => b.name === a) && !during.some((b) => b.name === a))
      check(name + ' 实景和全景入口仍在', !kept.length, kept.join())
      await page.click('[data-act=fold]')
      await settle(page)
      const after = await row(page)
      check(name + ' 收起后完整恢复', brief(after) === brief(before), brief(before) + ' → ' + brief(after))
      await page.screenshot({ path: join(out, `${name}-收起.png`) })
    })
  }
  await page.context().close()
}

const page = await open(568, 320)
for (const spot of ['g1', 'g2'])
  await guard('568×320 全景 ' + spot, async () => {
    const name = '568×320 全景 ' + spot
    await visit(page, `?trail=jiuxi&view=360&spot=${spot}`)
    await page.locator('dialog.hosted[open]').waitFor()
    await settle(page)
    const got = await page.evaluate(() => {
      const strip = document.querySelector('.host-stops'), s = strip.getBoundingClientRect()
      const all = [...strip.querySelectorAll('button')]
      const e = strip.querySelector('[aria-current=true]')
      const text = document.createRange()
      text.selectNodeContents(e)
      const inside = () => [e, text].every((x) => { const b = x.getBoundingClientRect(); return b.left >= s.left - 0.5 && b.right <= s.right + 0.5 })
      const natural = inside(), left = strip.scrollLeft
      strip.scrollLeft = 0
      const two = all[1].getBoundingClientRect().right - s.left
      const start = inside()
      strip.scrollLeft = left
      return {
        label: e.textContent, natural, start, two, width: s.width, left,
        small: all.filter((b) => b.offsetWidth < 44 || b.offsetHeight < 44).map((b) => b.textContent),
        font: getComputedStyle(e).fontSize,
      }
    })
    await page.screenshot({ path: join(out, `${name}.png`) })
    check(name + ' 选对站点', got.label === { g1: '林荫路', g2: '茶农之家' }[spot], got.label)
    check(name + ' 选中的站名完整', got.natural, JSON.stringify(got))
    check(name + ' 前两站同时放得下', got.start && got.two <= got.width + 0.5, JSON.stringify(got))
    check(name + ' 站名按钮够大、字号不变', !got.small.length && got.font === '12px', JSON.stringify(got))
  })
await browser.close()
console.log(failures.length ? `失败 ${failures.length} 项` : '全部通过', out)
process.exitCode = failures.length ? 1 : 0

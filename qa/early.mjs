// V7.2 浏览器验收：路线文件与主脚本同时开始下载，同一个文件不下两遍，取不到时照旧提示。
// 先 npm run build，再 node qa/early.mjs [chromium webkit]。脚本自己带着正式站的安全规则送出 dist，不联网。
// DIST=<旧版构建目录> 只列出取不到文件时的表现，用来和旧版逐条对照。OUT 给了就写出结果。
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium, webkit } from 'playwright'

const old = process.env.DIST
const dist = old || fileURLToPath(new URL('../dist', import.meta.url))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'"
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'webkit']
const failures = [], told = {}
let checks = 0
const check = (name, ok, detail = '') => {
  checks++
  if (!ok) failures.push(`${name} ${detail}`)
}
// 每次打开一个自己的服务，互不影响。treat 可以扣住、拒绝或切断某个文件。
async function open(browser, path, treat = () => {}) {
  const asked = []
  const server = createServer(async (req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    asked.push(url)
    const nth = asked.filter((u) => u === url).length
    const answer = await treat(url, asked, nth)
    if (answer === 'cut') return res.destroy()
    let file = join(dist, url)
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (answer === 404 || !existsSync(file)) return res.writeHead(404).end()
    const type = types[extname(file)] ?? 'application/octet-stream'
    const zip = /text|json|svg/.test(type)
    const body = readFileSync(file)
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'content-security-policy': policy, ...(zip ? { 'content-encoding': 'gzip' } : {}) }).end(zip ? gzipSync(body) : body)
  })
  await new Promise((go) => server.listen(0, '127.0.0.1', go))
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => /Security Policy|credentials mode|preload/i.test(m.text()) && errors.push(m.text()))
  await page.goto(`http://127.0.0.1:${server.address().port}${path}`, { waitUntil: 'commit' })
  const settled = () => page.waitForFunction(() => {
    const status = document.querySelector('#status')
    return status && (status.hidden || status.querySelector('button'))
  })
  const close = async () => {
    await context.close()
    server.closeAllConnections()
    server.close()
  }
  // 分享页的静态卡片淡出要 350 毫秒，等它走完再看。
  const say = () => page.waitForTimeout(600).then(() => page.evaluate(() => {
    const text = (s) => { const e = document.querySelector(s); return e && !e.hidden ? e.innerText.trim() : '' }
    return [text('#route h1'), text('#card h1'), text('#status'), text('.notice')].join(' | ').replace(/\s+/g, ' ')
  }))
  return { page, asked, errors, settled, say, close }
}
const map = (id, small, picture = true) => [`/routes/${id}.json`, `/tracks/${id}.json`, ...(small ? [`/routes/${id}.bin`] : [`/terrain/${id}.bin`, `/horizon/${id}.bin`]), ...(picture ? [`/sentinel/${id}.webp`] : [])]
const starts = [
  ['/', ['/routes/index.json', ...map('jiuxi')]],
  ['/r/jiuxi/', map('jiuxi', true)],
  ['/r/yubeng/', map('yubeng', true, false)],
  ['/r/badu-wulong/', [...map('badu-wulong', true), '/tracks/badu-ginkgo.json']],
  ['/?trail=yubeng', map('yubeng')],
  ['/r/jiuxi/?view=real&spot=1', ['/routes/jiuxi.json']],
]
const data = /^\/(routes|tracks|terrain|horizon|sentinel)\//
// 主脚本扣住不给，直到路线文件全都来要过。还在排队的话就等不到。
async function together(browser, name, [path, files]) {
  const what = `${name} ${path}`
  let late
  const visit = await open(browser, path, async (url, asked) => {
    if (!/^\/assets\/index-/.test(url)) return
    for (let i = 0; i < 400 && !files.every((f) => asked.includes(f)); i++) await new Promise((go) => setTimeout(go, 10))
    late = files.filter((f) => !asked.includes(f))
  })
  try {
    await visit.settled()
    check(what + ' 路线文件不等主脚本', late && !late.length, String(late))
    await visit.page.waitForTimeout(4500)
    const { asked, errors } = visit
    const twice = asked.filter((u, i) => (data.test(u) || u.startsWith('/assets/')) && asked.indexOf(u) !== i)
    check(what + ' 没有重复下载', !twice.length, twice.join())
    const extra = asked.filter((u) => data.test(u) && !files.includes(u) && u !== '/routes/index.json')
    check(what + ' 没有多取', !extra.length, extra.join())
    check(what + ' 没有报错', !errors.length, errors.join())
  } finally {
    await visit.close()
  }
}
// 小脚本自己取不到，就照以前那样一个接一个取，地图照样出来。
async function without(browser, name, how) {
  const visit = await open(browser, '/r/jiuxi/', (url) => (/^\/assets\/early-/.test(url) ? how : undefined))
  try {
    await visit.settled()
    const said = await visit.say()
    const { asked } = visit
    check(`${name} 小脚本 ${how} 时地图照样出来`, said.startsWith('九溪十八涧 | | |'), said)
    check(`${name} 小脚本 ${how} 时没有重复下载`, asked.filter((u) => data.test(u)).every((u, i, l) => l.indexOf(u) === i), asked.join())
  } finally {
    await visit.close()
  }
}
// 取不到时说什么、重试后怎样。与旧版逐条对照。
const troubles = []
for (const [path, id] of [['/r/jiuxi/', 'jiuxi'], ['/?trail=yubeng', 'yubeng'], ['/', 'jiuxi']])
  for (const file of [`/routes/${id}.json`, `/tracks/${id}.json`, ...(path[1] === 'r' ? [`/routes/${id}.bin`] : [`/terrain/${id}.bin`, `/horizon/${id}.bin`]), `/sentinel/${id}.webp`, ...(path === '/' ? ['/routes/index.json'] : [])])
    for (const how of [404, 'cut']) troubles.push([path, file, how])
for (const file of ['/routes/jiuxi.json', '/routes/jiuxi.bin']) troubles.push(['/r/jiuxi/', file, 'hang'])
for (const path of ['/?trail=nope', '/?trail=', '/?province=nope', '/?view=walk', '/?trail=yubeng&at=9', '/?trail=yubeng&flat=7', '/?trail=yubeng&trail=jiuxi', '/r/jiuxi/?view=real&spot=99']) troubles.push([path])
async function trouble(browser, name, [path, file, how]) {
  let broken = true
  const visit = await open(browser, path, (url, _, nth) => {
    if (url !== file || !broken) return
    // 只有第一次一直不回，重试要能拿到新的。
    if (how === 'hang') return nth === 1 ? new Promise(() => {}) : undefined
    return how
  })
  try {
    await visit.settled()
    const first = await visit.say()
    // 连接被切断时，浏览器自己会重连几次，次数不定，不比。
    const tried = how === 404 && visit.asked.filter((u) => u === file).length
    broken = false
    const button = visit.page.locator('#status button')
    let then = ''
    if (await button.isVisible()) {
      await button.click()
      await visit.page.waitForFunction(() => document.querySelector('#status').hidden)
      then = await visit.say()
    }
    told[[name, path, file, how].filter(Boolean).join(' ')] = { times: tried || undefined, first, then, errors: visit.errors.filter((e) => !/preload/i.test(e)) }
  } finally {
    await visit.close()
  }
}
// 每次几项同时跑，不把电脑占满。
async function all(jobs) {
  const next = jobs.values()
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (const [name, run] of next) await run().catch((e) => check(name, false, e.message.split('\n')[0]))
  }))
}
await Promise.all(names.map(async (name) => {
  const browser = await { chromium, webkit }[name].launch(name === 'chromium' ? { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] } : {})
  await all([
    ...(old ? [] : [...starts.map((s) => [`${name} ${s[0]}`, () => together(browser, name, s)]), ...[404, 'cut'].map((how) => [`${name} 小脚本 ${how}`, () => without(browser, name, how)])]),
    ...troubles.map((t) => [`${name} ${t.join(' ')}`, () => trouble(browser, name, t)]),
  ])
  await browser.close()
}))
for (const [name, { first, then, errors }] of Object.entries(told)) {
  check(name + ' 没有脚本错误', !errors.length, errors.join())
  check(name + ' 有路线名或提示', /[^| ]/.test(first))
  if (/hang|(tracks|terrain).* (404|cut)|routes\S+ (404|cut)/.test(name)) check(name + ' 有重试，重试后地图出来', /重试|重新加载/.test(first) && then, first)
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(Object.fromEntries(Object.entries(told).sort()), null, 1))
console.log(`${checks - failures.length}/${checks}`)
for (const f of failures) console.log('✖ ' + f)
process.exit(failures.length ? 1 : 0)

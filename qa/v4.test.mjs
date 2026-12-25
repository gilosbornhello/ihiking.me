// V4：目录拆成小摘要和 123 条详情，轻地形与原地形对得上。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { build } from 'vite'
import { directory, explicitMatch, rankListing, searchListing } from '../src/directory.ts'
import { at, trace } from '../src/model.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const raw = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const catalog = JSON.parse(raw('catalog.json'))
const grid = (b) => new Int16Array(new Uint8Array(b).slice().buffer)

let output
let files
before(async () => {
  const built = await build({ root, logLevel: 'silent', build: { write: false } })
  // 只留要查的几项，反例可以照着改一份。
  output = built.output.map(({ type, fileName, code, source, imports, dynamicImports, isEntry, isDynamicEntry }) => ({ type, fileName, code, source, imports, dynamicImports, isEntry, isDynamicEntry }))
  files = new Map(output.map((f) => [f.fileName, f.source ?? f.code]))
})
const json = (name) => JSON.parse(String(files.get(name)))

test('摘要一份、详情 123 份，详情与原目录逐项相同，只有登记的 11 条细分路线范围', () => {
  // V5 起全站统一四类范围。名单直接写在这里，不经过被测代码；原目录里这 11 条都写选段。
  const refined = new Map([
    ...['wufengshan', 'dingshan', 'chuishan', 'xishan', 'qionglong', 'ninghai', 'dayangrabbit'].map((id) => [id, '相关段']),
    ...['zhexi-tianchi', 'genglou-approach', 'luniao-approach', 'nanhuang'].map((id) => [id, '接驳段']),
  ])
  assert.equal(refined.size, 11)
  for (const id of refined.keys()) assert.equal(catalog.find((t) => t.id === id)?.coverage, '选段', id)

  const index = json('routes/index.json')
  assert.deepEqual(index.map((t) => t.id), catalog.map((t) => t.id))
  assert.equal([...files.keys()].filter((f) => /^routes\/.+\.json$/.test(f)).length, 124)
  const { rows } = json('audit/index.json')
  assert.deepEqual(rows.map((r) => r.id), catalog.map((t) => t.id))
  assert.equal([...files.keys()].filter((f) => /^audit\/.+\.json$/.test(f)).length, 124)
  const totals = { 全线: 0, 选段: 0, 相关段: 0, 接驳段: 0 }
  for (const [i, t] of catalog.entries()) {
    const detail = json(`routes/${t.id}.json`)
    const want = { ...t, coverage: refined.get(t.id) ?? t.coverage }
    for (const key of Object.keys(want)) assert.deepEqual(detail[key], want[key], t.id + ' ' + key)
    assert.ok(Object.hasOwn(index[i], 'coverage'), t.id + ' 摘要缺 coverage')
    for (const key of Object.keys(index[i])) assert.deepEqual(index[i][key], want[key], t.id + ' ' + key)
    // 实际构建的四处范围必须是同一个值。
    const row = json(`audit/${t.id}.json`)
    assert.equal(row.id, t.id)
    assert.deepEqual([detail.coverage, index[i].coverage, row.coverage, rows[i].coverage], Array(4).fill(want.coverage), t.id + ' 范围不一致')
    totals[detail.coverage]++
    const group = catalog.filter((x) => (x.country === '中国') === (t.country === '中国'))
    assert.deepEqual(detail.rank, [group.indexOf(t) + 1, group.length])
    assert.equal(index[i].profile, undefined)
  }
  assert.deepEqual(totals, { 全线: 23, 选段: 89, 相关段: 7, 接驳段: 4 })
  assert.ok(gzipSync(String(files.get('routes/index.json'))).length < 20000)
})
test('新入口不取完整目录，也不预取', () => {
  assert.doesNotMatch(String(files.get('index.html')), /catalog\.json/)
  for (const [name, text] of files)
    if (name.endsWith('.js')) assert.doesNotMatch(String(text), /catalog\.json/, name)
})
test('用摘要搜索，结果、顺序和唯一匹配与完整目录相同', () => {
  const index = json('routes/index.json')
  const words = ['九溪', '乌龙古道', '五峰山', '香港 麦理浩', '全景', '照片', '银杏', '虞山', '3D', '待补', '冰湖', '接驳段', '没有这个地方', ...catalog.map((t) => t.name)]
  const run = (trails, scope, q) => {
    const terms = q.toLowerCase().trim().split(/\s+/)
    const rows = directory(trails, new Set(['jiuxi']))(scope).filter((r) => searchListing(r, terms))
    rows.sort((a, b) => rankListing(b, q) - rankListing(a, q))
    return [rows.map((r) => r.trail?.id ?? r.classic.name), explicitMatch(rows, q)?.id]
  }
  for (const scope of ['全部', '中国', '江浙沪', '海外', '收藏'])
    for (const q of words) assert.deepEqual(run(index, scope, q), run(catalog, scope, q), scope + q)
})
test('轻地形上里程与原来相同，沿线高程接近，体积小', () => {
  for (const t of catalog) {
    const file = files.get(`routes/${t.id}.bin`)
    assert.ok(file, t.id)
    const all = grid(file)
    const n = 160
    assert.equal(all.length, n * n + 96 * 96)
    assert.ok(file.length < 72000)
    const { points } = JSON.parse(raw(`tracks/${t.id}.json`))
    const fine = trace(points, t, grid(raw(`terrain/${t.id}.bin`)))
    const light = trace(points, { ...t, samples: n, step: t.size / (n - 1) }, all.subarray(0, n * n))
    assert.ok(Math.abs(fine.at(-1).distance - light.at(-1).distance) < 0.01, t.id)
    for (const f of [0, 0.13, 0.5, 0.87, 1]) {
      const [a, b] = [at(fine, f), at(light, f)]
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) * t.size < 0.01, `${t.id} ${f}`)
      assert.ok(Math.abs(a.altitude - b.altitude) < Math.max(40, (t.max - t.min) * 0.05), `${t.id} ${f} ${a.altitude} ${b.altitude}`)
    }
  }
})
test('封闭公告的全文跟着当条路线走，首屏脚本里只有短字段', () => {
  const list = JSON.parse(readFileSync(new URL('../data/closures.json', import.meta.url)))
  const entry = output.find((f) => f.isEntry).code
  for (const c of list) {
    assert.ok(!entry.includes(c.note) && !entry.includes(c.url), c.id)
    assert.ok(entry.includes(c.what) && json(`routes/${c.id}.json`).closures.some((x) => x.note === c.note && x.source === c.source && x.url === c.url && x.checked === c.checked), c.id)
  }
  for (const t of catalog) if (!list.some((c) => c.id === t.id)) assert.equal('closures' in json(`routes/${t.id}.json`), false, t.id)
})
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
const lines = (main, word) => main.split('\n').filter((line) => line.includes(word)).length
const walksWindow = {
  what: '走法弹窗',
  file: 'choices',
  style: /\.walks ?\{/,
  limit: 3000,
  // 动态载入写在顶层也会一打开就取。源码里它只在 openWalks 里，openWalks 只在点击处理里调用。
  clicked(main) {
    const opener = /^async function openWalks\([\s\S]*?^\}/m.exec(main)?.[0] ?? ''
    const click = /^document\.addEventListener\('click', [\s\S]*?^\}\)/m.exec(main)?.[0] ?? ''
    return opener.includes(`import('./choices')`) && lines(main, './choices') === 1 &&
      click.includes('else if (b.dataset.spot) void openWalks(b.dataset.spot)') && lines(main, 'openWalks') === 2
  },
}
// 「发现下一站」还有自己的地址，但带路线的地址（包括分享页和照片链接）从不打开它。
const findWindow = {
  what: '发现窗口',
  file: 'discover',
  style: /\.finder ?\{/,
  limit: 8000,
  clicked(main) {
    const part = (start) => new RegExp('^' + start + '[\\s\\S]*?^\\}', 'm').exec(main)?.[0] ?? ''
    const opener = part('async function openFind\\(')
    return part('function isFind\\(').includes("return q.get('find') === '1' && !q.has('trail')") &&
      opener.includes(`import('./discover')`) && opener.includes("get('/find.json')") &&
      main.split('./discover').length === 3 && main.includes("import type { Found } from './discover'") &&
      lines(main, '/find.json') === 1 &&
      part('async function start\\(').includes('const finding = isFind(link)\n    if (finding) void openFind()') &&
      main.includes('if (isFind(link)) {\n    clearAway()\n    return void openFind()') &&
      part('function run\\(').includes("case 'find': {") && part('function run\\(').includes('if (!again || !here) void openFind(!here)') && lines(main, 'openFind') === 4
  },
}
// 清单、搜索和说明类窗口。点了按钮（fill 和 action）、要求打开清单又不带路线的地址，会马上取。
// 此外 stock 在地图画好、页面空闲后先取好，它只在 select 画完地图之后调用，不影响第一眼。
// 照片链接打开时不画地图，所以看照片时也不会取。这一份的大小另列，见「空闲后再取多少」。
const listWindow = {
  what: '清单窗口',
  file: 'library',
  style: /\.library \.search-line/,
  limit: 16000,
  clicked(main) {
    const part = (start) => new RegExp('^' + start + '[\\s\\S]*?^\\}', 'm').exec(main)?.[0] ?? ''
    const begin = part('async function start\\(')
    const photos = begin.indexOf('if (photosFirst(params, initial.trail)) return void (await openPhotos(initial.trail, params, notes))')
    const list = begin.indexOf('} else if (initial.list && !notes.length) openIndex(initial.classics)')
    // fill 的每个调用都在清单函数、点击处理或地球选点的回调里。
    const inside = ['function restoreList\\(', 'function openIndex\\(', 'async function view\\(', 'function run\\('].map(part)
    const calls = (text) => text.split(/\bfill\(/).length - 1
    const spare = part('function stock\\(')
    const drawn = part('async function select\\(')
    return spare.includes("if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 3000 })\n  else setTimeout(load, 1000)") &&
      spare.includes('const load = () => void Promise.all([loadWindows(), whole || everything()]).catch(() => {})') &&
      main.split(/\bstock\(/).length === 3 && drawn.includes("    current = t\n    paint(t)\n    // A map that came after its viewer is already at its place.\n    if (stage.position) stage.seek(stage.position)\n    status.hidden = true\n    dismissCard()\n    stock()\n") &&
      main.includes("const loadWindows = async () => (windows ??= await import('./library'))") &&
      main.split('./library').length === 3 && main.includes("type Windows = typeof import('./library')") &&
      lines(main, 'loadWindows') === 5 && part('function fill\\(').includes('const w = await loadWindows()') &&
      part('function action\\(').includes("if (name === 'list' || name in areas) void loadWindows().catch(() => {})") &&
      begin.includes("if (!link.has('trail') && ['collection', 'province', 'city'].some((key) => link.has(key)))\n      void loadWindows().catch(() => {})") &&
      photos > 0 && list > photos && lines(main, 'openIndex(') === 4 && lines(main, 'restoreList(') === 3 &&
      part('function readRoute\\(').includes('const list = !selected && (') &&
      inside.every((text) => calls(text) > 0) && inside.reduce((n, text) => n + calls(text), 0) === calls(main) - 1
  },
}
// 下面每一项都成立才返回它的完整文件名，否则报错，不能从首屏里扣除。
function clickOnly(output, main, part = walksWindow) {
  const { what } = part
  const own = output.filter((f) => new RegExp(`(^|/)${part.file}\\b`).test(f.fileName))
  assert.equal(own.length, 1, what + '应当只有一个文件：' + own.map((f) => f.fileName))
  const [file] = own
  assert.match(file.fileName, new RegExp(`^assets/${part.file}-[\\w-]+\\.js$`))
  assert.ok(file.type === 'chunk' && file.isDynamicEntry && !file.isEntry, what + '应当是动态入口')
  assert.match(file.code, part.style, what + '的脚本里没有样式')
  const weight = gzipSync(file.code).length
  assert.ok(weight <= part.limit, `${what}自己超过 ${part.limit} 字节：` + weight)

  const name = file.fileName.slice('assets/'.length)
  const call = new RegExp(`\\bimport\\(\\s*["'\`]\\./${name.replace('.', '\\.')}["'\`]\\s*\\)`, 'g')
  let pages = 0
  let calls = 0
  for (const f of output) {
    if (f === file) continue
    const text = f.code ?? (typeof f.source === 'string' ? f.source : '')
    const named = text.split(name).length - 1
    if (f.fileName.endsWith('.html')) {
      pages++
      assert.equal(named, 0, f.fileName + ` 网页引用了${what}`)
      continue
    }
    if (f.type === 'chunk') assert.ok(!f.imports.includes(file.fileName), f.fileName + ` 静态引用了${what}`)
    // 除了 import() 这一种写法，别处一次都不能提到，预加载清单也算。
    const asked = text.match(call)?.length ?? 0
    assert.equal(named, asked, f.fileName + ` 在 import() 之外的别处提到了${what}`)
    assert.ok(!asked || f.isEntry, f.fileName + ` 载入了${what}，只能由主脚本载入`)
    calls += asked
  }
  assert.equal(pages, 124, '网页数不对')
  assert.equal(calls, 1, `载入${what}的地方只能有一处`)

  assert.ok(part.clicked(main), what + '只能在点击后载入')
  return file.fileName
}
for (const part of [walksWindow, findWindow, listWindow]) test(part.what + '只要可能被首屏带上，就不能从下载量里扣除', () => {
  const own = clickOnly(output, main, part)
  const name = own.slice('assets/'.length)
  const change = (pick, edit) => {
    let n = 0
    const list = output.map((f) => (pick(f) ? (n++, { ...f, ...edit(f) }) : f))
    assert.equal(n, 1, '反例没有改到文件')
    return list
  }
  const at = (path, edit) => change((f) => f.fileName === path, edit)
  const chunk = (start, edit) => change((f) => f.type === 'chunk' && f.fileName.startsWith('assets/' + start), edit)
  const head = (tag) => (f) => ({ source: f.source.replace('</head>', () => tag + '</head>') })
  const cases = [
    ['首页预加载', at('index.html', head(`<link rel="modulepreload" href="/${own}">`)), /网页引用/],
    ['一张分享页预取', at('r/jiuxi/index.html', head(`<link rel="prefetch" href="/${own}">`)), /网页引用/],
    ['分享页直接带脚本', at('r/west-lake/index.html', head(`<script type="module" src="/${own}"></script>`)), /网页引用/],
    ['少查一张分享页', output.filter((f) => f.fileName !== 'r/jiuxi/index.html'), /网页数/],
    ['主脚本静态引用', chunk('index-', (f) => ({ imports: [...f.imports, own] })), /静态引用/],
    ['照片窗口的代码里静态引用', chunk('real-', (f) => ({ code: `import"./${name}";` + f.code })), /别处提到/],
    ['随别的模块预加载', chunk('index-', (f) => ({ code: f.code.replace('m.f=[', () => `m.f=["${own}",`) })), /别处提到/],
    ['照片窗口也动态载入', chunk('real-', (f) => ({ code: f.code + `;import("./${name}")`, dynamicImports: [...f.dynamicImports, own] })), /只能由主脚本/],
    ['主脚本载入两处', chunk('index-', (f) => ({ code: f.code + `;import("./${name}")` })), /只能有一处/],
    ['多出一个同名开头的脚本', [...output, { type: 'chunk', fileName: `assets/${part.file}-extra.js`, code: '', imports: [], dynamicImports: [] }], /只有一个文件/],
    ['样式拆成另一个文件', [...output, { type: 'asset', fileName: `assets/${part.file}-AAAAAAAA.css`, source: '.x{}' }], /只有一个文件/],
    ['脚本里没有样式', at(own, (f) => ({ code: f.code.replaceAll('.walks', '.other').replaceAll('.finder', '.other').replaceAll('.library', '.other') })), /没有样式/],
    ['弹窗自己太大', at(own, (f) => ({ code: f.code + Array.from({ length: 3000 }, (_, i) => (i * 7919).toString(36)).join() })), new RegExp(part.what + '自己')],
    ['一打开就载入', output, /只能在点击/, main + "\nvoid openWalks('west-lake')\nvoid openFind()\nvoid loadWindows()\n"],
    ['不经点击直接取脚本', output, /只能在点击/, main + `\nvoid import('./${part.file}')\n`],
    ...(part === findWindow ? [['带路线的地址也打开', output, /只能在点击/, main.replace(" && !q.has('trail')", '')]] : []),
    ...(part === listWindow ? [
      ['带路线的地址也先取', output, /只能在点击/, main.replace("!link.has('trail') && [", '[')],
      ['选好路线的地址也打开清单', output, /只能在点击/, main.replace('const list = !selected && (', 'const list = (')],
      ['一打开就预取', output, /只能在点击/, main + '\nstock()\n'],
      ['地图没画好就预取', output, /只能在点击/, main.replace("  status.textContent = '正在载入地形…'\n", (s) => s + '  stock()\n')],
      ['不等空闲就预取', output, /只能在点击/, main.replace("requestIdleCallback(load, { timeout: 3000 })", 'load()')],
      ['预取失败会报错', output, /只能在点击/, main.replace('whole || everything()]).catch(() => {})', 'whole || everything()])')],
      ['一打开就开说明', output, /只能在点击/, main + "\nfill('information', (w) => w.information(current))\n"],
    ] : []),
  ]
  const passed = cases.filter(([, list, why, source = main]) => {
    try {
      clickOnly(list, source, part)
      return true
    } catch (e) {
      assert.match(e.message, why)
      return false
    }
  })
  assert.deepEqual(passed.map(([what]) => what), [], '这些情况没有被拒绝')
})
test('每张照片都有清楚的手机版，任何照片链接的下载量都在上限内', async () => {
  const size = (name) => gzipSync(String(files.get(name))).length
  // 入口页、全部脚本和样式、西文字体，一律按最坏情况算进来。
  // 「我的形象」和「智能成片」点了才载入。先确认首页和照片窗口都没有直接引用它们。
  const lazy = [...files.keys()].filter((name) => /^assets\/(film|studio)-/.test(name))
  assert.ok(lazy.length >= 3)
  for (const [name, text] of files)
    if (/^(index\.html|r\/.+\.html|assets\/(index|real|hosted)-.+\.js)$/.test(name))
      for (const file of lazy) assert.doesNotMatch(String(text), new RegExp(`(from|import)\\s*["']\\./${file.slice(7)}|(src|href)="/${file}`), name)
  // 走法弹窗、「发现下一站」和清单窗口也是点了才载入。只扣除通过 clickOnly 全部检查的那三个文件，按完整文件名比较。
  const later = [clickOnly(output, main), clickOnly(output, main, findWindow), clickOnly(output, main, listWindow)]
  const code = [...files].filter(([name]) => /^assets\/(?!planet|hosted|film|studio).*\.(js|css)$/.test(name) && !later.includes(name)).reduce((n, [name]) => n + size(name), 0)
  const font = [...files].find(([name]) => /manrope-latin-wght.*woff2$/.test(name))[1].length
  const seen = new Set()
  for (const t of catalog.filter((t) => t.photoCount)) {
    const shots = JSON.parse(raw(`views/${t.id}.json`))
    const small = shots.map((s) => raw(s.src.slice(1).replace('views/', 'views/small/')).length)
    for (const [i, s] of shots.entries()) {
      const name = s.src.slice(1).replace('views/', 'views/mobile/')
      const file = files.get(name)
      assert.ok(file, name)
      // 390 宽的屏上最多露出 5 张缩略图，另加每个请求约 400 字节的响应头。
      const strip = Math.max(...small.map((_, a) => small.slice(a, a + 5).reduce((n, x) => n + x, 0)))
      const total = size(`r/${t.id}/index.html`) + code + font + size(`routes/${t.id}.json`) + gzipSync(raw(`views/${t.id}.json`)).length + strip + 20 * 400 + file.length
      assert.ok(total <= 500000, `${t.id} ${i + 1} ${total}`)
      if (seen.has(name)) continue
      seen.add(name)
      const [a, b] = await Promise.all([sharp(raw(s.src.slice(1))).metadata(), sharp(file).metadata()])
      assert.equal(b.format, 'webp')
      assert.ok(Math.abs(a.width / a.height - b.width / b.height) < 0.01, name)
      // 不能拿缩略图充数：原图够大时，照片至少 890×600，全景至少 1780×890。
      const [long, short] = s.kind === 'sphere' ? [1780, 890] : [890, 600]
      assert.ok(Math.max(b.width, b.height) >= Math.min(long, Math.max(a.width, a.height)) && Math.min(b.width, b.height) >= Math.min(short, a.width, a.height), `${name} ${b.width}×${b.height}`)
    }
  }
  assert.equal(seen.size, 129)
})
// 首屏上限不含这一份，所以在这里明写出来，并另设上限。
test('空闲后再取多少：窗口脚本和路线摘要，另设上限', () => {
  const sheet = clickOnly(output, main, listWindow)
  const weigh = (name) => gzipSync(String(files.get(name))).length
  const [script, index] = [weigh(sheet), weigh('routes/index.json')]
  console.log(`首屏之后，空闲时再取 ${script + index} 字节：窗口脚本 ${script}，路线摘要 ${index}（首页打开时已取，不重复）`)
  assert.ok(script + index <= 34000, `${script} + ${index}`)
})

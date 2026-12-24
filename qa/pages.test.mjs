// 123 个静态分享页逐页对照。期望值见 expected.mjs。
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { audit, disk } from '../scripts/audit.ts'
import { coverageOf } from '../src/directory.ts'
import * as stations from '../src/stations.ts'
import { ends, expected, low, oneway, trails, shutLine, vague } from './expected.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const attribute = (html, pattern) => {
  const found = [...html.matchAll(pattern)].map((m) => m[1])
  assert.equal(found.length, 1, String(pattern))
  return found[0]
}
const meta = (html, name) => attribute(html, new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)">`, 'g'))
const assets = (html) => html.match(/<(?:script|link)\b[^>]*>/g)

let pages, main, files, code
before(async () => {
  const { output } = await build({ root, logLevel: 'silent', build: { write: false } })
  files = new Map(output.map((f) => [f.fileName, String(f.source ?? '')]))
  code = output.map((f) => f.code ?? '').join('\n')
  main = files.get('index.html')
  pages = new Map([...files].filter(([name]) => name.startsWith('r/')))
})

test('目录 123 条路线各有一页，不多不少', () => {
  assert.equal(trails.length, 123)
  assert.deepEqual([...pages.keys()].sort(), trails.map((t) => `r/${t.id}/index.html`).sort())
  assert.deepEqual(trails.filter((t) => t.peak - t.low < 50).map((t) => t.id).sort(), [...low].sort())
})
test('标题、说明、封面和卡片逐页与路线数据相符', () => {
  for (const t of trails) {
    const html = pages.get(`r/${t.id}/index.html`)
    const want = expected(t)
    const about = (shutLine[t.id] ? shutLine[t.id] + '。' : '') + want.gap + '。仅供预览，不能用于导航。'
    assert.equal(attribute(html, /<title>([^<]*)<\/title>/g), want.title)
    assert.equal(meta(html, 'description'), about, t.id)
    assert.equal(meta(html, 'robots'), 'noindex')
    assert.equal(meta(html, 'og:title'), want.title)
    assert.equal(meta(html, 'og:description'), about)
    assert.equal(meta(html, 'og:url'), `https://ihiking.me/r/${t.id}/`)
    assert.equal(meta(html, 'og:image'), `https://ihiking.me/covers/${t.id}.jpg`)
    assert.equal(meta(html, 'twitter:card'), 'summary_large_image')
    assert.ok(existsSync(new URL(`../public/covers/${t.id}.jpg`, import.meta.url)), t.id)
    assert.doesNotMatch(html, /\/views\/|\.webp/, '不能用沿途照片')
  }
  const jiuxi = pages.get('r/jiuxi/index.html')
  assert.ok(jiuxi.includes('<title>九溪十八涧 · 本段 1.7 km · 爬升约 88 m</title>'))
  assert.equal(meta(jiuxi, 'description'), '没有实拍最长一段 0.53–0.81 km。仅供预览，不能用于导航。')
})
test('不运行脚本也能读到全部说明，起终点不知道就写未知', () => {
  for (const t of trails) {
    const html = pages.get(`r/${t.id}/index.html`)
    const card = attribute(html, /(<section id="card"[\s\S]*?<\/section>)/g)
    assert.doesNotMatch(card.match(/<section[^>]*>/)[0], /hidden|aria-hidden/)
    const words = card.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    const want = expected(t)
    const [from, to] = ends[t.id] ?? ['未知', '未知']
    for (const text of [t.name, `起点 ${from}`, `终点 ${to}`, `本段里程 ${(t.length / 1000).toFixed(1)} km`, vague.includes(t.id) ? '估算爬升 未知' : `估算爬升 约 ${t.ascent.toLocaleString('en-US')} m`, want.gap, '仅供预览，不能用于导航'])
      assert.ok(words.includes(text), `${t.id} 缺「${text}」：${words}`)
  }
})
test('待核标记：123 张卡片、路线详情和来源按钮都与重新核对的结果一致', () => {
  // 重新读原始文件核对一遍，不用构建产物里的报告。
  const { rows } = audit(disk(new URL('../', import.meta.url)))
  assert.equal(rows.length, 123)
  const ranges = new Set()
  for (const { id, doubts } of rows) {
    const t = trails.find((t) => t.id === id)
    const html = pages.get(`r/${id}/index.html`)
    const range = attribute(html, /<dt>范围<\/dt> <dd>([^<]*)<\/dd>/g)
    assert.equal(range, coverageOf(t) + (doubts.length ? ' · 待核' : ''), id)
    const detail = JSON.parse(files.get(`routes/${id}.json`))
    assert.equal(detail.doubtful, doubts.length ? true : undefined, id)
    const button = stations.sourcesButton(detail)
    const label = button.replace(/<[^>]+>/g, '')
    assert.equal(label, `${coverageOf(t)} · ${doubts.length ? '待核' : '来源'}`, id)
    assert.match(button, /^<button data-act="sources" /)
    const without = html.match(/<noscript>[\s\S]*?<\/noscript>/g).join()
    if (!doubts.length) {
      assert.doesNotMatch(html + button, /待核|已核|安全|实地/, id)
      continue
    }
    ranges.add(coverageOf(t))
    // 读屏名称以看得见的字开头，并说明点开能看到什么。
    assert.ok(button.includes(`aria-label="${label}，查看待核原因与来源"`), button)
    // 不运行脚本也能读到具体原因，并说明这不是实地核验。
    for (const text of doubts) assert.ok(without.includes(text), id + text)
    assert.match(without, /自动核对.*未经实地核验/)
  }
  assert.ok(ranges.size >= 3, [...ranges].join())
  // 报告只按条取用，脚本里没有名单，也没有原因。
  assert.doesNotMatch(code, /可能是崖壁、栈道或桥面附近/)
})
test('8 条不含返程的路线，静态卡片写的是原话', () => {
  for (const [id, [words]] of Object.entries(oneway))
    assert.equal(attribute(pages.get(`r/${id}/index.html`), /<dt>返程<\/dt> <dd>([^<]*)<\/dd>/g), words, id)
  assert.match(pages.get('r/hugouya/index.html'), /<dt>返程<\/dt> <dd>未知<\/dd>/)
})
test('与主入口用完全相同的资源，都是根绝对地址，没有内联脚本和 base', () => {
  assert.ok(assets(main).some((tag) => tag.startsWith('<script')))
  assert.equal(pages.size, 123)
  for (const [name, html] of pages) {
    assert.deepEqual(assets(html), assets(main), name)
    for (const [, url] of html.matchAll(/\b(?:src|href)="([^"]*)"/g)) assert.match(url, /^\/(?!\/)/, name)
    for (const [, body] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) assert.equal(body.trim(), '')
    assert.doesNotMatch(html, /<base\b|\son\w+=|javascript:/i, name)
  }
  assert.doesNotMatch(main, /id="card"|noindex/)
})

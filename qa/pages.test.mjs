// 123 个静态分享页逐页对照。期望值见 expected.mjs。
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { ends, expected, low, trails } from './expected.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const attribute = (html, pattern) => {
  const found = [...html.matchAll(pattern)].map((m) => m[1])
  assert.equal(found.length, 1, String(pattern))
  return found[0]
}
const meta = (html, name) => attribute(html, new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)">`, 'g'))
const assets = (html) => html.match(/<(?:script|link)\b[^>]*>/g)

let pages, main
before(async () => {
  const { output } = await build({ root, logLevel: 'silent', build: { write: false } })
  const files = new Map(output.map((f) => [f.fileName, String(f.source ?? '')]))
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
    const about = want.gap + '。仅供预览，不能用于导航。'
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
    for (const text of [t.name, `起点 ${from}`, `终点 ${to}`, `本段里程 ${(t.length / 1000).toFixed(1)} km`, low.includes(t.id) ? '估算爬升 未知' : `估算爬升 约 ${t.ascent.toLocaleString('en-US')} m`, want.gap, '仅供预览，不能用于导航'])
      assert.ok(words.includes(text), `${t.id} 缺「${text}」：${words}`)
  }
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

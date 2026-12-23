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

let files
before(async () => {
  const { output } = await build({ root, logLevel: 'silent', build: { write: false } })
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
test('每张照片都有清楚的手机版，任何照片链接的下载量都在上限内', async () => {
  const size = (name) => gzipSync(String(files.get(name))).length
  // 入口页、全部脚本和样式、西文字体，一律按最坏情况算进来。
  // 「我的形象」和「智能成片」点了才载入。先确认首页和照片窗口都没有直接引用它们。
  const lazy = [...files.keys()].filter((name) => /^assets\/(film|studio)-/.test(name))
  assert.ok(lazy.length >= 3)
  for (const [name, text] of files)
    if (/^(index\.html|r\/.+\.html|assets\/(index|real|hosted)-.+\.js)$/.test(name))
      for (const file of lazy) assert.doesNotMatch(String(text), new RegExp(`(from|import)\\s*["']\\./${file.slice(7)}|(src|href)="/${file}`), name)
  const code = [...files].filter(([name]) => /^assets\/(?!planet|hosted|film|studio).*\.(js|css)$/.test(name)).reduce((n, [name]) => n + size(name), 0)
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

// 路线范围只有一种说法：摘要、详情、清单筛选、体检和来源按钮都用同样的四类。
// public/catalog.json 保留旧的两类，新旧数据混着加载，清单也一样。
// 只替换浏览器的空壳，运行的是真正的清单代码。离线运行，不构建。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { audit, disk } from '../scripts/audit.ts'
import { brief, detail } from '../src/routes.ts'

registerHooks({
  load: (url, context, next) =>
    url.split('?')[0].endsWith('.css') ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, context),
})
const catalog = JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url)))
// 名单直接写在这里，不经过被测代码。
const related = ['wufengshan', 'dingshan', 'chuishan', 'xishan', 'qionglong', 'ninghai', 'dayangrabbit']
const approach = ['zhexi-tianchi', 'genglou-approach', 'luniao-approach', 'nanhuang']
const special = [...related, ...approach].sort()
const want = (t) => (approach.includes(t.id) ? '接驳段' : related.includes(t.id) ? '相关段' : t.coverage)
const tally = (list) => list.reduce((sum, name) => ({ ...sum, [name]: (sum[name] ?? 0) + 1 }), {})
const totals = { 全线: 23, 选段: 89, 相关段: 7, 接驳段: 4 }

const index = catalog.map((t) => brief(t))
const details = catalog.map((t) => JSON.parse(JSON.stringify(detail(t, catalog, 1, false))))

test('旧目录仍是原来的两类，生成摘要和详情不改动它', () => {
  assert.deepEqual(tally(catalog.map((t) => t.coverage)), { 全线: 23, 选段: 100 })
  assert.deepEqual(catalog, JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url))))
})
for (const [name, list] of [['摘要', index], ['详情', details]])
  test(`${name} 123 条都写四类范围，其余字段与旧目录相同`, () => {
    assert.equal(list.length, 123)
    const wrong = list.filter((t, i) => t.coverage !== want(catalog[i])).map((t) => `${t.id} ${t.coverage}`)
    assert.deepEqual(wrong, [])
    assert.deepEqual(tally(list.map((t) => t.coverage)), totals)
    for (const [i, t] of list.entries())
      for (const key of Object.keys(t))
        if (key !== 'coverage' && key in catalog[i]) assert.deepEqual(t[key], catalog[i][key], `${t.id} ${key}`)
  })
test('123 条的摘要、详情与逐条体检的范围一致', () => {
  const { rows } = audit(disk(new URL('../', import.meta.url)))
  assert.equal(rows.length, 123)
  const of = (list) => Object.fromEntries(list.map((t) => [t.id, t.coverage]))
  assert.deepEqual(of(index), of(rows))
  assert.deepEqual(of(details), of(rows))
})

function shell() {
  const nodes = {}
  return {
    style: {}, dataset: {}, value: '', innerHTML: '', outerHTML: '<svg></svg>', textContent: '', selectedOptions: [], scrollTop: 0,
    querySelector: (s) => (nodes[s] ??= shell()),
    querySelectorAll: () => [],
    setAttribute() {}, appendChild() {}, addEventListener() {}, showModal() {}, focus() {},
  }
}
// 按给定的筛选打开清单，读出列出来的路线。
async function shown(trails, filter) {
  globalThis.document = Object.assign(shell(), { createElementNS: shell })
  const { library } = await import('../src/library.ts')
  const back = { scope: '全部', q: '', province: '', city: '', filter, sort: 'default', scenic: false, scroll: 0 }
  library(trails, trails[0], new Set(), '全部', undefined, false, '', '', back)
  const html = document.querySelector('.results').innerHTML
  const ids = [...html.matchAll(/ data-id="([^"]+)"/g)].map((m) => m[1])
  assert.equal(document.querySelector('.summary span').textContent, ids.length + (html.match(/class="pending"/g) ?? []).length + ' 条')
  return { html, ids, ranges: tally([...html.matchAll(/ data-coverage="([^"]+)"/g)].map((m) => m[1])) }
}
const renamed = catalog.map((t) => ({ ...t, coverage: want(t) }))
const loads = {
  旧目录: catalog,
  四类数据: renamed,
  摘要: index,
  详情: details,
  新旧混合: catalog.map((t, i) => (i % 2 ? t : renamed[i])),
  '新旧混合（对调）': catalog.map((t, i) => (i % 2 ? renamed[i] : t)),
  摘要里并入详情: index.map((t, i) => (i % 3 ? t : Object.assign({ ...t }, details[i]))),
}
for (const [name, trails] of Object.entries(loads))
  test(`清单筛选（${name}）：11 条只在「相关与接驳段」，其余 112 条在「徒步路线」`, async () => {
    const some = await shown(trails, 'related')
    assert.deepEqual([...some.ids].sort(), special)
    assert.deepEqual(some.ranges, { 相关段: 7, 接驳段: 4 })
    const ready = await shown(trails, 'ready')
    assert.deepEqual(ready.ids.filter((id) => special.includes(id)), [])
    assert.deepEqual(ready.ranges, { 全线: 23, 选段: 89 })
    assert.deepEqual((await shown(trails, 'all')).ranges, totals)
  })
test('清单每一行的文字，新旧数据完全相同，对应的清单名不会丢', async () => {
  for (const filter of ['all', 'classic', 'related']) {
    const { html } = await shown(catalog, filter)
    assert.match(html, /class="also"/)
    for (const [name, trails] of Object.entries(loads)) assert.equal((await shown(trails, filter)).html, html, `${name} ${filter}`)
  }
})

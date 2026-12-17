import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverageOf, directory, localRoutes, searchListing } from '../src/directory.ts'
import { ground } from '../src/footpath.ts'
import { expected } from './walk.mjs'

const read = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url)))
const trails = read('public/catalog.json')
const from = directory(trails, new Set())

test('江浙经典清单 58 项逐一关联对应省份的路线，地区索引无重复或遗漏', () => {
  const source = read('data/classics.json')
  const items = from('江浙沪')
  const compiled = items.filter((row) => row.classic)
  assert.equal(source.filter((c) => c.region === '浙江').length, 31)
  assert.equal(source.filter((c) => c.region === '江苏').length, 27)
  assert.deepEqual(compiled.map((row) => row.classic.name).sort(), source.map((c) => c.name).sort())
  assert.equal(new Set(source.map((c) => c.track)).size, source.length)
  assert.equal(compiled.filter((row) => row.trail).length, source.length)
  for (const { trail: t, classic: c } of compiled) {
    assert.equal(t.id, c.track)
    assert.equal(t.region, c.region)
  }
  for (const [scope, ids] of [
    ['全部', expected.all],
    ['中国', expected.china],
    ['海外', expected.world],
    ['江浙沪', expected.regional],
  ]) {
    assert.deepEqual(from(scope).map((row) => row.trail?.id).sort(), ids, scope)
  }
  assert.deepEqual(localRoutes(trails).map((t) => t.id).sort(), expected.regional)
})
test('按地区和别名检索，五峰山短环只作为地图线的相关段', () => {
  const first = localRoutes(trails).slice(0, 6)
  assert.deepEqual(
    first.map((t) => t.id),
    ['wufengshan', 'xiongying', 'jiuxi', 'baizhangling', 'xingmeijian', 'taizijian'],
  )
  for (const name of ['五峰山', '雄鹰线', '九溪十八涧', '百丈岭', '杏梅尖', '太子尖'])
    assert.ok(from('全部').some((row) => row.trail && searchListing(row, ['江浙沪', name])))
  const matches = from('江浙沪').filter((row) => searchListing(row, ['五峰山中国地图线']))
  assert.deepEqual(matches.map((row) => row.trail.id), ['wufengshan'])
  assert.equal(coverageOf(matches[0].trail), '相关段')
  assert.ok(searchListing(matches[0], ['白象湾', '相关段']))
})
test('模拟一条缺失的轨迹，清单保留待补项，地图只收录有效路线', () => {
  const available = trails.filter((t) => t.id !== 'wufengshan')
  const missing = directory(available, new Set())
  for (const scope of ['全部', '中国', '江浙沪']) {
    const waiting = missing(scope).filter((row) => !row.trail)
    assert.deepEqual(waiting.map((row) => row.classic.name), ['五峰山中国地图线'])
    assert.ok(searchListing(waiting[0], ['五峰山', '待补']))
  }
  assert.ok(missing('海外').every((row) => row.trail))
  assert.ok(!localRoutes(available).some((t) => t.id === 'wufengshan'))
})
test('第一视角的地面高度与地形三角面一致', () => {
  const data = new Int16Array([0, 10, 20, 100])
  assert.equal(ground(data, 2, 0, 0), 15)
  assert.equal(ground(data, 2, 0.25, 0.25), 57.5)
  assert.equal(ground(data, 2, -0.25, -0.25), 7.5)
  assert.equal(ground(data, 2, 0.5, 0.5), 100)
})

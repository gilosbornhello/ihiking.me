// V7 高程更换：换源的路线、改后的数字、说明文字，以及「已核对」登记随文件失效。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const text = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const read = (name) => JSON.parse(text(name))
const catalog = read('public/catalog.json')
const trail = (id) => catalog.find((t) => t.id === id)
const slope = ({ profile, length }) => Math.max(...profile.slice(1).map((h, i) => (Math.abs(h - profile[i]) * 200) / length))

const glo = ['wudang', 'songshan', 'qingdao', 'suzhou-creek', 'tianmu-dashuwang', 'zhangli', 'qingliangfeng', 'chuishan', 'huishan-flower', 'qingshanhu', 'yixing-longji']
test('十一条路线的近景和远景都用 GLO-30，署名文件逐条写明', () => {
  const credits = text('public/terrain/credits.txt')
  for (const id of glo) {
    for (const folder of ['terrain', 'horizon']) assert.deepEqual(read(`public/${folder}/${id}.json`).sources, ['Copernicus DEM GLO-30'], folder + id)
    assert.ok(credits.includes(trail(id).name), id)
  }
})
test('原来的假高低没有了', () => {
  assert.ok(trail('chuishan').peak >= 240, '圌山塔旁')
  assert.ok(trail('huishan-flower').peak >= 325, '三茅峰 328.98 m')
  assert.ok(trail('suzhou-creek').low >= 0 && trail('qingdao').low >= 0, '水边不该在海平面以下')
  for (const id of ['wudang', 'zhangli', 'qingliangfeng', 'huishan-flower']) assert.ok(slope(trail(id)) < 1, id)
})
test('迷雾步道的近景用 USGS 1 m 高程，2.1 km 处不再有 127% 的假坡', () => {
  const near = read('public/terrain/yosemite.json')
  assert.deepEqual(near.sources.map((s) => s.split('/')[0]), ['3dep'])
  assert.match(near.source, /^https:\/\/elevation\.nationalmap\.gov\/.*\/ImageServer\/$/)
  assert.ok(slope(trail('yosemite')) < 0.8)
  assert.deepEqual(read('public/horizon/yosemite.json').sources.map((s) => s.split('/')[0]), ['ned13'])
  assert.match(text('public/terrain/credits.txt'), /迷雾步道.*3DEP/)
})
test('圌山的说明只写路线本身，原表的地名疑问留在清单里', () => {
  for (const { description } of [trail('chuishan'), read('public/tracks/chuishan.json'), read('data/jiangsu2.json').find((t) => t.id === 'chuishan')])
    assert.equal(description, '从圌山东南山脚沿石阶登至报恩塔附近，山北是长江。仅收上山段。')
  assert.ok(text('scripts/jiangsu2.py').includes('山北是长江。仅收上山段。'))
  assert.match(read('data/classics.json').find((c) => c.track === 'chuishan').feature, /原地点待核/)
})

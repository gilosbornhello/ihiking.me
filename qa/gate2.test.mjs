import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { surroundOf } from '../src/directory.ts'
import { checkLink } from '../src/links.ts'
import { allStops, outlinksFor, stopsFor } from '../src/panoramas.ts'
import { trace } from '../src/model.ts'
import { coverage, facts, figures, indexOf, numberOf, photoId, spotOf } from '../src/stations.ts'

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const trails = read('public/catalog.json')
const registry = read('data/stations.json')
const views = (id) => read(`public/views/${id}.json`)
const check = (q) => checkLink(new URLSearchParams(q), trails)

test('站点编号登记与素材逐项一致，编号不重复', () => {
  assert.deepEqual(Object.keys(registry).slice(0, 4), ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo'])
  assert.deepEqual(Object.keys(registry).slice(4).sort(), trails.filter((t) => t.photoCount && !['jiuxi', 'xiongying'].includes(t.id)).map((t) => t.id).sort())
  for (const [id, { real, 360: spheres }] of Object.entries(registry)) {
    const photos = trails.find((t) => t.id === id).photoCount ? views(id) : []
    assert.deepEqual(real, photos.map((v) => [photoId(v.src), v.metres]))
    assert.deepEqual(spheres, allStops(id).map((s) => s.id))
    const all = [...real.map((r) => r[0]), ...spheres]
    assert.equal(new Set(all).size, all.length)
  }
})
test('旧序号和稳定编号指向同一站，显示顺序变了也不变', () => {
  const ids = registry.xiongying.real.map((r) => r[0])
  const shuffled = [...ids].reverse()
  ids.forEach((id, i) => {
    assert.equal(numberOf('xiongying', 'real', id), String(i + 1))
    for (const spot of [id, String(i + 1)]) {
      assert.equal(indexOf('xiongying', 'real', spot, ids), i)
      assert.equal(shuffled[indexOf('xiongying', 'real', spot, shuffled)], id)
    }
  })
  assert.equal(indexOf('xiongying', 'real', 'p1', ids), -1)
  assert.equal(indexOf('xiongying', 'real', null, ids), -1)
  // 没有登记编号的路线照旧用序号。
  assert.equal(spotOf('yubeng', 'p9', 7), '8')
  assert.equal(indexOf('yubeng', 'real', '2', ['a', 'b']), 1)
})
test('稳定编号的链接：有效的不提示，无效的和跨类型的明说', () => {
  for (const id of ['jiuxi', 'xiongying']) {
    for (const [spot] of registry[id].real) assert.equal(check(`trail=${id}&view=real&spot=${spot}`).notes.length, 0)
    for (const s of stopsFor(id)) assert.equal(check(`trail=${id}&view=360&spot=${s.id}`).notes.length, 0)
    for (const o of outlinksFor(id)) {
      const { clean, notes } = check(`trail=${id}&view=360&spot=${allStops(id)[o.number - 1].id}`)
      assert.match(notes[0].text, /是周边画面，不在路线上.*改为在原网站查看/)
      assert.equal(clean.toString(), 'trail=' + id)
    }
  }
  // 编号是内部用的，提示里不能出现。
  for (const q of ['jiuxi&view=real&spot=g1', 'jiuxi&view=360&spot=p56161781', 'jiuxi&view=real&spot=p1', 'jiuxi&spot=p1', 'xiongying&view=360&spot=y9', 'badu-ginkgo&view=360&spot=p56223472', 'yubeng&view=real&spot=p56223472', 'jiuxi&view=real&spot=p56223472&spot=p56223039']) {
    const { clean, notes } = check('trail=' + q)
    assert.equal(notes.length, 1, q)
    assert.doesNotMatch(notes[0].text, /[pgy]\d/, q)
    assert.match(notes[0].text, /找不到|没有沿途照片|没有替你选/, q)
    assert.equal(clean.get('spot'), null)
  }
})
test('改坏的站点编号不原样显示，正常的站次照旧写明', () => {
  for (const spot of ['P56223472', 'G1', 'p', 'p5622x', '56223472', ' p56223472', 'ｐ56223472', 'abc', '2.5', '1e0', '-1', '', '<b>', 'null'])
    for (const q of [`trail=jiuxi&view=real&spot=${encodeURIComponent(spot)}`, `trail=xiongying&view=360&spot=${encodeURIComponent(spot)}`, `trail=yubeng&view=real&spot=${encodeURIComponent(spot)}`]) {
      const { clean, notes } = check(q)
      assert.equal(notes.length, 1, q)
      if (spot.trim()) assert.ok(!notes[0].text.includes(spot.trim()), q + notes[0].text)
      assert.match(notes[0].text, /画面在这条路线上找不到.*没有替你换成别的画面|没有沿途照片/, q)
      assert.equal(clean.get('spot'), null)
    }
  assert.match(check('trail=jiuxi&view=real&spot=99').notes[0].text, /第 99 站不存在，本线现有 10 站/)
})
test('里程、爬升和缺口只有一份，路线页和实景窗口共用', () => {
  const of = (id) => figures(trails.find((t) => t.id === id))
  assert.deepEqual(of('jiuxi'), { length: '1.7', ascent: '88', gap: '0.53–0.81 km' })
  assert.deepEqual(of('xiongying'), { length: '10.9', ascent: '810', gap: '6.36–9.20 km' })
  // 没有缺口数据就不写，起伏很小的路线不写爬升。
  const blanc = trails.find((t) => t.id === 'mont-blanc')
  const edges = [0, ...views('mont-blanc').map((v) => v.metres), blanc.length]
  const [from, to] = edges.slice(1).map((b, i) => [edges[i], b]).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
  assert.equal(of('mont-blanc').gap, `${(from / 1000).toFixed(2)}–${(to / 1000).toFixed(2)} km`)
  assert.equal(of('badu-wulong').gap, '')
  assert.equal(of('qingshanhu').ascent, '')
  assert.doesNotMatch(facts(trails.find((t) => t.id === 'qingshanhu')), /爬升/)
  assert.match(facts(trails.find((t) => t.id === 'qingshanhu')), /没有实拍最长一段 [\d.]+–[\d.]+ km/)
  assert.doesNotMatch(facts(trails.find((t) => t.id === 'yubeng')), /没有实拍/)
})
test('同一参数写了两个不同的值时说明，相同的值不打扰', () => {
  const spot = check('trail=jiuxi&view=real&spot=3&spot=5&at=0.4')
  assert.equal(spot.clean.toString(), 'trail=jiuxi&at=0.4')
  assert.match(spot.notes[0].text, /两个不同的站点，没有替你选/)
  assert.equal(spot.notes.length, 1)
  assert.match(check('trail=jiuxi&view=real&spot=3&spot=5&spot=6').notes[0].text, /3 个不同的站点/)
  const at = check('trail=jiuxi&at=0.2&at=0.7')
  assert.equal(at.clean.toString(), 'trail=jiuxi&at=0.2')
  assert.match(at.notes[0].text, /两个不同的里程位置，现在用的是第一个“0.2”/)
  const same = check('trail=jiuxi&view=real&spot=3&spot=3')
  assert.equal(same.notes.length, 0)
  assert.equal(same.clean.toString(), 'trail=jiuxi&view=real&spot=3')
})
test('实拍空白由站点里程算出', () => {
  const of = (id) => coverage(id, trails.find((t) => t.id === id).length)
  assert.equal(of('jiuxi').gap, '0.53–0.81 km')
  assert.equal(of('xiongying').gap, '6.36–9.20 km')
  assert.equal(of('badu-wulong').empty, true)
  assert.equal(of('badu-ginkgo').empty, true)
  assert.equal(of('yubeng'), undefined)
})
test('平面图外围的说明只给画出外围地形的两条线', () => {
  const noted = trails.filter((t) => surroundOf(t.id))
  assert.deepEqual(noted.map((t) => t.id).sort(), ['badu-ginkgo', 'badu-wulong'])
  for (const t of noted) assert.equal(surroundOf(t.id), '外围为按高程绘制的地形示意，不是卫星影像')
})
test('八都岕两条线起点相同，对照线保留全部原始点', () => {
  const ids = ['badu-wulong', 'badu-ginkgo']
  const tracks = ids.map((id) => read(`public/tracks/${id}.json`).points)
  assert.deepEqual(tracks[0][0], tracks[1][0])
  ids.forEach((id, i) => {
    const t = trails.find((x) => x.id === id)
    const bin = (dir) => {
      const b = readFileSync(new URL(`../public/${dir}/${id}.bin`, import.meta.url))
      return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
    }
    const own = trace(tracks[i], t, bin('terrain'))
    const other = trace(tracks[1 - i], t, bin('terrain'), bin('horizon'))
    assert.deepEqual([own[0].x, own[0].z], [other[0].x, other[0].z])
    for (const [lon, lat] of tracks[1 - i]) {
      const x = ((lon - t.lon) * 111195 * Math.cos((t.lat * Math.PI) / 180)) / t.size
      const z = ((t.lat - lat) * 111195) / t.size
      assert.ok(other.some((p) => Math.hypot(p.x - x, p.z - z) < 1e-9), `${id} 缺少原始点`)
    }
    assert.ok(other.every((p) => Number.isFinite(p.altitude)))
  })
})

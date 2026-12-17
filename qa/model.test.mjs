import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { at, project, sample, stats, trace } from '../src/model.ts'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url))
const json = (file) => JSON.parse(read(file))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const near = (a, b, epsilon = 1e-8) => assert.ok(Math.abs(a - b) <= epsilon, `${a} ≠ ${b}`)
const catalog = json('public/catalog.json')

test('目录保留首批中国 50 条和海外样本，新增江浙沪，全部可追溯至唯一来源', () => {
  const china = json('data/china.json'),
    world = json('data/world.json')
  assert.equal(china.length, 50)
  assert.ok(china.every((t) => t.country === '中国'))
  assert.ok(world.length >= 12 && world.every((t) => t.country !== '中国'))
  const files = json('data/sources.json')
  assert.equal(new Set(files).size, files.length)
  for (const file of ['china', 'world', 'plan-aiguille']) assert.ok(files.includes(file), file)
  const sources = files.flatMap((file) => json('data/' + file + '.json'))
  const ids = (items) => items.map((t) => t.id).sort()
  for (const domestic of [true, false]) {
    const inGroup = (t) => (t.country === '中国') === domestic
    assert.deepEqual(ids(catalog.filter(inGroup)), ids(sources.filter(inGroup)))
  }
  assert.ok(catalog.some((t) => t.id === 'plan-aiguille' && t.country === '法国'))
  assert.equal(json('data/classics.json').length, 58)
  assert.equal(catalog.length, sources.length)
  for (const key of ['id', 'source', 'sha256']) {
    assert.equal(new Set(catalog.map((t) => t[key])).size, catalog.length, key)
  }
  const index = new Map(catalog.map((t) => [t.id, t]))
  for (const source of sources) {
    const { points, id, ...fields } = source
    assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/)
    const trail = index.get(id)
    assert.ok(trail, id)
    for (const [k, v] of Object.entries(fields)) assert.deepEqual(trail[k], v, id + ' ' + k)
    for (const k of ['name', 'country', 'region', 'place', 'description'])
      assert.ok(trail[k].trim(), id + ' ' + k)
    assert.match(trail.source, /^https:\/\/www\.openstreetmap\.org\/(relation|way)\/\d+$/)
    assert.equal(trail.license, 'ODbL-1.0')
    assert.equal(trail.crs, 'WGS84')
    assert.ok(['选段', '全线'].includes(trail.coverage))
    assert.deepEqual(json('public/tracks/' + id + '.json'), source, id)
    assert.equal(sha256(JSON.stringify(points)), trail.sha256, id)
  }
})

function checkGrid(layer, trail, samples, factor) {
  const prefix = 'public/' + layer + '/' + trail.id
  const grid = json(prefix + '.json')
  const bytes = read(prefix + '.bin')
  assert.equal(grid.samples, samples)
  assert.equal(bytes.byteLength, 2 * samples * samples)
  assert.equal(sha256(bytes), grid.sha256)
  assert.ok(grid.size > 0)
  near(grid.lon, trail.lon)
  near(grid.lat, trail.lat)
  near(grid.size, trail.size * factor)
  near(grid.step, grid.size / (samples - 1))
  assert.ok(grid.sources.length && Object.keys(grid.tiles).length)
  for (const hash of Object.values(grid.tiles)) assert.match(hash, /^[a-f0-9]{64}$/)
  const data = new Int16Array(samples * samples)
  let min = Infinity,
    max = -Infinity
  for (let i = 0; i < data.length; i++) {
    data[i] = bytes.readInt16LE(2 * i)
    min = Math.min(min, data[i])
    max = Math.max(max, data[i])
  }
  assert.ok(min >= -11500 && min < max && max <= 9000)
  assert.deepEqual([grid.min, grid.max], [min, max])
  if (factor === 1)
    assert.deepEqual(
      [trail.samples, trail.step, trail.min, trail.max],
      [samples, grid.step, min, max],
    )
  return data
}

for (const trail of catalog) {
  test(trail.id + ' · 高程网格、原始坐标、里程和剖面一致', () => {
    const dem = checkGrid('terrain', trail, 512, 1)
    checkGrid('horizon', trail, 256, 3)
    const { points } = json('public/tracks/' + trail.id + '.json')
    const path = trace(points, trail, dem)
    let distance = 0
    for (const [i, point] of points.entries()) {
      assert.equal(point.length, 2)
      const [lon, lat] = point
      assert.ok(
        Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90,
      )
      if (i) {
        const [u, v] = points[i - 1]
        const delta =
          111195 * Math.hypot((lon - u) * Math.cos((trail.lat * Math.PI) / 180), lat - v)
        assert.ok(delta > 0 && delta <= 450, '异常相邻点距离 ' + delta)
        distance += delta
      }
      const { x, z } = project(point, trail)
      assert.ok(Math.abs(x) <= 0.5 && Math.abs(z) <= 0.5)
      const p = at(path, distance / trail.length)
      near(p.x, x)
      near(p.z, z)
      near(p.altitude, sample(dem, trail.samples, x, z), 1e-5)
    }
    near(distance, trail.length, 1e-5)
    for (let i = 1; i < path.length; i++) {
      const d = path[i].distance - path[i - 1].distance
      assert.ok(d > 0 && d <= trail.step * 0.65 + 1e-8)
    }
    const { length, ascent, low, peak, profile } = trail
    assert.ok(ascent >= 0 && low >= trail.min && low <= peak && peak <= trail.max)
    assert.equal(profile.length, 201)
    assert.ok(profile.every((h) => Number.isInteger(h) && h >= low && h <= peak))
    // 青岛岸线的负小数可四舍五入为 -0，目录序列化为 JSON 后按 0 读取。
    const computed = stats(path)
    near(computed.length, length, 1e-5)
    assert.deepEqual([computed.ascent, computed.low, computed.peak], [ascent, low, peak])
    assert.deepEqual(
      computed.profile.map((h) => (h === 0 ? 0 : h)),
      profile,
    )
  })
}

test('投影以东为正 x、南为正 z，经度差按纬度缩放', () => {
  const { x, z } = project([101, 59.75], { lon: 100, lat: 60, size: 111195 })
  near(x, 0.5)
  near(z, 0.25)
})

test('双线性插值保留负高程、边缘和角点，越界采样钳制在边缘', () => {
  const data = new Int16Array([-10, 10, 30, 90])
  assert.equal(sample(data, 2, -0.5, -0.5), -10)
  assert.equal(sample(data, 2, 0.5, 0.5), 90)
  assert.equal(sample(data, 2, 0.25, -0.25), 22.5)
  assert.equal(sample(data, 2, 1, 0), 50)
  assert.equal(sample(data, 2, -1, 1), 30)
})

test('按里程插值，首尾进度封顶，爬升与下降分开计算', () => {
  const path = [
    { x: 0, z: 0, distance: 0, altitude: 5 },
    { x: 1, z: 0, distance: 30, altitude: 45 },
    { x: 1, z: 3, distance: 120, altitude: 15 },
  ]
  assert.deepEqual(at(path, -1), path[0])
  assert.deepEqual(at(path, 1.5), path.at(-1))
  assert.deepEqual(at(path, 0.25), path[1])
  assert.deepEqual(at(path, 0.5), { x: 1, z: 1, distance: 60, altitude: 35 })
  const { profile, ascent, low, peak } = stats(path)
  assert.deepEqual([profile[0], profile[50], profile[100], profile[200]], [5, 45, 35, 15])
  assert.deepEqual([low, peak], [5, 45])
  // 30 m 处经加权平均后为 32.5 m，60 m 处为 35 m，此后一路下降。
  assert.equal(ascent, 30)
})

test('忽略相邻重复点，拒绝残缺网格、零长度、非法坐标和超出地形的轨迹', () => {
  const dem = new Int16Array([1, 2, 3, 4])
  const grid = { lon: 0, lat: 0, size: 111195, samples: 2, step: 111195 }
  const p = [0, 0],
    q = [0.5, 0.5]
  assert.deepEqual(trace([p, p, q], grid, dem), trace([p, q], grid, dem))
  assert.throws(() => trace([p, q], grid, dem.subarray(1)), /不完整/)
  assert.throws(() => trace([p], grid, dem), /不完整/)
  assert.throws(() => trace([p, p], grid, dem), /长度为零/)
  for (const invalid of [
    [NaN, 0],
    [0, Infinity],
    [0.501, 0],
    [0, -0.501],
  ]) {
    assert.throws(() => trace([p, invalid], grid, dem), /范围之外/)
  }
})

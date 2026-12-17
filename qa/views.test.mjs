import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { cityOf, coverageOf } from '../src/directory.ts'
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const all = read('public/catalog.json')

test('Huzhou includes both branches of the ginkgo valley at the same junction', () => {
  for (const id of ['badu-ginkgo', 'badu-wulong'])
    assert.equal(cityOf(all.find((t) => t.id === id)), '湖州')
  const route = (id) => read('public/tracks/' + id + '.json').points
  assert.deepEqual(route('badu-ginkgo')[0], route('badu-wulong')[0])
  const classic = read('data/classics.json').map((c) =>
    coverageOf(all.find((t) => t.id === c.track)),
  )
  assert.equal(classic.filter((c) => c === '接驳段').length, 4)
  assert.equal(classic.filter((c) => c === '相关段').length, 7)
})

test('Real views have their own attribution, image, thumbnail, chainage and GPS evidence', () => {
  const assets = new Set()
  for (const t of all) {
    const shots = t.photoCount ? read('public/views/' + t.id + '.json') : []
    assert.equal(shots.length, t.photoCount)
    assert.equal(
      shots.some((s) => s.kind === 'sphere'),
      t.panorama,
    )
    if (!shots.length) continue
    const points = read('public/tracks/' + t.id + '.json').points
    let last = -1
    for (const s of shots) {
      assert.ok(s.metres >= last && s.metres <= t.length + 5, t.id)
      last = s.metres
      assert.match(s.src, /^\/views\/[a-f0-9-]+\.webp$/)
      assert.match(s.source, /^https:\/\/(commons\.wikimedia\.org|api\.panoramax\.xyz)\//)
      assert.match(s.licenseUrl, /^https:\/\/creativecommons\.org\//)
      assert.ok(s.license && s.author && s.title)
      assets.add(s.src.split('/').at(-1))
      for (const file of [s.src, s.src.replace('/views/', '/views/small/')]) {
        assert.equal(readFileSync('public' + file).toString('ascii', 8, 12), 'WEBP')
      }
      const xy = ([lon, lat]) => [
        (lon - s.point[0]) * 111195 * Math.cos((t.lat * Math.PI) / 180),
        (lat - s.point[1]) * 111195,
      ]
      let [x, y] = xy(points[0]),
        length = 0,
        best = Infinity,
        station = 0
      for (let i = 1; i < points.length; i++) {
        const [a, b] = xy(points[i]),
          dx = a - x,
          dy = b - y
        const span = Math.hypot(dx, dy)
        const f = span ? Math.min(1, Math.max(0, -(x * dx + y * dy) / (span * span))) : 0
        const dist = Math.hypot(x + f * dx, y + f * dy)
        if (dist < best) {
          best = dist
          station = length + f * span
        }
        x = a
        y = b
        length += span
      }
      assert.ok(
        best <= 70 && Math.abs(best - s.offset) < 1 && Math.abs(station - s.metres) < 3,
        [t.id, s.src, best, s.offset, station, s.metres].join(' '),
      )
    }
  }
  for (const dir of ['public/views', 'public/views/small']) {
    assert.deepEqual(
      readdirSync(dir)
        .filter((f) => f.endsWith('.webp'))
        .sort(),
      [...assets].sort(),
    )
  }
})

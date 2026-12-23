import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { allStops, outlinksFor, stopsFor, stopLabel } from '../src/panoramas.ts'
import { project, clamp } from '../src/model.ts'
import { hasMedia, searchListing } from '../src/directory.ts'

const read = (name) => JSON.parse(readFileSync(name, 'utf8'))
const catalog = read('public/catalog.json')
const sources = read('data/street-views.json')
for (const [id, minimum] of [
  ['jiuxi', 2],
  ['xiongying', 5],
  ['badu-wulong', 0],
  ['badu-ginkgo', 0],
]) {
  test(id + ' · hosted panoramas correspond to their route and attribution', () => {
    const t = catalog.find((t) => t.id === id)
    const path = read('public/tracks/' + id + '.json').points.map((ll) => project(ll, t))
    // Every work stays registered under its shared number, shown here or not.
    const stops = allStops(t.id)
    assert.ok(stops.length >= 2)
    const shown = stopsFor(t.id) ?? []
    assert.deepEqual(shown, stops.slice(0, minimum), 'In-site stations keep their numbers')
    assert.equal(hasMedia(t), minimum > 0)
    assert.equal(searchListing({ trail: t }, ['360']), minimum > 0)
    assert.equal(stopLabel(id), minimum ? '360° 全景' : '')
    const linked = outlinksFor(id).filter((o) => o.site === '720云')
    assert.deepEqual(linked.map((o) => [o.number, o.source]), stops.map((s, i) => [i + 1, s.source]).slice(minimum))
    assert.ok(linked.length && shown.every((s) => !s.embed.includes('720yun')))
    assert.equal(stops.filter((s) => s.metres != null).length, minimum)
    assert.equal(new Set(stops.map((s) => s.embed)).size, stops.length)
    let last = -1
    for (const s of stops) {
      assert.ok(s.author && s.title)
      if (s.metres == null) {
        assert.equal(s.point, undefined)
        assert.equal(s.offset, undefined)
        assert.equal(s.embed, s.source)
        assert.match(s.embed, /^https:\/\/www\.720yun\.com\/(t|vr)\/[\w-]+\?scene_id=\d+$/)
        continue
      }
      assert.ok(sources[id].some((item) => item.embed === s.embed))
      const embed = new URL(s.embed),
        origin = new URL(s.source)
      assert.equal(embed.origin + embed.pathname, 'https://www.google.com/maps/embed')
      assert.equal(origin.origin, 'https://www.google.com')
      const matches = embed.searchParams.get('pb').match(/!1d([\d.]+)!2d([\d.]+)!/)
      assert.deepEqual(s.point, [Number(matches[2]), Number(matches[1])])
      assert.deepEqual(
        s.point,
        origin.searchParams.get('viewpoint').split(',').map(Number).reverse(),
      )
      const p = project(s.point, t)
      let closest = Infinity,
        length = 0,
        chain = 0
      for (let j = 1; j < path.length; j++) {
        const a = path[j - 1],
          b = path[j],
          dx = b.x - a.x,
          dz = b.z - a.z
        const size = Math.hypot(dx, dz)
        if (!size) continue
        const f = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (size * size))
        const d = Math.hypot(p.x - a.x - f * dx, p.z - a.z - f * dz) * t.size
        if (d < closest) {
          closest = d
          chain = length + f * size * t.size
        }
        length += size * t.size
      }
      assert.ok(closest < 30 && Math.abs(closest - s.offset) < 0.25)
      assert.ok(s.metres > last && Math.abs(chain - s.metres) < 1)
      last = s.metres
    }
  })
}

import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { framing } from '../src/framing.ts'
import { clamp, trace } from '../src/model.ts'
const read = (path) => readFileSync(new URL('../public/' + path, import.meta.url))
const catalog = JSON.parse(read('catalog.json'))

test('每条路线的卫星栅格范围与高程一致，预览图齐全', () => {
  for (const t of catalog) {
    assert.ok(t.imagery, t.id)
    const raster = JSON.parse(read('sentinel/' + t.id + '.json'))
    const dy = t.size / 222390
    const dx = dy / Math.cos((t.lat * Math.PI) / 180)
    const bounds = [t.lon - dx, t.lat - dy, t.lon + dx, t.lat + dy]
    assert.ok(
      raster.bounds.every((n, i) => Math.abs(bounds[i] - n) < 1e-7),
      t.id,
    )
    assert.ok(raster.coverage >= 0.98, t.id)
    assert.ok(raster.urls.length > 0)
    for (const url of raster.urls)
      assert.match(url, /^https:\/\/sentinel-cogs\.s3\.us-west-2\.amazonaws\.com\//)
    assert.equal(read('sentinel/' + t.id + '.webp').toString('ascii', 8, 12), 'WEBP')
    assert.equal(read('covers/' + t.id + '.jpg').readUInt16BE(), 0xffd8)
  }
})

test('桌面、平板、横竖屏手机的初始视野包含所有路线的每个顶点', () => {
  const sizes = [
    [320, 568],
    [390, 844],
    [844, 390],
    [568, 320],
    [667, 375],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1920, 800],
  ]
  for (const t of catalog) {
    const bytes = read('terrain/' + t.id + '.bin')
    const { points } = JSON.parse(read('tracks/' + t.id + '.json'))
    const path = trace(
      points,
      t,
      new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2),
    )
    for (const [w, h] of sizes) {
      for (const flat of [true, false]) {
        const scale = clamp((t.size * 0.15) / (t.max - t.min || 1), 1, 4.5) / t.size
        const height = (p) => (flat ? 0 : (p.altitude - (t.peak + t.low) / 2) * scale)
        const { cx, cy, pitch, yaw, width } = framing(w, h, path, height, flat)
        const ar = w / h
        for (const p of path) {
          const depth = Math.sin(yaw) * p.x + Math.cos(yaw) * p.z
          const d =
            width -
            (flat
              ? 0
              : 2 *
                ar *
                Math.tan(Math.PI / 12) *
                (Math.cos(pitch) * depth + Math.sin(pitch) * height(p)))
          const x = cx + (Math.cos(yaw) * p.x - Math.sin(yaw) * p.z) / d
          const y = cy + (ar * (Math.sin(pitch) * depth - Math.cos(pitch) * height(p))) / d
          assert.ok(x > 0 && x < 1 && y > 0 && y < 1, t.id)
          // 窄横屏的「我的形象」「智能成片」按钮行到 133px 为止，轨迹至少再低 12px。
          if (w > h && w <= 760)
            assert.ok(y * h >= 145, `${t.id} ${w}×${h} 轨迹顶部 ${(y * h).toFixed(1)}px`)
        }
      }
    }
  }
})

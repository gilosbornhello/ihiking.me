// 取景：起终点的圆没被盖住就一点不动；被盖住才让位，刚好露出来，并尽量少缩。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { framing } from '../src/framing.ts'

const path = Array.from({ length: 101 }, (_, i) => ({ x: Math.sin(i / 9) * 0.05, z: 0.3 - i * 0.006, altitude: 0, distance: i }))
const place = (f, p, w, h) => ({ x: (p.x / f.width + f.cx) * w, y: ((p.z * (w / h)) / f.width + f.cy) * h })
const flat = (w, h, most, hidden, room) => framing(w, h, path, () => 0, true, [], false, room, most, hidden)
const box = (left, top, right, bottom) => (ends, r) => ends.some(({ x, y }) => x + r > left && x - r < right && y + r > top && y - r < bottom)
const [w, h] = [1024, 768], room = { left: 440, top: 190, bottom: 480 }

test('没盖住起终点就和原来一样，哪怕页面留的空位更小', () => {
  const usual = flat(w, h)
  assert.deepEqual(flat(w, h, room, () => false), usual)
  // 只盖住中段的，不算。
  const { x, y } = place(usual, path[50], w, h)
  assert.deepEqual(flat(w, h, room, box(x - 5, y - 5, x + 5, y + 5)), usual)
})
test('剖面盖住起点时让到刚好露出来，不缩到最小', () => {
  const usual = flat(w, h), hidden = box(560, 505, 1000, 768)
  assert.ok(hidden([place(usual, path[0], w, h)], 7.6), '先确认原来会盖住')
  const next = flat(w, h, room, hidden)
  for (const p of [path[0], path[100]]) assert.ok(!hidden([place(next, p, w, h)], 9))
  assert.ok(next.width > usual.width && next.width < flat(w, h, undefined, undefined, room).width)
  assert.ok(505 - place(next, path[0], w, h).y < 9 + 4, '离剖面不超过几像素')
})
test('有封闭提示的照旧按整块空位取景', () => {
  const f = flat(w, h, undefined, undefined, room)
  assert.ok(place(f, path[0], w, h).y <= room.bottom + 0.5 && place(f, path[100], w, h).y >= room.top - 0.5)
})

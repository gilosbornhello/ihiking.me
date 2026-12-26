// 取景：起终点的圆没被盖住就一点不动；被盖住才让位，刚好露出来，并尽量少缩。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { framing } from '../src/framing.ts'

const path = Array.from({ length: 101 }, (_, i) => ({ x: Math.sin(i / 9) * 0.05, z: 0.3 - i * 0.006, altitude: 0, distance: i }))
const place = (f, p, w, h) => ({ x: (p.x / f.width + f.cx) * w, y: ((p.z * (w / h)) / f.width + f.cy) * h })
const flat = (w, h, most, hidden, room, near) => framing(w, h, path, () => 0, true, [], false, room, most, hidden, near)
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
// 两端相距 near 以内会画成一个「起终点」。
const ends = (f, w, h) => [path[0], path[100]].map((p) => place(f, p, w, h))
const gap = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y)
test('原来分开的两端，让位以后仍然分开；缩小会合并的就不缩，整条往下挪', () => {
  const [w, h] = [320, 568]
  const usual = flat(w, h), two = ends(usual, w, h)
  // 盖住上面那一端的按钮。缩到露出来，两端就不足 near。
  const [top] = [...two].sort((a, b) => a.y - b.y)
  const hidden = box(0, 0, 320, top.y - 2), near = gap(two) - 2
  const most = { left: 0, top: top.y + 20, bottom: 340 }
  assert.ok(gap(ends(flat(w, h, most, hidden), w, h)) < near, '先确认不管合并时会缩到合并')
  const next = flat(w, h, most, hidden, undefined, near)
  assert.equal(next.width, usual.width)
  assert.ok(!hidden(ends(next, w, h), 9))
  assert.ok(gap(ends(next, w, h)) >= near)
  assert.ok(Math.max(...ends(next, w, h).map((p) => p.y)) <= most.bottom)
})
test('没有地方可让，就和原来一样，不硬缩', () => {
  const usual = flat(320, 568)
  assert.deepEqual(flat(320, 568, { left: 0, top: 215, bottom: 300 }, () => true, undefined, 90), usual)
})
test('原来就合成一处的，只看起点', () => {
  const usual = flat(w, h), last = place(usual, path[100], w, h)
  const over = box(last.x - 5, last.y - 5, last.x + 5, last.y + 5)
  assert.deepEqual(flat(w, h, room, over, undefined, 9999), usual)
  assert.notDeepEqual(flat(w, h, room, over, undefined, 0), usual)
})
// 往右挪最近就能露出两个圆，但线会挪到一条横杠下面；往下挪稍远，两样都好。
test('整条挪开时，线被挡的不比不挪时多；没有这样的地方才只顾两个圆', () => {
  const [w, h] = [320, 568]
  const usual = flat(w, h), [bottom, top] = ends(usual, w, h)
  const most = { left: 0, top: top.y + 40, bottom: 400 }, near = gap([top, bottom]) - 2
  const button = box(0, top.y - 30, top.x + 4, top.y + 4)
  const under = (f, hidden) => path.filter((p) => hidden([place(f, p, w, h)], 1, f.width)).length
  const right = flat(w, h, most, button, undefined, near)
  assert.equal(right.width, usual.width, '先确认是挪开，不是缩小')
  assert.ok(right.cx > usual.cx && right.cy === usual.cy, '先确认往右最近')
  const bend = Math.max(...path.map((p) => place(usual, p, w, h).x))
  const bar = (to) => (e, r) => button(e, r) || box(bend + 3, top.y + 9, w, to)(e, r)
  const beam = bar(bottom.y - 12)
  assert.ok(!beam(ends(right, w, h), 9) && under(right, beam) > under(usual, beam) + 5, '先确认只顾两个圆会多挡')
  const next = flat(w, h, most, beam, undefined, near)
  assert.equal(next.width, usual.width)
  assert.ok(!beam(ends(next, w, h), 9))
  assert.ok(under(next, beam) <= under(usual, beam))
  // 下面不许去，就只剩往右这一个办法。
  assert.deepEqual(flat(w, h, { ...most, bottom: bottom.y + 1 }, beam, undefined, near), right)
})

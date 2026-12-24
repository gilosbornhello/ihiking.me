// 链接点名的一站不在现有清单里时，不能悄悄打开旁边一站。
// 只替换浏览器的空壳，运行的是真正的实景和全景窗口代码。离线运行。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { stopsFor } from '../src/panoramas.ts'
import { indexOf, photoId } from '../src/stations.ts'
import * as links from '../src/links.ts'

registerHooks({
  load: (url, context, next) =>
    url.endsWith('.css') ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(url, context),
})
const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const trails = read('public/catalog.json')
const route = (id) => trails.find((t) => t.id === id)
const views = (id) => read(`public/views/${id}.json`)
const idOf = (shot) => 'p' + shot.src.slice('/views/'.length, -'.webp'.length)

let made = []
function shell(tag) {
  const nodes = {}
  const node = {
    tag, style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} },
    querySelector: (s) => (nodes[s] ??= shell(s)),
    setAttribute() {}, addEventListener() {}, append() {}, appendChild() {}, replaceChildren() {}, remove() {}, close() {},
    showModal: () => (node.open = true),
  }
  made.push(node)
  return node
}
const app = shell('#app')
Object.assign(globalThis, {
  window: globalThis,
  document: { createElement: shell, createElementNS: (_, tag) => shell(tag), querySelector: () => app },
  matchMedia: () => ({ matches: false }),
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
})
const { realViews } = await import('../src/real.ts')
const { hostedViews } = await import('../src/hosted.ts')

// 打开窗口，记下写进地址的站点、是否出现窗口、请求了哪些画面。
function run(open) {
  made = []
  const changes = []
  const controller = new AbortController()
  const opened = open(controller.signal, (spot, at) => changes.push([spot, at]))
  const seen = { opened, changes, windows: made.filter((n) => n.open).length, asked: made.flatMap((n) => n.src ?? []) }
  controller.abort()
  return seen
}
const nothing = () => {}
const real = (id, shots, spot, at = 0) =>
  run((signal, change) => realViews(route(id), shots, spot, at, signal, change, nothing, nothing, nothing, nothing))
const hosted = (id, spot, at = 0) =>
  run((signal, change) => hostedViews(route(id), spot, at, signal, change, nothing, nothing, nothing, nothing, nothing))
const untouched = { opened: false, changes: [], windows: 0, asked: [] }

test('照片清单少了链接点名的一站：不打开窗口，不请求旁边的图，不改地址', () => {
  const all = views('fuji')
  const without = all.filter((s) => s !== all[2])
  for (const spot of ['3', idOf(all[2])]) assert.deepEqual(real('fuji', without, spot, 0.5), untouched, spot)
  // 其余各站的旧数字和稳定编号仍打开自己的图。
  all.forEach((s, i) => {
    if (i === 2) return
    for (const spot of [String(i + 1), idOf(s)]) {
      const seen = real('fuji', without, spot, 0.5)
      assert.deepEqual([seen.changes.map((c) => c[0]), seen.asked], [[idOf(s)], [s.src]], spot)
    }
  })
})
test('写明 spot=360 而清单里已没有全景：不拿普通照片顶替', () => {
  const all = views('mont-blanc')
  assert.deepEqual(real('mont-blanc', all.filter((s) => s.kind !== 'sphere'), '360'), untouched)
  assert.deepEqual(real('mont-blanc', all, '360').asked, [all.find((s) => s.kind === 'sphere').src])
})
test('Google 全景里没有点名的一站：不载入任何播放器', () => {
  // 第 6 站起是 720云，只外链，不在站内窗口里。
  for (const spot of ['6', 'y24433724', '99']) assert.deepEqual(hosted('xiongying', spot, 0.5), untouched, spot)
})
test('没有点名哪一站时，仍打开离当前里程最近的一站；Google 的 spot=360 一直是这个意思', () => {
  const nearest = (list, metres) => list.reduce((a, b) => (Math.abs(b.metres - metres) < Math.abs(a.metres - metres) ? b : a))
  for (const at of [0, 0.4, 0.97]) {
    const shot = nearest(views('fuji'), at * route('fuji').length)
    assert.deepEqual(real('fuji', views('fuji'), null, at).asked, [shot.src])
    const stop = nearest(stopsFor('xiongying'), at * route('xiongying').length)
    for (const spot of [null, '360']) {
      const seen = hosted('xiongying', spot, at)
      assert.deepEqual([seen.changes.map((c) => c[0]), seen.asked], [[stop.id], [stop.embed]])
    }
  }
})
test('新图按里程插进清单中间，旧数字和稳定编号仍指原图', () => {
  const ids = views('fuji').map((s) => photoId(s.src))
  const shown = [...ids.slice(0, 2), 'p999999999', ...ids.slice(2)]
  ids.forEach((id, i) => {
    for (const spot of [String(i + 1), id]) assert.equal(shown[indexOf('fuji', 'real', spot, shown)], id)
  })
})
test('提示说明是哪一站、没有替换，并给出原路线自己的入口', () => {
  const note = (id, isHosted, spot) => links.unavailable(route(id), isHosted, spot)
  assert.match(note('fuji', false, '3').text, /第 3 站.*不可用.*没有替你换成别的站.*原路线/)
  assert.doesNotMatch(note('fuji', false, 'p55187634').text, /p\d/)
  assert.match(note('mont-blanc', false, '360').text, /360° 全景.*不可用/)
  assert.equal(note('fuji', false, '3').act, 'real')
  assert.equal(note('jiuxi', true, '2').act, 'panoramas')
})

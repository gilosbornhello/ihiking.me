// V5：全部站点有稳定编号，起终点有依据，逐条体检可重复，搜索不会错选。离线运行。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { aliases, coverageOf, directory, enterMatch, searchListing, walkOf } from '../src/directory.ts'
import { checkLink, readLink } from '../src/links.ts'
import { stopsFor } from '../src/panoramas.ts'
import { profile } from '../src/profile.ts'
import * as stations from '../src/stations.ts'
import { expected } from './expected.mjs'

const { indexOf, photoId, shareText, spotOf } = stations
const file = (name) => readFileSync(new URL('../' + name, import.meta.url))
const read = (name) => JSON.parse(file(name))
const trails = read('public/catalog.json')
const registry = read('data/stations.json')
const pictured = trails.filter((t) => t.photoCount)
const views = (t) => read(`public/views/${t.id}.json`)
// 站点编号直接由图片文件名得出，不经过被测代码。
const idOf = (shot) => 'p' + shot.src.slice('/views/'.length, -'.webp'.length)

test('登记表：原有四条在最前且不变，25 条 129 张按图片原顺序登记，编号不重复', () => {
  const ids = Object.keys(registry)
  assert.deepEqual(ids.slice(0, 4), ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo'])
  assert.equal(registry.jiuxi.real.map((r) => r[0]).join(), 'p56161781,p56223472,p56161776,p56161754,p56223039,p56223464,p56223052,p56223102,p56223109,p56223149')
  assert.equal(registry.xiongying.real.map((r) => r[0]).join(), 'p59265168,p59265265,p59265472,p59265457,p59839104,p58874377,p56279434,p57334638,p56110939,p60614186,p60614240,p61011977')
  assert.deepEqual([...ids].sort(), [...pictured.map((t) => t.id), 'badu-wulong', 'badu-ginkgo'].sort())
  assert.equal(pictured.length, 25)
  const seen = new Set()
  for (const t of pictured) {
    const shots = views(t)
    assert.deepEqual(registry[t.id].real, shots.map((s) => [idOf(s), s.metres]), t.id)
    // 剖面靠编号区分普通照片和站内全景。
    for (const s of shots) assert.equal(idOf(s).includes('-'), s.kind === 'sphere', s.src)
    for (const s of shots) seen.add(idOf(s))
  }
  assert.equal(seen.size, 129)
})
test('每一站：旧数字和稳定编号打开同一张图，新链接只用稳定编号，里程误差不超过 10 米', () => {
  let n = 0
  for (const t of pictured) {
    const shots = views(t)
    const shown = shots.map((s) => photoId(s.src))
    shots.forEach((s, i) => {
      const stable = idOf(s)
      assert.equal(spotOf(t.id, photoId(s.src), i), stable)
      for (const spot of [String(i + 1), stable])
        for (const path of [`/?trail=${t.id}&`, `/r/${t.id}/?`]) {
          const url = new URL(`${path}view=real&spot=${spot}&at=${(s.metres / t.length).toFixed(6)}`, 'https://ihiking.me')
          const { clean, notes } = checkLink(readLink(url), trails)
          assert.deepEqual(notes, [], url.href)
          assert.equal(shots[indexOf(t.id, 'real', clean.get('spot'), shown)]?.src, s.src, url.href)
          assert.ok(Math.abs(clean.get('at') * t.length - s.metres) <= 10)
        }
      n++
    })
    for (const spot of [String(shots.length + 1), '0', 'p1']) {
      const { clean, notes } = checkLink(new URLSearchParams(`trail=${t.id}&view=real&spot=${spot}`), trails)
      assert.equal(notes.length, 1)
      assert.equal(clean.get('spot'), null)
    }
    if (t.panorama) assert.deepEqual(checkLink(new URLSearchParams(`trail=${t.id}&view=real&spot=360`), trails).notes, [])
  }
  assert.equal(n, 129)
})
test('未拍最长段在路线页、分享文案里都按真实站距算', () => {
  for (const t of trails) {
    const want = expected(t).gap
    assert.equal(shareText(t), `${expected(t).title}。${want}。`, t.id)
    assert.equal(stations.gapLine(t), want, t.id)
  }
})

const none = '整段没有站内实景'
// 四个 720云 画面加一个 360Cities 画面，只给外链。
const linked = { 'badu-wulong': 5, 'badu-ginkgo': 5 }
const plain = (html) => html.replace(/<[^>]+>/g, '').trim()
test('98 条没有站内实景的路线都在路线页写明，25 条有实景的不写', () => {
  assert.equal(trails.filter((t) => !t.photoCount).length, 98)
  for (const t of trails) {
    const html = stations.absence(t)
    if (t.photoCount) {
      assert.equal(html, '', t.id)
      continue
    }
    assert.equal(expected(t).gap, none, t.id)
    assert.equal(plain(html), linked[t.id] ? `${none} · 外链 ${linked[t.id]}` : none, t.id)
    // 有外链的才是按钮，其余只是文字，不冒充入口。
    assert.equal(html.includes('<button data-act="outside"'), !!linked[t.id], t.id)
    assert.equal(html.includes('<button'), !!linked[t.id], t.id)
  }
})
// 只替换浏览器的空壳，运行的是真正的剖面代码。
function drawProfile(t) {
  const shell = () => ({ innerHTML: '', outerHTML: '<svg></svg>', style: { setProperty() {} }, classList: { toggle() {} }, setAttribute() {}, appendChild() {} })
  const nodes = {}
  const { document, matchMedia } = globalThis
  Object.assign(globalThis, {
    document: { querySelector: (s) => (nodes[s] ??= shell()), createElementNS: shell },
    matchMedia: () => ({ matches: false }),
  })
  try {
    profile(t, {}, () => {})(0)
    return nodes['#profile'].innerHTML
  } finally {
    Object.assign(globalThis, { document, matchMedia })
  }
}
test('123 条的剖面都写明实拍情况，标记数与素材相符，不写空范围', () => {
  const ground = read('data/street-views.json')
  for (const t of trails) {
    const html = drawProfile(t)
    const note = plain(html.split('<p class="lane-note">')[1] ?? '')
    const marks = (name) => ((html.split(`data-lane="${name}"`)[1] ?? '').split('</div>')[0].match(/<i /g) ?? []).length
    assert.doesNotMatch(html, /undefined|NaN/, t.id)
    if (!t.photoCount) {
      assert.ok(note.startsWith(none), `${t.id}「${note}」`)
      assert.doesNotMatch(note, /最长|km/, t.id)
      assert.equal(marks('照片') + marks('全景'), 0, t.id)
      continue
    }
    const range = expected(t).gap.replace('没有实拍最长一段 ', '')
    assert.match(range, /^[\d.]+–[\d.]+ km$/)
    assert.equal(note, `最长无实拍 ${range} · 位置按拍摄坐标推算`, t.id)
    const spheres = views(t).filter((s) => s.kind === 'sphere').length
    assert.equal(marks('照片'), t.photoCount - spheres, t.id)
    assert.equal(marks('全景'), spheres + (ground[t.id]?.length ?? 0), t.id)
  }
})
test('看实景时浏览器标题写明本段里程，没有里程的周边画面不写', () => {
  for (const t of pictured)
    for (const s of views(t)) assert.equal(stations.viewTitle(t, '沿途实景', s.metres / t.length), `${t.name} · 沿途实景 本段约 ${(s.metres / 1000).toFixed(2)} km`)
  const eagle = trails.find((t) => t.id === 'xiongying')
  assert.equal(stations.viewTitle(eagle, '360° 全景', 0), '虞山雄鹰线 · 360° 全景 本段约 0.00 km')
  assert.equal(stations.viewTitle(eagle, '360° 全景'), '虞山雄鹰线 · 360° 全景')
})

// 起终点必须是该线说明或 data 下选线文档里的原话。
const documents = readdirSync(new URL('../data', import.meta.url)).filter((f) => f.endsWith('.md')).flatMap((f) => String(file('data/' + f)).split('\n'))
const elsewhere = {
  // 与银杏长廊共用起点，写在江浙沪文档里。
  'badu-wulong 乌龙古道山脚': '两条线共享[山脚节点]',
  // 「南侧至西侧」里省去了第二个「天池」。
  'zhexi-tianchi 天池西侧': '浙西天池南侧至西侧',
}
test('123 条都有起点、终点、返程，写出的地名都有依据，其余是未知', () => {
  let known = 0
  const baseless = []
  for (const t of trails) {
    const walk = walkOf(t.id)
    assert.ok(walk?.from && walk.to && walk.back, t.id)
    const rows = documents.filter((l) => l.includes('`' + t.id + '`') || l.includes('trail=' + t.id) || l.includes(t.source) || l.includes(t.name) || l.includes(t.name.replace(/段$/, '')))
    const text = [t.description, ...rows].join('\n')
    for (const place of [walk.from, walk.to]) {
      if (place === '未知') continue
      known++
      const quote = elsewhere[`${t.id} ${place}`] ?? place.replace(/（.*）$/, '').replace(/(附近|一带|旁)$/, '')
      if (!text.includes(quote)) baseless.push(`${t.id}「${place}」`)
    }
    const { points } = read(`public/tracks/${t.id}.json`)
    const closed = points[0].join() === points.at(-1).join()
    assert.equal(walk.back === '首尾相接', closed, t.id)
    if (closed) assert.equal(walk.from, walk.to, t.id)
    if (walk.back === '只展示去程') assert.match(text, /去程/, t.id)
    assert.ok(['全线', '选段', '相关段', '接驳段'].includes(coverageOf(t)))
    assert.doesNotMatch(walk.from + walk.to, /接驳/)
  }
  assert.deepEqual(baseless, [])
  assert.ok(known > 110, String(known))
})
test('写成峰顶或山脚的终点，与剖面的高低相符', () => {
  for (const t of trails) {
    const { from, to } = walkOf(t.id)
    const [a, b] = [t.profile[0], t.profile.at(-1)]
    const near = Math.max(40, (t.peak - t.low) * 0.1)
    if (/^(?!.*(公路|路口|环山路|交会|盘山路|岔口|侧)).*(峰顶|山顶|主峰)/.test(to)) assert.ok(t.peak - b <= near, `${t.id} 终点 ${b}，最高 ${t.peak}`)
    if (/山脚/.test(to)) assert.ok(b - t.low <= near && a > b, t.id)
  }
})

test('全部路线名、别名和清单名，在全部、中国、江浙沪里都不会打开别的路线', () => {
  const from = directory(trails, new Set())
  const names = []
  for (const t of trails) names.push([t.name, t.id])
  for (const [id, list] of Object.entries(aliases)) for (const name of list) names.push([name, id])
  for (const c of read('data/classics.json')) names.push([c.name, c.track])
  // 同一个名字登记给两条路线就是歧义，不能进别名表。
  const owners = new Map()
  for (const [name, id] of names) owners.set(name, new Set([...(owners.get(name) ?? []), id]))
  for (const [name, ids] of owners) assert.equal(ids.size, 1, name)
  for (const [name, id] of names) {
    const terms = name.toLowerCase().trim().split(/\s+/)
    const find = (scope) => from(scope).filter((row) => searchListing(row, terms))
    const all = find('全部')
    assert.ok(all.some((row) => row.trail?.id === id), name)
    for (const scope of ['全部', '中国', '江浙沪']) {
      const items = find(scope)
      const inside = from(scope).some((row) => row.trail?.id === id)
      assert.equal(enterMatch(all, items, name)?.id, inside ? id : undefined, `${scope} ${name}`)
    }
  }
  // 几条路线共用的词只列候选。
  for (const word of ['太子尖 ', '惠山', '军嶂', '光福', '古道', '银杏', '天目'].map((w) => w.trim())) {
    const all = from('全部').filter((row) => searchListing(row, [word]))
    const exact = names.filter(([name]) => name === word)
    if (!exact.length) assert.equal(enterMatch(all, all, word), undefined, word)
  }
})
test('各处都用同一个范围口径，站点编号不进入文案', () => {
  for (const t of trails) assert.equal(coverageOf(t), t.approach ? '接驳段' : coverageOf({ ...t, approach: undefined }), t.id)
  for (const t of pictured) assert.doesNotMatch(shareText(t), /p[0-9a-f]{6}/)
  assert.ok(stopsFor('jiuxi').every((s) => !s.source.includes('720yun')))
})

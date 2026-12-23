// V5：全部站点有稳定编号，起终点有依据，逐条体检可重复，搜索不会错选。离线运行。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { aliases, coverageOf, directory, enterMatch, returnOf, searchListing, walkOf } from '../src/directory.ts'
import { checkLink, readLink } from '../src/links.ts'
import { stopsFor } from '../src/panoramas.ts'
import { profile } from '../src/profile.ts'
import * as stations from '../src/stations.ts'
import { expected, oneway } from './expected.mjs'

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
function drawProfile(t, progress = 0, read = (nodes) => nodes['#profile'].innerHTML) {
  const shell = () => ({ innerHTML: '', outerHTML: '<svg></svg>', style: { setProperty() {} }, classList: { toggle() {} }, setAttribute() {}, appendChild() {} })
  const nodes = {}
  const { document, matchMedia } = globalThis
  Object.assign(globalThis, {
    document: { querySelector: (s) => (nodes[s] ??= shell()), createElementNS: shell },
    matchMedia: () => ({ matches: false }),
  })
  try {
    profile(t, {}, () => {})(progress)
    return read(nodes)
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
test('8 条有原话证明不含返程，写的就是那句原话；其余不推断', () => {
  for (const [id, [words, from]] of Object.entries(oneway)) {
    const t = trails.find((t) => t.id === id)
    if (from.endsWith('.json')) assert.ok(read(from).find((r) => r.id === id).description.includes(words), id)
    else {
      const text = String(file(from))
      const own = text.split('\n').filter((l) => l.startsWith('|') && (l.includes(t.source) || l.includes(`| ${t.name} |`)))
      assert.equal(own.length, 1, id)
      // 浙西三条写在表前的总说明里，其余写在自己那一行。
      assert.ok((from === 'data/浙西.md' ? text.split('\n')[2] : own[0]).includes(words), id)
    }
    assert.equal(walkOf(id).back, words, id)
    assert.equal(returnOf(walkOf(id)), words, id)
  }
  const count = (back) => trails.filter((t) => walkOf(t.id).back === back).length
  assert.deepEqual([count('首尾相接'), count('只展示去程'), count('返程未知')], [12, 2, 123 - 12 - 2 - 8])
  // 只写了不含闭环接驳，没有说明怎么返回。
  assert.equal(walkOf('hugouya').back, '返程未知')
})
test('剖面上的动态里程写明本段', () => {
  for (const t of trails) {
    const label = drawProfile(t, 0.5, (nodes) => nodes['#sample'].textContent)
    assert.match(label, /^本段 [\d.]+ km · -?[\d,]+ m$/, t.id)
    assert.ok(label.startsWith(`本段 ${(t.length / 2000).toFixed(1)} km`), `${t.id} ${label}`)
  }
})

// 按屏幕尺寸取出生效的样式，核对浏览器里量到的边界。只比较写法相同的选择器，不算优先级。
function sheet(name, width, height) {
  const holds = (query) => query.split(',').some((part) => [...part.matchAll(/\(([\w-]+):\s*(\w+)\)/g)].every(([, key, value]) => {
    if (key === 'orientation') return value === (width > height ? 'landscape' : 'portrait')
    const [, bound, side] = /^(max|min)-(width|height)$/.exec(key) ?? []
    if (!bound) return false
    const size = side === 'width' ? width : height
    return bound === 'max' ? size <= parseFloat(value) : size >= parseFloat(value)
  }))
  const rules = []
  const collect = (text) => {
    for (const [, query, inner, selectors, body] of text.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}|([^{}]+)\{([^{}]*)\}/g))
      if (inner !== undefined) holds(query) && collect(inner)
      else rules.push([selectors.split(/,(?![^()]*\))/).map((s) => s.trim()), body])
  }
  collect(String(file(name)).replace(/\/\*[\s\S]*?\*\//g, ''))
  return (selector, property) => rules.filter(([list]) => list.includes(selector)).flatMap(([, body]) => body.split(';')).map((d) => /^\s*([\w-]+)\s*:\s*(.+?)\s*$/s.exec(d)).filter((d) => d?.[1] === property).at(-1)?.[2]
}
const style = (width, height) => {
  const get = sheet('src/style.css', width, height)
  return Object.assign((...a) => parseFloat(get(...a)), { get })
}
test('矮横屏：路线切换的 44 像素热区在顶栏之下、视角按钮之上', () => {
  for (const [w, h] of [[844, 390], [740, 360], [667, 375], [568, 320], [932, 430]]) {
    const px = style(w, h)
    const middle = px('.switch', 'top') + px('.switch', 'height') / 2
    assert.ok(middle - 22 >= px('header', 'height'), `${w}×${h} 热区上边 ${middle - 22}，顶栏到 ${px('header', 'height')}`)
    // 视角按钮：12 像素字、上下各 7 像素内边距、1 像素边框。
    const lens = px('.lens', 'top') + (12 * 1.55 + 14 + 2) / 2
    assert.ok(middle + 22 <= lens - 22, `${w}×${h} 热区下边 ${middle + 22}，视角按钮从 ${lens - 22}`)
  }
})
test('宽过 760 的矮横屏：上下两排热区之间留出整一像素，各自都够 44', () => {
  for (const [w, h] of [[761, 345], [800, 360], [844, 390], [932, 430], [1000, 530]]) {
    const px = style(w, h)
    const next = px('.switch', 'top') + px('.switch', 'height') / 2 + 22
    // 两排只差零点几像素时，交界那一像素归下面的按钮，上面实测只剩 43。
    const lens = Math.floor(px('.lens', 'top') + (12 * 1.55 + 14 + 2) / 2 - 22)
    assert.ok(lens >= next + 1, `${w}×${h} 路线切换到 ${next}，视角按钮从 ${lens}`)
  }
})
test('矮横屏的全景窗口：站名文字不伸进翻站按钮，也不多占画面', () => {
  for (const [w, h] of [[568, 320], [667, 375], [740, 360]]) {
    const get = sheet('src/hosted.css', w, h)
    const px = (...a) => parseFloat(get(...a) ?? 0)
    const line = px('.host-panel :is(.host-counter,.host-title,.host-distance)', 'line-height')
    // 中文字体的字高约为字号的 1.45 倍，比行高多出的部分上下各一半，点击会落在文字上。
    const over = (px('.host-title', 'font-size') * 1.45 - line) / 2
    const space = px('.host-panel::before', 'height')
    assert.ok(space >= over + 0.5, `${w}×${h} 伸出 ${over}，留白 ${space}`)
    assert.ok(space + 2 * px('.hosted .host-panel', 'padding-block') <= 6, `${w}×${h}`)
  }
})
test('短竖屏展开剖面漫游：说明折成两行时，标题让出一行', () => {
  for (const h of [568, 600, 640, 667, 690, 700])
    for (let w = 320; w <= 400; w++) {
      const px = style(w, h)
      const gutter = parseFloat(px.get(':root', '--gutter'))
      // 左右边距、工具列、内边距和边框以外的宽度。勃朗峰那句在 262 像素里放不下，多留 8 像素。
      const room = w - gutter * 2 - 52 - 24 - 2
      if (room > 270) continue
      for (const [part, single] of [['.lane-note', 260], ['.with-lanes', 290]])
        assert.ok(px(`#atlas.tour:has(#profile:not(.fold) ${part}) h1`, 'bottom') >= single + 18, `${w}×${h} ${part}`)
    }
})
test('短竖屏：地名和来源按钮的热区不碰右侧工具列', () => {
  for (const [w, h] of [[320, 568], [360, 568], [360, 640], [375, 667], [390, 690]]) {
    const { get } = style(w, h)
    const [margin, gutter] = ['--margin', '--gutter'].map((k) => parseFloat(get(':root', k)))
    const less = Number(/^calc\(100% - (\d+)px\)$/.exec(get('.place', 'max-width') ?? '')?.[1])
    // 热区比按钮右边多 8 像素，工具列宽 44 像素。
    assert.ok(w - margin - less + 8 <= w - gutter - 44, `${w}×${h} 只让出 ${less}`)
  }
})
test('短竖屏：地名外框容得下来源按钮的热区，文字宽度不减，也不碰工具列', () => {
  for (const [w, h] of [[320, 568], [360, 568], [360, 640], [375, 667], [390, 690]]) {
    const { get } = style(w, h)
    const [margin, gutter] = ['--margin', '--gutter'].map((k) => parseFloat(get(':root', k)))
    // 热区宽度按边框以内计算，两边各有 1 像素边框。
    const wider = Number(/^max\(100% \+ (\d+)px,44px\)$/.exec(get('.place button::after', 'width'))?.[1])
    const over = (wider - 2) / 2
    const room = parseFloat(get('.place', 'padding-right') ?? 0)
    assert.ok(room >= over, `${w}×${h} 热区伸出 ${over}，外框只留 ${room}`)
    // 留白加在文字宽度之外，地名不会因此多折一行。
    assert.equal(get('.place', 'box-sizing'), 'content-box')
    const less = Number(/^calc\(100% - (\d+)px\)$/.exec(get('.place', 'max-width') ?? '')?.[1])
    assert.ok(w - margin - less + room <= w - gutter - 44, `${w}×${h} 外框伸进工具列`)
  }
})
test('剖面读数最多折成两行，标题行不增高', () => {
  for (const [w, h] of [[320, 568], [360, 640], [568, 320], [844, 390], [1280, 800]]) {
    const px = style(w, h)
    assert.ok(px('#sample', 'line-height') * 2 <= px('.profile-title', 'line-height'), `${w}×${h}`)
    assert.equal(px.get('.profile-title', 'white-space'), 'nowrap')
    assert.equal(px.get('#sample', 'white-space'), 'normal')
  }
})
// 把 calc、clamp、vw、vh 和变量算成像素。安全区不写就按 0。
function measure(width, height, inset = 0) {
  const { get } = style(width, height)
  const pixels = (value) => {
    let text = value
    while (text.includes('var(')) text = text.replace(/var\((--[\w-]+)\)/g, (_, name) => `(${get(':root', name)})`)
    text = text.replace(/env\([^)]*\)/g, inset + 'px')
    text = text.replace(/([\d.]+)(px|vw|vh)/g, (_, n, unit) => String(n * { px: 1, vw: width / 100, vh: height / 100 }[unit]))
    text = text.replace(/([\d.]+)%/g, (_, n) => String((n * height) / 100)).replace(/calc/g, '')
    return Function('min', 'max', 'clamp', 'return ' + text)(Math.min, Math.max, (a, b, c) => Math.max(a, Math.min(b, c)))
  }
  return Object.assign((selector, property) => pixels(get(selector, property)), { get })
}
test('中等高度的宽屏：展开的剖面不碰地图按钮，也不碰左侧文字', () => {
  const sizes = [[761, 531], [761, 590], [820, 600], [1000, 531], [1000, 600], [1000, 650], [1000, 700], [1024, 540], [1024, 750], [1024, 751], [1024, 768], [1051, 700], [1280, 800], [1366, 768], [1440, 830], [1440, 831], [1920, 900]]
  for (const [w, h] of sizes) {
    const px = measure(w, h)
    const gap = px('#controls', 'gap')
    const tool = px('#controls .tool', 'height')
    // 指北针、两格一组、三格一组、全屏，组外各有 1 像素边框。
    const bottom = px('#controls', 'top') + px('.compass', 'height') + px('.compass', 'margin-bottom') + 6 * tool + 4 + 3 * gap
    const column = w - px('#controls', 'right') - Math.max(px('.compass', 'width'), tool + 2)
    const right = w - px('#profile', 'right')
    const left = right - px('#profile', 'width')
    // 实景双轨加两行说明：内边距和边框 35，标题 26，图上 14，图下 62，说明 36。
    const top = h - px('#profile', 'bottom') - (35 + 26 + 14 + px('.graph', 'height') + 62 + 36)
    assert.ok(right + 6 <= column || bottom + 6 <= top, `${w}×${h} 剖面右边 ${right}、上边 ${top}，按钮左边 ${column}、下边 ${bottom}`)
    const words = px('article', 'left') + px('article', 'max-width')
    assert.ok(left >= words + 8, `${w}×${h} 剖面左边 ${left}，文字到 ${words}`)
    assert.ok(right - left >= 300, `${w}×${h} 剖面只剩 ${right - left}`)
  }
})
// 估算文字宽度：汉字按一个字号，其余按 0.62 个字号，略宽于实际。
const wide = (text, size) => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x2e80 ? size : size * 0.62), 0)
const sides = (value) => { const v = value.split(/\s+/).map(parseFloat); return [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]] }
test('小平板：操作按钮一行放得下，展开的剖面不盖住分享，大尺寸不变', () => {
  for (const [w, h] of [[761, 531], [761, 590], [761, 700], [768, 1024], [800, 600], [820, 650], [820, 1180], [854, 600], [900, 700], [930, 650], [931, 650], [1000, 531], [1024, 540]]) {
    const px = measure(w, h)
    const reply = Math.max(px('.actions .reply', 'min-width'), 3 * px('.actions .reply', 'font-size') + 2 * sides(px.get('.actions .reply', 'padding'))[1] + 2)
    const end = px('article', 'left') + px('.primary', 'min-width') + reply + 2 * px('.action', 'width') + 3 * px('.actions', 'gap')
    const left = w - px('#profile', 'right') - px('#profile', 'width')
    assert.ok(end + 8 <= left, `${w}×${h} 分享到 ${end}，剖面从 ${left}`)
    for (const s of ['.primary', '.action']) assert.ok(px(s, 'height') >= 44, `${w}×${h} ${s}`)
    assert.ok(px('.action', 'width') >= 44 && reply >= 44 && px('.actions', 'gap') >= 8)
  }
  for (const [w, h] of [[1280, 800], [1366, 650], [1440, 900]]) {
    const px = measure(w, h)
    assert.deepEqual([px('.primary', 'min-width'), px('.primary', 'height'), px('.action', 'width'), px('.lens button', 'font-size')], [172, 52, 49, 13])
    assert.equal(px.get('.intro:not(.restricted)', 'display'), undefined)
  }
})
test('小平板：视角一行连同比例尺放得下，不折到地名上', () => {
  for (const w of [761, 768, 800, 820, 854, 900, 930])
    for (const h of [531, 590, 650, 1024])
      // 两条的按钮最多：九溪有实景和全景，乌龙有全景和外链。
      for (const labels of [['第一视角', '实景 10', '360° 全景'], ['第一视角', '周边 360°', '整段没有站内实景 · 外链 5']]) {
        const px = measure(w, h)
        const size = px('.lens button', 'font-size')
        const inner = 2 * sides(px.get('.lens button', 'padding'))[1] + 2
        const drawing = px.get('.lens .mine svg', 'display') === 'none' ? 0 : 17 + parseFloat(px.get('.lens button', 'gap'))
        const buttons = labels.reduce((sum, s) => sum + wide(s, size) + inner + (s.includes('外链') ? 0 : 17 + parseFloat(px.get('.lens button', 'gap'))), 0)
        const mine = 2 * (4 * size + inner + drawing) + 6
        // 比例尺最长 108。
        const row = buttons + mine + 108 + (labels.length + 1) * sides(px.get('.lens.has-photos', 'gap'))[1]
        assert.ok(row <= px('.lens', 'max-width'), `${w}×${h} ${labels[1]} 一行要 ${row}，只有 ${px('.lens', 'max-width')}`)
      }
})
test('531 到 650 高：123 条的地名和来源热区都在视角按钮之下，管控说明保留', () => {
  for (const [w, h] of [[761, 531], [761, 590], [820, 560], [930, 531], [1000, 531], [1024, 540], [1024, 600], [1024, 650], [1280, 540], [1366, 600]]) {
    const px = measure(w, h)
    const either = (selector, property) => {
      const value = px.get(selector, property)
      if (value === undefined || value === 'none') return
      const [, em, vw] = /^min\((\d+)em,(\d+)vw\)$/.exec(value) ?? []
      return em ? Math.min(em * px(selector, 'font-size'), (vw * w) / 100) : px(selector, property)
    }
    const lens = px('.lens', 'top') + (px('.lens button', 'font-size') * 1.55 + 2 * sides(px.get('.lens button', 'padding'))[0] + 2) / 2 + 22
    const room = px('article', 'max-width')
    const plain = px.get('.intro:not(.restricted)', 'display') !== 'none'
    for (const t of trails) {
      const long = t.name.length > 7
      const size = px(long ? 'h1.long' : 'h1', 'font-size')
      const [above, , below] = sides(px.get('h1', 'margin'))
      const lines = (text, font, max) => Math.ceil(wide(text, font) / Math.min(room, max ?? room))
      const line = (selector, text) => lines(text, px(selector, 'font-size'), either(selector, 'max-width')) * px(selector, 'font-size') * 1.5 + sides(px.get(selector, 'margin-bottom') ?? px.get(selector, 'margin')).at(px.get(selector, 'margin-bottom') ? 0 : 2)
      const walk = walkOf(t.id)
      let tall = 23 + above + lines(t.name, size) * size * 1.17 + below
      tall += line('.range', `${walk.from} → ${walk.to} · ${walk.back}`)
      if (t.photoCount) tall += line('.gap', '没有实拍最长一段 0.0–00.0 km')
      if (linked[t.id]) tall += line('.pair', '——当前 乌龙古道——同起点 银杏长廊——换过去')
      if (plain || t.description.includes('管控')) tall += lines(t.description, px('.intro', 'font-size'), either('.intro', 'max-width')) * px('.intro', 'font-size') * px('.intro', 'line-height')
      const [over, , under] = sides(px.get('.stats', 'margin'))
      tall += over + 26 + px('.stats strong', 'font-size') + under + px('.primary', 'height')
      // 来源按钮的热区比地名那一行再高出 10.5。
      const top = h - px('article', 'bottom') - tall - 10.5
      assert.ok(top >= lens, `${w}×${h} ${t.name} 地名热区从 ${top.toFixed(1)}，视角按钮到 ${lens.toFixed(1)}`)
    }
  }
})
test('531 到 650 高：断网清单提示整条在视角按钮和剖面之间，重试和关闭都露在外面', () => {
  for (const [w, h] of [[761, 531], [761, 590], [1000, 531], [1024, 540], [1000, 600], [1024, 650], [1280, 540], [1366, 650]]) {
    const px = measure(w, h)
    const pad = (s) => { const [a, b, c] = sides(px.get(s, 'padding')); return [a + c, b] }
    const [box, p, button] = ['.notice:has([data-act=again])', '.notice p:has([data-act=again])', '.notice p:has([data-act=again]) button']
    const [over, , under] = sides(px.get(button, 'margin'))
    // 「地图仍完整」那半句收起后只有一行，高度就是按钮的 44 加留白。
    assert.equal(px.get('.notice .more', 'display'), 'none', `${w}×${h}`)
    const tall = 2 + pad(box)[0] + pad(p)[0] + over + under + 44
    const wideEnough = wide('实景读取失败。', px(box, 'font-size')) + 2 * (26 + 2 * pad(button)[1] + 2) + 24
    assert.ok(wideEnough <= px(box, 'width') - 2 - 2 * pad(box)[1], `${w}×${h} 一行要 ${wideEnough}`)
    const lens = px('.lens', 'top') + px('.lens button', 'font-size') * 1.55 + 2 * sides(px.get('.lens button', 'padding'))[0] + 2
    assert.ok(px(box, 'top') >= lens + 1, `${w}×${h} 提示从 ${px(box, 'top')}，视角按钮到 ${lens}`)
    const profile = h - px('#profile', 'bottom') - (35 + 26 + 14 + px('.graph', 'height') + 62 + 36)
    assert.ok(px(box, 'top') + tall <= profile, `${w}×${h} 提示到 ${px(box, 'top') + tall}，剖面从 ${profile}`)
  }
})
const apart = '#app:has(.notice:not([hidden]) [data-act=again])'
const twice = apart + ':has(#status:not([hidden]) [data-act=retry])'
// 地形和清单都读不到时生效的写法：专用的优先，其次是两条提示同时在的。
const broken = (w, h) => {
  const px = measure(w, h)
  const pick = (selectors, property) => px(selectors.find((s) => px.get(s, property) !== undefined), property)
  return Object.assign(px, {
    status: (property) => pick([twice + ' #status', apart + ' #status', '#status'], property),
    notice: (property) => pick([twice + ' .notice', '.notice:has([data-act=again])'], property),
  })
}
test('地形和实景清单都读不到：不再说地图完整，两个重试都够 44', () => {
  for (const [w, h] of [[320, 568], [360, 640], [390, 844], [568, 320], [667, 375], [740, 360], [844, 390], [1000, 700]]) {
    const px = measure(w, h)
    assert.equal(px.get('#app:has(#status:not([hidden])) .notice .more', 'display'), 'none', `${w}×${h}`)
    assert.ok(px('#status button', 'min-width') >= 44 && px('#status button', 'min-height') >= 44)
    assert.ok(px('.notice button', 'min-height') >= 44)
  }
})
test('竖屏两条提示都在：都在视角按钮之下、地名热区之上', () => {
  for (const [w, h] of [[320, 568], [360, 568], [360, 640], [375, 667]]) {
    const px = broken(w, h)
    const at = `${w}×${h} `
    assert.equal(px.get(twice + ' .mine', 'display'), 'none', at)
    // 只剩一排视角按钮，高 37，热区再往下 4。
    assert.ok(px.notice('top') >= px('.lens', 'top') + 41, at + '实景提示碰到视角按钮')
    // 实景提示一行字和按钮共 62，地形提示 50。
    assert.ok(px.status('top') >= px.notice('top') + 62, at + '两条提示相碰')
    // 地名和起终点各折两行时，文字共高 233，地名按钮的热区再高出 3。
    const words = h - px(':root', '--bottom') - 236
    assert.ok(px.status('top') + 50 <= words, `${at}地形提示到 ${px.status('top') + 50}，地名热区从 ${words}`)
  }
})
test('矮横屏两条提示都在：地形提示让开地名、标题、来源和所有按钮', () => {
  for (const [w, h] of [[533, 320], [568, 320], [667, 375], [740, 360], [800, 360], [844, 390], [932, 430]]) {
    const px = broken(w, h)
    const at = `${w}×${h} `
    const tall = 44 + 2 * parseFloat(px.get(apart + ' #status', 'padding'))
    const top = px.status('top')
    assert.ok(top + tall <= px.notice('top'), `${at}地形提示到 ${top + tall}，实景提示从 ${px.notice('top')}`)
    assert.equal(px.get(apart + ' #status', 'left'), 'auto', at + '左侧是地名和标题')
    const right = px.status('right')
    if (w <= 760) {
      // 顶栏中部：左边是 157 以内的站名，右边是四个 44 的按钮和 8 的间隔。
      assert.ok(top >= 0 && top + tall <= px('header', 'height'), at + '伸出顶栏')
      assert.ok(right >= px(':root', '--gutter') + 184, at + '碰到顶栏按钮')
      assert.ok(w - right - px.status('width') >= 157, at + '碰到站名')
      // 一行七个字，加上按钮和左右留白。
      assert.ok(px.status('width') >= 7 * px.status('font-size') + 51 + 14, at + '文字超过两行')
    } else {
      assert.ok(top >= px('header', 'height'), at + '碰到顶栏')
      assert.ok(right >= px('#controls', 'right') + 46, at + '碰到地图按钮')
      assert.equal(px.get(twice + ' .mine', 'display'), 'none', at)
      // 三个视角按钮到 330 为止，提示宽 242。
      assert.ok(w - right - 242 >= 330, at + '碰到视角按钮')
    }
  }
})
const caution = '仅供预览，不能用于导航'
const grown = 'max(100%,44px)'
test('首页标志：各尺寸热区都够 44，在顶栏之内，不碰下面的路线切换', () => {
  for (const [w, h] of [[320, 568], [360, 640], [390, 844], [568, 320], [667, 375], [844, 390], [761, 531], [761, 590], [1000, 531], [1280, 800]]) {
    const px = measure(w, h)
    assert.equal(px.get('.brand::after', 'height'), grown, `${w}×${h}`)
    assert.equal(px.get('.brand', 'position'), 'relative')
    const middle = px('header', 'height') / 2
    assert.ok(middle >= 22 && middle + 22 <= px('.switch', 'top') + px('.switch', 'height') / 2 - 22, `${w}×${h} 标志到 ${middle + 22}`)
  }
})
test('竖屏页脚说明：整条 44 像素在操作按钮之下，有安全区时也一样', () => {
  for (const [w, h] of [[320, 568], [360, 568], [360, 640], [375, 667], [390, 844], [430, 932], [700, 600], [760, 1024]])
    for (const inset of [0, 20, 34]) {
      const px = measure(w, h, inset)
      const at = `${w}×${h} 安全区 ${inset}`
      assert.ok(px('footer button', 'min-height') >= 44, `${at} 说明只有 ${px('footer button', 'min-height')}`)
      const top = px('footer', 'padding-bottom') + px('footer button', 'min-height')
      assert.ok(px('article', 'bottom') >= top + 1, `${at} 操作按钮到 ${px('article', 'bottom')}，说明从 ${top}`)
      assert.ok(px('#profile.fold', 'bottom') >= top + 1, at + ' 剖面按钮')
      assert.ok(px('#places', 'bottom') >= top + 1, at + ' 全球页的清单按钮')
    }
})
test('短竖屏：给页脚让出的高度从数字和按钮之间省回，上面的文字最多上移 2 像素', () => {
  for (const [w, h] of [[320, 568], [360, 568], [360, 640], [375, 667], [390, 690]]) {
    const px = measure(w, h)
    const [over, , under] = sides(px.get('article:has(.range) .stats', 'margin'))
    const below = px('article', 'bottom') + px('.primary', 'height') + over + under + px('.stats small', 'margin-bottom')
    // 原来是 34 + 46 + 6 + 9 + 7。
    assert.ok(below <= 102 + 2, `${w}×${h} 共 ${below}`)
    assert.ok(px('.primary', 'height') >= 44)
  }
})
test('短竖屏展开剖面漫游：标题仍在视角按钮和比例尺之下', () => {
  for (const [w, h] of [[320, 568], [360, 540], [360, 568], [360, 600], [375, 568], [390, 568]]) {
    const px = measure(w, h)
    // 标题一行 23 像素字，下边距 2，中文笔画上下各多出约 3。
    const title = h - px('article', 'bottom') - px('#atlas.tour:has(#profile:not(.fold) .with-lanes) h1', 'bottom') - 2 - 23 * 1.18 - 3
    const scale = '#atlas.tour:has(#profile:not(.fold)) #mapScale'
    const lens = px('.lens', 'top') + 12 * 1.55 + 18 + (px.get(scale, 'display') === 'none' ? 0 : 10 + px(scale, 'margin-top') + 10)
    assert.ok(title >= lens, `${w}×${h} 标题从 ${title}，视角按钮到 ${lens}`)
  }
})
test('矮横屏页脚说明：在分享和剖面按钮之间，往上够 44', () => {
  for (const [w, h] of [[480, 320], [533, 320], [568, 320], [667, 375], [740, 360], [761, 345], [844, 390], [932, 430], [1000, 530], [1200, 500]]) {
    const px = measure(w, h)
    const at = `${w}×${h} `
    assert.equal(px.get('footer button::after', 'height'), grown, at)
    assert.equal(px('footer button::after', 'bottom'), 0, at + '热区从屏幕底边算起')
    const reply = Math.max(px('.actions .reply', 'min-width'), 3 * px('.actions .reply', 'font-size') + 2 * sides(px.get('.actions .reply', 'padding'))[1] + 2)
    const share = px('article', 'left') + px('.primary', 'min-width') + reply + px('.action', 'width') * 2 + 3 * px('.actions', 'gap') + (44 - px('.action', 'width')) / 2
    const left = px('footer', 'left')
    assert.ok(left >= share + 1, `${at}说明从 ${left}，分享热区到 ${share}`)
    const words = wide(caution, 9) + 18
    // 收起的剖面在手机上是 44 的圆钮，宽屏上带文字，宽 157。
    if (w <= 760) assert.ok(px('footer', 'right') >= px('#profile.fold', 'right') + 44 + 1, at + '碰到剖面按钮')
    else assert.ok(left + words + 8 <= w - px('#profile.fold', 'right') - 157, at + '碰到剖面按钮')
    // 最窄的折成两行，每行至少六个字。
    assert.ok(w - left - px('footer', 'right') >= (w < 533 ? 18 + 6 * 9.2 : words), at + '文字放不下')
    assert.ok(px('#profile:not(.fold)', 'bottom') >= 45, at + '碰到展开的剖面')
  }
})
test('极矮横屏：双轨剖面展开后整块在顶栏之下，说明不截断，收起按钮和里程滑杆仍够 44', () => {
  const notes = pictured.map((t) => plain(drawProfile(t).split('<p class="lane-note">')[1]))
  for (const [w, h] of [[533, 320], [568, 320], [568, 331], [568, 345], [640, 320], [667, 345], [740, 320]]) {
    const px = measure(w, h)
    const at = `${w}×${h} `
    // 双轨专用的写法优先，没有就用通用的。
    const graph = parseFloat(px.get('.graph.with-lanes', 'height') ?? px.get('.graph', 'height'))
    const [above, side, below] = sides(px.get('#profile:not(.fold)', 'padding'))
    const under = parseFloat(px.get('#profile:not(.fold):has(.with-lanes)', 'padding-bottom') ?? below)
    const [over] = sides(px.get('.graph.with-lanes', 'margin'))
    const title = px('.profile-title', 'line-height')
    const size = px('.lane-note', 'font-size')
    const inner = px('#profile:not(.fold)', 'width') - 2 * side - 2
    // 说明最多两行，折行处最多空出一个字。
    for (const note of notes) assert.ok(wide(note, size) <= 2 * inner - size, `${at}「${note}」两行放不下`)
    // 568×320 原来算出 218 高、上边 37，与浏览器实测一致。
    const height = 2 + above + title + over + graph + px('.with-lanes+.lane-note', 'margin-top') + 2 * size * px('.lane-note', 'line-height') + under
    const top = h - px('#profile:not(.fold)', 'bottom') - height
    assert.ok(top >= px('header', 'height'), `${at}剖面高 ${height}，上边 ${top}，顶栏到 ${px('header', 'height')}`)
    // 滑杆比图上下各多 4 像素，盖在收起按钮的热区之上，两者不能相交。
    assert.ok(title + over - 4 >= title / 2 + 22, at + '滑杆压住收起按钮')
    assert.ok(graph + 8 >= 44, at + '滑杆太矮')
    assert.ok(under >= 8, at + '说明贴着下边')
  }
})
test('宽屏页脚两个按钮：上下都够 44，不出屏，也不碰操作按钮和剖面', () => {
  for (const [w, h] of [[761, 531], [761, 590], [1000, 531], [1000, 700], [1024, 768], [1280, 800], [1920, 1080]]) {
    const px = measure(w, h)
    assert.equal(px.get('footer button::after', 'height'), grown, `${w}×${h}`)
    const middle = Number(/max\((\d+)px,env/.exec(px.get('footer', 'padding'))[1]) + px('footer button', 'min-height') / 2
    assert.ok(middle >= 22 && middle + 22 < px('article', 'bottom') && middle + 22 < px('#profile', 'bottom'), `${w}×${h} 到 ${middle + 22}`)
  }
})
test('页脚的热区垫在路线按钮、剖面和地图按钮之下，万一相碰也不抢点击', () => {
  const px = measure(360, 640)
  for (const s of ['#route', '#profile', '#controls', 'header']) assert.ok(px('footer', 'z-index') < px(s, 'z-index'), s)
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

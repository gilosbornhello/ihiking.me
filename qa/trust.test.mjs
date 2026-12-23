import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cityOf, directory, explicitMatch, rankListing, regional, searchListing, walkOf } from '../src/directory.ts'
import { checkLink } from '../src/links.ts'
import { origins } from '../src/sources.ts'
import { allStops, outlinksFor, stopsFor } from '../src/panoramas.ts'

const read = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url)))
const trails = read('public/catalog.json')
const rows = directory(trails, new Set())('全部')
const find = (query) => {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return rows
    .filter((row) => searchListing(row, terms))
    .sort((a, b) => rankListing(b, query) - rankListing(a, query))
}
const four = ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo']

test('每条路线搜自己的全名，都只会打开自己', () => {
  for (const t of trails) assert.equal(explicitMatch(find(t.name), t.name)?.id, t.id, t.name)
})
test('标题先于别名，别名先于描述；含糊的词不替用户选', () => {
  assert.equal(find('银杏长廊')[0].trail.id, 'badu-ginkgo')
  assert.equal(explicitMatch(find('银杏长廊'), '银杏长廊').id, 'badu-ginkgo')
  assert.equal(explicitMatch(find('乌龙古道'), '乌龙古道').id, 'badu-wulong')
  for (const query of ['银杏', '八都岕', '古道', '长兴', '', ' ', '-'])
    assert.equal(explicitMatch(find(query), query), undefined, query)
  assert.deepEqual(find('银杏').map((r) => r.trail.id).sort(), ['badu-ginkgo', 'badu-wulong'])
})
test('只剩一条描述命中时也停在候选，待补项不会被打开', () => {
  const wulong = rows.filter((r) => r.trail?.id === 'badu-wulong')
  assert.equal(explicitMatch(wulong, '银杏'), undefined)
  assert.equal(explicitMatch([{ classic: rows.find((r) => r.classic).classic }], rows.find((r) => r.classic).classic.name), undefined)
})
test('四条线的起终点与轨迹坐标相符，不出现未画的范围', () => {
  for (const id of four) {
    const { points } = read('public/tracks/' + id + '.json')
    const closed = points[0].join() === points.at(-1).join()
    assert.equal(walkOf(id).back, closed ? '首尾相接' : '返程未知', id)
  }
  assert.equal(walkOf('badu-wulong').to, '未知')
  assert.match(walkOf('badu-ginkgo').to, /未到园门/)
  assert.equal(walkOf('badu-ginkgo').from, walkOf('badu-wulong').from)
})
test('四条线的轨迹、高程、影像、照片、全景逐项有来源、作者、年份和许可', () => {
  for (const id of four) {
    const t = trails.find((t) => t.id === id)
    const views = t.photoCount ? read('public/views/' + id + '.json') : []
    const list = origins(t, read(`public/terrain/${id}.json`), read(`public/horizon/${id}.json`), read(`public/sentinel/${id}.json`), views)
    for (const o of list) for (const k of ['group', 'title', 'link', 'author', 'year', 'license']) assert.ok(o[k], id + ' ' + k)
    assert.equal(list.filter((o) => o.group === '照片').length, t.photoCount)
    assert.ok(list.filter((o) => o.group === '全景').length >= allStops(id).length)
    for (const o of list.filter((o) => /720yun|360cities/.test(o.link))) assert.match(o.license, /^不明/)
  }
})
test('无效链接会被拦下并说明原因，有效链接不误报', () => {
  const check = (q) => checkLink(new URLSearchParams(q), trails)
  for (const q of ['', 'trail=jiuxi&view=real&spot=10', 'trail=jiuxi&view=360&spot=2', 'trail=mont-blanc&view=real&spot=360', 'trail=plan-aiguille&view=360', 'collection=jzh&city=湖州', 'trail=xiongying&at=1&utm_source=wx', 'view=globe'])
    assert.deepEqual(check(q).notes, [], q)
  const spot = check('trail=jiuxi&view=real&spot=11&at=0.5')
  assert.equal(spot.clean.toString(), 'trail=jiuxi&at=0.5')
  assert.match(spot.notes[0].text, /第 11 站不存在，本线现有 10 站/)
  const lost = check('trail=gone&view=real&spot=1&at=0.5&collection=jzh')
  assert.equal(lost.clean.toString(), 'collection=jzh')
  assert.equal(lost.notes.length, 1)
})
test('指向 720云 画面的旧链接说明去处，给出那一个画面的外链，不换站', () => {
  for (const id of four)
    allStops(id).forEach((s, i) => {
      const { clean, notes } = checkLink(new URLSearchParams(`trail=${id}&view=360&spot=${i + 1}&at=0.5`), trails)
      if (s.metres != null) return assert.deepEqual(notes, [], id + i)
      assert.equal(notes.length, 1)
      assert.match(notes[0].text, /这个画面改为在原网站查看/)
      assert.ok(notes[0].text.includes(s.title))
      assert.equal(notes[0].link.href, s.source)
      assert.equal(clean.toString(), `trail=${id}&at=0.5`)
    })
  assert.equal(new Set(four.flatMap((id) => outlinksFor(id).filter((o) => o.site === '720云').map((o) => o.source))).size, 10)
})
test('参数单独看都有效、合起来矛盾时，也说明原因并去掉矛盾项', () => {
  const check = (q) => checkLink(new URLSearchParams(q), trails)
  for (const [q, clean] of [
    ['view=real&spot=3', ''],
    ['spot=3', ''],
    ['at=0.5&collection=jzh', 'collection=jzh'],
    ['trail=jiuxi&spot=3', 'trail=jiuxi'],
    ['trail=jiuxi&spot=99', 'trail=jiuxi'],
    ['trail=jiuxi&province=江苏&city=杭州', 'trail=jiuxi&city=杭州'],
    ['collection=jzh&province=江苏&city=湖州', 'collection=jzh'],
    ['trail=jiuxi&view=walk&flat=1', 'trail=jiuxi&flat=1'],
  ]) {
    const result = check(q)
    assert.equal(decodeURIComponent(result.clean.toString()), clean, q)
    assert.equal(result.notes.length, 1, q)
    assert.ok(result.notes[0].act && result.notes[0].label, q)
  }
})
test('全部路线自己的省、市、合集和每个站点都是有效链接，没有误报', () => {
  for (const t of trails) {
    const home = t.country === '中国' ? 'china' : ''
    const links = ['', `&province=${t.region}`, `&province=${t.region}&city=${cityOf(t)}`, '&view=walk&at=0.3', '&flat=1', '&view=globe', ...(home ? ['&collection=china'] : []), ...(regional(t) ? ['&collection=jzh', '&collection=classics'] : [])]
    for (let i = 1; i <= t.photoCount; i++) links.push('&view=real&spot=' + i)
    for (let i = 1; i <= (stopsFor(t.id)?.length ?? 0); i++) links.push('&view=360&spot=' + i)
    for (const q of links) assert.deepEqual(checkLink(new URLSearchParams('trail=' + t.id + q), trails).notes, [], t.id + q)
    if (home) assert.deepEqual(checkLink(new URLSearchParams(`province=${t.region}&city=${cityOf(t)}`), trails).notes, [], t.region)
  }
})
test('全部路线的来源面板都能生成，没有空栏', () => {
  for (const t of trails) {
    const views = t.photoCount ? read('public/views/' + t.id + '.json') : []
    const list = origins(t, ...['terrain', 'horizon', 'sentinel'].map((d) => read(`public/${d}/${t.id}.json`)), views)
    for (const o of list) for (const k of ['title', 'link', 'author', 'year', 'license']) assert.ok(o[k], t.id + ' ' + k)
  }
})

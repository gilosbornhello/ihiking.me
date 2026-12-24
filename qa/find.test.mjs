// 发现下一站：数据体检、筛选规则、链接。规则的期望值在这里另算，不经过 src/find.ts。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { audit, disk } from '../scripts/audit.ts'
import { checkFind, findFile } from '../scripts/find.ts'
import { blank, choices, groundGap, judge, keys, origins, readConditions, shareOf, sortOut, wording, writeConditions } from '../src/find.ts'
import { figures } from '../src/stations.ts'

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const trails = read('public/catalog.json')
const data = read('data/find.json')
const facts = findFile(data, trails)
const stops = Object.entries(facts).map(([id, fact]) => {
  const t = trails.find((t) => t.id === id)
  const { length, ascent } = figures(t)
  return { ...fact, id, km: Number(length), up: ascent ? Math.round(t.ascent) : null }
})
const stop = (more = {}) => ({ id: 'x', km: 4, up: 200, drive: [100, null, null, null, null], ground: [0, 0, 0, 4000], share: 0, softSteps: 0, ...more })
const ask = (more = {}) => ({ ...blank, from: 'xujiahui', within: '120', ...more })
const group = (t, now) => {
  const { why, lacks } = judge(t, now)
  return why.length ? 'no' : lacks.length ? 'unknown' : 'yes'
}

test('筛选数据正好 58 条经典路线，每个值有来源、许可和日期', () => {
  assert.deepEqual(checkFind(data, trails), [])
  assert.equal(stops.length, 58)
  assert.equal(stops.filter((t) => t.drive.some((m) => m !== null)).length, 44)
  // 每条单独的结论：14 条车程未知都写了原因，裁定的几条照裁定写。
  for (const t of stops) assert.equal(!!t.why, t.drive.every((m) => m === null), t.id)
  assert.equal(facts.maoshan.why, '自驾车可能不准进景区')
  assert.equal(facts.huishan.why, '起点旁升降杆仅限内部车辆')
  assert.match(facts.lingbai.why, /禁止机动车上山/)
  assert.equal(facts.qionglong.note, '车辆能否开到御道口未核实')
  assert.equal(facts.jiuxi.note, '双休日单双号限行')
  assert.deepEqual(stops.filter((t) => t.note).map((t) => t.id).sort(), ['jiulong-peak', 'jiuxi', 'ninghai', 'qionglong', 'qionglongheart', 'wangshan', 'xiongying'])
  assert.deepEqual(Object.fromEntries(stops.filter((t) => t.seen).map((t) => [t.id, t.seen])), {
    'tianmu-dashuwang': '2019 年照片可见石板', huashanbone: '2015 年照片可见石板', wufengshan: '2015 年照片可见土路、碎石',
  })
})
test('照片可见的路面不算标注，也不写米数', () => {
  for (const t of stops.filter((t) => t.seen)) {
    assert.equal(groundGap(t), '路面未知', t.id)
    assert.doesNotMatch(t.seen, /\d ?(m|米|公里)/)
  }
})
test('给人看的话里没有地图编号、内部用语和站外地址', () => {
  const said = JSON.stringify(facts)
  assert.doesNotMatch(said, /[NWR]\d{6,}|第 ?\d ?路|协调人|待你定|access=|foot=|https?:|@/)
})
test('坏数据会被体检拦下', () => {
  const cases = [
    ['少一条', (d) => delete d.routes.jiuxi, /正好是 58/],
    ['车程写成 0', (d) => (d.routes.jiuxi.drive[0] = 0), /jiuxi .*空值/],
    ['车程写成小数', (d) => (d.routes.jiuxi.drive[0] = 119.5), /jiuxi .*空值/],
    ['车程没有日期', (d) => (d.routes.jiuxi.driveInfo.date = ''), /jiuxi .*车程缺日期/],
    ['没有路网日期', (d) => delete d.routes.jiuxi.driveInfo.roads, /jiuxi .*路网日期/],
    ['未知没有原因', (d) => (d.routes.maoshan.driveWhy = null), /maoshan .*原因/],
    ['到达点没核实却有车程', (d) => (d.routes.jiuxi.arrive.drivable = null), /jiuxi .*到达点/],
    ['路面缺来源', (d) => (d.routes.jiuxi.ground.source = ''), /jiuxi .*路面缺来源/],
    ['路面米数对不上', (d) => (d.routes.jiuxi.ground.unknown += 90), /jiuxi .*路面合计/],
    ['照片早于 2015 年', (d) => (d.routes.wufengshan.seen.taken = '2009'), /wufengshan .*2015/],
    ['出发点换了顺序', (d) => d.origins.reverse(), /出发点/],
  ]
  for (const [name, change, want] of cases) {
    const bad = structuredClone(data)
    change(bad)
    assert.match(checkFind(bad, trails).join('\n'), want, name)
  }
  // 也接在每次构建的体检里。
  const real = disk(new URL('../', import.meta.url))
  const report = audit((path) => (path === 'data/find.json' ? Buffer.from('{"routes":{}}') : real(path)))
  assert.match(report.errors.join('\n'), /筛选数据/)
})

test('119、120 分钟算两小时内，121 分钟不算', () => {
  const at = (m, within = '120') => group(stop({ drive: [m, null, null, null, null] }), ask({ within }))
  assert.deepEqual([119, 120, 121].map((m) => at(m)), ['yes', 'yes', 'no'])
  for (const within of choices.within)
    assert.deepEqual([-1, 0, 1].map((d) => at(Number(within) + d, within)), ['yes', 'yes', 'no'], within)
})
test('里程和爬升正好等于上限也算，按页面显示的数比较', () => {
  assert.deepEqual([4.9, 5, 5.1].map((km) => group(stop({ km }), ask({ km: '5' }))), ['yes', 'yes', 'no'])
  assert.deepEqual([299, 300, 301].map((up) => group(stop({ up }), ask({ up: '300' }))), ['yes', 'yes', 'no'])
  assert.equal(group(stop({ up: null }), ask({ up: '300' })), 'unknown')
  assert.equal(group(stop({ up: null }), ask()), 'yes')
})
test('未知从不当作符合，已知超出就是不符合', () => {
  const lost = stop({ drive: [null, 50, null, null, null] })
  assert.equal(group(lost, ask()), 'unknown')
  assert.equal(group(lost, ask({ from: 'renmin' })), 'yes')
  assert.equal(group(lost, ask({ from: '' })), 'unknown')
  assert.equal(group(lost, ask({ km: '3' })), 'no')
  assert.equal(group(stop(), ask({ within: '' })), 'unknown')
})
test('路面选都可以时未知不挡；要避开时差一米没标注也不能确认', () => {
  assert.equal(group(stop(), ask()), 'yes')
  assert.equal(groundGap(stop()), '路面未知')
  const nearly = stop({ ground: [3999, 0, 0, 1], share: shareOf([3999, 0, 0, 1]) })
  assert.equal(nearly.share, 99.9)
  for (const avoid of choices.avoid) assert.equal(group(nearly, ask({ avoid })), 'unknown', avoid)
  const whole = (ground, softSteps = 0) => stop({ ground, share: 100, softSteps })
  const got = (t) => choices.avoid.map((avoid) => group(t, ask({ avoid }))).join()
  assert.equal(got(whole([4000, 0, 0, 0])), 'yes,yes,yes')
  assert.equal(got(whole([0, 4000, 0, 0])), 'no,yes,no')
  assert.equal(got(whole([0, 0, 4000, 0])), 'yes,no,no')
  // 台阶本身是泥地的，也不能算避开了土石路。
  assert.equal(got(whole([0, 4000, 0, 0], 900)), 'no,no,no')
})
test('任何条件下三组不重不漏，车程未知的不进符合', () => {
  const all = (list) => ['', ...list]
  let n = 0
  for (const from of all(origins.map(([id]) => id)))
    for (const within of all(choices.within))
      for (const km of all(choices.km))
        for (const up of all(choices.up))
          for (const avoid of all(choices.avoid)) {
            const now = { from, within, km, up, avoid }
            const { yes, unknown, no } = sortOut(stops, now)
            n++
            assert.equal(new Set([...yes, ...unknown, ...no].map((v) => v.t.id)).size, 58)
            assert.equal(yes.length + unknown.length + no.length, 58)
            const at = origins.findIndex(([id]) => id === from)
            // 另写一遍「符合」的条件。
            const fit = stops.filter((t) =>
              from && within && t.drive[at] !== null && t.drive[at] <= +within &&
              (!km || t.km <= +km) && (!up || (t.up !== null && t.up <= +up)) &&
              (!avoid || t.ground[3] === 0) &&
              !(['steps', 'both'].includes(avoid) && t.ground[1]) &&
              !(['dirt', 'both'].includes(avoid) && (t.ground[2] || t.softSteps)))
            assert.deepEqual(yes.map((v) => v.t.id).sort(), fit.map((t) => t.id).sort(), JSON.stringify(now))
          }
  assert.equal(n, 6 * 6 * 5 * 5 * 4)
})
test('符合的由近到远；徐家汇两小时内 17 条', () => {
  const { yes } = sortOut(stops, ask())
  const minutes = yes.map((v) => v.t.drive[0])
  assert.deepEqual(minutes, [...minutes].sort((a, b) => a - b))
  assert.equal(yes.length, 17)
})

test('链接默认不带出发点，发送人要带才带；读回来不变', () => {
  const now = { from: 'suzhou', within: '120', km: '5', up: '300', avoid: 'steps' }
  assert.equal(writeConditions(now), '?find=1&within=120&km=5&up=300&avoid=steps')
  assert.equal(writeConditions(now, true), '?find=1&from=suzhou&within=120&km=5&up=300&avoid=steps')
  assert.equal(writeConditions(blank, true), '?find=1')
  assert.deepEqual(readConditions(new URLSearchParams(writeConditions(now, true))), { now, notes: [] })
  assert.deepEqual(readConditions(new URLSearchParams(writeConditions(now))), { now: { ...now, from: '' }, notes: [] })
  for (const key of keys) for (const value of key === 'from' ? origins.map(([id]) => id) : choices[key]) assert.ok(wording(key, value), value)
})
test('认不出或重复的条件清空并说明，不换成别的', () => {
  const { now, notes } = readConditions(new URLSearchParams('find=1&from=shanghai&within=100&km=5&km=8&up=300&avoid='))
  assert.deepEqual(now, { ...blank, up: '300' })
  assert.equal(notes.length, 3)
  assert.match(notes.join(), /出发点“shanghai”不认识.*车程“100”不认识.*2 个不同的本段里程/)
  // 同一个值写两遍不算冲突。
  assert.deepEqual(readConditions(new URLSearchParams('km=5&km=5')), { now: { ...blank, km: '5' }, notes: [] })
})

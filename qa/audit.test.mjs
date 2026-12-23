// V5 逐条体检：现有数据没有阻止项；每种坏数据都会被拦下或标出待核。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audit, disk, limits } from '../scripts/audit.ts'

const real = disk(new URL('../', import.meta.url))
const parse = (name) => JSON.parse(Buffer.from(real(name)).toString())
// 只替换一个文件，其余读真实数据。change 返回 undefined 表示文件缺失。
const broken = (name, change) =>
  audit((path) => {
    if (path !== name) return real(path)
    const value = /\.json$/.test(name) ? change(parse(name)) : change(Buffer.from(real(name)))
    if (value === undefined) throw Error('ENOENT ' + name)
    return Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))
  })
const edit = (run) => (value) => (run(value), value)
const at = (id, run) => edit((list) => run(list.find((t) => t.id === id)))

const report = audit(real)
test('现有 123 条没有阻止项，每条都有轨迹、高程、影像、封面、照片五项结论', () => {
  assert.deepEqual(report.errors, [])
  assert.equal(report.rows.length, 123)
  for (const row of report.rows) {
    assert.deepEqual(row.checks.map((c) => c[0]), ['轨迹', '高程', '影像', '封面', '照片'], row.id)
    assert.equal(row.status, row.doubts.length ? '待核' : '已核')
    for (const [, text] of row.checks) assert.ok(text)
    for (const text of row.doubts) assert.ok(text.length > 8, text)
  }
  const row = (id) => report.rows.find((r) => r.id === id)
  assert.match(row('wutai').doubts.join(), /436 m/)
  assert.match(row('qingcheng').doubts.join(), /坡度/)
  assert.match(row('li-river').doubts.join(), /爬升写未知/)
  assert.deepEqual(row('jiuxi').doubts, [])
  assert.equal(row('jiuxi').links.length, 2)
  assert.ok(report.rows.flatMap((r) => r.links).every((l) => /720yun|360cities/.test(l.link)))
})
const cases = [
  ['轨迹断点', 'public/tracks/jiuxi.json', edit((t) => t.points.splice(40, 60)), /jiuxi .*(断点|坐标摘要)/],
  ['里程不符', 'public/catalog.json', at('jiuxi', (t) => (t.length += 60)), /jiuxi .*里程/],
  ['坐标越界', 'public/tracks/jiuxi.json', edit((t) => (t.points[3] = [190, 30])), /jiuxi .*坐标/],
  ['爬升不符', 'public/catalog.json', at('jiuxi', (t) => (t.ascent = 900)), /jiuxi .*爬升/],
  ['高程文件被换', 'public/terrain/jiuxi.bin', (b) => (b.writeInt16LE(8000, 262656), b), /jiuxi .*高程/],
  ['轨迹许可缺失', 'public/tracks/jiuxi.json', edit((t) => delete t.license), /jiuxi .*许可/],
  ['封面缺失', 'public/covers/jiuxi.jpg', () => undefined, /jiuxi .*封面/],
  ['照片许可缺失', 'public/views/jiuxi.json', edit((v) => (v[2].license = '')), /jiuxi .*第 3 张.*许可/],
  ['照片许可与链接不符', 'public/views/jiuxi.json', edit((v) => (v[2].licenseUrl = 'https://creativecommons.org/licenses/by-nc/4.0/')), /jiuxi .*第 3 张.*许可/],
  ['照片作者缺失', 'public/views/jiuxi.json', edit((v) => delete v[0].author), /jiuxi .*第 1 张.*作者/],
  ['照片年份写成日期', 'public/views/jiuxi.json', edit((v) => (v[0].year = '2009-01-01')), /jiuxi .*第 1 张.*年份/],
  ['照片来源不是原作页', 'public/views/jiuxi.json', edit((v) => (v[0].source = 'https://example.com/1')), /jiuxi .*第 1 张.*来源/],
  ['照片里程与坐标不符', 'public/views/jiuxi.json', edit((v) => (v[4].metres += 40)), /jiuxi .*第 5 张.*里程/],
  ['照片重复', 'public/views/jiuxi.json', edit((v) => (v[1] = v[0])), /jiuxi .*重复/],
  ['照片文件缺失', 'public/views/56161781.webp', () => undefined, /jiuxi .*第 1 张.*文件/],
  ['登记表换了顺序', 'data/stations.json', edit((r) => r.mont || r.fuji.real.reverse()), /fuji .*登记/],
  ['路线重复', 'public/catalog.json', edit((list) => list.push(list[0])), /yubeng .*重复/],
  ['影像来源缺失', 'public/sentinel/jiuxi.json', edit((s) => (s.urls = [])), /jiuxi .*影像/],
]
for (const [name, path, change, want] of cases)
  test('会拦下：' + name, () => assert.match(broken(path, change).errors.join('\n'), want))
test('影像日期不明时标待核，不编日期', () => {
  const { errors, rows } = broken('public/sentinel/jiuxi.json', edit((s) => (s.urls = s.urls.map((u) => u.replace(/_\d{8}_/, '_x_')))))
  assert.deepEqual(errors, [])
  const row = rows.find((r) => r.id === 'jiuxi')
  assert.equal(row.status, '待核')
  assert.match(row.doubts.join(), /拍摄日期不明/)
})
test('阈值写在报告里', () => {
  assert.deepEqual(report.limits, limits)
  assert.ok(limits.breakMetres === 450 && limits.sparseMetres === 300 && limits.stationMetres === 10)
})

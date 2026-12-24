// V5 逐条体检：现有数据没有阻止项；每种坏数据都会被拦下或标出待核。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { audit, disk, limits } from '../scripts/audit.ts'
import { published } from '../scripts/published.ts'
import * as sources from '../src/sources.ts'

const { elevation = {} } = sources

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
  // 漓江的高差已逐源核对（data/verified.json），所以从待核移到体检，仍写爬升未知。
  assert.match(row('li-river').checks[1][1], /爬升写未知.*已核对/)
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

// 同时替换几个文件，其余读真实数据。
const tampered = (changes, known) =>
  audit((path) => {
    if (!(path in changes)) return real(path)
    // 不带参数的是全新的文件，没有原文可读。
    const original = () => (/\.json$/.test(path) ? parse(path) : Buffer.from(real(path)))
    const value = changes[path].length ? changes[path](original()) : changes[path]()
    if (value === undefined) throw Error('ENOENT ' + path)
    return Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))
  }, known)
const registry = 'data/stations.json'
const fuji = 'public/views/fuji.json'
const count = (n) => at('fuji', (t) => (t.photoCount = n))
const swap = (list) => ([list[1], list[2]] = [list[2], list[1]])
// 新图放在第 2、3 张之间，只在登记表末尾追加编号。
const extra = (list) => ({ ...list[1], src: '/views/999999999.webp', source: 'https://commons.wikimedia.org/?curid=999999999', metres: list[1].metres + 1 })
const added = {
  'public/catalog.json': count(6),
  [fuji]: edit((v) => v.splice(2, 0, extra(v))),
  'public/views/999999999.webp': () => real('public/views/109988068.webp'),
  'public/views/small/999999999.webp': () => real('public/views/small/109988068.webp'),
}
const extraRow = () => ['p999999999', extra(parse(fuji)).metres]
test('已发布的编号：25 条路线 129 张图和四条 360 编号，与图片文件的原顺序一致', () => {
  const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
  const photos = published.filter((p) => p[1] === 'real')
  assert.equal(photos.length, 25)
  assert.equal(photos.reduce((n, p) => n + p[2], 0), 129)
  // 直接从图片文件名算，不读登记表。
  for (const [id, , n, numbers] of photos)
    assert.equal(numbers, digest(parse(`public/views/${id}.json`).slice(0, n).map((s) => 'p' + s.src.slice(7, -5)).join()), id)
  const spheres = {
    jiuxi: 'g1,g2,y400516,y1933291',
    xiongying: 'g1,g2,g3,g4,g5,y24433724,y24650692,y24433725,y25585845',
    'badu-wulong': 'y1747742,y1747745,y1747744,y1747750',
    'badu-ginkgo': 'y1747742,y1747745,y1747744,y1747750',
  }
  assert.deepEqual(published.filter((p) => p[1] === '360').map((p) => [p[0], p[2], p[3]]), Object.entries(spheres).map(([id, ids]) => [id, ids.split(',').length, digest(ids)]))
})
test('可以追加：新图按里程插在旧图之间，编号接在登记表末尾', () => {
  const { errors, rows } = tampered({ ...added, [registry]: edit((r) => r.fuji.real.push(extraRow())) })
  assert.deepEqual(errors, [])
  assert.match(rows.find((r) => r.id === 'fuji').checks.at(-1)[1], /站内 6 张/)
})
for (const [name, changes, want] of [
  ['登记表和照片清单一起换序', { [registry]: edit((r) => swap(r.fuji.real)), [fuji]: edit(swap) }, /fuji .*已发布/],
  ['只换登记表', { [registry]: edit((r) => swap(r.fuji.real)) }, /fuji .*已发布/],
  ['只换照片清单', { [fuji]: edit(swap) }, /fuji .*里程先后/],
  ['新编号插进登记表中间', { ...added, [registry]: edit((r) => r.fuji.real.splice(2, 0, extraRow())) }, /fuji .*已发布/],
  ['新图没有登记', added, /fuji .*登记表/],
  ['登记的里程与照片不同', { [registry]: edit((r) => (r.fuji.real[1][1] += 1)) }, /fuji .*登记表/],
  ['登记表里编号重复', { [registry]: edit((r) => r.fuji.real.push(r.fuji.real[0])) }, /fuji .*重复/],
  ['三处一起删掉最后一张', { 'public/catalog.json': count(4), [registry]: edit((r) => r.fuji.real.pop()), [fuji]: edit((v) => v.pop()) }, /fuji .*已发布/],
  ['登记表少了整条路线', { [registry]: edit((r) => delete r['badu-ginkgo']) }, /badu-ginkgo .*已发布/],
  ['360 编号换序', { [registry]: edit((r) => swap(r.jiuxi['360'])) }, /jiuxi .*已发布/],
  ['360 编号没有对应画面', { [registry]: edit((r) => r.jiuxi['360'].push('g3')) }, /jiuxi .*360° 画面/],
])
  test('会拦下：' + name, () => assert.match(tampered(changes).errors.join('\n'), want))

// 每种坏法都要写出文件路径和原因。改了内容的文件同时换上相符的摘要，免得只靠摘要挡住。
const resealed = (folder, run) => {
  const bytes = run(Buffer.from(real(`public/${folder}/jiuxi.bin`)))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return { [`public/${folder}/jiuxi.bin`]: () => bytes, [`public/${folder}/jiuxi.json`]: edit((g) => (g.sha256 = sha256)) }
}
for (const [folder, name] of [['terrain', '近景'], ['horizon', '远景']]) {
  const [grid, bin] = [`public/${folder}/jiuxi.json`, `public/${folder}/jiuxi.bin`]
  for (const [what, changes, why] of [
    ['二进制缺失', { [bin]: () => undefined }, 'ENOENT'],
    ['元数据缺失', { [grid]: () => undefined }, 'ENOENT'],
    ['二进制被换', { [bin]: (b) => (b.writeInt16LE(8000, 40000), b) }, '摘要不符'],
    ['二进制截短', resealed(folder, (b) => b.subarray(0, b.length / 2)), '大小不符'],
    ['高低与元数据不符', resealed(folder, (b) => (b.writeInt16LE(8000, 40000), b)), '最高或最低'],
    ['网格换成别处的', { [grid]: edit((g) => (g.lon += 1)) }, '范围不符'],
    ['来源清单为空', { [grid]: edit((g) => (g.sources = [])) }, '来源缺失'],
    ['来源不是清单', { [grid]: edit((g) => (g.sources = 'srtm/N30E120.tif')) }, '来源缺失'],
    ['来源空白', { [grid]: edit((g) => g.sources.push(' ')) }, '不认识的来源'],
    ['来源陌生', { [grid]: edit((g) => g.sources.push('mystery/a.tif')) }, '不认识的来源“mystery/a.tif”'],
    ['来源撞上内置属性名', { [grid]: edit((g) => g.sources.push('constructor/a.tif')) }, '不认识的来源'],
  ])
    test(`会拦下：${name}${what}`, () => {
      const errors = tampered(changes).errors.filter((e) => e.startsWith('jiuxi ') && e.includes(name))
      assert.ok(errors.some((e) => e.includes(`public/${folder}/jiuxi.`) && e.includes(why)), errors.join('\n'))
    })
}
test('会拦下：高程来源的署名、年份或许可空白，每条用到它的路线都写明', () => {
  for (const key of ['title', 'author', 'year', 'license']) {
    const { errors } = tampered({}, { ...elevation, kartverket: { ...elevation.kartverket, [key]: ' ' } })
    assert.match(errors.join('\n'), /preikestolen .*public\/terrain\/preikestolen\.json.*kartverket.*署名或许可/)
    assert.ok(errors.every((e) => /kartverket/.test(e)))
  }
})
test('会拦下：地形署名文件缺失或空白', () => {
  for (const change of [() => undefined, () => Buffer.from('\n')])
    assert.match(tampered({ 'public/terrain/credits.txt': change }).errors.join('\n'), /public\/terrain\/credits\.txt/)
})
test('246 套高程的来源都能认出，来源窗口照登记写，未注明的年份不补', () => {
  const used = new Set()
  for (const { id } of report.rows)
    for (const folder of ['terrain', 'horizon']) for (const s of parse(`public/${folder}/${id}.json`).sources) used.add(s.split('/')[0])
  assert.deepEqual([...used].sort(), Object.keys(elevation).sort())
  for (const key of ['srtm', 'eudem', 'ned13', 'kartverket']) assert.equal(elevation[key].year, '采集年份未注明')
  for (const row of report.rows) assert.match(row.checks[1][1], /近景和远景.*署名和许可/)
})

const jiuxi = 'public/views/jiuxi.json'
const alps = 'public/views/plan-aiguille.json'
for (const [name, changes, want] of [
  ['来源指向另一张照片', { [jiuxi]: edit((v) => (v[0].source = v[1].source)) }, /jiuxi 第 1 张.*来源/],
  ['两张照片的来源对调', { [jiuxi]: edit((v) => ([v[0].source, v[1].source] = [v[1].source, v[0].source])) }, /jiuxi 第 2 张.*来源/],
  ['两张照片的作者对调', { 'public/views/preikestolen.json': edit((v) => ([v[0].author, v[1].author] = [v[1].author, v[0].author])) }, /preikestolen .*署名/],
  ['两张照片的标题对调', { [jiuxi]: edit((v) => ([v[0].title, v[1].title] = [v[1].title, v[0].title])) }, /jiuxi .*署名/],
  ['来源改成查不到编号的文件页', { [jiuxi]: edit((v) => (v[0].source = 'https://commons.wikimedia.org/wiki/File:A.jpg')) }, /jiuxi 第 1 张.*来源/],
  ['全景来源换成另一张', { [alps]: edit((v) => (v[0].source = v[1].source)) }, /plan-aiguille 第 1 张.*来源/],
  ['全景写成普通照片', { [alps]: edit((v) => (v[0].kind = 'photo')) }, /plan-aiguille 第 1 张.*来源/],
  ['同一张图用在两条路线', { 'public/views/junzhang.json': edit((v) => Object.assign(v[0], { src: '/views/163137158.webp', source: 'https://commons.wikimedia.org/?curid=163137158' })) }, /(junzhang|qingshanhu) .*照片重复/],
])
  test('会拦下：' + name, () => assert.match(tampered(changes).errors.join('\n'), want))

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

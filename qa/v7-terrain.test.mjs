// V7 高程更换：换源的路线、改后的数字、说明文字，以及「已核对」登记随文件失效。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { audit, disk, limits } from '../scripts/audit.ts'
import { climb, figures, headline, replyText, shareText } from '../src/stations.ts'

const text = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const read = (name) => JSON.parse(text(name))
const catalog = read('public/catalog.json')
const trail = (id) => catalog.find((t) => t.id === id)
const slope = ({ profile, length }) => Math.max(...profile.slice(1).map((h, i) => (Math.abs(h - profile[i]) * 200) / length))

const glo = ['wudang', 'songshan', 'qingdao', 'suzhou-creek', 'tianmu-dashuwang', 'zhangli', 'qingliangfeng', 'chuishan', 'huishan-flower', 'qingshanhu', 'yixing-longji', 'huihang', 'dragons-back', 'jizu', 'yading', 'bonan', 'kunpeng', 'lantau']
test('十八条路线的近景和远景都用 GLO-30，署名文件逐条写明', () => {
  const credits = text('public/terrain/credits.txt')
  for (const id of glo) {
    for (const folder of ['terrain', 'horizon']) assert.deepEqual(read(`public/${folder}/${id}.json`).sources, ['Copernicus DEM GLO-30'], folder + id)
    assert.ok(credits.includes(trail(id).name), id)
  }
})
test('原来的假高低没有了', () => {
  assert.ok(trail('chuishan').peak >= 240, '圌山塔旁')
  assert.ok(trail('huishan-flower').peak >= 325, '三茅峰 328.98 m')
  assert.ok(trail('suzhou-creek').low >= 0 && trail('qingdao').low >= 0, '水边不该在海平面以下')
  for (const id of ['wudang', 'zhangli', 'qingliangfeng', 'huishan-flower']) assert.ok(slope(trail(id)) < 1, id)
})
test('抽查出的七条：峰顶不再偏低，爬升不再虚高', () => {
  assert.ok(trail('lantau').peak >= 915, '凤凰山，香港官方 5 m 数据 932 m')
  assert.ok(trail('jizu').peak >= 3220, '金顶')
  for (const [id, most] of [['huihang', 500], ['dragons-back', 240], ['yading', 280], ['bonan', 3750], ['kunpeng', 210]]) assert.ok(trail(id).ascent <= most, id)
  // 美国官方数据支持现在的值，不跟着换。
  assert.ok(!read('public/terrain/bright-angel.json').sources.includes('Copernicus DEM GLO-30'))
})
test('迷雾步道的近景用 USGS 1 m 高程，2.1 km 处不再有 127% 的假坡', () => {
  const near = read('public/terrain/yosemite.json')
  assert.deepEqual(near.sources.map((s) => s.split('/')[0]), ['3dep'])
  assert.match(near.source, /^https:\/\/elevation\.nationalmap\.gov\/.*\/ImageServer\/$/)
  assert.ok(slope(trail('yosemite')) < 0.8)
  assert.deepEqual(read('public/horizon/yosemite.json').sources.map((s) => s.split('/')[0]), ['ned13'])
  assert.match(text('public/terrain/credits.txt'), /迷雾步道.*3DEP/)
})
test('圌山的说明只写路线本身，原表的地名疑问留在清单里', () => {
  for (const { description } of [trail('chuishan'), read('public/tracks/chuishan.json'), read('data/jiangsu2.json').find((t) => t.id === 'chuishan')])
    assert.equal(description, '从圌山东南山脚沿石阶登至报恩塔附近，山北是长江。仅收上山段。')
  assert.ok(text('scripts/jiangsu2.py').includes('山北是长江。仅收上山段。'))
  assert.match(read('data/classics.json').find((c) => c.track === 'chuishan').feature, /原地点待核/)
})

const real = disk(new URL('../', import.meta.url))
const book = 'data/verified.json'
// 替换几个文件，其余读真实数据。
const changed = (changes) =>
  audit((path) => {
    if (!(path in changes)) return real(path)
    const old = Buffer.from(real(path))
    const value = changes[path](/\.json$/.test(path) ? JSON.parse(old.toString()) : old)
    if (value === undefined) throw Error('ENOENT ' + path)
    return Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))
  })
const edit = (run) => (value) => (run(value), value)
const row = (report, id) => report.rows.find((r) => r.id === id)
const height = (r) => r.checks.find(([area]) => area === '高程')[1]
const now = audit(real)
const cleared = ['li-river', 'santaishan', 'nanhuang', 'qingdao', 'suzhou-creek', 'yubeng', 'fanjing', 'qiniang', 'songshan', 'tianmu-dashuwang']
test('已核对的十条不再写待核，体检里写明事实、依据和日期，爬升仍是未知', () => {
  assert.deepEqual(now.errors, [])
  for (const id of cleared) {
    assert.deepEqual(row(now, id).doubts, [], id)
    assert.match(height(row(now, id)), /已核对（2026-12-25）/, id)
    assert.doesNotMatch(height(row(now, id)), /待核/, id)
  }
  assert.match(height(row(now, 'li-river')), /沿线高差 36 m.*爬升写未知/)
  assert.match(height(row(now, 'fanjing')), /坡度 117%/)
  assert.match(height(row(now, 'qiniang')), /每公里估算爬升 334 m/)
  assert.equal(now.rows.filter((r) => r.doubts.length).length, 18)
})
test('只核对了高差的两条，其余疑问照旧待核', () => {
  assert.match(row(now, 'qingshanhu').doubts.join(), /^轨迹有一处相邻点相距 303 m[^。]*。$/)
  assert.match(row(now, 'dingshan').doubts.join(), /^路线名称或范围[^。]*。$/)
  assert.match(row(now, 'yixing-longji').doubts.join(), /307 m/)
})
test('布道石保留待核，并写明终点高程可能偏低约 40 m', () => {
  assert.match(row(now, 'preikestolen').doubts.join(), /坡度.*终点高程可能偏低约 40 m/)
})
test('博南古道网格太粗，爬升处处写未知并待核，不写 3,745 m，也不当成 0', () => {
  const t = trail('bonan')
  assert.equal(climb(t), '')
  assert.equal(figures(t).ascent, '')
  for (const words of [headline(t), shareText(t), replyText(t, '去')]) {
    assert.match(words, /爬升未知/)
    assert.doesNotMatch(words, /3,?745|爬升约/)
  }
  assert.deepEqual(row(now, 'bonan').doubts, ['路线长，地形网格每格 146 m，按网格算出的爬升 3,745 m 偏高。按原始高程沿线计算约 2,900–3,000 m，待核。'])
  // 体检不再说爬升相符，免得和「未知」打架。其余路线照旧这样写。
  assert.match(height(row(now, 'bonan')), /，最高和最低海拔都与目录相符。爬升写未知，原因见待核。/)
  assert.doesNotMatch(height(row(now, 'bonan')), /爬升、最高/)
  assert.match(height(row(now, 'yubeng')), /爬升、最高和最低海拔都与目录相符。/)
  assert.equal(trail('bonan').ascent, 3745)
  // 其余路线照旧：起伏不到 50 米才写未知。
  for (const x of catalog) assert.equal(climb(x) === '', x.id === 'bonan' || x.peak - x.low < 50, x.id)
})
test('页面只从 stations.ts 取爬升，没有第二处自己算', () => {
  const files = readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.ts') && !['stations.ts', 'model.ts'].includes(f))
  for (const f of files) assert.doesNotMatch(text('src/' + f), /\.ascent\b/, f)
  assert.match(text('src/library.ts'), /climb\(t\)/)
})
test('苏州河只以 GLO-30 为据，雨崩和梵净山写明坡度的算法', () => {
  const creek = read(book).checked.find((c) => c.id === 'suzhou-creek')
  assert.match(creek.basis, /只有 GLO-30 一套可用/)
  assert.doesNotMatch(creek.basis, /NASADEM/)
  assert.deepEqual(creek.sources, ['https://registry.opendata.aws/copernicus-dem/'])
  for (const id of ['yubeng', 'fanjing']) assert.match(height(row(now, id)), /按不短于 30 m 的一段算/)
})
test('阈值没有放宽', () => {
  const { reliefMetres, steepest, climbPerKm, sparseMetres, breakMetres } = limits
  assert.deepEqual([reliefMetres, steepest, climbPerKm, sparseMetres, breakMetres], [50, 1, 300, 300, 450])
})
// 换了文件并补上相符的摘要，体检本身没有错误，只有登记失效。
const seal = (value) => createHash('sha256').update(value).digest('hex')
const list = 'public/catalog.json'
const moved = (id) => {
  const track = read(`public/tracks/${id}.json`)
  track.points[1][0] += 0.000001
  const sha256 = seal(JSON.stringify(track.points))
  return { [`public/tracks/${id}.json`]: () => ({ ...track, sha256 }), [list]: edit((all) => (all.find((t) => t.id === id).sha256 = sha256)) }
}
const lifted = (id) => {
  const bytes = Buffer.from(real(`public/terrain/${id}.bin`))
  // 西北角一格，离路线很远。
  bytes.writeInt16LE(bytes.readInt16LE(0) + 1, 0)
  return { [`public/terrain/${id}.bin`]: () => bytes, [`public/terrain/${id}.json`]: edit((g) => (g.sha256 = seal(bytes))) }
}
for (const [what, change] of [['轨迹', moved], ['高程', lifted]])
  test(what + '文件一变，登记自动失效，重新写待核', () => {
    for (const id of ['li-river', 'fanjing', 'qiniang', 'songshan']) {
      const report = changed(change(id))
      assert.deepEqual(report.errors, [], id)
      assert.ok(row(report, id).doubts.length, id)
      assert.doesNotMatch(height(row(report, id)), /已核对/, id)
      assert.deepEqual(row(report, 'yubeng').doubts, [])
    }
    assert.doesNotMatch(row(changed(change('preikestolen')), 'preikestolen').doubts.join(), /偏低约 40 m/)
  })
test('登记只管写明的那一项', () => {
  const report = changed({ [book]: edit((b) => (b.checked = b.checked.filter((c) => c.id !== 'songshan' || c.kind !== 'climb'))) })
  assert.match(row(report, 'songshan').doubts.join(), /^每公里估算爬升/)
})
for (const [what, run, want] of [
  ['路线编号写错', (b) => (b.checked[0].id = 'nowhere'), /nowhere/],
  ['类型不认识', (b) => (b.checked[0].kind = 'sparse'), /类型/],
  ['没有依据', (b) => (b.checked[0].basis = ' '), /依据/],
  ['没有来源', (b) => (b.checked[0].sources = []), /来源/],
  ['日期不对', (b) => (b.checked[0].date = '昨天'), /日期/],
  ['重复登记', (b) => b.checked.push(b.checked[0]), /重复/],
  ['布道石那条没有来源', (b) => (b.known[0].sources = []), /preikestolen.*来源/],
])
  test('会拦下已核对登记：' + what, () => assert.match(changed({ [book]: edit(run) }).errors.join('\n'), want))
test('会拦下：已核对登记文件缺失', () => assert.match(changed({ [book]: () => undefined }).errors.join('\n'), /verified\.json/))

// V6：杭州西湖群山四条选段的起终点、坐标、照片和范围说明。期望值逐条写在这里，不从被测数据推出。离线运行。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sharedPage } from '../src/card.ts'
import * as listing from '../src/directory.ts'
import { coverageOf, rangeOf, returnOf, walkOf } from '../src/directory.ts'

const file = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const read = (name) => JSON.parse(file(name))
const trails = read('public/catalog.json')
const trail = (id) => trails.find((t) => t.id === id)
const osm = (kind, id) => `https://www.openstreetmap.org/${kind}/${id}`
// 起终点坐标取自 2026-12-17 的 OSM 节点，六位小数。anchors 是另一处独立的地名依据。
const routes = {
  'west-lake': {
    from: '五云山横路口', to: '北高峰附近',
    start: [756935483, 120.095165, 30.197516], end: [28784780, 120.091916, 30.248354],
    source: osm('relation', 21583093), metres: 7905, points: 528,
    anchors: [osm('way', 4495110), osm('way', 1496423566), osm('node', 2763362675), osm('way', 1057818345)],
    says: ['杭州西湖标毅线', '约 50 m', '关系名不是十里琅珰'],
    classic: '十里琅珰',
    photos: 'p56153648 p56258943 p56164671 p56047457 p56047335',
  },
  fengzhe: {
    from: '北高峰附近', to: '老和山游步道西溪路口',
    start: [28784780, 120.091916, 30.248354], end: [4627773833, 120.114835, 30.273773],
    source: osm('way', 587415781), metres: 4408, points: 311,
    ways: [587415781, 1496276808, 587415785, 1566536102, 587415790],
    anchors: [osm('node', 2763362675), osm('way', 587415790), osm('way', 585017415)],
    says: ['老和山游步道（西溪路-北高峰）', '不是完整穿越'],
    classic: '风浙线（穿）',
    photos: 'p56047278 p53328939 p56065108 p56065136 p56065169',
  },
  'west-lake-heart': {
    from: '宝石山下一弄路口', to: '栖霞岭路附近岔口',
    start: [6642625045, 120.144691, 30.262393], end: [3891307092, 120.131144, 30.257383],
    source: osm('way', 589666433), metres: 2081, points: 122,
    ways: [589666433, 584423052, 277309779, 587415802],
    anchors: [osm('way', 706869402), osm('node', 6642989277), osm('way', 1467037356), osm('way', 220971924), osm('node', 2300358751), osm('way', 220971923)],
    says: ['约 25 m', '约 117 m', '未到路面', '不是心形闭环'],
    classic: '西湖爱心线',
    photos: 'p163738914 p170606569 p121533999 p190252684 p119671345',
  },
  biaoyi: {
    from: '老玉皇山路口', to: '万松书院一带',
    start: [4536391770, 120.147579, 30.220328], end: [2907226770, 120.154769, 30.231027],
    source: osm('way', 1566536108), metres: 1890, points: 192,
    ways: [1566536108, 287057866, 343460285, 1566536096],
    anchors: [osm('way', 1566536083), osm('way', 1566536105), osm('way', 1566536091), osm('way', 1107037577)],
    says: ['约 26 m', '未核实到门口', '不是标毅线全程'],
    classic: '标毅线',
    photos: 'p56114120 p56238781 p56238949 p56114254 p56114040',
  },
}
const each = Object.entries(routes)
const document = () => file('data/西湖群山.md')
// 每条路线在说明里只有一行主表，以反引号编号开头。
const rowOf = (id) => {
  const rows = document().split('\n').filter((l) => l.startsWith(`| \`${id}\` |`))
  assert.equal(rows.length, 1, id)
  return rows[0]
}
const radius = 6371008.8
const rad = Math.PI / 180
const apart = ([a, b], [c, d]) => {
  const h = Math.sin(((d - b) * rad) / 2) ** 2 + Math.cos(b * rad) * Math.cos(d * rad) * Math.sin(((c - a) * rad) / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(h))
}

test('四条的起终点写到具体路口，返程都是未知', () => {
  const walks = read('data/walks.json')
  for (const [id, { from, to }] of each) {
    assert.deepEqual(walks[id], [from, to], id)
    assert.deepEqual(walkOf(id), { from, to, back: '返程未知' }, id)
    assert.equal(rangeOf(walkOf(id)), `${from} → ${to}`)
    assert.equal(returnOf(walkOf(id)), '未知')
  }
})
test('轨迹首尾就是登记的 OSM 节点坐标，中间连续、不重复，里程与坐标相符', () => {
  for (const [id, { start, end, source, metres, points: count, ways }] of each) {
    const t = trail(id)
    const track = read(`public/tracks/${id}.json`)
    const { points } = track
    assert.deepEqual(points[0], start.slice(1), id)
    assert.deepEqual(points.at(-1), end.slice(1), id)
    assert.equal(points.length, count, id)
    assert.equal(new Set(points.map(String)).size, count, `${id} 有重复点`)
    const spans = points.slice(1).map((p, i) => apart(points[i], p))
    assert.ok(Math.min(...spans) > 0 && Math.max(...spans) < 70, `${id} 最远一步 ${Math.max(...spans)}`)
    const length = spans.reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(length - t.length) <= 10, `${id} ${length}`)
    assert.ok(Math.abs(length - metres) <= 10, `${id} ${length}`)
    assert.equal(createHash('sha256').update(JSON.stringify(points)).digest('hex'), t.sha256, id)
    assert.equal(t.source, source)
    assert.deepEqual(track.sourceWays, ways, id)
  }
  // 两条在北高峰附近首尾相接，是同一个节点。
  assert.deepEqual(routes['west-lake'].end, routes.fengzhe.start)
})
test('来源说明逐行写明编号、起终点原话、节点坐标、独立锚点和来源', () => {
  for (const [id, { from, to, start, end, source, anchors, says }] of each) {
    const row = rowOf(id)
    for (const text of [from, to, ...says]) assert.ok(row.includes(text), `${id} 缺「${text}」`)
    for (const [node, lon, lat] of [start, end]) {
      assert.ok(row.includes(`](${osm('node', node)})`), `${id} 缺节点 ${node}`)
      assert.ok(row.includes(`${lon}, ${lat}`), `${id} 缺坐标 ${lon}, ${lat}`)
    }
    for (const link of [source, ...anchors]) assert.ok(row.includes(`](${link})`), `${id} 缺 ${link}`)
  }
  const text = document()
  assert.match(text, /© OpenStreetMap 贡献者\]\(https:\/\/www\.openstreetmap\.org\/copyright\)/)
  assert.match(text, /ODbL 1\.0\]\(https:\/\/opendatacommons\.org\/licenses\/odbl\/1-0\/\)/)
  assert.match(text, /仅供预览，不能用于导航/)
  assert.doesNotMatch(text, /\/Users\/|\/Volumes\/|file:|localhost/, '不写机器路径')
})
test('都是选段，不代称全程，页面文字不添门口、闭环或心形', () => {
  const classics = read('data/classics.json')
  for (const [id, { from, to, classic }] of each) {
    const t = trail(id)
    assert.equal(coverageOf(t), '选段', id)
    assert.match(rowOf(id), /选段/)
    assert.match(rowOf(id), /返程未知/)
    const card = sharedPage(file('index.html'), t, []).match(/<section id="card"[\s\S]*?<\/section>/)[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    for (const text of [`起点 ${from}`, `终点 ${to}`, '返程 未知', '范围 选段', '估算爬升 约', '仅供预览，不能用于导航']) assert.ok(card.includes(text), `${id} 缺「${text}」：${card}`)
    assert.doesNotMatch(card + t.description, /全程|全线|完整|闭环|环线|心形|门口|岳庙/, id)
    // 经典叫法只各对应一条选段，说明里交代它不等于整条走法。
    assert.deepEqual(classics.filter((c) => c.track === id).map((c) => c.name), [classic], id)
    assert.ok(rowOf(id).includes(`「${classic}」`), `${id} 缺叫法 ${classic}`)
  }
  assert.match(document(), /叫法[^\n]*没有核实整条民间走法/)
})
test('二十站都有登记、原图和可用许可，里程误差不超过 10 米，说明里逐站署名', () => {
  const registry = read('data/stations.json')
  const lines = document().split('\n')
  let n = 0
  for (const [id, { photos }] of each) {
    const { points } = read(`public/tracks/${id}.json`)
    const shots = read(`public/views/${id}.json`)
    const names = photos.split(' ')
    assert.deepEqual(registry[id], { real: shots.map((s, i) => [names[i], s.metres]), 360: [] }, id)
    assert.equal(trail(id).photoCount, 5)
    shots.forEach((s, i) => {
      const number = names[i].slice(1)
      assert.equal(s.src, `/views/${number}.webp`)
      for (const folder of ['', 'small/']) assert.ok(existsSync(new URL(`../public/views/${folder}${number}.webp`, import.meta.url)), s.src)
      assert.equal(s.source, 'https://commons.wikimedia.org/?curid=' + number)
      const [, kind, version] = /^CC (BY|BY-SA) (\d\.\d)$/.exec(s.license)
      assert.equal(s.licenseUrl, `https://creativecommons.org/licenses/${kind.toLowerCase()}/${version}`)
      // 从拍摄坐标到轨迹最近处重新量一遍。
      let best = [Infinity, 0]
      let walked = 0
      for (let k = 1; k < points.length; k++) {
        const [[x, y], [u, v]] = [points[k - 1], points[k]].map(([lon, lat]) => [(lon - s.point[0]) * rad * radius * Math.cos(s.point[1] * rad), (lat - s.point[1]) * rad * radius])
        const span = Math.hypot(u - x, v - y)
        const f = Math.min(1, Math.max(0, -(x * (u - x) + y * (v - y)) / span ** 2))
        const off = Math.hypot(x + f * (u - x), y + f * (v - y))
        if (off < best[0]) best = [off, walked + f * span]
        walked += span
      }
      assert.ok(Math.abs(best[1] - s.metres) <= 10, `${s.src} 算得 ${best[1]}，写 ${s.metres}`)
      assert.ok(best[0] <= 70, `${s.src} 离轨迹 ${best[0]}`)
      const own = lines.filter((l) => l.includes(`](${s.source})`))
      assert.equal(own.length, 1, s.source)
      for (const text of [names[i], `${(s.metres / 1000).toFixed(2)} km`, s.author, s.year, `[${s.license}](${s.licenseUrl})`]) assert.ok(own[0].includes(text), `${names[i]} 缺「${text}」`)
      n++
    })
    // 最长一段没有照片的路，说明里照实写。
    const edges = [0, ...shots.map((s) => s.metres), trail(id).length]
    const [a, b] = edges.slice(1).map((b, i) => [edges[i], b]).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a))
    assert.ok(rowOf(id).includes(`${(a / 1000).toFixed(2)}–${(b / 1000).toFixed(2)} km 没有实拍`), id)
  }
  assert.equal(n, 20)
})

// 现名只用地图能证明的山路或范围。旧名只作检索入口，标毅线凤凰山段没有改名。
const named = {
  'west-lake': {
    name: '五云山经十里琅珰', old: '西湖十里琅珰', classic: '十里琅珰',
    says: ['五云山横路口', '沿山脊', '十里琅珰', '止于北高峰附近'], never: /全长|西湖十里琅珰/,
    words: ['十里琅珰', '琅珰', '五云山', '龙井', '茶园'],
  },
  fengzhe: {
    name: '老和山游步道', old: '风浙线老和山段', classic: '风浙线（穿）',
    says: ['北高峰附近', '老和山游步道', '西溪路', '只显示这一段', '未到浙大玉泉'], never: /风浙|末段/,
    words: ['风浙线', '风浙', '老和山', '桃源岭', '灵峰山'],
  },
  'west-lake-heart': {
    name: '宝石山葛岭段', old: '西湖爱心线宝石山段', classic: '西湖爱心线',
    says: ['宝石山下一弄路口', '保俶塔附近', '宝石山、葛岭', '栖霞岭路附近岔口', '未到栖霞岭路', '不绕回起点'], never: /爱心/,
    words: ['西湖爱心线', '宝石山', '葛岭', '保俶塔', '北山街'],
  },
  biaoyi: {
    name: '标毅线凤凰山段', classic: '标毅线',
    says: ['老玉皇山路口出发', '凤凰山', '万松书院一带', '未到院门'], never: /老玉皇宫/,
    words: ['标毅线', '凤凰山', '万松书院', '九华山', '老玉皇宫'],
  },
}
const names = Object.entries(named)
const search = (scope, query) => listing.directory(trails, new Set())(scope).filter((row) => listing.searchListing(row, query.toLowerCase().trim().split(/\s+/)))

test('现名和简介在目录、轨迹、数据、脚本、选线文档和分享页里一致，旧名不再当标题', () => {
  const china = file('data/中国选线.md')
  const jzh = file('data/江浙沪.md')
  for (const [id, { name, old, says, never }] of names) {
    const t = trail(id)
    assert.equal(t.name, name, id)
    for (const text of says) assert.ok(t.description.includes(text), `${id} 简介缺「${text}」：${t.description}`)
    assert.doesNotMatch(t.description, never, id)
    const west = id === 'west-lake'
    const origin = west ? 'data/china.json' : 'data/zhejiang.json'
    for (const from of [read(`public/tracks/${id}.json`), read(origin).find((r) => r.id === id)])
      assert.deepEqual([from.name, from.description], [name, t.description], id)
    const script = file(west ? 'scripts/trails.py' : 'scripts/zhejiang.py')
    assert.ok(script.includes(west ? `\n21583093 + west-lake ${name} 浙江 杭州 ${t.description}\n` : `('${id}', '${name}', '杭州',\n     '${t.description}',\n`), `${id} 脚本不一致`)
    if (west) assert.ok(china.includes(`| 浙江 · 杭州 | ${name} | 选段 | 7.91 |`), id)
    else assert.ok(jzh.includes(`| [${name}](https://ihiking.me/?trail=${id}&collection=jzh) | ${named[id].classic} | 选段 |`), id)
    const html = sharedPage(file('index.html'), t, [])
    assert.ok(html.includes(`<h1>${name}</h1>`), id)
    if (!old) continue
    for (const [where, text] of Object.entries({ html, script, china, jzh, catalog: file('public/catalog.json'), origin: file(origin) })) assert.ok(!text.includes(old), `${where} 还有旧名 ${old}`)
  }
})
test('旧名、清单名和现名都精确打开原来的编号，旧关键词仍能找到', () => {
  for (const [id, { name, old, classic, words }] of names) {
    if (old) assert.deepEqual(listing.aliases[id], [old], id)
    for (const query of [name, classic, ...(old ? [old] : [])])
      for (const scope of ['全部', '中国', '江浙沪']) assert.equal(listing.enterMatch(search('全部', query), search(scope, query), query)?.id, id, `${scope} ${query}`)
    for (const word of words) assert.ok(search('江浙沪', word).some((row) => row.trail?.id === id), `${id} 搜不到 ${word}`)
  }
  assert.equal(read('data/classics.json').length, 58)
})
test('普通清单以现名为题，经典清单以清单名为题并写明实际展示的地图段', () => {
  const rows = listing.directory(trails, new Set())('江浙沪')
  for (const [id, { name, classic }] of names) {
    const row = rows.find((r) => r.trail?.id === id)
    // 现名已经含清单名时，普通清单不再重复一遍。
    assert.deepEqual(listing.entryNames(row, false), [name, name.includes(classic) ? '' : '清单 · ' + classic], id)
    assert.deepEqual(listing.entryNames(row, true), [classic, '展示 ' + name], id)
  }
  // 其余经典路线同理：题目换成清单名后，地图段名不同就一定写出来。
  for (const row of rows.filter((r) => r.trail && r.classic))
    assert.deepEqual(listing.entryNames(row, true), [row.classic.name, row.classic.name === row.trail.name ? '' : '展示 ' + row.trail.name], row.trail.id)
  assert.match(file('src/library.ts'), /const \[label, other\] = entryNames\(/)
})
test('说明记下旧名、证据和区别', () => {
  const lines = document().split('\n')
  for (const [id, { name, old }] of names) {
    if (!old) continue
    const own = lines.filter((l) => l.startsWith(`| ${name} | ${old} |`))
    assert.equal(own.length, 1, id)
  }
  const text = document()
  for (const way of [4495110, 1534785959, 1057818345, 1057818346, 1057586617, 4565189, 400931596]) assert.ok(text.includes(`](${osm('way', way)})`), String(way))
  for (const words of ['2.34–2.99 km', '约 118 m 石阶不在本段内', '未到浙大玉泉', '不能证明是风浙线末段', '不能证明属于西湖爱心线']) assert.ok(text.includes(words), words)
  assert.doesNotMatch(text, /11070335695/)
})

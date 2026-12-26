// V7 小修的离线检查：城市加地名的搜索、成片里的路线带、封闭登记。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { direct, reliefOf, script, tall } from '../src/director.ts'
import { audit, closureErrors, disk } from '../scripts/audit.ts'
import { merge } from '../scripts/closures.mjs'
import { sharedPage } from '../src/card.ts'
import { closureChecked, closureLine, closureSentence, closureTag } from '../src/closures.ts'
import { aliases, ask, directory, explicitMatch, rankListing, searchListing } from '../src/directory.ts'
import { trace } from '../src/model.ts'
import { detail } from '../src/routes.ts'
import { shut, shutLine } from './expected.mjs'
import { band } from '../src/ribbon.ts'
import { choose } from '../src/shots.ts'
import { headline, replyText, shareText } from '../src/stations.ts'

const read = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url)))
const trails = read('public/catalog.json')
const rows = directory(trails, new Set())('全部')
const usual = (query) => rows.filter((row) => searchListing(row, query.toLowerCase().trim().split(/\s+/)))
const find = (query) => {
  const asked = ask(rows, query)
  const all = rows.filter(asked.matches).sort((a, b) => asked.rank(b) - asked.rank(a))
  return { all, ids: all.map((row) => row.trail?.id), opens: asked.sole(all)?.id }
}

test('城市加地名能列出候选，要找的那条排在最前', () => {
  for (const [query, id] of [['杭州九溪', 'jiuxi'], ['杭州市九溪', 'jiuxi'], ['浙江杭州九溪', 'jiuxi'], ['浙江省杭州市九溪', 'jiuxi'], ['杭州九溪十八涧', 'jiuxi'], ['常熟虞山', 'xiongying'], ['苏州虞山', 'xiongying'], ['江苏常熟虞山', 'xiongying'], ['湖州八都岕', 'badu-wulong'], ['杭州老和山', 'fengzhe']]) {
    const { ids } = find(query)
    assert.ok(ids.includes(id), `${query} ${ids}`)
    if (!query.includes('八都岕')) assert.equal(ids[0], id, `${query} ${ids}`)
  }
})
test('城市加地名只在唯一命中时回车打开，有几条就停在候选', () => {
  let one = 0, many = 0
  for (const t of trails)
    for (const place of new Set([t.region, t.place]))
      for (const name of [t.name, ...(aliases[t.id] ?? [])]) {
        const query = place + name
        if (usual(query).length) continue
        const { all, ids, opens } = find(query)
        assert.ok(ids.includes(t.id), query)
        if (all.length === 1) one++
        else many++
        assert.equal(opens, all.length === 1 ? t.id : undefined, `${query} ${ids}`)
      }
  assert.ok(one > 100 && many > 0, `${one} ${many}`)
})
test('地方不对、写了错别字、只写了一个字，都不凑结果', () => {
  for (const query of ['苏州九溪', '南京虞山', '上海九溪十八涧', '十里琅铛', '保叔塔', '杭州九西', '常熟于山', '杭州十里琅铛', '杭州溪', '杭州市'])
    if (!usual(query).length) assert.deepEqual(find(query).ids, [], query)
})
test('原来有结果的词，结果、次序和回车打开的路线都不变', () => {
  const words = new Set([...rows.flatMap(({ trail: t, classic: c }) => [t?.name, t?.place, t?.region, t?.country, c?.name, c?.place, c?.feature, ...(aliases[t?.id] ?? [])])].filter(Boolean).flatMap((s) => [s, ...[2, 3, 4].flatMap((n) => Array.from({ length: Math.max(0, s.length - n + 1) }, (_, i) => s.slice(i, i + n)))]))
  for (const pair of ['杭州 九溪', '苏州 雄鹰', '浙江 古道', '江浙沪 五峰山', '实景 杭州']) words.add(pair)
  let n = 0
  for (const query of words) {
    const before = usual(query).sort((a, b) => rankListing(b, query) - rankListing(a, query))
    if (!query.trim() || !before.length) continue
    n++
    const asked = ask(rows, query)
    const now = rows.filter(asked.matches).sort((a, b) => asked.rank(b) - asked.rank(a))
    assert.ok(now.length === before.length && now.every((row, i) => row === before[i]), query)
    assert.equal(asked.sole(now), explicitMatch(before, query), query)
  }
  assert.ok(n > 1000, String(n))
})

// 成片近景里人脚下那条路线带。地面高度取实际画出来的三角面。
const grid = (name) => new Int16Array(new Uint8Array(readFileSync(new URL('../public/' + name, import.meta.url))).buffer)
test('成片里的路线带贴在地面上，不被地形盖掉一块，人始终走在带子上', () => {
  for (const id of ['west-lake-heart', 'xiongying', 'jiuxi', 'yubeng', 'annapurna', 'huashan', 'fuji', 'preikestolen']) {
    const t = trails.find((t) => t.id === id)
    const data = grid(`terrain/${id}.bin`)
    const path = trace(read(`public/tracks/${id}.json`).points, t, data)
    const relief = reliefOf(t, data, grid(`horizon/${id}.bin`))
    const width = tall * 0.3
    const plan = direct(t, path, relief, script(t, choose(t, path, data).picks))
    const geometry = band(path, plan.place, relief, width, tall * 0.01)
    const p = geometry.getAttribute('position'), index = geometry.getIndex().array
    let all = 0, buried = 0, high = 0
    const cells = new Map()
    const cell = (x, z) => Math.floor(x / width) + ',' + Math.floor(z / width)
    for (let i = 0; i < index.length; i += 3) {
      const c = [0, 1, 2].map((k) => [p.getX(index[i + k]), p.getY(index[i + k]), p.getZ(index[i + k])])
      const area = Math.abs((c[1][0] - c[0][0]) * (c[2][2] - c[0][2]) - (c[2][0] - c[0][0]) * (c[1][2] - c[0][2])) / 2
      for (let a = 0; a <= 6; a++)
        for (let b = 0; a + b <= 6; b++) {
          const [x, y, z] = [0, 1, 2].map((k) => (c[0][k] * a + c[1][k] * b + c[2][k] * (6 - a - b)) / 6)
          const gap = y - relief(x, z)
          all += area
          if (gap < 0) buried += area
          if (gap > tall * 0.04) high += area
        }
      const xs = c.map((q) => q[0]), zs = c.map((q) => q[2])
      for (let x = Math.floor(Math.min(...xs) / width); x <= Math.floor(Math.max(...xs) / width); x++)
        for (let z = Math.floor(Math.min(...zs) / width); z <= Math.floor(Math.max(...zs) / width); z++) {
          const key = x + ',' + z
          if (!cells.has(key)) cells.set(key, [])
          cells.get(key).push(c)
        }
    }
    const covered = (x, z) => (cells.get(cell(x, z)) ?? []).some((c) => {
      const s = [0, 1, 2].map((k) => { const a = c[k], b = c[(k + 1) % 3]; return (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]) })
      return s.every((v) => v >= -1e-12) || s.every((v) => v <= 1e-12)
    })
    let steps = 0, off = 0
    for (let time = 0; time < plan.duration; time += 0.1) {
      const { position, pull, metres } = plan.frame(time)
      // 起点背后和终点前面本来就没有路。
      if (pull > 0.3 || Math.min(metres, path.at(-1).distance - metres) < width * t.size) continue
      for (let k = 0; k < 9; k++) {
        const r = k ? width * 0.4 : 0
        steps++
        if (!covered(position.x + r * Math.cos(k * 0.7854), position.z + r * Math.sin(k * 0.7854))) off++
      }
    }
    const share = (n, of) => Number(((100 * n) / of).toFixed(2))
    const said = `${id} 埋进地面 ${share(buried, all)}%，悬空 ${share(high, all)}%，脚边没有带子 ${share(off, steps)}%`
    assert.ok(buried / all < 0.01 && high / all < 0.01 && off / steps < 0.002, said)
  }
})

const notices = read('data/closures.json')
test('登记为封闭的路线，路线页、分享文案和无脚本分享页都写明；别的路线一个字不提', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.equal(closureLine('changshanao'), '已封山，禁止进入')
  assert.equal(closureLine('dongbaishan'), '东阳一侧景区 12 月 18 日起临时封闭，恢复时间未知')
  assert.equal(closureLine('tianmu-dashuwang'), '景区 12 月 19 日起临时封闭，恢复时间未知')
  for (const id of ['taizijian', 'taizijian-maxiaoling', 'zhexi-tianchi']) assert.equal(closureLine(id), '进山公路 12 月 19 日起临时封闭，恢复时间未知')
  for (const t of trails) {
    const tag = shut[t.id] ?? ''
    assert.equal(closureTag(t.id), tag, t.id)
    assert.equal(closureLine(t.id), shutLine[t.id] ?? '', t.id)
    const page = sharedPage(html, t, [])
    const whole = detail(t, trails, 0, false)
    if (!tag) {
      assert.ok(!('closures' in JSON.parse(JSON.stringify(whole))), t.id)
      for (const text of [headline(t), shareText(t), replyText(t, '去'), page]) assert.doesNotMatch(text, /封山|封闭|正常开放/, t.id)
      continue
    }
    const own = notices.filter((c) => c.id === t.id)
    assert.deepEqual(whole.closures, own)
    for (const text of [headline(t), shareText(t), replyText(t, '去')]) assert.ok(text.includes(tag), text)
    assert.ok(new RegExp(`og:title" content="[^"]*${tag}`).test(page) && page.includes(`og:description" content="${shutLine[t.id]}。`), t.id)
    const quiet = page.match(/<noscript>(?!<style)[\s\S]*?<\/noscript>/)[0]
    for (const c of own) assert.ok(quiet.includes(c.source) && quiet.includes(c.checked) && quiet.includes(c.note) && quiet.includes(c.what), t.id)
  }
})
test('提示带核对日期，按北京时间超过 30 天就说已超过一个月没有核对', () => {
  const at = (time) => closureChecked({ checked: '2026-12-25' }, Date.parse(time))
  assert.equal(at('2026-12-25T00:00:00+08:00'), '12 月 25 日核对')
  assert.equal(at('2027-01-24T23:59:59+08:00'), '12 月 25 日核对')
  assert.equal(at('2027-01-25T00:00:00+08:00'), '这条提醒已超过一个月没有核对')
})
test('公告写的结束日期过了，不说还封着，也不说已恢复', () => {
  const [before, after] = ['2027-05-15T23:59:59+08:00', '2027-05-16T00:00:00+08:00'].map((t) => Date.parse(t))
  assert.equal(closureLine('wutai', before), '五座台顶及周边 11 月 1 日起临时封闭，公告写到 2027 年 5 月 15 日')
  assert.equal(closureTag('wutai', before), '临时封闭')
  assert.equal(closureLine('wutai', after), '五座台顶及周边：公告写到 2027 年 5 月 15 日，是否恢复没有核对')
  assert.equal(closureTag('wutai', after), '封闭未核对')
  // 和核对日期同一年的不带年份。
  assert.equal(closureSentence({ id: 'x', kind: 'temporary', what: '景区', since: '2026-12-01', until: '2026-12-28', checked: '2026-12-25' }, before), '景区：公告写到 12 月 28 日，是否恢复没有核对')
  // 没写结束日期的不受影响。
  assert.equal(closureLine('kailash', after), closureLine('kailash', before))
})
test('起始日期查不到时不报错，也不写年份', () => {
  const c = { id: 'x', kind: 'temporary', what: '景区', since: null, checked: '2026-12-25' }
  assert.equal(closureSentence(c), '景区临时封闭，起始和恢复日期未知')
  assert.equal(closureSentence({ ...c, since: '2025-12-30' }), '景区 2025 年 12 月 30 日起临时封闭，恢复时间未知')
})
test('同一条路线登记几项时，每一项都能单独成句，路线页取最严的一项', () => {
  const road = notices.filter((c) => c.id === 'tianmu-dashuwang')
  assert.deepEqual(road.map((c) => closureSentence(c)), ['景区 12 月 19 日起临时封闭，恢复时间未知', '保护区公路 12 月 18 日起临时封闭，恢复时间未知'])
  assert.equal(closureLine('tianmu-dashuwang'), closureSentence(road[0]))
  const winter = { id: 'x', kind: 'seasonal', what: '山顶公路', since: null, when: '每年 6 月到 10 月', checked: '2026-12-25' }
  assert.equal(closureSentence(winter), '山顶公路每年 6 月到 10 月关闭')
})
test('各地的封闭按公告的实际范围写，不写成整条封闭', () => {
  for (const [id, tag, line] of [
    ['yubeng', '有封闭', '冰湖一带已禁止进入'],
    ['wugong', '临时封闭', '户外登山口 12 月 19 日起临时封闭，恢复时间未知'],
    ['hengshan', '有限制', '祝融峰以上区域 12 月 20 日起每天 14 时后禁止进入，恢复时间未知'],
    ['baizhangling', '临时封闭', '登山口和进山公路 12 月 19 日起临时封闭，恢复时间未知'],
    ['ninghai', '有限制', '茶山林场上山公路禁止车辆通行，起始和恢复日期未知'],
    ['gaolishan', '临时封闭', '高骊山区域临时封闭，起始和恢复日期未知'],
    ['fanjing', '临时封闭', '西线、江口步道和两处金顶临时封闭，起始和恢复日期未知'],
    ['fuji', '季节性封闭', '五合目至山顶每年 9 月到次年 6 月关闭'],
    ['yosemite', '季节性封闭', '瀑布旁石阶等两段每年冬季关闭'],
  ]) assert.deepEqual([closureTag(id, Date.parse('2026-12-25')), closureLine(id, Date.parse('2026-12-25'))], [tag, line], id)
  // 景区已公告恢复，不再提示。
  for (const id of ['three-gorges', 'songshan']) assert.ok(!closureLine(id), id)
})
test('封闭登记缺一项、写错路线或日期，构建就停下', () => {
  const ids = trails.map((t) => t.id)
  const errors = (change) => {
    const all = structuredClone(notices)
    change(all)
    return closureErrors(all, ids).join('\n')
  }
  assert.equal(errors(() => {}), '')
  for (const [change, want] of [
    [(l) => (l[1].id = 'no-such-route'), /没有这条路线/],
    [(l) => (l[1].kind = 'open'), /类型不认识/],
    [(l) => delete l[1].checked, /核对日期/],
    [(l) => (l[1].checked = '2026-02-30'), /核对日期/],
    [(l) => (l[1].since = null), /临时封闭缺起始日期/],
    [(l) => delete l[0].since, /起始日期无效/],
    [(l) => (l[1].since = '2027-01-01'), /晚于核对日期/],
    [(l) => (l[1].kind = 'seasonal'), /要写 null/],
    [(l) => delete l[1].what, /封的是什么/],
    [(l) => (l[1].what = '从东阳一侧上山的整个风景名胜区'), /超过 12 个字/],
    [(l) => (l[1].act = '不许登山露营攀岩徒步穿越和所有别的事'), /超过 16 个字/],
    [(l) => (l[1].until = '2026-12-01'), /结束日期无效/],
    [(l) => (l[0].until = '2027-05-01'), /结束日期无效/],
    [(l) => (l[1].when = '每年 2 月'), /每年哪几个月/],
    [(l) => Object.assign(l[1], { kind: 'seasonal', since: null }), /每年哪几个月/],
    [(l) => (l[1].note = ' '), /缺说明/],
    [(l) => (l[1].note = '<b>'), /尖括号/],
    [(l) => delete l[1].source, /缺来源名/],
    [(l) => delete l[1].url, /来源链接/],
    [(l) => (l[1].url = 'javascript:alert(1)'), /来源链接/],
  ]) assert.match(errors(change), want)
  // 体检真的读了这份登记。
  const real = disk(new URL('../', import.meta.url))
  const missing = audit((path) => ['public/catalog.json', 'data/stations.json'].includes(path) ? real(path) : (() => { throw Error('缺文件') })())
  assert.ok(missing.errors.some((e) => e.startsWith('封闭登记 data/closures.json 读取失败')))
})
test('从 CSV 一次导入：引号、逗号和换行都对，重复导入不会多出来，列不对就拒绝', () => {
  const head = 'id,kind,what,since,checked,note,source,url,when'
  const text = `\uFEFF${head}\r\nfuji,seasonal,登山道,,2026-12-25,"说明，含 ""引号"", 逗号\n和换行",来源,https://example.com/a,每年 9 月到次年 6 月\r\njiuxi,temporary,景区,2026-12-20,2026-12-25,说明,来源,https://example.com/b,\r\n`
  const once = merge(notices, text)
  assert.equal(once.length, notices.length + 2)
  assert.deepEqual(once.slice(0, notices.length), notices)
  assert.deepEqual(once.at(-2), { id: 'fuji', kind: 'seasonal', what: '登山道', since: null, checked: '2026-12-25', note: '说明，含 "引号", 逗号\n和换行', source: '来源', url: 'https://example.com/a', when: '每年 9 月到次年 6 月' })
  assert.deepEqual(closureErrors(once, trails.map((t) => t.id)), [])
  assert.deepEqual(merge(once, text), once)
  assert.throws(() => merge(notices, text.replace('what,', '')), /列名不符，缺 what/)
  assert.throws(() => merge(notices, `${head}\nfuji,seasonal`), /第 2 行有 2 格/)
  assert.throws(() => merge(notices, `${head}\n"fuji`), /引号没有闭合/)
})
test('更正稿的「动作」列：换了公告来源也是改原来那条，不会变成两条', () => {
  const old = [
    { id: 'a', what: '甲', url: 'https://example.com/1' },
    { id: 'b', what: '乙', url: 'https://example.com/2' },
    { id: 'b', what: '丙', url: 'https://example.com/3' }
  ]
  const row = (id, what, act) => `id,kind,what,since,checked,note,source,url,动作\n${id},temporary,${what},,2026-12-27,说明,来源,https://example.com/9,${act}`
  const names = (list) => list.map((c) => `${c.id}${c.what}${c.url.at(-1)}`).join(' ')
  assert.equal(names(merge(old, row('a', '甲', '改'))), 'a甲9 b乙2 b丙3')
  assert.equal(names(merge(old, row('a', '新范围', '改'))), 'a新范围9 b乙2 b丙3')
  assert.equal(names(merge(old, row('b', '丙', '去掉'))), 'a甲1 b乙2')
  assert.equal(names(merge(old, row('b', '丁', '新增'))), 'a甲1 b乙2 b丙3 b丁9')
  assert.ok(!('动作' in merge(old, row('a', '甲', '改'))[0]))
  assert.throws(() => merge(old, row('b', '丁', '改')), /有 几条对得上/)
  assert.throws(() => merge(old, row('c', '丁', '去掉')), /有 零条对得上/)
  assert.throws(() => merge(old, row('a', '甲', '换')), /不认识/)
})

// 发现下一站：数据体检、筛选规则、链接。规则的期望值在这里另算，不经过 src/find.ts。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { audit, disk } from '../scripts/audit.ts'
import { checkFind, findFile, remarksOf, sift } from '../scripts/find.ts'
import { blank, choices, groundGap, judge, keys, openingLine, origins, readConditions, shareOf, sizeOf, sortOut, withClosures, wording, writeConditions } from '../src/find.ts'
import { closureSentence, closuresOf } from '../src/closures.ts'
import { checkLink } from '../src/links.ts'
import { publicLink } from '../src/report.ts'
import { climb } from '../src/stations.ts'

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const trails = read('public/catalog.json')
const data = read('data/find.json')
const closures = read('data/closures.json')
const facts = findFile(data, trails)
const stops = Object.entries(facts).map(([id, fact]) => {
  const t = trails.find((t) => t.id === id)
  return { ...withClosures(fact, closuresOf(id), closureSentence), id, ...sizeOf(t) }
})
const stop = (more = {}) => ({ id: 'x', km: 4, up: 200, drive: [100, null, null, null, null], ground: [0, 0, 0, 4000], share: 0, softSteps: 0, walkIn: [0, 0], closed: '', paused: '', ...more })
const ask = (more = {}) => ({ ...blank, from: 'xujiahui', within: '120', ...more })
const group = (t, now) => {
  const { why, lacks } = judge(t, now)
  return why.length ? 'no' : lacks.length ? 'unknown' : 'yes'
}

const photographed = () => stops.flatMap((t) => t.more.filter((x) => /照片可见/.test(x)).map((x) => [t, x]))
test('筛选数据正好 58 条经典路线，每个值有来源、许可和日期', () => {
  assert.deepEqual(checkFind(data, trails), [])
  assert.equal(stops.length, 58)
  // 车程未知的都写了原因，裁定的几条照裁定写。换数据后条数会变，所以不写死条数。
  for (const t of stops) assert.equal(!!t.why, t.drive.every((m) => m === null), t.id)
  assert.match(facts.maoshan.why, /不能自驾上山/)
  assert.equal(facts.huishan.why, '起点旁升降杆仅限内部车辆')
  assert.match(facts.qionglong.note, /能否开到御道口未核实/)
  assert.match(facts.dingshan.note, /能否.*未核实/)
  assert.match(facts.changshanao.why, /已封山，禁止进入/)
  assert.equal(facts.jiuxi.note, '双休日单双号限行')
  for (const [id, r] of Object.entries(data.routes)) assert.equal(!!facts[id].note, !!r.driveNote, id)
  assert.deepEqual(Object.fromEntries(photographed().map(([t, line]) => [t.id, line.split('，')[0]])), {
    'tianmu-dashuwang': '2019 年照片可见石板', huashanbone: '2015 年照片可见石板', wufengshan: '2015 年照片可见土路、碎石',
  })
})
test('照片可见的路面不算标注，也不写米数', () => {
  assert.equal(photographed().length, 3)
  for (const [t, line] of photographed()) {
    assert.equal(groundGap(t), '路面未知', t.id)
    assert.doesNotMatch(line, /\d ?(m|米|公里)/)
    assert.match(line, /，只代表拍到的地方，不算标注$/)
  }
})
test('给人看的话里没有地图编号、内部用语和站外地址', () => {
  const said = JSON.stringify(facts)
  assert.doesNotMatch(said, /[NWR]\d{6,}|第 ?\d ?路|协调人|待你定|access=|foot=|https?:|@/)
})
// 要直接说的：这里另写一遍，不借用 scripts/find.ts 的规则。
const grave = /封山|封闭|封过|闭过|关闭|禁止|严禁|不得|不许|不开放|禁停|险|铁链|冲塌|围网|护栏|易结冰|救援|升降杆|不能自驾|换乘|只能走|只许步行|野路|混行/
test('提醒一条不少：每一条要么直接显示，要么折叠，不重复也不丢', () => {
  let total = 0
  for (const [id, r] of Object.entries(data.routes)) {
    const { note, limits, more } = remarksOf(r)
    // 页面拿到的就是这些：直接显示的一样，折叠的一条不少，另加停车、路面明细、实拍和地点。
    assert.deepEqual([facts[id].note, facts[id].limits], [note, limits], id)
    assert.ok(more.every((x) => facts[id].more.includes(x)) && /^停车/.test(facts[id].more[0]) && facts[id].more.length >= more.length + 3, id)
    const raw = [...(r.driveNote ? [r.driveNote.text] : []), ...(r.limits?.items ?? []).map((x) => x.text)]
    const flat = (text) => text.replace(/[^\u4e00-\u9fff]/g, '').replace(/景区|开放|时间|停车后还要走爬升才?到起点/g, '')
    // 原文的字数，等于直接显示的加折叠的：没有哪句话两边都没有，或两边都有。
    const [want, got] = [raw, [note, ...limits, ...more]].map((all) => [...all.map(flat).join('')].sort().join(''))
    if (id !== 'gaolishan' && id !== 'qionglong' && id !== 'qionglongheart') assert.equal(got, want, id)
    assert.equal(new Set([...limits, ...more]).size, limits.length + more.length, id)
    total += limits.length + more.length
  }
  assert.ok(total > 100, total)
  // 这三条的原文有编者用语，换过说法，单独核对。
  assert.deepEqual(facts.gaolishan.limits, ['地图标为只许步行', '近三年救援 46 次', '要求遵守封山管控、禁火'])
  for (const id of ['qionglong', 'qionglongheart']) assert.deepEqual([facts[id].limits.length, remarksOf(data.routes[id]).more.length, remarksOf(data.routes[id]).more[1]], [1, 2, '收费景区，80 元，进出受景区时间限制'], id)
})
test('封闭、可能封山、险段、外来车进不去的话从不折叠', () => {
  // 只有往年的通知，或车程旁已经说过同一件事，才可以折叠。
  const known = new Set(['zoumagang 枫桥镇在进山卡口查火种，点名走马岗；不是封山', 'lingbai 2022 年巡查要求禁止机动车上山', 'dayangrabbit 杨梅季（2026 年为 6 月 3 至 22 日）树山全天不开放'])
  const hidden = Object.entries(facts).flatMap(([id, f]) => f.more.filter((x) => grave.test(x)).map((x) => id + ' ' + x))
  assert.deepEqual(hidden.filter((x) => !known.has(x)), [
    // 价钱里提到交通车。不能自驾、要换乘，另有一条直接显示。
  ])
  assert.match(facts.lingbai.note, /不要开车上山/)
  assert.match(facts.dayangrabbit.note, /杨梅季可能全天不开放/)
  assert.match(facts.maoshan.limits.join(), /不能自驾上山.*换乘/)
  // 没见过的新话一律直接显示。
  assert.deepEqual(sift(['没见过的话；另收门票；进山要封山登记，收费'], '', '2026-12-25'), { limits: ['没见过的话', '进山要封山登记，收费'], more: ['另收门票'] })
  // 禁止、限行遇上门票，仍然直接显示。旧年份按核对那年算。
  assert.deepEqual(sift(['收费停车场禁止外来车', '2025 年通知禁止上山', '2026 年通知禁止上山'], '', '2026-12-25'), { limits: ['收费停车场禁止外来车', '2026 年通知禁止上山'], more: ['2025 年通知禁止上山'] })
})
test('营业时间写成「景区时间」，票价照留，不写开放', () => {
  const said = JSON.stringify(facts)
  for (const want of ['旺山景区时间 9:00–17:00，车能否开到到达点未核实', '仙佛谷景区内，景区时间 8:30–16:30，外来车能否开到未核实', '携程写门票 39 元起、景区时间 8:30–16:30', '大阳山景区时间 9:00–17:00，40 元', '天池山和花山景区时间 8:00–16:30，合票 60 元', '平台页面写景区时间 09:00–16:00，未见官方原文', '收费景区：景区时间 7:30–17:00，门票旺季 100 元'])
    assert.ok(said.includes(want), want)
  assert.doesNotMatch(said, /\d 开放|开放时间|开放 ?\d/)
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
    ['没有开放核对日期', (d) => (d.routes.jiuxi.openChecked = null), /jiuxi .*开放情况/],
    ['路面缺来源', (d) => (d.routes.jiuxi.ground.source = ''), /jiuxi .*路面缺来源/],
    ['路面米数对不上', (d) => (d.routes.jiuxi.ground.unknown += 90), /jiuxi .*路面合计/],
    ['照片早于 2015 年', (d) => (d.routes.wufengshan.seen.taken = '2009'), /wufengshan .*2015/],
    ['限制写成开放', (d) => (d.routes.jiuxi.limits = { ...d.routes.wangshan.limits, items: [{ kind: '通行限制', text: '全年开放' }] }), /jiuxi 的卡片写了“开放”：全年开放/],
    ['车程提醒写成开放', (d) => (d.routes.wangshan.driveNote.text = '旺山对外开放，9:00 起'), /wangshan 的卡片写了“开放”/],
    ['车程日期不一', (d) => (d.routes.jiuxi.driveInfo = { ...d.routes.jiuxi.driveInfo, date: '2026-12-26' }), /车程不是同一天算的，页面只写一个日期：2026-12-25、2026-12-26/],
    ['停车点写成开放', (d) => (d.routes.wangshan.parking = { ...d.routes.wangshan.parking, open: true, name: '已开放停车场' }), /wangshan 的卡片写了“开放”/],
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

test('封山和临时封闭都不进符合，固定季节只提醒', () => {
  const c = (kind, checked = '2026-12-25') => ({ kind, checked })
  const of = (...list) => withClosures({ ...facts.jiuxi, limits: ['原有'], checked: '2026-12-24' }, list, (x) => '说' + x.kind)
  const got = (x) => [x.closed, x.paused, x.limits.join(), x.checked]
  assert.deepEqual(got(of()), ['', '', '原有', '2026-12-24'])
  assert.deepEqual(got(of(c('closed'), c('temporary'), c('seasonal', '2026-12-26'))), ['说closed', '说temporary', '说seasonal,原有', '2026-12-26'])
  // 临时封闭有两项时都写出来；只有季节性的，仍可以进符合。
  assert.deepEqual(got(of(c('temporary'), c('temporary'))).slice(0, 2), ['', '说temporary；说temporary'])
  assert.deepEqual(got(of(c('seasonal'))).slice(0, 3), ['', '', '说seasonal,原有'])

  assert.equal(group(stop({ closed: '已封山，禁止进入' }), ask()), 'no')
  assert.equal(group(stop({ paused: '临时封闭' }), ask()), 'unknown')
  // 已知超出仍是不符合。
  assert.equal(group(stop({ paused: '临时封闭' }), ask({ within: '90' })), 'no')

  // 登记里的每一条：任何出发点、最宽的条件都不进符合，说的话也对。
  const shut = closures.filter((x) => x.kind !== 'seasonal')
  assert.ok(shut.length)
  for (const { id, kind } of shut) {
    const t = stops.find((t) => t.id === id)
    if (!t) continue
    for (const [from] of origins) assert.notEqual(group(t, ask({ from, within: '180' })), 'yes', id)
    // 有几项就写几句，一句不重复、不漏。
    const said = (kind === 'closed' ? t.closed : t.paused).split('；')
    assert.deepEqual(said, closuresOf(id).filter((x) => x.kind === kind).map(closureSentence), id)
    assert.equal(new Set(said).size, said.length, id)
    for (const x of said) assert.match(x, /\S/)
    assert.doesNotMatch(said.join(), /undefined|null|NaN/)
  }
  assert.ok(stops.find((t) => t.id === 'changshanao').closed && stops.find((t) => t.id === 'dongbaishan').paused)
  for (const t of stops) if (!closures.some((c) => c.id === t.id)) assert.equal(t.closed + t.paused, '', t.id)
})
test('起始日期未知、公告已过期、只限制一部分时，话写对，仍算资料未知', () => {
  const at = Date.parse('2026-12-25T12:00:00+08:00')
  const c = (more) => ({ id: 'jiuxi', kind: 'temporary', what: '景区', since: null, checked: '2026-12-25', ...more })
  const of = (list, now = at) => withClosures({ ...stop({}), limits: [], checked: '2026-12-25' }, list, (x) => closureSentence(x, now))
  for (const [more, text, now] of [
    [{}, '景区临时封闭，起始和恢复日期未知'],
    [{ since: '2026-12-19' }, '景区 12 月 19 日起临时封闭，恢复时间未知'],
    [{ until: '2026-12-25' }, '景区临时封闭，起始日期未知，公告写到 12 月 25 日'],
    // 过了最后一天，按北京时间算，前一分钟还不算过。
    [{ until: '2026-12-25' }, '景区临时封闭，起始日期未知，公告写到 12 月 25 日', Date.parse('2026-12-25T23:59:00+08:00')],
    [{ until: '2026-12-25' }, '景区：公告写到 12 月 25 日，是否恢复没有核对', Date.parse('2026-12-26T00:00:00+08:00')],
    [{ act: '每天 14 时后禁止进入', since: '2026-12-19' }, '景区 12 月 19 日起每天 14 时后禁止进入，恢复时间未知'],
  ]) {
    const t = of([c(more)], now)
    assert.equal(t.paused, text)
    assert.equal(group(t, ask()), 'unknown', text)
  }
  const yearly = of([c({ kind: 'seasonal', when: '每年 6 月到 10 月' })])
  assert.deepEqual([yearly.paused, yearly.limits[0], group(yearly, ask())], ['', '景区每年 6 月到 10 月关闭', group(stop({}), ask())])
})
test('开放情况写明核对日期，超过 30 天就说很久没核对，从不说已开放', () => {
  const line = (...day) => openingLine('2026-12-25', new Date(...day))
  const fresh = '开放情况核对于 2026-12-25，出发前看景区公告'
  const old = '开放情况已超过一个月没有核对'
  assert.equal(line(2026, 11, 25), fresh)
  // 按访客当地的日期，与几点打开无关。
  assert.equal(line(2027, 0, 24, 23, 59), fresh)
  assert.equal(line(2027, 0, 25, 0, 0), old)
  assert.equal(line(2027, 5, 1), old)
  // 设备日期早于核对日也不出错。
  assert.equal(line(2026, 0, 1), fresh)
  for (const t of stops) assert.match(t.checked, /^20\d\d-\d\d-\d\d$/, t.id)
})

test('爬升只取页面认可的数：写「未知」的路线，设了爬升上限就进资料未知', () => {
  for (const t of trails) {
    const shown = climb(t)
    assert.equal(sizeOf(t).up, shown ? Math.round(t.ascent) : null, t.id)
  }
  const bonan = trails.find((t) => t.id === 'bonan')
  assert.ok(bonan.ascent > 3000)
  assert.equal(sizeOf(bonan).up, null)
  assert.equal(group(stop({ ...sizeOf(bonan), km: 4 }), ask({ up: '1000' })), 'unknown')
  // 网页代码里只有 stations.ts 的 climb 能读目录里的爬升。
  const readers = readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.ts'))
    .flatMap((f) => (readFileSync(new URL('../src/' + f, import.meta.url), 'utf8').match(/^.*\.ascent\b.*$/gm) ?? []).map((line) => [f, line.trim()]))
  assert.deepEqual(readers.filter(([, line]) => !line.startsWith('//')).map(([f]) => f), ['stations.ts'])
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
test('停车后走到起点的路，已知的算进上限，不知道的只按本段比', () => {
  const walk = (walkIn, more) => stop({ km: 4.5, up: 250, walkIn, ...more })
  const km = (t) => group(t, ask({ km: '5' }))
  assert.deepEqual([499, 500, 501].map((m) => km(walk([m, 0]))), ['yes', 'yes', 'no'])
  assert.equal(km(walk(null)), 'yes')
  const up = (t) => group(t, ask({ up: '300' }))
  assert.deepEqual([49, 50, 51].map((m) => up(walk([900, m]))), ['yes', 'yes', 'no'])
  assert.equal(up(walk([900, null])), 'yes')
  assert.deepEqual(judge(walk([501, 51]), ask({ km: '5', up: '300' })).why, ['加上到起点的路超长', '加上到起点的路爬升超出'])
  // 本段爬升未知时，光是走到起点就超了，也算超出。
  assert.equal(up(walk([900, 301], { up: null })), 'no')
  assert.equal(up(walk([900, 20], { up: null })), 'unknown')
  // 五云山：本段 7.9 km 不变，先走 1754 m、爬 311 m。
  const wuyun = stops.find((t) => t.id === 'west-lake')
  assert.deepEqual([wuyun.km, wuyun.walkIn], [7.9, [1754, 311]])
  assert.equal(group({ ...wuyun, drive: [100] }, ask({ km: '8' })), 'no')
  // 到达点待核的，不拿它的步行距离来比。
  assert.equal(facts.changle.walkIn, null)
})
test('报告问题里的筛选条件只留菜单里有的值，从不带出发点', () => {
  const link = (search) => publicLink('https://ihiking.me/' + search).slice('https://ihiking.me/'.length)
  const now = { from: 'suzhou', within: '120', km: '5', up: '300', avoid: 'steps' }
  assert.equal(link(writeConditions(now, true)), writeConditions(now))
  assert.equal(link('?find=1&from=suzhou&within=me@x.com&km=05&up=300m&avoid=home&phone=138'), '?find=1')
  assert.equal(link('?find=2&trail=jiuxi'), '?trail=jiuxi')
  for (const [key, values] of Object.entries(choices)) for (const value of values) assert.equal(link(`?${key}=${value}`), `?${key}=${value}`)
})
test('老链接的检查结果不变，find 写错会说明', () => {
  const notes = (search) => checkLink(new URLSearchParams(search), trails).notes
  assert.deepEqual(notes('find=1&within=120'), [])
  assert.match(notes('find=2')[0].text, /“2”不认识/)
  // 路线和 find 同时出现时以路线为准，不多一句提示。
  assert.deepEqual(notes('trail=jiuxi&find=1'), [])
  assert.deepEqual(notes('trail=jiuxi&find=x'), [])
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
              !t.closed && !t.paused && from && within && t.drive[at] !== null && t.drive[at] <= +within &&
              (!km || Math.round(t.km * 1000) + (t.walkIn?.[0] ?? 0) <= km * 1000) && (!up || (t.up !== null && t.up + (t.walkIn?.[1] ?? 0) <= +up)) &&
              (!avoid || t.ground[3] === 0) &&
              !(['steps', 'both'].includes(avoid) && t.ground[1]) &&
              !(['dirt', 'both'].includes(avoid) && (t.ground[2] || t.softSteps)))
            assert.deepEqual(yes.map((v) => v.t.id).sort(), fit.map((t) => t.id).sort(), JSON.stringify(now))
          }
  assert.equal(n, 6 * 6 * 5 * 5 * 4)
})
test('符合的由近到远', () => {
  const { yes } = sortOut(stops, ask())
  const minutes = yes.map((v) => v.t.drive[0])
  assert.deepEqual(minutes, [...minutes].sort((a, b) => a - b))
  assert.ok(yes.length > 10)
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
  assert.match(notes.join(), /出发点“shanghai”不认识.*车程“100”不认识.*2 个不同的里程/)
  // 同一个值写两遍不算冲突。
  assert.deepEqual(readConditions(new URLSearchParams('km=5&km=5')), { now: { ...blank, km: '5' }, notes: [] })
})

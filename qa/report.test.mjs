import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkLink } from '../src/links.ts'
import { stopsFor } from '../src/panoramas.ts'
import { beijing, browserOf, copyText, publicLink, reportText } from '../src/report.ts'
import { indexOf, photoId, spotOf } from '../src/stations.ts'

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const trails = read('public/catalog.json')
const chrome =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.110 Safari/537.36'
const report = (link, more = {}) =>
  reportText({
    version: 'v2',
    link,
    agent: chrome,
    screen: { width: 360, height: 740 },
    view: '开',
    time: new Date('2026-12-23T17:05:59Z'),
    ...more,
  })

test('链接只留白名单参数，去掉未知参数、锚点、账号和路径', () => {
  const dirty =
    'https://me:secret@ihiking.me/private/a.html?trail=jiuxi&view=real&spot=p56223472&at=0.303551&phone=13800000000&lat=30.2&lon=120.1&utm_source=wx&token=abc#user=1'
  assert.equal(publicLink(dirty), 'https://ihiking.me/?trail=jiuxi&view=real&spot=p56223472&at=0.303551')
  const page = 'https://ihiking.me/?trail=jiuxi&collection=jzh&province=浙江&city=杭州&at=0.5&flat=1'
  assert.equal(decodeURIComponent(publicLink(page)), page)
  // 同名参数只留第一个，不让第二个值夹带内容。
  assert.equal(publicLink('https://ihiking.me/?trail=jiuxi&trail=me@x.com'), 'https://ihiking.me/?trail=jiuxi')
})
test('报告是六行纯文本，只有约定的六项', () => {
  assert.equal(
    report('https://ihiking.me/?trail=jiuxi&at=0.5&name=me#x'),
    [
      '版本：v2',
      '链接：https://ihiking.me/?trail=jiuxi&at=0.5',
      '浏览器：Chrome 143',
      '屏幕：360×740',
      '3D：开',
      '时间：2026-12-24 01:05（北京时间）',
    ].join('\n'),
  )
  assert.equal(beijing(new Date('2026-12-31T16:00:00Z')), '2027-01-01 00:00')
})
test('浏览器只写类型和版本，认不出就写未知，不带完整 UA', () => {
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  for (const [agent, want] of [
    [chrome, 'Chrome 143'],
    [chrome + ' Edg/143.0.3650.80', 'Edge 143'],
    [ios + 'Version/18.5 Mobile/15E148 Safari/604.1', 'Safari 18.5'],
    [ios + 'CriOS/143.0.7499.108 Mobile/15E148 Safari/604.1', 'Chrome 143'],
    [ios + 'Mobile/15E148 MicroMessenger/8.0.66(0x18004236) NetType/WIFI Language/zh_CN', '微信 8'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', 'Firefox 146'],
    ['Mozilla/5.0 (Linux; Android 15; SM-S9310) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36', '三星浏览器 29'],
    ['SomeApp/1.0 (张三的手机)', '未知'],
    ['', '未知'],
  ])
    assert.equal(browserOf(agent), want)
})
test('每一站的报告文本里都有链接，打开后仍是同一站、同一里程，没有提示', () => {
  let n = 0
  for (const t of trails) {
    const photos = t.photoCount ? read(`public/views/${t.id}.json`) : []
    const lists = [
      ['real', photos.map((v) => [photoId(v.src), v.metres])],
      ['360', (stopsFor(t.id) ?? []).map((s) => [s.id, s.metres])],
    ]
    for (const [view, list] of lists)
      list.forEach(([id, metres], i) => {
        const q = new URLSearchParams({ trail: t.id, view, spot: spotOf(t.id, id, i), at: (metres / t.length).toFixed(6) })
        const text = report('https://ihiking.me/?' + q + '&from=group#me')
        const [link] = text.match(/https:\S+/)
        const { clean, notes } = checkLink(new URL(link).searchParams, trails)
        assert.deepEqual(notes, [], link)
        assert.equal(clean.get('trail'), t.id)
        assert.equal(indexOf(t.id, view, clean.get('spot'), list.map((s) => s[0])), i, link)
        assert.ok(Math.abs(clean.get('at') * t.length - metres) <= 10, link)
        n++
      })
  }
  assert.ok(n > 100, String(n))
})
test('剪贴板拒绝或不存在时返回失败，交给手动复制', async () => {
  const got = []
  assert.equal(await copyText('现场', { writeText: async (s) => void got.push(s) }), true)
  assert.deepEqual(got, ['现场'])
  const denied = { writeText: async () => { throw new DOMException('x', 'NotAllowedError') } }
  assert.equal(await copyText('现场', denied), false)
  assert.equal(await copyText('现场', undefined), false)
})

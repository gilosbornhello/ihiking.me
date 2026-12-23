import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as links from '../src/links.ts'
import * as stations from '../src/stations.ts'
import * as report from '../src/report.ts'

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
const trails = read('public/catalog.json')
const trail = (id) => trails.find((t) => t.id === id)
const open = (href) => {
  const { pathname, search } = new URL(href, 'https://ihiking.me')
  return links.checkLink(links.readLink({ pathname, search }), trails)
}

test('路径里的路线优先，旧参数照旧，两者一致时不提示', () => {
  for (const t of trails)
    for (const href of [`/r/${t.id}/`, `/r/${t.id}`, `/r/${t.id}/index.html`, `/r/${t.id}/?trail=${t.id}`, `/?trail=${t.id}`]) {
      const { clean, notes } = open(href)
      assert.deepEqual(notes, [], href)
      assert.equal(clean.toString(), 'trail=' + t.id, href)
    }
  assert.equal(open('/r/jiuxi/?view=real&spot=3&at=0.3').clean.toString(), 'trail=jiuxi&view=real&spot=3&at=0.3')
  assert.equal(open('/').clean.toString(), '')
})
test('路径和参数写了两条路线时用路径那条并说明，不拿另一条的站点和里程来套', () => {
  const { clean, notes } = open('/r/jiuxi/?trail=xiongying&view=real&spot=3&at=0.8')
  assert.equal(clean.toString(), 'trail=jiuxi')
  assert.equal(notes.length, 1)
  assert.match(notes[0].text, /两个不同的路线.*“九溪十八涧”/)
  assert.equal(notes[0].act, 'search')
})
test('路径里的坏路线明说，不改用参数里的路线', () => {
  for (const href of ['/r/not-a-route/', '/r/not-a-route/?trail=jiuxi', '/r/', '/r', '/r/%E0%A4%A/', '/r/jiuxi/extra/', '/r/JIUXI/']) {
    const { clean, notes } = open(href)
    assert.equal(clean.get('trail'), null, href)
    assert.match(notes[0].text, /没有找到路线.*不是链接里的那条/, href)
  }
  // 其他坏参数在新路径上沿用同样的提示。
  for (const [query, want] of [['view=real&spot=99', /第 99 站不存在/], ['at=7', /里程位置/], ['view=movie', /movie/], ['province=江苏', /不在.*江苏/]])
    assert.match(open('/r/jiuxi/?' + query).notes[0].text, want)
})
test('换路线时路径跟着换，旧根地址保持原样', () => {
  assert.equal(links.pagePath('/r/jiuxi/', 'xiongying'), '/r/xiongying/')
  assert.equal(links.pagePath('/', 'xiongying'), '/')
  assert.equal(links.pagePath('/index.html', 'xiongying'), '/index.html')
})
test('分享文案带路名、里程、爬升和缺口，不带链接', () => {
  assert.equal(stations.shareText(trail('jiuxi')), '九溪十八涧 · 本段 1.7 km · 爬升约 88 m。没有实拍最长一段 0.53–0.81 km。')
  assert.equal(stations.shareText(trail('badu-ginkgo')).split('。')[1], '整段没有站内实景')
  assert.match(stations.shareText(trail('li-river')), /爬升未知。整段没有站内实景。$/)
})
test('没有登记的照片路线，缺口由照片里程算出', () => {
  const photos = read('public/views/qingshanhu.json').map((v) => v.metres)
  const t = trail('qingshanhu')
  const edges = [0, ...photos, t.length]
  const widest = Math.max(...edges.slice(1).map((m, i) => m - edges[i]))
  const [from, to] = stations.figures(t, photos).gap.match(/[\d.]+/g).map(Number)
  assert.ok(Math.abs((to - from) * 1000 - widest) <= 10)
})
test('四种回话都是本人的口气，数字与路线页相同', () => {
  assert.deepEqual(stations.replies, ['去', '不去', '换一条', '还不确定'])
  assert.equal(stations.replyText(trail('jiuxi'), '去'), '我看完九溪十八涧（本段 1.7 km，爬升约 88 m）：去')
  assert.match(stations.replyText(trail('li-river'), '还不确定'), /^我看完.+（本段 [\d.]+ km，爬升未知）：还不确定$/)
})
test('系统分享分别带 text 和 url，取消不算成功也不算失败', async () => {
  const got = []
  const message = { title: '标题', text: '文案', url: 'https://ihiking.me/r/jiuxi/' }
  assert.equal(await report.systemShare(message, { share: async (m) => void got.push(m) }), 'shared')
  assert.deepEqual(got, [message])
  const fail = (name) => ({ share: async () => { throw new DOMException('x', name) } })
  assert.equal(await report.systemShare(message, fail('AbortError')), 'cancelled')
  assert.equal(await report.systemShare(message, fail('NotAllowedError')), 'failed')
})

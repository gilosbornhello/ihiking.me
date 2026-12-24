// V7 小修的离线检查：城市加地名的搜索。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { aliases, ask, directory, explicitMatch, rankListing, searchListing } from '../src/directory.ts'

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

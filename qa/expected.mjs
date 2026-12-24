// 分享页和分享文案的期望值。直接由目录和素材文件算出，不经过被测代码。
import { readFileSync } from 'node:fs'

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)))
export const trails = read('public/catalog.json')
const ground = read('data/street-views.json')
// 登记为封闭的路线，文案里紧跟路名写明。一条路线有几项时取最严的。
const notices = read('data/closures.json')
export const shut = {}
export const shutLine = {}
const first = {}
for (const [kind, tag] of [['seasonal', '季节性封闭'], ['temporary', '临时封闭'], ['closed', '已封山']])
  for (const c of notices) if (c.kind === kind) {
    const whole = c.what === '整片山'
    const word = kind !== 'closed' ? (c.act ? '有限制' : tag) : whole ? tag : '有封闭'
    // 公告写的日期过了，既不说还封着，也不说已恢复。
    const over = c.until && new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) > c.until
    const year = (date) => date.slice(0, 4) === c.checked.slice(0, 4) ? '' : date.slice(0, 4) + ' 年 '
    const on = (date) => date.split('-').slice(1).map(Number).join(' 月 ') + ' 日'
    const line = {
      seasonal: () => c.what + (/^\d/.test(c.when) ? ' ' : '') + c.when + (c.act || '关闭'),
      temporary: () => over ? `${c.what}：公告写到 ${year(c.until)}${on(c.until)}，是否恢复没有核对` : !c.since ? `${c.what}${c.act || '临时封闭'}，起始和恢复日期未知` : `${c.what} ${year(c.since)}${on(c.since)}起${c.act || '临时封闭'}，${c.until ? `公告写到 ${year(c.until)}${on(c.until)}` : '恢复时间未知'}`,
      closed: () => whole ? '已封山，禁止进入' : `${c.what}已${c.act || '封闭'}`,
    }[kind]()
    // 同一档里有几项时，取登记在前的一项。
    if (first[c.id] !== kind) [shut[c.id], shutLine[c.id], first[c.id]] = [over ? '封闭未核对' : word, line, kind]
  }
export const low = ['li-river', 'qingdao', 'suzhou-creek', 'santaishan', 'qingshanhu', 'nanhuang', 'dingshan']
// 爬升写未知的：起伏不到 50 米的，和网格太粗、爬升偏高的博南古道。
export const vague = [...low, 'bonan']
// 起终点另由 v5.test.mjs 逐个对照路线说明和选线文档的原话。
export const ends = Object.fromEntries(Object.entries(read('data/walks.json')).map(([id, [from, to]]) => [id, [from, to]]))
Object.assign(ends, {
  jiuxi: ['九溪烟树旁', '上龙井路口'],
  xiongying: ['龙殿', '龙殿'],
  'badu-wulong': ['乌龙古道山脚', '未知'],
  'badu-ginkgo': ['乌龙古道山脚', '杏福方一站附近（未到园门）'],
})
// 有原话证明不含返程的 8 条：页面上的写法、出处文件。写法就是出处里的原话，不从路线名推断。
export const oneway = {
  baizhangling: ['按单程展示', 'data/浙西.md'],
  xingmeijian: ['按单程展示', 'data/浙西.md'],
  taizijian: ['按单程展示', 'data/浙西.md'],
  'taizijian-maxiaoling': ['不含回程', 'data/zhejiang.json'],
  zhangli: ['不含大环线北侧的回程', 'data/zhejiang2.json'],
  longwangshan: ['不含往返', 'data/zhejiang2.json'],
  'junzhang-baojie': ['未收湖岸回程', 'data/江苏补线.md'],
  chuishan: ['仅收上山段', 'data/jiangsu2.json'],
}
export function expected(t) {
  const length = `本段 ${(t.length / 1000).toFixed(1)} km`
  const climb = vague.includes(t.id) ? '爬升未知' : `爬升约 ${t.ascent.toLocaleString('en-US')} m`
  const metres = [...(t.photoCount ? read(`public/views/${t.id}.json`) : []), ...(ground[t.id] ?? [])].map((v) => v.metres)
  const edges = [0, ...metres.sort((a, b) => a - b), t.length]
  const [from, to] = edges.slice(1).map((b, i) => [edges[i], b]).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a))
  const gap = metres.length
    ? `没有实拍最长一段 ${(from / 1000).toFixed(2)}–${(to / 1000).toFixed(2)} km`
    : '整段没有站内实景'
  return { title: [t.name, shut[t.id], length, climb].filter(Boolean).join(' · '), gap, length, climb }
}

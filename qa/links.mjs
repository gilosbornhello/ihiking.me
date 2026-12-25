// 旧链接、站点编号和无效参数的清单。不启动浏览器，npm test 也用它锁定数量。
import { readFileSync } from 'node:fs'

export const four = ['jiuxi', 'xiongying', 'badu-wulong', 'badu-ginkgo']
// 旧链接里的站点编号。Google 在前，720云 在后；编号一经分享就不能变。
const yun = (first, scenes) => scenes.map((path, i) => ({ number: first + i, url: 'https://www.720yun.com/t/' + path }))
const ginkgo = yun(1, [1747742, 1747745, 1747744, 1747750].map((s) => '2fb20uf8w4g?scene_id=' + s))
export const stations = {
  jiuxi: { google: 2, yun: yun(3, ['42529jb5u1s?scene_id=400516', '70124u8djyr?scene_id=1933291']) },
  xiongying: { google: 5, yun: yun(6, [24433724, 24650692, 24433725, 25585845].map((s) => 'f34juOhnvy2?scene_id=' + s)) },
  'badu-wulong': { google: 0, yun: ginkgo },
  'badu-ginkgo': { google: 0, yun: ginkgo },
}

// 主人 2026-12-25 定的首页路线。这里另写一遍，不借用网页自己的常量。
export const home = 'jiuxi'

// 期望：route 页面应显示的路线；view 应打开的画面；notice 是否必须提示。
export const bad = (query, route, notice, view = 'none') => ({ query, route, view, notice })
export const invalid = [
  bad('?trail=not-a-route', home, /没有找到路线/),
  bad('?trail=not-a-route&view=real&spot=3&at=0.5', home, /没有找到路线/),
  bad('?trail=<img src=x>', home, /没有找到路线/),
  bad('?trail=jiuxi&view=real&spot=99', 'jiuxi', /第 99 站不存在/),
  bad('?trail=jiuxi&view=real&spot=0', 'jiuxi', /第 0 站不存在/),
  bad('?trail=xiongying&view=360&spot=abc', 'xiongying', /画面在这条路线上找不到/),
  bad('?trail=badu-ginkgo&view=360&spot=12', 'badu-ginkgo', /第 12 站不存在/),
  bad('?trail=badu-wulong&view=real', 'badu-wulong', /没有沿途照片/),
  bad('?trail=badu-wulong&view=360', 'badu-wulong', /没有站内实景.*原网站/),
  bad('?trail=badu-ginkgo&view=360&spot=360', 'badu-ginkgo', /没有站内实景.*原网站/),
  bad('?trail=badu-ginkgo&spot=2', 'badu-ginkgo', /这个画面改为在原网站查看/),
  bad('?trail=jiuxi&view=360&spot=5', 'jiuxi', /第 5 站不存在/),
  bad('?trail=xiongying&view=360&spot=10', 'xiongying', /第 10 站不存在/),
  bad('?trail=yubeng&view=360', 'yubeng', /没有.*全景/),
  bad('?trail=jiuxi&view=movie', 'jiuxi', /movie/),
  bad('?trail=jiuxi&at=7', 'jiuxi', /里程位置/),
  bad('?trail=jiuxi&at=abc', 'jiuxi', /里程位置/),
  bad('?collection=nowhere', home, /nowhere/),
  bad('?collection=jzh&city=火星', null, /火星/),
  bad('?province=火星', null, /火星/),
  // 缺路线名：里程、站点、画面都无从对应。
  ...['view=real&spot=3', 'spot=3', 'view=real', 'view=360', 'view=walk', 'at=0.5', 'view=movie', 'spot=abc'].map((q) =>
    bad('?' + q, home, /缺少路线名/),
  ),
  bad('?view=globe&spot=3', home, /缺少路线名/, 'globe'),
  bad('?collection=jzh&view=real&spot=3', 'wufengshan', /缺少路线名/),
  // 有路线、有站点，但没说看照片还是 360°。
  bad('?trail=jiuxi&spot=3', 'jiuxi', /第 3 站.*没有打开/),
  bad('?trail=jiuxi&spot=99', 'jiuxi', /第 99 站不存在/),
  bad('?trail=jiuxi&spot=abc', 'jiuxi', /画面在这条路线上找不到/),
  bad('?trail=yubeng&spot=1', 'yubeng', /第 1 站不存在/),
  bad('?trail=jiuxi&view=walk&spot=3', 'jiuxi', /第 3 站.*没有打开/, 'walk'),
  bad('?trail=jiuxi&view=globe&spot=99', 'jiuxi', /第 99 站不存在/, 'globe'),
  bad('?trail=jiuxi&view=360&spot=2.5', 'jiuxi', /画面在这条路线上找不到/),
  bad('?trail=jiuxi&view=real&spot=1e0', 'jiuxi', /画面在这条路线上找不到/),
  // 省、市、合集、路线互相矛盾。
  bad('?collection=jzh&province=江苏&city=湖州', 'wufengshan', /湖州.*不在.*江苏/),
  bad('?province=云南&city=杭州', home, /杭州.*不在.*云南/),
  bad('?collection=jzh&province=云南', 'wufengshan', /江浙沪.*没有.*云南/),
  bad('?collection=classics&city=大理', 'wufengshan', /江浙沪.*没有.*大理/),
  bad('?trail=jiuxi&province=江苏', 'jiuxi', /不在.*江苏/),
  bad('?trail=jiuxi&city=湖州', 'jiuxi', /不在.*湖州/),
  bad('?trail=jiuxi&province=江苏&city=苏州', 'jiuxi', /不在.*江苏/),
  bad('?trail=jiuxi&view=real&spot=2&province=江苏', 'jiuxi', /不在.*江苏/, 'pano'),
  bad('?trail=maclehose&collection=jzh', 'maclehose', /不在.*江浙沪/),
  bad('?trail=tongariro&collection=china', 'tongariro', /不在.*中国/),
  // 同一参数给了两个值，或两种画面互斥。
  bad('?trail=jiuxi&trail=xiongying', 'jiuxi', /两个不同的路线/),
  bad('?trail=jiuxi&view=walk&flat=1', 'jiuxi', /第一视角.*平面/),
  bad('?trail=jiuxi&flat=yes', 'jiuxi', /yes/),
]
export function publicLinks() {
  const files = ['README.md', ...'中国选线 全球选线 江浙沪 江南 浙西 五峰雄鹰 江苏补线 浙江补线 苏州补线 地形'.split(' ').map((n) => 'data/' + n + '.md')]
  const links = new Map()
  for (const file of files) {
    const text = readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    for (const [, query] of text.matchAll(/(?:https:\/\/(?:www\.)?ihiking\.me|http:\/\/127\.0\.0\.1:5186)\/(\?[^)\s"'<>`]*)?/g))
      if (!links.has(query ?? '')) links.set(query ?? '', file)
  }
  return links
}
export function linkCases() {
  const links = [...publicLinks()].map(([query, from]) => ({ query, from }))
  // 站内会产生、但文档没写到的组合。
  for (const id of four)
    for (const query of ['', '&at=0.5', '&view=walk&at=0.4', '&flat=1', ...(stations[id].google ? ['&view=360&spot=2'] : []), '&collection=jzh'])
      links.push({ query: `?trail=${id}${query}`, from: '站内分享格式' })
  // 主人决定后，指向 720云 画面的旧链接都要说明去处，文档里的也一样。
  for (const id of four)
    for (const { number } of stations[id].yun) links.push({ query: `?trail=${id}&view=360&spot=${number}&at=0.3`, from: '旧分享链接' })
  return links
}

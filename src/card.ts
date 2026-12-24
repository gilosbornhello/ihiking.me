import list from '../data/closures.json'
import { closureLine, closuresOf, type Closure } from './closures'
import { coverageOf, returnOf, walkOf } from './directory'
import type { Trail } from './model'
import { figures, gapLine, headline } from './stations'

// The static page behind /r/<id>/. It is the main page with this route's words in
// the head and a card that can be read before, or without, any script.
const home = 'https://ihiking.me'
const caution = '仅供预览，不能用于导航'
const plain = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function sharedPage(html: string, t: Trail, doubts: string[]) {
  const { length, ascent } = figures(t)
  const walk = walkOf(t.id)
  const title = plain(headline(t))
  const gap = gapLine(t)
  const shut = closureLine(t.id)
  const notices = (list as Closure[]).filter((c) => c.id === t.id)
  const about = `${shut && shut + '。'}${gap}。${caution}。`
  const put = (from: string | RegExp, to: string) => {
    if (html.split(from).length !== 2) throw Error('分享页找不到要替换的位置 ' + from)
    html = html.replace(from, () => to)
  }
  // Right after the title: the build puts the whole stylesheet further down, and some
  // link previews read only the first few kilobytes.
  put(
    /<title>[^<]*<\/title>/,
    `<title>${title}</title>
    <meta name="robots" content="noindex">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="iHiking.me">
    <meta property="og:locale" content="zh_CN">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${about}">
    <meta property="og:url" content="${home}/r/${t.id}/">
    <meta property="og:image" content="${home}/covers/${t.id}.jpg">
    <meta name="twitter:card" content="summary_large_image">`,
  )
  put(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${about}">`)
  // Stays last in the head, after the main stylesheet it overrides.
  put(
    '</head>',
    `  <noscript><style>#status{display:none}</style></noscript>
  </head>`,
  )
  put(
    '<div class="notice"',
    `<section id="card" aria-label="路线说明">
        <h1>${plain(t.name)}</h1>${shut && `
        <p class="closure">${shut}<small>核对日期 ${closuresOf(t.id)[0].checked}</small></p>`}
        <dl>
          <div><dt>起点</dt> <dd>${plain(walk.from)}</dd></div>
          <div><dt>终点</dt> <dd>${plain(walk.to)}</dd></div>
          <div><dt>本段里程</dt> <dd>${length} km</dd></div>
          <div><dt>估算爬升</dt> <dd>${ascent ? `约 ${ascent} m` : '未知'}</dd></div>
          <div><dt>范围</dt> <dd>${coverageOf(t)}${doubts.length ? ' · 待核' : ''}</dd></div>
          <div><dt>返程</dt> <dd>${returnOf(walk)}</dd></div>
        </dl>
        <p>${gap}</p>
        <p class="warning">${caution}</p>
        <noscript>${notices.map((c) => `<p>${plain(c.what)}：${plain(c.note)}来源：${plain(c.source)}。核对日期 ${c.checked}。</p>`).join('')}${doubts.length ? `<p>待核原因：${plain(doubts.join(''))}以上由构建时自动核对得出，未经实地核验。</p>` : ''}<p>打开 JavaScript 后可看地图和实景。</p></noscript>
      </section>
      <div class="notice"`,
  )
  return html
}

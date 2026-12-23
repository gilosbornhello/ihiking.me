// 桌面全景底栏：编号、站名、本段里程和四个按钮排在一行，不因文字折行挤占画面。
// 只把真实样式和底栏结构放进空白页测量，不启服务，也不联网。
// 运行：node --import tsx qa/hosted-bar.mjs
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { stopsFor } from '../src/panoramas.ts'

const file = (name) => readFileSync(new URL('../' + name, import.meta.url))
const font = file('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2').toString('base64')
const face = `@font-face{font-family:'Manrope Variable';font-weight:200 800;src:url(data:font/woff2;base64,${font})}`
const drawing = '<svg width="15" height="15"></svg>'
const markup = `<!doctype html><style>${face}${file('src/style.css')}${file('src/hosted.css')}</style>
<div id="app"><dialog class="hosted"><div class="host-player"></div><div class="host-panel"><div class="host-place">
<span class="host-counter"></span><span class="host-title"></span><span class="host-distance"></span>
<button class="locate">${drawing}在地图上看这里</button><button class="share-spot">${drawing}分享这一站</button>
<button class="report-spot">报告问题</button><button class="reply-spot">去不去</button></div></div></dialog></div>`

const stations = ['jiuxi', 'xiongying'].flatMap((id) => {
  const stops = stopsFor(id)
  return stops.map((s, i) => [
    `0${i + 1} / 0${stops.length}`,
    s.title,
    `本段 ${(s.metres / 1000).toFixed(2)} km · ${s.offset < 1 ? '距线不足 1 m' : `距线约 ${Math.round(s.offset)} m`}`,
  ])
})
const sizes = [[761, 531], [761, 590], [768, 1024], [820, 1180], [900, 700], [901, 700], [960, 700], [961, 700], [1000, 531], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]]

const browser = await chromium.launch({ channel: 'chrome' })
let failed = 0
try {
  const page = await browser.newPage()
  await page.route('**/*', (route) => route.abort())
  await page.setContent(markup)
  await page.evaluate(() => {
    document.querySelector('dialog').showModal()
    return document.fonts.ready
  })
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const rows = await page.evaluate((stations) => {
      const place = document.querySelector('.host-place')
      const box = place.getBoundingClientRect()
      return stations.map((words) => {
        ;['.host-counter', '.host-title', '.host-distance'].forEach((s, i) => (place.querySelector(s).textContent = words[i]))
        const lines = [...place.querySelectorAll('span')].map((e) => {
          const range = document.createRange()
          range.selectNodeContents(e)
          return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
        })
        const parts = [...place.children].map((e) => e.getBoundingClientRect())
        const small = [...place.querySelectorAll('button')].some((e) => e.offsetWidth < 44 || e.offsetHeight < 44)
        return {
          name: words[1],
          tall: place.getBoundingClientRect().height,
          folded: lines.some((n) => n !== 1),
          out: parts[0].left < box.left - 0.5 || parts.at(-1).right > box.right + 0.5,
          small,
          spare: Math.round(box.width - (parts.at(-1).right - parts[0].left)),
        }
      })
    }, stations)
    const bad = rows.filter((r) => r.folded || r.out || r.small || r.tall > 44.5)
    failed += bad.length
    console.log(`${bad.length ? '✗' : '✓'} ${width}×${height} 最少余 ${Math.min(...rows.map((r) => r.spare))}${bad.map((r) => `\n    ${r.name} 行高 ${r.tall}${r.folded ? ' 折行' : ''}${r.out ? ' 出界' : ''}${r.small ? ' 热区不足' : ''}`).join('')}`)
  }
} finally {
  await browser.close()
}
console.log(failed ? `${failed} 项未通过` : '全部通过')
process.exitCode = failed ? 1 : 0

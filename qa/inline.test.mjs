// 首屏少一次阻塞往返：主样式随首页和 123 个分享页一起到，不再单独请求。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { sharedPage } from '../src/card.ts'
import { trails } from './expected.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const link = /<link\b[^>]*\brel="stylesheet"[^>]*>/g
// 与浏览器一样，遇到第一个 </style 就算结束。
const styles = (html) => [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style/gi)].map((m) => m[1])
const text = (f) => f.code ?? (typeof f.source === 'string' ? f.source : '')

// 只在内存里构建。顺手记下 Vite 刚编译好、还没有并进页面的首页和主样式。
async function run(extra = '') {
  const original = {}
  const { output } = await build({
    root,
    logLevel: 'silent',
    build: { write: false },
    plugins: [
      {
        name: 'watch-original',
        enforce: 'post',
        generateBundle(_, bundle) {
          original.html = String(bundle['index.html'].source)
          const tags = original.html.match(link)
          assert.equal(tags?.length, 1, '入口应当只有一份主样式')
          original.tag = tags[0]
          original.name = /href="\/([^"]+)"/.exec(tags[0])[1]
          bundle[original.name].source += extra
          original.css = String(bundle[original.name].source)
        },
      },
    ],
  })
  const files = new Map(output.map((f) => [f.fileName, f]))
  const pages = [...files.values()].filter((f) => f.fileName.endsWith('.html')).map((f) => [f.fileName, String(f.source)])
  return { original, files, pages }
}

let original, files, pages
before(async () => {
  ;({ original, files, pages } = await run())
})

test('首页和 123 个分享页都随文档带上完整主样式，没有阻塞外链', () => {
  assert.equal(pages.length, 124)
  assert.ok(original.css.length > 40000)
  for (const [name, html] of pages) {
    assert.equal(html.match(link), null, name + ' 还有样式外链')
    assert.equal(styles(html).filter((css) => css === original.css).length, 1, name)
    assert.ok(html.indexOf(original.css) < html.indexOf('</head>'), name)
  }
})

test('只在原来的位置换掉那一个标签，脚本、预载和其余内容不变', () => {
  const [before, after] = original.html.split(original.tag)
  const style = `<style>${original.css}</style>`
  assert.ok(String(files.get('index.html').source) === before + style + after, '首页还有别的改动')
  const tags = (html) => html.replace(style, () => '').match(/<(?:script|link)\b[^>]*>/g)
  const want = original.html.match(/<(?:script|link)\b[^>]*>/g).filter((tag) => tag !== original.tag)
  assert.ok(want.some((tag) => tag.includes('modulepreload')))
  const around = before.slice(before.indexOf('<script')) + style
  for (const [name, html] of pages) {
    assert.deepEqual(tags(html), want, name)
    assert.equal(html.split(around).length, 2, name + ' 样式换了位置')
  }
})

test('提前取文件的小脚本每页一个，排在主脚本前，不挡首屏，也不写在网页里', () => {
  const [name, ...more] = [...files.keys()].filter((name) => /^assets\/early-/.test(name))
  assert.ok(name && !more.length)
  const tag = `<script defer fetchpriority="high" src="/${name}"></script>`
  for (const [page, html] of pages) {
    assert.equal(html.split(tag).length, 2, page)
    assert.ok(html.indexOf(tag) < html.indexOf('<script type="module"'), page)
    // 正式站的安全规则不许网页内脚本。
    assert.doesNotMatch(html, /<script(?![^>]* src=)/, page)
  }
  assert.ok(gzipSync(text(files.get(name))).length < 1500)
})

test('字体都是根绝对地址并且还在，主样式不重复输出也没有丢失的引用', () => {
  const [css] = styles(String(files.get('index.html').source))
  const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)/g)].map((m) => m[1])
  const fonts = urls.filter((url) => !url.startsWith('data:'))
  assert.ok(fonts.some((url) => /manrope-latin-wght.*\.woff2$/.test(url)))
  for (const url of fonts) {
    assert.match(url, /^\/assets\//)
    assert.ok(files.has(url.slice(1)), url)
  }
  assert.ok(!files.has(original.name), '主样式又单独输出了一份')
  for (const [name, f] of files) {
    assert.ok(!text(f).includes(original.name.split('/').at(-1)), name + ' 还引用已并入的样式')
    if (!/\.(html|js|css)$/.test(name)) continue
    for (const [, file] of text(f).matchAll(/["'(/](assets\/[\w.-]+\.(?:js|css|woff2))/g)) assert.ok(files.has(file), `${name} 缺 ${file}`)
  }
})

test('点开才用的样式仍然单独成包、按需载入，也没有并进页面', () => {
  const entry = [...files.values()].find((f) => f.isEntry)
  const lazy = [...files.keys()].filter((name) => name.endsWith('.css'))
  assert.deepEqual(lazy.map((name) => /^assets\/([a-z]+)-/.exec(name)[1]).sort(), ['film', 'hosted', 'planet', 'real'])
  for (const name of lazy) {
    assert.ok(entry.code.includes(name), name)
    for (const [page, html] of pages) assert.ok(!html.includes(name) && !html.includes(text(files.get(name)).trim()), page + ' ' + name)
  }
})

// 有的分享预览只读网页开头，这些标记不能排在几十 KB 的样式后面。
const shared = ['robots', 'og:type', 'og:site_name', 'og:locale', 'og:title', 'og:description', 'og:url', 'og:image', 'twitter:card']
const quiet = '<noscript><style>#status{display:none}</style></noscript>'
function early(html, name) {
  const title = html.indexOf('</title>')
  const next = html.slice(title).search(/<(?:style|script|link|noscript)\b|<\/head>/) + title
  assert.ok(title > 0 && next > title, name)
  for (const key of shared) {
    const found = [...html.matchAll(new RegExp(`<meta (?:name|property)="${key}" content="[^"]+">`, 'g'))]
    assert.equal(found.length, 1, `${name} ${key}`)
    const end = found[0].index + found[0][0].length
    assert.ok(found[0].index > title && end <= next, `${name} 的 ${key} 没有紧跟标题，排到了样式或模块后面`)
    // 按 UTF-8 字节算，汉字一个占三字节。
    const bytes = Buffer.byteLength(html.slice(0, end))
    assert.ok(bytes <= 4096, `${name} 的 ${key} 到第 ${bytes} 字节才完整`)
  }
  assert.equal(html.split(quiet).length, 2, name)
  assert.match(html.slice(html.indexOf(quiet) + quiet.length), /^\s*<\/head>/, name + ' 的 noscript 换了位置')
}

test('123 个分享页的预览标记都完整位于前 4 KiB，在主样式和模块之前', () => {
  const routes = pages.filter(([name]) => name.startsWith('r/'))
  assert.equal(routes.length, 123)
  for (const [name, html] of routes) {
    early(html, name)
    assert.ok(html.indexOf(quiet) > html.indexOf(original.css), name + ' 的 noscript 应当仍在主样式之后')
  }
})

test('没有经过 Vite 的模板也能生成分享页，标记同样紧跟标题', () => {
  const template = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  for (const t of trails) early(sharedPage(template, t, []), t.id)
})

test('样式里有替换符号或 </style> 时，既不走样，也不会提前结束', async () => {
  const symbols = '.probe::before{content:"$& $1 $$ $` $\'"}'
  const closing = '.probe::after{content:"</style><script src=/x.js></script></STYLE >"}'
  const tricky = await run(symbols + closing)
  // CSS 字符串里 \/ 就是 /，换回来应当与原文一字不差。
  assert.ok(tricky.original.css.endsWith(symbols + closing))
  assert.equal(tricky.pages.length, 124)
  for (const [name, html] of tricky.pages) {
    const found = styles(html).filter((css) => css.replace(/<\\\/(?=style)/gi, '</') === tricky.original.css)
    assert.equal(found.length, 1, name)
    assert.ok(found[0].includes(symbols), name)
  }
})

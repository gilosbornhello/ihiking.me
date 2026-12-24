// Adds the rows of a CSV file to data/closures.json, all or none.
//   node --import tsx scripts/closures.mjs <file.csv>          only checks
//   node --import tsx scripts/closures.mjs <file.csv> --write  checks and saves
// Columns, in any order: id kind what since checked note source url, and if needed act
// until when (see src/closures.ts). An empty since is null. A row about the same thing from the same notice replaces the one that was there.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { closureErrors } from './audit.ts'

const columns = ['id', 'kind', 'what', 'since', 'checked', 'note', 'source', 'url']
const more = ['act', 'until', 'when']
function cells(text) {
  const rows = [[]]
  let cell = '', quoted = false
  const end = () => (rows.at(-1).push(cell), (cell = ''))
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') cell += text[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === ',') end()
    else if (c === '\n') end(), rows.push([])
    else cell += c
  }
  if (quoted) throw Error('CSV 有一处引号没有闭合')
  end()
  return rows.filter((r) => r.some((x) => x.trim()))
}
export function merge(list, text) {
  const [head, ...rows] = cells(text)
  const names = head.map((x) => x.trim())
  const lacking = columns.filter((c) => !names.includes(c))
  const extra = names.filter((c) => !columns.includes(c) && !more.includes(c))
  if (lacking.length || extra.length) throw Error(`CSV 列名不符，缺 ${lacking.join('、') || '无'}，多 ${extra.join('、') || '无'}`)
  const all = [...list]
  for (const [i, row] of rows.entries()) {
    if (row.length !== names.length) throw Error(`CSV 第 ${i + 2} 行有 ${row.length} 格，应为 ${names.length} 格`)
    const c = Object.fromEntries(columns.map((name) => [name, row[names.indexOf(name)].trim()]))
    if (!c.since || c.since === 'null') c.since = null
    for (const name of more) {
      const value = row[names.indexOf(name)]?.trim()
      if (value) c[name] = value
    }
    const same = all.findIndex((o) => o.id === c.id && o.what === c.what && o.url === c.url)
    if (same < 0) all.push(c)
    else all[same] = c
  }
  return all
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = new URL('../data/closures.json', import.meta.url)
  const old = JSON.parse(readFileSync(path, 'utf8'))
  const trails = JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url), 'utf8'))
  const all = merge(old, readFileSync(process.argv[2], 'utf8'))
  const errors = closureErrors(all, trails.map((t) => t.id))
  if (errors.length) {
    console.error(errors.join('\n') + '\n没有写入。')
    process.exit(1)
  }
  if (process.argv.includes('--write')) writeFileSync(path, JSON.stringify(all, null, 2) + '\n')
  console.log(`原有 ${old.length} 项，现在 ${all.length} 项，${new Set(all.map((c) => c.id)).size} 条路线。${process.argv.includes('--write') ? '已写入。' : '只检查，没有写入。'}`)
}

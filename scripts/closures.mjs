// Adds the rows of a CSV file to data/closures.json, all or none.
//   node --import tsx scripts/closures.mjs <file.csv>          only checks
//   node --import tsx scripts/closures.mjs <file.csv> --write  checks and saves
// Columns, in any order: id kind what since checked note source url, and if needed act
// until when (see src/closures.ts). An empty since is null. A row about the same thing from the same notice replaces the one that was there.
// With a column 动作, 改 replaces and 去掉 removes the row about the same thing whatever its notice, or the only row of the route; 新增 adds.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { closureErrors } from './audit.ts'

const columns = ['id', 'kind', 'what', 'since', 'checked', 'note', 'source', 'url']
const more = ['act', 'until', 'when']
const todo = '动作'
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
  const extra = names.filter((c) => !columns.includes(c) && !more.includes(c) && c !== todo)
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
    const act = row[names.indexOf(todo)]?.trim()
    if (act && !['改', '去掉', '新增'].includes(act)) throw Error(`CSV 第 ${i + 2} 行的动作「${act}」不认识`)
    let same = all.findIndex((o) => o.id === c.id && o.what === c.what && o.url === c.url)
    if (act === '新增' && same >= 0) throw Error(`CSV 第 ${i + 2} 行要新增，${c.id} 已有这一条`)
    if (same < 0 && act && act !== '新增') {
      const mine = all.filter((o) => o.id === c.id)
      const about = mine.filter((o) => o.what === c.what)
      const [one, two] = about.length ? about : mine
      if (!one || two) throw Error(`CSV 第 ${i + 2} 行要${act}，${c.id} 有 ${two ? '几' : '零'}条对得上`)
      same = all.indexOf(one)
    }
    if (act === '去掉') all.splice(same, 1)
    else if (same < 0) all.push(c)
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

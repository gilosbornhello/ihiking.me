// npm run find-data -- <筛选数据.json>
// 把合并好的筛选数据收进 data/find.json。先体检，不通过就不写。资料更新后再跑一次就换掉。
import { readFileSync, writeFileSync } from 'node:fs'
import { checkFind } from './find.ts'

const [from] = process.argv.slice(2)
if (!from) throw Error('请写明筛选数据的路径')
const here = (name) => new URL('../' + name, import.meta.url)
const { note, origins, units, routes } = JSON.parse(readFileSync(from, 'utf8'))
const trails = JSON.parse(readFileSync(here('public/catalog.json'), 'utf8'))
const errors = checkFind({ origins, routes }, trails)
if (errors.length) throw Error('没有写入：\n' + errors.join('\n'))
// 一条一行，换数据时看得出改了哪几条。
const lines = Object.entries(routes).map(([id, r]) => `  ${JSON.stringify(id)}: ${JSON.stringify(r)}`)
writeFileSync(here('data/find.json'), `{\n "note": ${JSON.stringify(note)},\n "origins": ${JSON.stringify(origins)},\n "units": ${JSON.stringify(units)},\n "routes": {\n${lines.join(',\n')}\n }\n}\n`)
const some = Object.values(routes).filter((r) => r.drive.some((m) => m !== null)).length
console.log(`已写入 data/find.json：${lines.length} 条，有车程 ${some} 条，车程未知 ${lines.length - some} 条`)

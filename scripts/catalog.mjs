import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { stats, trace } from '../src/model.ts'

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const entries = read('data/sources.json').flatMap((file) => read('data/' + file + '.json'))
const picks = ['yubeng', 'maclehose', 'wugong', 'changping', 'huangshan', 'tiger-leaping-gorge']
const priority = (a) => (picks.includes(a.id) ? picks.indexOf(a.id) : picks.length)
entries.sort((a, b) => priority(a) - priority(b))
mkdirSync('public/tracks', { recursive: true })
const all = []
for (const { points, ...item } of entries) {
  const id = item.id
  if (!/^[a-z0-9-]+$/.test(id) || all.some((a) => a.id === id)) throw Error(id)
  const { lon, lat, size, min, max, samples, step, sha256 } = read('public/terrain/' + id + '.json')
  const meta = { lon, lat, size, min, max, samples, step }
  const bytes = readFileSync('public/terrain/' + id + '.bin')
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('DEM mismatch ' + id)
  const data = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  const path = trace(points, meta, data)
  const imagery = existsSync('public/sentinel/' + id + '.webp')
  const viewFile = 'public/views/' + id + '.json'
  const views = existsSync(viewFile) ? read(viewFile) : []
  all.push({
    ...item,
    ...meta,
    ...stats(path),
    imagery,
    photoCount: views.length,
    panorama: views.some((x) => x.kind === 'sphere'),
  })
  writeFileSync('public/tracks/' + id + '.json', JSON.stringify({ ...item, points }) + '\n')
}
writeFileSync('public/catalog.json', JSON.stringify(all) + '\n')
console.log(all.length, 'trails,', all.filter((t) => t.imagery).length, 'satellite rasters')

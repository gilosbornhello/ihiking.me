import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

// Phone copies of the trail photos, made while the site is built. The originals
// in public/views stay as they are, and the viewer offers them on request.
// Together with the page around it a copy has to stay under 500 KB.
const limit = 210000
// Change this along with the steps below, or older copies are reused.
const recipe = 'v1'

async function encode(source: Buffer) {
  const { width, height } = await sharp(source).metadata()
  // Grainy pictures of leaves and rock are made a little smaller rather than smeared.
  // A sphere is seen a small part at a time, so pixels matter more than quality.
  const sphere = width === 2 * height && width > 2000
  const [wide, high] = sphere ? [3072, 1536] : [1280, 1600]
  const steps = sphere
    ? [[1, 44], [0.834, 44], [0.834, 36], [0.667, 44], [0.667, 36], [0.583, 36], [0.5, 40]]
    : [[1, 74], [1, 64], [1, 54], [1, 46], [0.85, 50], [0.85, 42], [0.75, 44], [0.7, 40], [0.625, 40]]
  for (const [scale, quality] of steps) {
    const copy = await sharp(source)
      .resize({
        width: Math.round(wide * scale),
        height: Math.round(high * scale),
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality, smartSubsample: true })
      .toBuffer()
    if (copy.length <= limit) return copy
  }
  throw Error('照片压不到上限以内')
}

// Unchanged photos are taken from node_modules/.cache, which can be deleted.
export async function mobileCopy(root: string, name: string) {
  const source = readFileSync(join(root, 'public/views', name))
  const folder = join(root, 'node_modules/.cache/ihiking-mobile')
  const key = createHash('sha256').update(recipe + limit + sharp.versions.sharp).update(source).digest('hex')
  const file = join(folder, key + '.webp')
  try {
    return readFileSync(file)
  } catch {
    const made = await encode(source)
    mkdirSync(folder, { recursive: true })
    // Several builds may run at once, and none may read a half-written file.
    writeFileSync(file + '.' + process.pid, made)
    renameSync(file + '.' + process.pid, file)
    return made
  }
}

export async function mobileCopies(root: string, names: string[]) {
  const made = new Map<string, Buffer>()
  const left = [...names]
  const work = async () => {
    for (let name = left.pop(); name; name = left.pop()) made.set(name, await mobileCopy(root, name))
  }
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, work))
  return made
}

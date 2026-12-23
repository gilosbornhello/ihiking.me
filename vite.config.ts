import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { mobileCopies, mobileCopy } from './scripts/mobile.ts'
import { sharedPage } from './src/card.ts'
import type { Trail } from './src/model.ts'
import { beijing } from './src/report.ts'
import { brief, detail, pack } from './src/routes.ts'
import { coverage } from './src/stations.ts'

// The one place to change for a new release. The help window, copied reports
// and /version.json all take it from here.
const version = 'v4'

export default defineConfig(() => {
  const date = beijing(new Date()).slice(0, 10)
  const read = (path: string) =>
    JSON.parse(readFileSync(new URL('./public/' + path, import.meta.url), 'utf8'))
  const trails: Trail[] = read('catalog.json')
  const photos: Record<string, number[]> = Object.fromEntries(
    trails
      .filter((t) => t.photoCount && !coverage(t.id, t.length))
      .map((t) => [t.id, read(`views/${t.id}.json`).map((v: { metres: number }) => v.metres)]),
  )
  const path = (name: string) => new URL('./public/' + name, import.meta.url)
  const grid = (name: string) => new Int16Array(new Uint8Array(readFileSync(path(name))).buffer)
  // Everything under /routes/. The dev server makes the same files on request.
  function routeFile(name: string): string | Uint8Array<ArrayBuffer> | undefined {
    if (name === 'index.json') return JSON.stringify(trails.map(brief)) + '\n'
    const [, id, kind] = /^([a-z0-9-]+)\.(json|bin)$/.exec(name) ?? []
    const t = trails.find((t) => t.id === id)
    if (!t) return
    if (kind === 'bin') return pack(grid(`terrain/${id}.bin`), grid(`horizon/${id}.bin`))
    return JSON.stringify(detail(t, trails, statSync(path(`sentinel/${id}.webp`)).size)) + '\n'
  }
  const root = fileURLToPath(new URL('.', import.meta.url))
  const pictures = readdirSync(path('views')).filter((f) => /^[a-f0-9-]+\.webp$/.test(f))
  return {
    define: {
      __VERSION__: JSON.stringify(version),
      __BUILD_DATE__: JSON.stringify(date),
      __PHOTO_METRES__: JSON.stringify(photos),
      __ROUTE_IDS__: JSON.stringify(trails.map((t) => t.id)),
    },
    plugins: [
      {
        // Copies of the finished index.html, so both load exactly the same files.
        name: 'shared-pages',
        enforce: 'post',
        generateBundle: {
          order: 'post',
          handler(_, bundle) {
            const main = bundle['index.html']
            if (main?.type !== 'asset') throw Error('没有生成 index.html')
            for (const t of trails)
              this.emitFile({
                type: 'asset',
                fileName: `r/${t.id}/index.html`,
                source: sharedPage(String(main.source), t, photos[t.id]),
              })
          },
        },
      },
      {
        name: 'route-files',
        configureServer(server) {
          server.middlewares.use('/routes/', (req, res, next) => {
            const body = routeFile((req.url ?? '').slice(1).split('?')[0])
            if (body == null) return next()
            res.end(body)
          })
        },
        generateBundle() {
          for (const name of ['index.json', ...trails.flatMap((t) => [t.id + '.json', t.id + '.bin'])])
            this.emitFile({ type: 'asset', fileName: 'routes/' + name, source: routeFile(name)! })
        },
      },
      {
        name: 'mobile-photos',
        configureServer(server) {
          server.middlewares.use('/views/mobile/', (req, res, next) => {
            const name = (req.url ?? '').slice(1).split('?')[0]
            if (!pictures.includes(name)) return next()
            res.setHeader('content-type', 'image/webp')
            mobileCopy(root, name).then((body) => res.end(body), next)
          })
        },
        async generateBundle() {
          for (const [name, source] of await mobileCopies(root, pictures))
            this.emitFile({ type: 'asset', fileName: 'views/mobile/' + name, source })
        },
      },
      {
        name: 'version-file',
        generateBundle() {
          const source = JSON.stringify({ version, date }) + '\n'
          this.emitFile({ type: 'asset', fileName: 'version.json', source })
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'three-core', test: /three[\\/]build[\\/]three\.core/ },
              { name: 'three-webgl', test: /three[\\/]build[\\/]three\.module/ },
            ],
          },
        },
      },
    },
  }
})

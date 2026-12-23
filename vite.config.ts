import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { sharedPage } from './src/card.ts'
import type { Trail } from './src/model.ts'
import { beijing } from './src/report.ts'
import { coverage } from './src/stations.ts'

// The one place to change for a new release. The help window, copied reports
// and /version.json all take it from here.
const version = 'v3'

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
  return {
    define: {
      __VERSION__: JSON.stringify(version),
      __BUILD_DATE__: JSON.stringify(date),
      __PHOTO_METRES__: JSON.stringify(photos),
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

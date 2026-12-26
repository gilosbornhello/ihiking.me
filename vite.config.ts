import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { audit, disk } from './scripts/audit.ts'
import { earlyScript } from './scripts/early.ts'
import { findFile } from './scripts/find.ts'
import { mobileCopies, mobileCopy } from './scripts/mobile.ts'
import { sharedPage } from './src/card.ts'
import type { Trail } from './src/model.ts'
import { beijing } from './src/report.ts'
import { short, type Closure } from './src/closures.ts'
import { brief, detail, pack } from './src/routes.ts'

// The one place to change for a new release. The help window, copied reports
// and /version.json all take it from here.
const version = 'v7.3'

export default defineConfig(() => {
  const date = beijing(new Date()).slice(0, 10)
  const read = (path: string) =>
    JSON.parse(readFileSync(new URL('./public/' + path, import.meta.url), 'utf8'))
  const trails: Trail[] = read('catalog.json')
  const path = (name: string) => new URL('./public/' + name, import.meta.url)
  const grid = (name: string) => new Int16Array(new Uint8Array(readFileSync(path(name))).buffer)
  const picture = (id: string) => statSync(path(`sentinel/${id}.webp`)).size
  // Everything under /routes/. The dev server makes the same files on request.
  function routeFile(name: string): string | Uint8Array<ArrayBuffer> | undefined {
    if (name === 'index.json') return JSON.stringify(trails.map(brief)) + '\n'
    const [, id, kind] = /^([a-z0-9-]+)\.(json|bin)$/.exec(name) ?? []
    const t = trails.find((t) => t.id === id)
    if (!t) return
    if (kind === 'bin') return pack(grid(`terrain/${id}.bin`), grid(`horizon/${id}.bin`))
    return JSON.stringify(detail(t, trails, picture(id), doubtsOf(t).length > 0)) + '\n'
  }
  // Every route is checked against its files on each build (see scripts/audit.ts).
  let checked: ReturnType<typeof audit> | undefined
  const report = () => (checked ??= audit(disk(new URL('./', import.meta.url))))
  const doubtsOf = (t: Trail) => report().rows.find((r) => r.id === t.id)!.doubts
  function auditFile(name: string) {
    if (name === 'index.json') return JSON.stringify(report(), null, 1) + '\n'
    const row = report().rows.find((r) => r.id + '.json' === name)
    return row && JSON.stringify(row) + '\n'
  }
  const source = earlyScript(trails, picture)
  const early = {
    type: 'asset' as const,
    fileName: `assets/early-${createHash('sha256').update(source).digest('hex').slice(0, 8)}.js`,
    source,
  }
  const facts = () => readFileSync(new URL('./data/find.json', import.meta.url), 'utf8')
  const findJson = () => JSON.stringify(findFile(JSON.parse(facts()), trails)) + '\n'
  const root = fileURLToPath(new URL('.', import.meta.url))
  const pictures = readdirSync(path('views')).filter((f) => /^[a-f0-9-]+\.webp$/.test(f))
  return {
    define: {
      __VERSION__: JSON.stringify(version),
      __BUILD_DATE__: JSON.stringify(date),
      __ROUTE_IDS__: JSON.stringify(trails.map((t) => t.id)),
    },
    plugins: [
      {
        // The markup in our scripts keeps its line breaks but not the indentation of the
        // source, which a page shows as one space anyway. Only bytes less to load.
        name: 'no-indentation',
        apply: 'build',
        enforce: 'pre',
        transform(code, id) {
          if (id.startsWith(root + 'src/') && id.endsWith('.ts')) return { code: code.replace(/\n[ \t]+/g, '\n'), map: null }
        },
      },
      {
        // The first map is asked for next to the main script, not after it. See src/early.js.
        // Deferred scripts run in order, each once it is there. WebKit holds async ones back.
        name: 'early-files',
        apply: 'build',
        transformIndexHtml: {
          order: 'post',
          handler(html) {
            const main = '<script type="module"'
            if (html.split(main).length !== 2) throw Error('首页应当只有一个主脚本')
            return html.replace(main, `<script defer fetchpriority="high" src="/${early.fileName}"></script>\n    ${main}`)
          },
        },
        generateBundle() {
          this.emitFile(early)
        },
      },
      {
        // The page starts with the short part of the list. See src/closures.ts.
        name: 'short-closures',
        enforce: 'pre',
        load(id) {
          if (!id.endsWith('/data/closures.json')) return
          return JSON.stringify((JSON.parse(readFileSync(id, 'utf8')) as Closure[]).map(short))
        },
      },
      {
        // Copies of the finished index.html, so both load exactly the same files.
        name: 'shared-pages',
        enforce: 'post',
        generateBundle: {
          order: 'post',
          handler(_, bundle) {
            const main = bundle['index.html']
            if (main?.type !== 'asset') throw Error('没有生成 index.html')
            // The main stylesheet goes into the page where its link was, so the first
            // paint does not wait for another request.
            const html = String(main.source)
            const [link, ...more] = html.matchAll(/<link rel="stylesheet"[^>]* href="\/([^"]+)"[^>]*>/g)
            const sheet = link && bundle[link[1]]
            if (more.length || sheet?.type !== 'asset' || typeof sheet.source !== 'string')
              throw Error('首页应当只有一份主样式')
            // "<\/" means "</" inside a CSS string but cannot close the element.
            const css = sheet.source.replace(/<\/(?=style)/gi, '<\\/')
            main.source = html.replace(link[0], () => `<style>${css}</style>`)
            const name = sheet.fileName.split('/').at(-1)!
            const used = Object.values(bundle).some((f) => {
              const text = f.type === 'chunk' ? f.code : f.source
              return f !== sheet && typeof text === 'string' && text.includes(name)
            })
            if (!used) delete bundle[link[1]]
            for (const t of trails)
              this.emitFile({
                type: 'asset',
                fileName: `r/${t.id}/index.html`,
                source: sharedPage(String(main.source), t, doubtsOf(t)),
              })
          },
        },
      },
      {
        // One small file per route for the sources window, and the whole report, which
        // no page loads. Anything that must not go out stops the build.
        name: 'route-audit',
        configureServer(server) {
          server.middlewares.use('/audit/', (req, res, next) => {
            const body = auditFile((req.url ?? '').slice(1).split('?')[0])
            if (body == null) return next()
            res.end(body)
          })
        },
        generateBundle() {
          const { errors, rows } = report()
          if (errors.length) throw Error('逐条体检没有通过：\n' + errors.join('\n'))
          for (const name of ['index.json', ...rows.map((r) => r.id + '.json')])
            this.emitFile({ type: 'asset', fileName: 'audit/' + name, source: auditFile(name)! })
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
        // Loaded once the window of 发现下一站 is opened. The build has checked data/find.json.
        name: 'find-file',
        configureServer(server) {
          server.middlewares.use('/find.json', (_, res) => res.end(findJson()))
          server.middlewares.use('/find-sources.json', (_, res) => res.end(facts()))
        },
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'find.json', source: findJson() })
          this.emitFile({ type: 'asset', fileName: 'find-sources.json', source: facts() })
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
      // It would run in the main script, when everything it could fetch early is on its way.
      modulePreload: { polyfill: false },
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

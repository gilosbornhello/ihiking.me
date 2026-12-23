import { defineConfig } from 'vite'
import { beijing } from './src/report.ts'

// The one place to change for a new release. The help window, copied reports
// and /version.json all take it from here.
const version = 'v2'

export default defineConfig(() => {
  const date = beijing(new Date()).slice(0, 10)
  return {
    define: { __VERSION__: JSON.stringify(version), __BUILD_DATE__: JSON.stringify(date) },
    plugins: [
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

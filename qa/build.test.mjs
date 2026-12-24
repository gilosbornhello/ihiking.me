import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const beijingDay = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)

test('构建产物里的 version.json 与帮助用的是同一版本和北京日期', async () => {
  const before = beijingDay()
  // 只在内存里构建，不改动 dist。
  const { output } = await build({ root, logLevel: 'silent', build: { write: false } })
  const file = output.find((f) => f.fileName === 'version.json')
  assert.ok(file, '没有生成 version.json')
  const info = JSON.parse(file.source)
  assert.deepEqual(Object.keys(info), ['version', 'date'])
  assert.match(info.version, /^v\d+(\.\d+)?$/)
  assert.ok([before, beijingDay()].includes(info.date), info.date)
  const code = output.map((f) => f.code ?? '').join('\n')
  // 帮助里的整句，例如“版本 v2 · 构建于 2026-12-23”。
  assert.deepEqual(code.match(/版本 v\d+(?:\.\d+)? · 构建于 \d{4}-\d\d-\d\d/g), [`版本 ${info.version} · 构建于 ${info.date}`])
})

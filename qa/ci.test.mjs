import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { four, invalid, linkCases, publicLinks } from './links.mjs'

test('旧链接清单只读本仓库文档，数量不减少', () => {
  const links = publicLinks()
  assert.equal(links.size, 47)
  assert.ok(links.has(''))
  for (const file of links.values()) assert.doesNotMatch(file, /\.\.|deploy/)
  for (const id of four) assert.ok([...links.keys()].some((q) => q.includes('trail=' + id)), id)
  const cases = [...linkCases(), ...invalid]
  assert.ok(cases.length >= 134, String(cases.length))
})
test('持续集成只检查：标准机器、只读权限、三条命令，没有密钥和部署', () => {
  const text = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  assert.match(text, /^on:\n {2}push:\n {4}branches: \['\*\*'\]\n {2}pull_request:\n/m)
  assert.match(text, /^permissions:\n {2}contents: read\n(?! )/m)
  assert.deepEqual(text.match(/runs-on: .*/g), ['runs-on: ubuntu-latest'])
  assert.deepEqual([...text.matchAll(/run: (.*)/g)].map((m) => m[1]), ['npm ci', 'npm test', 'npm run build'])
  assert.deepEqual([...text.matchAll(/uses: (.*)@/g)].map((m) => m[1]), ['actions/checkout', 'actions/setup-node'])
  assert.doesNotMatch(text, /secrets|self-hosted|write|deploy|pull_request_target|environment/)
})

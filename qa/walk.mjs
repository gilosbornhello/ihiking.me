import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Read the source manifests independently of the built or deployed catalogue.
const data = (name) => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)))
const routes = data('sources').flatMap(data)
const china = routes.filter((t) => t.country === '中国')
const ids = (items) => items.map((t) => t.id).sort()
export const expected = {
  all: ids(routes),
  china: ids(china),
  world: ids(routes.filter((t) => t.country !== '中国')),
  regional: ids(china.filter((t) => ['浙江', '江苏', '上海'].includes(t.region))),
  classics: data('classics').map((c) => c.track).sort(),
}

export async function checkEntries(page, group) {
  const actual = await page.locator('.entry').evaluateAll((rows) => rows.map((row) => row.dataset.id))
  assert.deepEqual(actual.sort(), expected[group], group + ' route IDs')
}

export async function walkTest(page, site, shot, touch = false) {
  const click = async (selector) => {
    const el = page.locator(selector + ':visible').first()
    return touch ? el.tap() : el.click()
  }
  const act = (action) => click('[data-act="' + action + '"]')
  await page.goto(site + '?collection=jzh', { waitUntil: 'domcontentloaded' })
  await page.locator('dialog[open]').waitFor()
  await checkEntries(page, 'regional')
  assert.equal(await page.locator('.pending, #availability option[value=pending]').count(), 0)
  await page.selectOption('#availability', 'classic')
  await checkEntries(page, 'classics')
  assert.equal(await page.locator('[data-classic].entry').count(), expected.classics.length)
  await page.fill('#q', '五峰山中国地图线')
  const match = page.locator('.entry[data-id=wufengshan]')
  assert.equal(await page.locator('.entry').count(), 1)
  assert.match(await match.innerText(), /五峰山中国地图线/)
  assert.match(await match.innerText(), /五峰山白象湾环线/)
  assert.equal(await match.getAttribute('data-coverage'), '相关段')
  await page.selectOption('#availability', 'related')
  assert.equal(await match.count(), 1)
  await page.selectOption('#availability', 'ready')
  assert.equal(await page.locator('.entry').count(), 0)
  await page.fill('#q', '九溪')
  await click('[data-id=jiuxi]')
  await page.getByRole('heading', { name: '九溪十八涧' }).waitFor()
  assert.match(await page.locator('[data-act=list]').innerText(), /江浙沪/)
  await page.waitForFunction(() => document.getElementById('mapScale')?.textContent)
  const scale = await page.locator('#mapScale').innerText()
  for (let i = 0; i < 5; i++) await act('in')
  await page.waitForFunction(
    (prev) => document.getElementById('mapScale').textContent !== prev,
    scale,
  )
  await act('eye')
  await page.locator('.walking').waitFor()
  await page.waitForFunction(() => document.querySelector('#seek').valueAsNumber > 0)
  await act('rate')
  await act('play')
  await shot()
  assert.match(await page.locator('[data-act=play]').innerText(), /继续/)
  const value = await page.inputValue('#seek')
  await act('eye')
  assert.equal(await page.locator('.walking').count(), 0)
  assert.equal(await page.inputValue('#seek'), value)
  await act('next')
  await page.getByRole('heading', { name: '百丈岭古道' }).waitFor()
  await page.goto(site + '?trail=xiongying&view=walk&at=0.4', { waitUntil: 'domcontentloaded' })
  await page.locator('.walking').waitFor()
  assert.equal(await page.inputValue('#seek'), '400')
  await click('.exit')
  await act('flat')
  assert.ok(await page.locator('[data-act=eye]').isHidden())
  console.log(
    'Jiangsu, Zhejiang and Shanghai directory, scale, first-person playback, deep link, and 2D passed',
  )
}

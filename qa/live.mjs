import { checkEntries, expected, walkTest } from './walk.mjs'
// Public, read-only smoke test. No credentials, site edits, or external browser services.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium, webkit, devices } from 'playwright'

const origin = 'https://ihiking.me/'
const scratch = process.env.OSSTACK_SCRATCH_ROOT || join(tmpdir(), 'osstack')
await mkdir(scratch, { recursive: true })
const output = await mkdtemp(join(scratch, 'ihiking-production-'))
console.log('Production screenshots', output)
const settings = { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] }
for (const [name, engine, options] of [
  ['desktop', chromium, { viewport: { width: 1440, height: 900 } }],
  ['iphone', webkit, devices['iPhone 13']],
  ['android', chromium, devices['Pixel 7']],
]) {
  const browser = await engine.launch(engine === chromium ? settings : {})
  try {
    const page = await browser.newPage(options)
    const errors = []
    page.setDefaultTimeout(45000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.text().includes('Shader Error')) errors.push(msg.text())
    })
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
    })
    page.on('request', (req) => {
      if (
        !req.url().startsWith(origin) &&
        !req.url().startsWith('https://www.ihiking.me/') &&
        !req.url().startsWith('data:')
      )
        errors.push(req.url())
    })
    const touch = !!options.hasTouch
    const click = async (action) => {
      const btn = page.locator('[data-act="' + action + '"]:visible').first()
      if (touch) await btn.tap()
      else await btn.click()
    }
    const start = Date.now()
    const link = name === 'android' ? 'https://www.ihiking.me/?trail=yubeng' : origin
    const response = await page.goto(link, { waitUntil: 'domcontentloaded' })
    assert.ok(response.ok())
    assert.equal(page.url(), link.replace('www.ihiking.me', 'ihiking.me'))
    // 安卓那一次用旧链接，仍要打开雨崩。
    await page.getByRole('heading', { name: link === origin ? '九溪十八涧' : '雨崩冰湖线' }).waitFor()
    await page.locator('#land').waitFor({ timeout: 12000 })
    const loaded = Date.now() - start
    await page.screenshot({ path: join(output, name + '.jpg'), quality: 87 })
    await click('play')
    await page.waitForFunction(() => document.querySelector('#seek').valueAsNumber > 8)
    await click('play')
    await page.screenshot({ path: join(output, name + '-tour.jpg'), quality: 87 })
    await click('earth')
    await page.locator('.planet-pins button').first().waitFor()
    await click('china')
    await checkEntries(page, 'china')
    await page.fill('#q', '麦理浩')
    await page.locator('.entry').first().click()
    await page.getByRole('heading', { name: '麦理浩径第二段' }).waitFor()
    await page.locator('#land').waitFor()
    await click('earth')
    await click('world')
    await checkEntries(page, 'world')
    await page.fill('#q', '富士山')
    await page.locator('.entry').first().click()
    await page.getByRole('heading', { name: '富士山吉田线上段' }).waitFor()
    await page.locator('#land').waitFor()
    await click('flat')
    await page.locator('#land').waitFor({ state: 'hidden' })
    await click('flat')
    await page.locator('#land').waitFor()
    await walkTest(
      page,
      origin,
      () => page.screenshot({ path: join(output, name + '-walk.jpg'), quality: 87 }),
      touch,
    )
    assert.deepEqual(errors, [])
    console.log(
      name,
      `3D, tour, globe, ${expected.china.length} + ${expected.world.length}, search, plane mode passed. First render (ms)`,
      loaded,
    )
  } finally {
    await browser.close()
  }
}

import { checkEntries, walkTest } from './walk.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

const scratch = process.env.OSSTACK_SCRATCH_ROOT || join(tmpdir(), 'osstack')
await mkdir(scratch, { recursive: true })
const dir = await mkdtemp(join(scratch, 'ihiking-qa-'))
// DIST lets the same checks run against a build kept outside this directory.
const server = await preview({
  build: { outDir: process.env.DIST || 'dist' },
  preview: { port: 0, host: '127.0.0.1', open: false },
})
const site = server.resolvedUrls.local[0]
const errors = []
let browser
console.log('Preview', site, 'screens', dir)
async function setup(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...options })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.text().includes('Shader Error')) errors.push(msg.text())
  })
  page.on('request', (req) => {
    if (!req.url().startsWith(site) && !req.url().startsWith('data:'))
      errors.push('External request ' + req.url())
  })
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
  })
  return page
}
const click = (page, action) =>
  page
    .locator('[data-act="' + action + '"]:visible')
    .first()
    .click()
async function open(page, url = '') {
  await page.goto(site + url)
  await page.locator('#route h1').waitFor()
}
async function screenshot(page, name) {
  await page.screenshot({ path: join(dir, name + '.jpg'), quality: 92 })
}
async function missingTrack(page) {
  // Keep the pending filter covered without publishing an incomplete catalogue.
  // Since V4 lists are made from the index, not from the whole catalogue.
  await page.route('**/routes/index.json', async (route) => {
    const response = await route.fetch()
    const routes = await response.json()
    await route.fulfill({ response, json: routes.filter((t) => t.id !== 'wufengshan') })
  })
  await open(page, '?collection=jzh')
  await page.locator('dialog[open]').waitFor()
  await page.selectOption('#availability', 'pending')
  await page.fill('#q', '五峰山')
  assert.equal(await page.locator('.entry').count(), 0)
  assert.equal(await page.locator('.pending').count(), 1)
  assert.match(await page.locator('.pending').innerText(), /五峰山中国地图线/)
}
async function explore() {
  const page = await setup()
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  const go = (action) => click(page, action)
  await open(page)
  assert.ok(await page.locator('#land').isVisible())
  assert.match(await page.title(), /九溪十八涧/)
  await screenshot(page, 'desktop')
  await go('bookmark')
  await page.reload()
  await page.locator('#route h1').waitFor()
  assert.equal(await page.locator('[data-act="bookmark"]').getAttribute('aria-pressed'), 'true')
  await go('saved')
  await page.locator('.entry').first().waitFor()
  assert.equal(await page.locator('.entry').count(), 1)
  await go('close')
  await go('bookmark')
  await go('list')
  await checkEntries(page, 'china')
  await page.locator('#q').fill('未有相同名称')
  await page.locator('.empty').waitFor()
  await page.click('#clear')
  await checkEntries(page, 'all')
  await page.selectOption('#sort', 'short')
  await page.fill('#q', '香港 麦理浩')
  assert.equal(await page.locator('.entry').count(), 1)
  await page.click('.entry')
  await page.waitForURL('**/?trail=maclehose')
  await go('next')
  await page.waitForURL('**/?trail=wugong')
  await page.goBack()
  await page.getByRole('heading', { name: '麦理浩径第二段' }).waitFor()
  await go('prev')
  await page.waitForURL('**/?trail=yubeng')
  await go('in')
  await go('out')
  await go('north')
  await go('contours')
  await go('reset')
  await go('contours')
  await go('flat')
  await page.locator('#land').waitFor({ state: 'hidden' })
  await go('flat')
  await page.click('#seek')
  assert.match(await page.locator('#sample').innerText(), /2.7 km/)
  await go('share')
  const link = new URL(await page.locator('#share-url').inputValue())
  assert.equal(link.pathname, '/r/yubeng/')
  assert.match(await page.locator('#share-text').inputValue(), /^雨崩冰湖线 · 有封闭 · 本段 [\d.]+ km · 爬升约 [\d,]+ m。整段没有站内实景。\nhttp\S+$/)
  assert.equal(link.searchParams.get('trail'), 'yubeng')
  assert.ok(Math.abs(Number(link.searchParams.get('at')) - 0.5) < 0.01)
  await go('close')
  await go('play')
  await page.waitForFunction(() => document.querySelector('#seek').valueAsNumber > 503)
  await go('rate')
  await go('play')
  await screenshot(page, 'tour')
  assert.match(await page.locator('[data-act="play"]').innerText(), /继续/)
  await page.click('.exit')
  await go('earth')
  await page.locator('.planet-pins button').first().waitFor()
  await screenshot(page, 'globe')
  await page.locator('.planet-pins button').first().click()
  await page.locator('#province:visible').waitFor()
  await page.selectOption('#province', '浙江')
  await page.selectOption('#city', '湖州')
  assert.equal(await page.locator('.entry').count(), 6)
  assert.ok(await page.locator('.entry[data-id=badu-ginkgo]').count())
  await page.keyboard.press('Escape')
  await go('world')
  await checkEntries(page, 'world')
  await page.locator('.entry').first().click()
  await page.waitForURL('**/?trail=tongariro')
  await go('info')
  await page.getByRole('link', { name: '完整署名与许可' }).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('/')
  await page.fill('#q', '布道石')
  await page.keyboard.press('Enter')
  await page.waitForURL('**/?trail=preikestolen')
  await page.close()
  console.log('Desktop navigation, playback, history, bookmark, search and globe passed')
}
async function sizes() {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [844, 390],
  ]) {
    const page = await setup({ viewport: { width, height }, hasTouch: true })
    await open(page)
    const overlaps = await page.evaluate(() => {
      const selectors = [
        '.switch',
        '.actions',
        '.stats',
        '.intro',
        'h1',
        '#controls',
        '#profile',
        'header',
      ]
      const visible = selectors
        .map((s) => [s, document.querySelector(s).getBoundingClientRect()])
        .filter(([, r]) => r.width > 0)
      const issues = []
      for (const [s, b] of visible) {
        if (b.x < 0 || b.y < 0 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1)
          issues.push('bounds ' + s)
        for (const [other, a] of visible) {
          if (other <= s) continue
          if (a.left < b.right && a.right > b.left && a.bottom > b.top && a.top < b.bottom)
            issues.push(s + ' ' + other)
        }
      }
      return issues
    })
    await screenshot(page, 'viewport-' + width)
    if (overlaps.length) errors.push('layout ' + width + ': ' + overlaps.join(', '))
    if (width < 760) {
      await page.tap('[data-act=fold]')
      await page.tap('#seek')
      await screenshot(page, 'profile-' + width)
      await page.tap('[data-act=fold]')
      await page.tap('[data-act=earth]')
      await page.locator('.planet-pins button').first().waitFor()
      await page.tap('.planet-pins button')
      await page.locator('dialog[open]').waitFor()
      await checkEntries(page, 'china')
    }
    await page.close()
  }
  console.log('Touch viewports checked')
}
async function fallback() {
  const page = await setup({ viewport: { width: 390, height: 844 } })
  await open(page, '?trail=yubeng&at=0.5')
  assert.equal(await page.inputValue('#seek'), '500')
  await click(page, 'next')
  await page.waitForURL('**/?trail=maclehose')
  await click(page, 'play')
  await page.waitForFunction(() => document.querySelector('#seek').valueAsNumber > 1)
  console.log('Rendering', (await page.locator('#land').isVisible()) ? '3D' : '2D')
  if (browser.browserType() === chromium) assert.ok(await page.locator('#land').isHidden())
  await page.close()
}
try {
  const settings = { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] }
  browser = await chromium.launch(settings)
  await explore()
  const walking = await setup({ viewport: { width: 390, height: 844 }, hasTouch: true })
  await walkTest(walking, site, () => screenshot(walking, 'walk'), true)
  await missingTrack(walking)
  await walking.close()
  await sizes()
  await browser.close()
  browser = await chromium.launch({ ...settings, args: ['--disable-webgl'] })
  await fallback()
  await browser.close()
  if (process.env.TEST_WEBKIT) {
    browser = await webkit.launch()
    await fallback()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}

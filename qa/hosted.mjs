import assert from 'node:assert/strict'
import { chromium, devices, webkit } from 'playwright'

const site = new URL(process.env.SITE || 'http://127.0.0.1:5186/')
const dialog = 'dialog.hosted[open]'
const open = '[data-act=panoramas]'
const google = 'Google 地图'
const yun = '720云'

function provider(url) {
  if (url.protocol !== 'https:') return
  if (
    url.hostname === 'www.google.com' &&
    url.pathname === '/maps/embed' &&
    url.searchParams.has('pb')
  )
    return google
  if (url.hostname === 'www.720yun.com' && /^\/(t|vr)\//.test(url.pathname)) return yun
}

async function exercise(page, touch) {
  const errors = []
  const embeds = []
  const hit = (selector) => (touch ? page.tap(selector) : page.click(selector))
  const position = async () => Number(await page.inputValue('#seek'))
  page.setDefaultTimeout(20000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
  })
  // Only the app may use the network. A unique marker proves the newly
  // requested frame has loaded even when the player reuses its iframe.
  await page.context().route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === site.origin) return route.continue()
    const name = provider(url)
    if (!name || !request.isNavigationRequest() || request.frame() === page.mainFrame()) {
      errors.push('Unexpected external request ' + url.href)
      return route.abort()
    }
    const serial = embeds.push(url.href)
    await route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><body data-frame="${serial}">${name}</body>`,
    })
  })

  async function routePage(trail, params = '') {
    await page.goto(new URL('?trail=' + trail + params, site).href)
    await page.locator('#route h1').waitFor()
  }
  async function station(trail, name, number, action) {
    const serial = embeds.length + 1
    await action()
    await page.waitForURL(({ searchParams: q }) =>
      q.get('trail') === trail && q.get('view') === '360' && q.get('spot') === String(number),
    )
    const frame = dialog + ' iframe'
    const content = page.frameLocator(frame).locator(`body[data-frame="${serial}"]`)
    assert.equal(await content.innerText(), name)
    assert.equal(embeds.length, serial, 'Only the selected station should load')
    assert.equal(await page.locator(frame).getAttribute('src'), embeds.at(-1))
    const current = page.locator(dialog + ' [data-stop][aria-current=true]')
    assert.equal(await current.getAttribute('data-stop'), String(number))
    assert.ok((await page.innerText(dialog + ' .host-origin a')).includes(name))
    const distance = await page.innerText(dialog + ' .host-distance')
    if (name === google) assert.match(distance, /[\d.]+ km/)
    else assert.equal(distance, '周边')
    return embeds.at(-1)
  }

  for (const [trail, minimum, name] of [
    ['jiuxi', 2, google],
    ['xiongying', 5, google],
    ['badu-wulong', 4, yun],
  ]) {
    const before = embeds.length
    await routePage(trail, name === yun ? '&at=0.375' : '')
    await page.locator(open).waitFor()
    assert.equal(embeds.length, before, trail + ' loaded a provider before opening panoramas')
    assert.equal(await page.locator('iframe').count(), 0)
    const start = await position()
    if (name === yun) assert.equal(start, 375)

    const show = (number, action) => station(trail, name, number, action)
    const first = await show(1, () => hit(open))
    const firstPosition = await position()
    if (name === yun) assert.equal(firstPosition, start)
    if (trail === 'jiuxi') assert.equal(firstPosition, 0)
    const total = await page.locator(dialog + ' [data-stop]').count()
    assert.ok(total >= minimum, trail + ' station count')
    const count = name === yun ? total : minimum
    const seen = new Set([first])
    for (let number = 2; number <= count; number++) {
      const previous = await position()
      const url = await show(number, () => hit(dialog + ' .following'))
      assert.ok(!seen.has(url), trail + ' repeated station ' + number)
      seen.add(url)
      if (name === google) {
        assert.ok((await position()) > previous, trail + ' mileage did not advance')
      } else {
        assert.equal(await position(), start, 'Nearby views must not move the trail cursor')
        assert.equal(Number(new URL(page.url()).searchParams.get('at')), start / 1000)
      }
    }
    if (trail === 'jiuxi') assert.equal(await position(), 1000)
    if (trail === 'jiuxi' && total > count) {
      const last = await position()
      await station(trail, yun, count + 1, () => hit(dialog + ' .following'))
      assert.equal(await position(), last)
      await show(count, () => hit(dialog + ' .prior'))
    }
    await show(count - 1, () => hit(dialog + ' .prior'))
    if (count > 2) await show(1, () => hit(dialog + ' [data-stop="1"]'))
    assert.equal(embeds.at(-1), first)
    assert.equal(await position(), firstPosition)
    if (name === yun) {
      assert.equal(await show(1, () => hit(dialog + ' .retry')), first)
      assert.equal(await position(), start)
    }
    await hit(dialog + ' .leave')
    await page.locator('dialog.hosted iframe').waitFor({ state: 'detached' })
    assert.equal(new URL(page.url()).searchParams.get('view'), null)
    if (name === yun) {
      assert.equal(await position(), start)
      continue
    }

    const second = await show(2, () => routePage(trail, '&view=360&spot=2'))
    assert.equal(second, [...seen][1], 'Shared URL should open the same second station')
    assert.ok((await position()) > firstPosition)
    await hit(dialog + ' .switch-photos')
    await page.locator('dialog.real[open] .vista img').waitFor()
    assert.equal(await page.locator('dialog.hosted iframe').count(), 0)
    assert.equal(new URL(page.url()).searchParams.get('view'), 'real')
    await hit('dialog.real[open] .leave')
  }
  assert.deepEqual(errors, [])
}

for (const [name, engine, device] of [
  ['desktop', chromium, { viewport: { width: 1240, height: 768 } }],
  ['android', chromium, devices['Pixel 7']],
  ...(process.env.TEST_WEBKIT ? [['ios', webkit, devices['iPhone 13']]] : []),
]) {
  const browser = await engine.launch(
    engine === chromium ? { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] } : {},
  )
  try {
    const page = await browser.newPage({ ...device, deviceScaleFactor: 1, serviceWorkers: 'block' })
    await exercise(page, device.hasTouch)
    console.log(name, 'hosted panoramas, nearby views, deep links and gallery passed')
  } finally {
    await browser.close()
  }
}

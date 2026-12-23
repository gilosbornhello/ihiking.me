import { chromium, webkit, devices } from 'playwright'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp } from 'node:fs/promises'

const site = process.env.SITE || 'http://127.0.0.1:5186/'
const scratch = process.env.OSSTACK_SCRATCH_ROOT || join(tmpdir(), 'osstack')
await mkdir(scratch, { recursive: true })
const dir = await mkdtemp(join(scratch, 'ihiking-scenes-'))
console.log('Screens', dir)
const errors = []
// V5 起地址里写稳定编号。由图片原顺序得出第 n 站的编号。
const blue = JSON.parse(readFileSync(new URL('../public/views/plan-aiguille.json', import.meta.url)))
const station = (n) => 'p' + blue[n - 1].src.slice('/views/'.length, -'.webp'.length)
for (const [name, engine, device] of [
  ['desktop', chromium, { viewport: { width: 1240, height: 768 } }],
  ['android', chromium, devices['Pixel 7']],
  ...(process.env.TEST_WEBKIT ? [['ios', webkit, devices['iPhone 13']]] : []),
]) {
  const browser = await engine.launch(
    engine === chromium ? { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] } : {},
  )
  try {
    const page = await browser.newPage({ ...device, deviceScaleFactor: 1 })
    page.setDefaultTimeout(30000)
    page.on('pageerror', (ex) => errors.push(ex.message))
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
    })
    const shot = async (label) =>
      page.screenshot({ path: join(dir, name + '-' + label + '.jpg'), quality: 88 })
    const hit = (selector) => (device.hasTouch ? page.tap(selector) : page.click(selector))
    const go = async (query) => page.goto(site + '?' + query, { waitUntil: 'domcontentloaded' })
    await go('collection=jzh')
    await hit('.province-tabs [data-province="浙江"]')
    await page.selectOption('#city', '湖州')
    assert.equal(await page.locator('.entry').count(), 6)
    await shot('city')
    await hit('[data-id="badu-wulong"]')
    await page.waitForURL(/trail=badu-wulong/)
    assert.equal(new URL(page.url()).searchParams.get('city'), '湖州')
    await hit('[data-act=next]')
    await page.waitForURL(/trail=badu-ginkgo/)
    await page.reload()
    await hit('[data-act=list]')
    assert.equal(await page.inputValue('#city'), '湖州')
    await hit('[data-scope="中国"]')
    await page.selectOption('#province', '江苏')
    await page.selectOption('#city', '苏州')
    await hit('#scenic')
    assert.equal(await page.locator('.entry:not([data-media])').count(), 0)
    assert.ok(await page.locator('.entry[data-id=xiongying]').count())
    await go('trail=jiuxi')
    await page.locator('[data-act=real]').waitFor()
    await shot('jiuxi')
    await hit('[data-act=real]')
    await page.locator('.vista img:visible').waitFor()
    assert.equal(await page.locator('.strip button').count(), 10)
    await hit('.following')
    await page.locator('.vista img:visible').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('spot'), 'p56223472')
    await hit('.fit')
    await page.locator('.real.uncropped').waitFor()
    await shot('photo')
    await hit('.leave')
    await page.locator('.real').waitFor({ state: 'detached' })
    assert.equal(await page.inputValue('#seek'), '0')
    await hit('[data-act=real]')
    await hit('.strip button:nth-child(2)')
    await hit('.locate')
    await page.locator('.real').waitFor({ state: 'detached' })
    assert.ok(Number(new URL(page.url()).searchParams.get('at')) > 0)
    await go('trail=plan-aiguille&view=real&spot=8')
    await page.locator('.real .fit:visible').waitFor()
    assert.equal(await page.locator('.strip button').count(), 13)
    assert.match(await page.innerText('.real .credit'), /ordinatous/)
    const canvas = page.locator('.real canvas:visible')
    if (engine === chromium || (await canvas.count())) {
      await canvas.waitFor()
      await shot('360')
      const before = await page.screenshot()
      await page.mouse.move(180, 320)
      await page.mouse.down()
      await page.mouse.move(290, 365, { steps: 6 })
      await page.mouse.up()
      if (!device.hasTouch) await page.mouse.wheel(0, -50)
      const after = await page.screenshot()
      assert.ok(!before.equals(after))
      await hit('.fit')
    } else {
      await page.locator('.vista img:visible').waitFor()
      console.log('No WebGL, flat panorama fallback', name)
    }
    await hit('.following')
    await page.locator('.real .fit:visible').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('spot'), station(9))
    await hit('.auto')
    await page.waitForURL((url) => url.searchParams.get('spot') === station(10))
    await hit('.leave')
    await page.locator('.real').waitFor({ state: 'detached' })
    await go('collection=jzh&province=浙江&city=湖州')
    await page.locator('.entry[data-id=badu-ginkgo]').waitFor()
    assert.equal(await page.locator('.entry').count(), 6)
    console.log(name, 'city index, deep links, gallery, panorama and autoplay passed')
  } finally {
    await browser.close()
  }
}
assert.deepEqual(errors, [])

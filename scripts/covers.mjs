/** Capture the local terrain renderer, without any external basemaps or UI. */
import { chromium } from 'playwright'
import { mkdtemp, mkdir, cp, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const list = JSON.parse(await readFile('public/catalog.json', 'utf8'))
const scratch = process.env.OSSTACK_SCRATCH_ROOT || join(tmpdir(), 'osstack')
await mkdir(scratch, { recursive: true })
const dir = await mkdtemp(join(scratch, 'ihiking-covers-'))
const site = process.env.SITE ?? 'http://127.0.0.1:5186/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 670 }, deviceScaleFactor: 0.28 })
  page.setDefaultTimeout(9000)
  page.on('pageerror', console.error)
  for (const item of list) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(item.id)) continue
    await page.goto(site + '?trail=' + item.id)
    await page.waitForSelector('#status', { state: 'hidden' })
    await page.waitForSelector('#land', { state: 'visible' })
    await page.addStyleTag({
      content: 'header,footer,.veil,#controls,#route,#profile {display:none!important}',
    })
    await page.screenshot({ type: 'jpeg', quality: 86, path: join(dir, item.id + '.jpg') })
    console.log(item.id)
  }
  await cp(dir, 'public/covers', { recursive: true })
} finally {
  await browser.close()
}

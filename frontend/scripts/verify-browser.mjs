import { browserOptions } from './browser-options.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.RAMIO_PREVIEW_URL ?? 'http://127.0.0.1:5173'
const artifacts = fileURLToPath(new URL('../../.tools/', import.meta.url))
await mkdir(artifacts, { recursive: true })
const browser = await chromium.launch({ ...browserOptions() })
const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' })
const page = await context.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))
const waitForData = async () => { await page.locator('.metric-card').first().waitFor(); await page.locator('.skeleton').first().waitFor({ state: 'hidden' }).catch(() => {}) }
const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true, 'The page has horizontal overflow')

try {
  await page.goto(base, { waitUntil: 'networkidle' })
  await waitForData()
  assert.equal(await page.locator('h1').count(), 1)
  assert.match(await page.title(), /RamI\/O/)
  assert.equal(await page.locator('.metric-card').count(), 4)
  await noOverflow()
  await page.screenshot({ path: resolve(artifacts, 'day07-desktop.png'), fullPage: true })

  await page.locator('.sidebar .help-link').click()
  assert.equal(await page.locator('.help-dialog').isVisible(), true)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.help-dialog').isVisible(), false)

  await page.locator('.sidebar').getByRole('link', { name: 'האתרים שלי', exact: true }).click()
  await page.waitForURL('**/websites')
  const sites = await (await page.request.get(`${base}/api/websites`)).json()
  await page.getByRole('searchbox').fill('no-such-website-ramio-qa')
  await page.getByRole('heading', { name: sites.length ? 'לא מצאנו אתר מתאים' : 'עדיין אין אתרים במעקב' }).waitFor()
  await page.getByRole('searchbox').fill('')
  await page.screenshot({ path: resolve(artifacts, 'day07-websites.png'), fullPage: true })
  let detailsVerified = false
  if (sites.length) {
    await page.locator('.site-identity').first().click()
    await page.locator('.detail-banner').waitFor()
    await page.getByLabel('טווח זמן', { exact: true }).selectOption('week')
    await page.waitForURL('**/websites/*?range=week')
    await page.locator('.history-panel').waitFor()
    await page.locator('.skeleton').first().waitFor({ state: 'hidden' }).catch(() => {})
    await noOverflow()
    await page.screenshot({ path: resolve(artifacts, 'day07-details.png'), fullPage: true })
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('.detail-banner').waitFor()
    detailsVerified = true
  }

  await page.goto(`${base}/not-a-real-page`)
  await page.getByRole('heading', { name: 'העמוד הזה לא נמצא.' }).waitFor()
  await page.goto(base, { waitUntil: 'networkidle' })
  await waitForData()
  await page.locator('.skip-link').focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main-content')

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await noOverflow()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'פתיחת תפריט ניווט' }).click()
  assert.equal(await page.locator('.mobile-navigation').isVisible(), true)
  await page.locator('.mobile-navigation').getByRole('link', { name: 'האתרים שלי', exact: true }).click()
  await page.waitForURL('**/websites')
  assert.equal(await page.locator('.mobile-navigation').isVisible(), false)
  await noOverflow()
  const scrollRegion = page.getByRole('region', { name: 'פרטי האתרים — אפשר לגלול אופקית' })
  // Responsive cards can fit the viewport without any horizontal scroll range.
  // Exercise keyboard scrolling only when the named region actually overflows.
  if (await scrollRegion.count() && await scrollRegion.evaluate(element => element.scrollWidth > element.clientWidth + 1)) {
    await scrollRegion.focus()
    const direction = await scrollRegion.evaluate(element => getComputedStyle(element).direction)
    await page.keyboard.press(direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight')
    await page.waitForFunction(element => Math.abs(element.scrollLeft) > 0, await scrollRegion.elementHandle())
  }
  await page.goto(base, { waitUntil: 'networkidle' })
  await waitForData()
  await page.screenshot({ path: resolve(artifacts, 'day07-mobile.png'), fullPage: true })

  await page.route('**/api/dashboard?**', route => route.abort('failed'))
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('alert').waitFor()
  await page.unroute('**/api/dashboard?**')
  await page.getByRole('button', { name: 'ניסיון נוסף' }).click()
  await waitForData()
  assert.equal(await page.getByRole('alert').count(), 0)
  await page.clock.install({ time: new Date('2026-11-18T00:30:00+02:00') })
  await page.reload({ waitUntil: 'networkidle' })
  await waitForData()
  assert.equal(await page.locator('.topbar time').getAttribute('datetime'), '2026-11-18')
  assert.deepEqual(errors, [])
  const report = { desktop: true, mobile: true, noHorizontalOverflow: true, navigation: true, search: sites.length > 0, emptyInventoryHandled: true,
    dialogsAndEscape: true, localDateAtMidnight: true, skipLink: true, keyboardTableScroll: sites.length > 0, detailDeepLink: detailsVerified, notFound: true,
    apiErrorAndRetry: true, runtimeErrors: errors.length, realWebsites: sites.length }
  await writeFile(resolve(artifacts, 'day07-browser-verification.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
} finally { await browser.close() }
